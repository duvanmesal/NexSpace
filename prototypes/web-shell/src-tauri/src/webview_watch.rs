//! ADR-036 · Recuperación de las vistas cuando falla un proceso de WebView2, en los dos modos (A y B).
//!
//! - Se cae el proceso de renderizado → cada vista afectada se recarga en su sitio: la ventana nativa es de NexSpace,
//!   no de WebView2, así que posición, tamaño y visibilidad no cambian; solo se vuelve a cargar la página.
//! - Se cae el proceso principal de WebView2 → las vistas no se pueden recuperar: NexSpace guarda dónde están los
//!   widgets y se reinicia una vez (no otra vez si el último reinicio fue hace menos de un minuto).
//! - GPU y demás procesos auxiliares: WebView2 los recupera solo; se anota en el registro.
//!
//! Vigía (solo con proceso compartido): una vista bloqueada en un bucle congela a todas, porque comparten el hilo
//! del renderizador. Cada 2 s se pide a cada vista que ejecute «0»; si ninguna contesta en 6 s y el hilo de
//! NexSpace sí está despierto, el renderizador está colgado: se termina y las vistas se recargan (lo de arriba).
//!
//! `NEXSPACE_WEBVIEW_RECOVER=off` desactiva todo esto (solo para medir; no hace falta en uso normal).
use serde_json::json;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewWindow};

static RESTARTING: AtomicBool = AtomicBool::new(false);
static WATCHDOG: AtomicBool = AtomicBool::new(false);

/// Cada cuánto se pregunta a las vistas.
const POLL: Duration = Duration::from_secs(2);
/// Sin respuesta de ninguna vista durante este tiempo = renderizador colgado.
const HUNG_AFTER: Duration = Duration::from_secs(6);
/// Si el hilo de NexSpace lleva este tiempo sin pasar por el bucle, el retraso es suyo, no del renderizador.
const UI_STALE: Duration = Duration::from_secs(4);
/// Tras terminar un renderizador, tiempo para que las vistas se recarguen antes de volver a juzgar.
const COOLDOWN: Duration = Duration::from_secs(15);
/// No se reinicia dos veces seguidas por el proceso principal de WebView2 en menos de esto.
const RESTART_GAP_SECS: u64 = 60;
const RESTARTED_AT: &str = "NEXSPACE_WEBVIEW_RESTARTED_AT";

/// La recuperación está activa salvo que se apague expresamente.
pub fn recovery_on(value: Option<&str>) -> bool {
    !matches!(value.map(|v| v.trim().to_ascii_lowercase()).as_deref(), Some("off" | "0" | "no" | "false"))
}

fn enabled() -> bool {
    recovery_on(std::env::var("NEXSPACE_WEBVIEW_RECOVER").ok().as_deref())
}

#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    None,
    Reload,
    Restart,
}

/// Qué se hace con cada tipo de fallo (por su nombre en el registro).
pub fn action_for(kind: &str) -> Action {
    match kind {
        "render-exited" => Action::Reload,
        "browser-exited" => Action::Restart,
        _ => Action::None,
    }
}

/// Reinicio solo si el anterior (heredado por variable de entorno) fue hace un minuto o más.
pub fn may_restart(now_secs: u64, last: Option<&str>) -> bool {
    last.and_then(|v| v.trim().parse::<u64>().ok())
        .map_or(true, |at| now_secs.saturating_sub(at) >= RESTART_GAP_SECS)
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub(crate) fn attach(app: &AppHandle, view: &WebviewWindow) {
    if !enabled() {
        return;
    }
    let label = view.label().to_owned();
    let app = app.clone();
    let _ = view.with_webview(move |w| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::ProcessFailedEventHandler;
        use windows_core::Interface;
        let Ok(core) = w.controller().CoreWebView2() else { return };
        let handler = ProcessFailedEventHandler::create(Box::new(move |sender: Option<ICoreWebView2>, args: Option<ICoreWebView2ProcessFailedEventArgs>| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            let _ = args.ProcessFailedKind(&mut kind);
            let (mut reason, mut code) = (COREWEBVIEW2_PROCESS_FAILED_REASON::default(), 0i32);
            if let Ok(a2) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
                let _ = a2.Reason(&mut reason);
                let _ = a2.ExitCode(&mut code);
            }
            let name = match kind {
                COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => "browser-exited",
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => "render-exited",
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => "render-unresponsive",
                COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED => "frame-render-exited",
                COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED => "gpu-exited",
                COREWEBVIEW2_PROCESS_FAILED_KIND_UTILITY_PROCESS_EXITED => "utility-exited",
                _ => "other",
            };
            let action = match action_for(name) {
                Action::Reload => match &sender {
                    Some(s) if s.Reload().is_ok() => "reload",
                    _ => "reload-failed",
                },
                Action::Restart if RESTARTING.swap(true, Ordering::SeqCst) => "restart-pending",
                Action::Restart if !may_restart(now_secs(), std::env::var(RESTARTED_AT).ok().as_deref()) => "restart-skipped",
                Action::Restart => {
                    let a = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(300));
                        crate::desk::remember_positions(&a);
                        std::env::set_var(RESTARTED_AT, now_secs().to_string());
                        crate::logs::flush(Duration::from_millis(300));
                        a.restart();
                    });
                    "restart"
                }
                Action::None => "none",
            };
            let details = json!({ "view": label, "reason": reason.0, "exitCode": code, "action": action });
            if action == "restart-skipped" {
                crate::logs::error("host", "webview.process-failed", name, details);
            } else {
                crate::logs::warn("host", "webview.process-failed", name, details);
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core.add_ProcessFailed(&handler, &mut token);
    });
}

/// Estado del vigía. Separado del bucle para poder probar la decisión sin WebView2.
pub struct Watch {
    /// Vistas con una pregunta sin contestar, y desde cuándo.
    pending: HashMap<String, Instant>,
    /// Última respuesta de cualquier vista.
    answered: Instant,
    /// Última vez que el hilo de NexSpace (el de las ventanas) pasó por el bucle.
    ui: Instant,
    /// No se vuelve a juzgar antes de esto (tras terminar un renderizador).
    quiet_until: Instant,
}

impl Watch {
    pub fn new(now: Instant) -> Self {
        Self { pending: HashMap::new(), answered: now, ui: now, quiet_until: now }
    }
    pub fn asked(&mut self, label: &str, at: Instant) {
        self.pending.entry(label.to_owned()).or_insert(at);
    }
    pub fn answered(&mut self, label: &str, at: Instant) {
        self.pending.remove(label);
        self.answered = self.answered.max(at);
    }
    pub fn ui_alive(&mut self, at: Instant) {
        self.ui = self.ui.max(at);
    }
    pub fn waiting(&self, label: &str) -> bool {
        self.pending.contains_key(label)
    }
    pub fn forget_closed(&mut self, open: &[String]) {
        self.pending.retain(|k, _| open.contains(k));
    }
    /// El propio vigía se durmió mucho más de lo previsto (equipo suspendido o sin CPU): nada de lo medido vale.
    pub fn overslept(&mut self, now: Instant) {
        self.pending.clear();
        self.answered = now;
        self.ui = now;
    }
    /// Vistas colgadas, con cuánto llevan esperando (ms). Vacío si no hay motivo para terminar el renderizador.
    pub fn hung(&mut self, now: Instant) -> Vec<(String, u128)> {
        if now < self.quiet_until
            // Alguna vista contestó hace poco: el renderizador compartido está vivo (la que falta irá lenta).
            || now.duration_since(self.answered) < HUNG_AFTER
            // El hilo de NexSpace no ha podido repartir preguntas ni recoger respuestas: el retraso es suyo.
            || now.duration_since(self.ui) > UI_STALE
        {
            return vec![];
        }
        let mut stuck: Vec<(String, u128)> = self.pending.iter()
            .filter(|(_, at)| now.duration_since(**at) > HUNG_AFTER)
            .map(|(k, at)| (k.clone(), now.duration_since(*at).as_millis()))
            .collect();
        stuck.sort();
        if !stuck.is_empty() {
            self.pending.clear();
            self.answered = now;
            self.quiet_until = now + COOLDOWN;
        }
        stuck
    }
}

pub(crate) fn watchdog(app: &AppHandle, shared: bool) {
    if !shared || !enabled() || WATCHDOG.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let watch = Arc::new(Mutex::new(Watch::new(Instant::now())));
        let mut last = Instant::now();
        loop {
            std::thread::sleep(POLL);
            let now = Instant::now();
            if now.duration_since(last) > POLL * 2 {
                watch.lock().unwrap().overslept(now);
            }
            last = now;
            let w = watch.clone();
            let _ = app.run_on_main_thread(move || w.lock().unwrap().ui_alive(Instant::now()));
            let views = app.webview_windows();
            let open: Vec<String> = views.keys().cloned().collect();
            let stuck = {
                let mut w = watch.lock().unwrap();
                w.forget_closed(&open);
                w.hung(now)
            };
            if !stuck.is_empty() {
                if let Some(view) = views.values().next() {
                    let stalled = stuck.iter().map(|(_, ms)| *ms).max().unwrap_or(0);
                    let labels: Vec<String> = stuck.into_iter().map(|(k, _)| k).collect();
                    let _ = view.with_webview(move |w| {
                        let killed = unsafe { kill_renderers(&w) };
                        crate::logs::warn("host", "webview.hung", "proceso de renderizado bloqueado; se reinicia",
                            json!({ "views": labels, "stalledMs": stalled, "killed": killed }));
                    });
                }
                continue;
            }
            for (label, view) in views {
                if watch.lock().unwrap().waiting(&label) {
                    continue;
                }
                let w = watch.clone();
                let _ = view.with_webview(move |pv| unsafe {
                    use webview2_com::ExecuteScriptCompletedHandler;
                    let Ok(core) = pv.controller().CoreWebView2() else { return };
                    // Se apunta aquí, en el hilo de las ventanas: si ese hilo va con retraso, no cuenta como cuelgue.
                    w.lock().unwrap().asked(&label, Instant::now());
                    let (w2, l2) = (w.clone(), label.clone());
                    let handler = ExecuteScriptCompletedHandler::create(Box::new(move |_, _| {
                        w2.lock().unwrap().answered(&l2, Instant::now());
                        Ok(())
                    }));
                    if core.ExecuteScript(windows_core::w!("0"), &handler).is_err() {
                        w.lock().unwrap().answered(&label, Instant::now());
                    }
                });
            }
        }
    });
}

/// Termina los procesos de renderizado de este entorno WebView2 (en modo compartido, el único). Devuelve sus pid.
unsafe fn kill_renderers(w: &tauri::webview::PlatformWebview) -> Vec<i32> {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use windows_core::Interface;
    let mut killed = vec![];
    let Ok(env) = w.controller().CoreWebView2().and_then(|c| c.cast::<ICoreWebView2_2>()).and_then(|c| c.Environment()) else {
        return killed;
    };
    let Ok(list) = env.cast::<ICoreWebView2Environment8>().and_then(|e| e.GetProcessInfos()) else {
        return killed;
    };
    let mut n = 0u32;
    let _ = list.Count(&mut n);
    for i in 0..n {
        let Ok(p) = list.GetValueAtIndex(i) else { continue };
        let (mut kind, mut pid) = (COREWEBVIEW2_PROCESS_KIND::default(), 0i32);
        let _ = p.Kind(&mut kind);
        let _ = p.ProcessId(&mut pid);
        if kind == COREWEBVIEW2_PROCESS_KIND_RENDERER && terminate(pid as u32) {
            killed.push(pid);
        }
    }
    killed
}

fn terminate(pid: u32) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
    unsafe {
        match OpenProcess(PROCESS_TERMINATE, false, pid) {
            Ok(h) => {
                let ok = TerminateProcess(h, 1).is_ok();
                let _ = CloseHandle(h);
                ok
            }
            Err(_) => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_is_on_unless_turned_off() {
        for v in [None, Some(""), Some("reload"), Some("log"), Some("1")] {
            assert!(recovery_on(v), "{v:?}");
        }
        for v in [Some("off"), Some(" OFF "), Some("0"), Some("no"), Some("false")] {
            assert!(!recovery_on(v), "{v:?}");
        }
    }

    #[test]
    fn each_failure_has_its_action() {
        assert_eq!(action_for("render-exited"), Action::Reload);
        assert_eq!(action_for("browser-exited"), Action::Restart);
        for k in ["gpu-exited", "utility-exited", "render-unresponsive", "frame-render-exited", "other"] {
            assert_eq!(action_for(k), Action::None, "{k}");
        }
    }

    #[test]
    fn no_restart_loop() {
        assert!(may_restart(1_000, None));
        assert!(may_restart(1_000, Some("basura")));
        assert!(!may_restart(1_000, Some("990")));
        assert!(!may_restart(1_000, Some("941")));
        assert!(may_restart(1_000, Some("940")));
    }

    fn at(t0: Instant, ms: u64) -> Instant {
        t0 + Duration::from_millis(ms)
    }

    #[test]
    fn a_blocked_renderer_is_caught_after_six_seconds() {
        let t0 = Instant::now();
        let mut w = Watch::new(t0);
        for k in ["dock", "menu", "widget-clock"] {
            w.asked(k, at(t0, 0));
        }
        // The host's own thread keeps turning, but no view answers.
        for ms in (2_000..=6_000).step_by(2_000) {
            w.ui_alive(at(t0, ms));
            assert!(w.hung(at(t0, ms)).is_empty(), "not yet at {ms} ms");
        }
        w.ui_alive(at(t0, 8_000));
        let stuck = w.hung(at(t0, 8_000));
        assert_eq!(stuck.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>(), ["dock", "menu", "widget-clock"]);
        assert!(stuck.iter().all(|(_, ms)| *ms == 8_000));
        // Cooldown: the views are reloading; nothing is judged for a while.
        w.asked("dock", at(t0, 8_000));
        w.ui_alive(at(t0, 20_000));
        assert!(w.hung(at(t0, 20_000)).is_empty());
    }

    #[test]
    fn a_slow_view_is_not_a_hang_while_others_answer() {
        // Heavy load: one view is slow to answer, the others keep answering.
        let t0 = Instant::now();
        let mut w = Watch::new(t0);
        w.asked("organize", at(t0, 0));
        for ms in (2_000..=12_000).step_by(2_000) {
            w.asked("dock", at(t0, ms - 2_000));
            w.answered("dock", at(t0, ms - 1_500));
            w.ui_alive(at(t0, ms));
            assert!(w.hung(at(t0, ms)).is_empty(), "{ms} ms");
        }
    }

    #[test]
    fn a_busy_host_thread_is_not_blamed_on_the_renderer() {
        let t0 = Instant::now();
        let mut w = Watch::new(t0);
        w.asked("dock", at(t0, 0));
        // Last time the host's thread came round: 1 s; now it is 9 s (a modal or a long sync step).
        w.ui_alive(at(t0, 1_000));
        assert!(w.hung(at(t0, 9_000)).is_empty());
        // Once it is back, and the view still has not answered, it counts.
        w.ui_alive(at(t0, 9_500));
        assert_eq!(w.hung(at(t0, 9_500)).len(), 1);
    }

    #[test]
    fn sleep_or_starvation_resets_the_clock() {
        let t0 = Instant::now();
        let mut w = Watch::new(t0);
        w.asked("dock", at(t0, 0));
        // The PC slept 60 s: the question was asked before; on waking nothing is judged.
        w.overslept(at(t0, 60_000));
        assert!(!w.waiting("dock"));
        w.ui_alive(at(t0, 62_000));
        assert!(w.hung(at(t0, 62_000)).is_empty());
    }

    #[test]
    fn closed_views_are_forgotten() {
        let t0 = Instant::now();
        let mut w = Watch::new(t0);
        w.asked("menu", at(t0, 0));
        w.forget_closed(&["dock".to_owned()]);
        w.ui_alive(at(t0, 10_000));
        assert!(w.hung(at(t0, 10_000)).is_empty());
    }
}
