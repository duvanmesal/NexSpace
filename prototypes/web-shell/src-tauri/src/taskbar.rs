//! NexDock Taskbar 1.0 · host side of the taskbar companion.
//!
//! The C# agent (`NexSpace.CorePilot.exe --taskbar <host pid>`) runs only while NexDock is in companion mode. It
//! reports windows, media and system status as JSON lines; this module keeps the latest snapshot (so a reloaded
//! dock gets everything at once), forwards each update to the dock surfaces and relays their commands. The
//! agent is a separate process: if it fails, the dock keeps working and shows its providers as unavailable.
//! Nothing here hides, moves or changes the Windows taskbar or Explorer.
use crate::{err, placement::Rect, visibility::{self, Layer}};
use serde_json::{json, Map, Value};
use std::{
    collections::HashMap,
    process::Stdio,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, Command},
    sync::oneshot,
};

/// What the host needs from the taskbar part of the appearance document (`ui.look` → `taskbar`).
#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub companion: bool,
    pub layout: String,
    pub top: bool,
    pub height: f64,
    pub width: f64,
    pub reserve: bool,
    pub hide_fullscreen: bool,
    /// 0.3.0-beta.2 · «apartarse»: step behind the active window that covers the bar (default). false: «mantener».
    pub step_aside: bool,
    /// 0.3.0-beta.3 · logical px the bar may grow past `width` % because the person widened the player (horizontal).
    pub grow: f64,
}

pub fn config(data: &Value) -> Config {
    let look: Value = data["ui"]["look"].as_str().and_then(|t| serde_json::from_str(t).ok()).unwrap_or(Value::Null);
    let t = &look["taskbar"];
    Config {
        // "replacement" is not available yet: it runs as a companion (see normalizeTaskbar).
        companion: matches!(t["mode"].as_str(), Some("companion" | "replacement")),
        layout: match t["layout"].as_str() {
            Some(l @ ("extended" | "compact")) => l.to_owned(),
            _ => "centered".into(),
        },
        top: t["position"] == "top",
        height: t["height"].as_f64().unwrap_or(64.).clamp(48., 96.),
        width: t["width"].as_f64().unwrap_or(80.).clamp(40., 100.),
        reserve: t["reserve"] == true,
        hide_fullscreen: t["fullscreen"] != "keep",
        step_aside: t["overlap"] != "keep",
        grow: 0.,
    }
}

/// Frame of the dock window in companion mode (physical px). The window adds a 10 px margin around the bar for
/// its shadow. «extended» spans the work area. «centered» and «compact» hug the content: the bar reports its
/// natural length (`fit`, logical px) and the window takes exactly that, centred, never more than `width` % of
/// the work area (beyond that the open apps scroll inside the bar). Vertical bars hug the content the same way
/// along the left edge. With an AppBar reservation the bar sits inside the reserved band.
pub fn frame(work: Rect, scale: f64, cfg: &Config, vertical: bool, reserved: Option<Rect>, fit: Option<f64>) -> Rect {
    let margin = 8. * scale;
    let thick = (cfg.height + 20.) * scale;
    let hug = |room: f64, grow: f64| {
        let max = (room * cfg.width / 100. + grow * scale).min(room - 2. * margin);
        fit.map(|f| (f + 20.) * scale).unwrap_or(max).clamp((240. * scale).min(max), max)
    };
    if vertical {
        if cfg.layout == "extended" {
            return Rect::new(work.x + margin, work.y + margin, thick, work.height - 2. * margin).fit(work);
        }
        let h = hug(work.height, 0.);
        return Rect::new(work.x + margin, work.y + (work.height - h) / 2., thick, h).fit(work);
    }
    let width = if cfg.layout == "extended" { work.width - 2. * margin } else { hug(work.width, cfg.grow.clamp(0., 320.)) };
    let x = work.x + (work.width - width) / 2.;
    if let Some(band) = reserved {
        return Rect::new(x, band.y + (band.height - thick) / 2., width, thick);
    }
    let y = if cfg.top { work.y + 4. * scale } else { work.y + work.height - thick - 4. * scale };
    Rect::new(x, y, width, thick).fit(work)
}

/// Natural length last reported by the bar (logical px), if any.
pub fn fitted(app: &AppHandle) -> Option<f64> {
    *app.state::<Taskbar>().fit.lock().ok()?
}

/// Extra length the bar last asked for because its player was widened (logical px).
pub fn grown(app: &AppHandle) -> f64 {
    app.state::<Taskbar>().grow.lock().map(|g| *g).unwrap_or(0.)
}

struct Agent {
    input: ChildStdin,
    pid: u32,
    _child: Child,
}

#[derive(Default)]
pub struct Taskbar {
    agent: tokio::sync::Mutex<Option<Agent>>,
    snapshot: Mutex<Map<String, Value>>,
    icons: Mutex<HashMap<String, Value>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Option<String>>>>,
    seq: AtomicU64,
    /// Last AppBar request sent (enabled, top, thickness, monitor) to avoid repeating it on every reconcile.
    appbar: Mutex<Option<(bool, bool, i64, [i64; 4])>>,
    pub hidden_for_fullscreen: Mutex<bool>,
    /// Natural length of the bar's content reported by the dock (logical px).
    fit: Mutex<Option<f64>>,
    /// 0.3.0-beta.3 · how far the widened player lets the bar grow past its maximum (logical px, with `fit`).
    grow: Mutex<f64>,
    /// 0.3.0-beta.2 · monitor (physical px) of the full-screen foreground window, as last reported by the agent.
    fullscreen: Mutex<Option<Rect>>,
    /// (companion, hide in full screen, step aside) from the appearance document.
    policy: Mutex<(bool, bool, bool)>,
    /// 0.3.0-beta.2 · visible frame of the active application window (None: desktop, taskbar, NexSpace) and whether
    /// the user is revealing the dock from the screen edge.
    foreground: Mutex<Option<Rect>>,
    reveal: Mutex<bool>,
    /// Last edge-strip request sent to the agent (None: strip off).
    edge: Mutex<Option<Option<[i64; 8]>>>,
    /// Layer last applied to the dock (avoids repeating SetWindowPos on every pass).
    layer: Mutex<Option<Layer>>,
    /// Fingerprint of the configuration NexDock last painted (reported by the dock page); «Aplicar» waits for it.
    painted: Mutex<Option<u64>>,
    /// Practice of the taskbar replacement: the guard's input while it runs, and what it last said.
    guard: tokio::sync::Mutex<Option<ChildStdin>>,
    practice: Mutex<Value>,
}

fn surfaces(app: &AppHandle) -> Vec<WebviewWindow> {
    ["dock", "dockpanel", "player"].iter().filter_map(|l| app.get_webview_window(l)).collect()
}
fn forward(app: &AppHandle, message: &Value) {
    let script = format!("window.dispatchEvent(new CustomEvent('nx-taskbar',{{detail:{}}}))", message);
    for w in surfaces(app) {
        let _ = w.eval(&script);
    }
}

/// Starts or stops the agent to match the mode. Idempotent; called from every reconcile.
pub async fn ensure(app: &AppHandle, cfg: &Config, thickness: f64, monitor: Rect) -> Result<(), String> {
    let state = app.state::<Taskbar>();
    let mut agent = state.agent.lock().await;
    if !cfg.companion {
        if agent.take().is_some() {
            // Dropping stdin ends the agent (it removes its AppBar and hooks); kill_on_drop is the fallback.
            *state.snapshot.lock().map_err(err)? = Map::new();
            *state.appbar.lock().map_err(err)? = None;
        }
        *state.fullscreen.lock().map_err(err)? = None;
        *state.foreground.lock().map_err(err)? = None;
        *state.edge.lock().map_err(err)? = None;
        return Ok(());
    }
    // An agent that ended on its own (crash, closed from outside) is started again. Keeping the dead one left
    // «Apartarse», «Ocultar» and the open apps frozen while every change was reported as applied.
    if agent.as_mut().is_some_and(|a| !matches!(a._child.try_wait(), Ok(None))) {
        agent.take();
        *state.appbar.lock().map_err(err)? = None;
        *state.edge.lock().map_err(err)? = None;
    }
    if agent.is_none() {
        *agent = Some(start(app)?);
    }
    let bounds = [monitor.x, monitor.y, monitor.width, monitor.height].map(|v| v.round() as i64);
    let wanted = (cfg.reserve, cfg.top, thickness.round() as i64, bounds);
    let changed = {
        let mut last = state.appbar.lock().map_err(err)?;
        let changed = *last != Some(wanted);
        *last = Some(wanted);
        changed
    };
    if changed {
        // The band is reserved on NexDock's own monitor (bounds in physical px).
        let line = json!({"op":"appbar","enabled":cfg.reserve,"edge":if cfg.top {"top"} else {"bottom"},"thickness":thickness.round() as i64,"monitor":bounds,"seq":0});
        if let Some(a) = agent.as_mut() {
            a.input.write_all(format!("{line}\n").as_bytes()).await.map_err(|_| "taskbar-agent")?;
        }
    }
    Ok(())
}

/// Ends the agent cleanly before an update installs: closing stdin releases its AppBar and hooks.
/// The next reconcile starts it again if the installer could not start.
pub async fn stop(app: &AppHandle) {
    let state = app.state::<Taskbar>();
    let agent = state.agent.lock().await.take();
    if let Some(Agent { input, _child: mut child, .. }) = agent {
        drop(input);
        let _ = tokio::time::timeout(std::time::Duration::from_secs(2), child.wait()).await;
    }
    if let Ok(mut last) = state.appbar.lock() {
        *last = None;
    };
}

fn start(app: &AppHandle) -> Result<Agent, String> {
    let exe = std::env::current_exe().map_err(|_| "core-path")?;
    let dir = exe.parent().ok_or("core-path")?;
    let log = std::env::var_os("NEXSPACE_PILOT_SESSION_ID")
        .and(std::env::var_os("NEXSPACE_FLOATING_TEST_DIR"))
        .and_then(|root| std::fs::OpenOptions::new().create(true).append(true)
            .open(std::path::PathBuf::from(root).join("evidence/taskbar.log")).ok());
    let mut cmd = Command::new(dir.join("core/NexSpace.CorePilot.exe"));
    cmd.arg("--taskbar").arg(std::process::id().to_string());
    // Pilot captures: only the isolated test applications and the demonstration media session are listed.
    if std::env::var_os("NEXSPACE_TASKBAR_DEMO").is_some() {
        cmd.arg("--demo");
    }
    let mut child = cmd
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "taskbar-agent")?;
    // taskbar.log (pilot only) keeps its lines; the common log gets failures always and the visibility trail only
    // while «Registro detallado» is on.
    if let Some(stderr) = child.stderr.take() {
        crate::logs::follow("taskbar", stderr, log);
    }
    let pid = child.id().unwrap_or(0);
    if let Ok(mut s) = app.state::<Taskbar>().snapshot.lock() {
        s.remove("agent");
    }
    let output = child.stdout.take().ok_or("taskbar-agent")?;
    let input = child.stdin.take().ok_or("taskbar-agent")?;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut lines = BufReader::new(output).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Ok(message) = serde_json::from_str::<Value>(&line) {
                receive(&handle, message).await;
            }
        }
        // The agent ended (closed by the host or failed): the dock shows its providers as unavailable. If another one
        // is already running (mode switched off and on) its state must not be overwritten.
        let state = handle.state::<Taskbar>();
        if state.agent.lock().await.as_ref().is_some_and(|a| a.pid != pid) {
            return;
        }
        for report in [&state.fullscreen, &state.foreground] {
            if let Ok(mut r) = report.lock() {
                *r = None; // last known windows: nobody will correct them now
            }
        }
        apply_layer(&handle);
        crate::logs::warn("host", "taskbar.agent.stopped", "El agente de la barra terminó", json!({"pid": pid}));
        if let Ok(mut s) = state.snapshot.lock() {
            s.insert("agent".into(), json!("stopped"));
        }
        forward(&handle, &json!({"t":"agent","state":"stopped"}));
    });
    Ok(Agent { input, pid, _child: child })
}

async fn receive(app: &AppHandle, message: Value) {
    let state = app.state::<Taskbar>();
    let kind = message["t"].as_str().unwrap_or_default().to_owned();
    match kind.as_str() {
        "ack" => {
            let seq = message["seq"].as_u64().unwrap_or(0);
            if let Some(tx) = state.pending.lock().ok().and_then(|mut p| p.remove(&seq)) {
                let _ = tx.send(message["error"].as_str().map(str::to_owned));
            }
            return;
        }
        "icon" | "art" => {
            if let (Some(key), Ok(mut icons)) = (message["key"].as_str(), state.icons.lock()) {
                if icons.len() > 512 {
                    icons.clear();
                }
                if kind == "art" {
                    icons.retain(|k, _| !k.starts_with("art:")); // covers are large: only the current one
                }
                icons.insert(format!("{kind}:{key}"), message["data"].clone());
            }
        }
        "levels" => {
            // 0.3.0-beta.3 · loudness and bands for the waves (~30 a second while playing): only the bar and the
            // player widget draw them.
            for label in ["dock", "player"] {
                if let Some(w) = app.get_webview_window(label).filter(|w| w.is_visible().unwrap_or(false)) {
                    let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('nx-taskbar',{{detail:{}}}))", message));
                }
            }
            return;
        }
        "fullscreen" => {
            // 0.3.0-beta.2: the agent reports the monitor of the full-screen window; the policy decides (only the
            // dock's own monitor counts, and a maximized window is not full screen).
            let monitor = (message["value"] == true)
                .then(|| message["monitor"].as_array().map(|a| a.iter().filter_map(Value::as_f64).collect::<Vec<_>>()))
                .flatten()
                .filter(|v| v.len() == 4)
                .map(|v| Rect::new(v[0], v[1], v[2], v[3]));
            if let Ok(mut f) = state.fullscreen.lock() {
                *f = monitor;
            }
            apply_layer(app);
        }
        "foreground" => {
            let rect = message["rect"].as_array()
                .map(|a| a.iter().filter_map(Value::as_f64).collect::<Vec<_>>())
                .filter(|v| v.len() == 4)
                .map(|v| Rect::new(v[0], v[1], v[2], v[3]));
            if let Ok(mut f) = state.foreground.lock() {
                *f = rect;
            }
            // Another window became active: a reveal from the edge ends (the agent stops following the pointer).
            let ended = state.reveal.lock().map(|mut r| std::mem::replace(&mut *r, false)).unwrap_or(false);
            if ended {
                send(app, json!({"op":"reveal-reset","seq":0}));
            }
            apply_layer(app);
            return;
        }
        "reveal" => {
            if let Ok(mut r) = state.reveal.lock() {
                *r = message["value"] == true;
            }
            apply_layer(app);
            return;
        }
        "appbar" => {
            if let Ok(mut s) = state.snapshot.lock() {
                s.insert("appbar".into(), message.clone());
            }
            // The reserved band changes the dock frame: reconcile once.
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::floating::resync(&handle).await;
            });
        }
        _ => {}
    }
    if matches!(kind.as_str(), "windows" | "media" | "system" | "timeline" | "lyrics") {
        if let Ok(mut s) = state.snapshot.lock() {
            s.insert(kind.clone(), message.clone());
        }
    }
    forward(app, &message);
}

/// Fire-and-forget line to the agent (edge strip, reveal reset). Does nothing when the agent is not running.
fn send(app: &AppHandle, line: Value) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<Taskbar>();
        let mut agent = state.agent.lock().await;
        if let Some(a) = agent.as_mut() {
            let _ = a.input.write_all(format!("{line}\n").as_bytes()).await;
        }
    });
}

/// Physical band reserved by the AppBar, when it is on.
pub fn reserved(app: &AppHandle) -> Option<Rect> {
    let s = app.state::<Taskbar>();
    let snap = s.snapshot.lock().ok()?;
    let r = snap.get("appbar")?;
    if r["state"] != "on" {
        return None;
    }
    let v: Vec<f64> = r["rect"].as_array()?.iter().filter_map(Value::as_f64).collect();
    (v.len() == 4).then(|| Rect::new(v[0], v[1], v[2], v[3]))
}

pub fn remember(app: &AppHandle, cfg: &Config) {
    let state = app.state::<Taskbar>();
    if let Ok(mut s) = state.snapshot.lock() {
        s.insert("hideFullscreen".into(), json!(cfg.hide_fullscreen));
    }
    if let Ok(mut p) = state.policy.lock() {
        *p = (cfg.companion, cfg.hide_fullscreen, cfg.step_aside);
    };
}

/// 0.3.0-beta.2 · Applies the visibility policy (see `visibility.rs`) to the dock. Called when the mode changes
/// (every layout pass) and when the agent reports a full-screen change. A dock the user hid stays hidden: only a
/// dock hidden by this policy is shown again.
pub fn apply_layer(app: &AppHandle) {
    let state = app.state::<Taskbar>();
    let Some(dock) = app.get_webview_window("dock") else { return };
    // One pass at a time, decision included: a pass that had read the previous preferences must not finish last.
    let Ok(mut last) = state.layer.lock() else { return };
    let (companion, hide, aside) = state.policy.lock().map(|p| *p).unwrap_or((false, true, true));
    let fullscreen = state.fullscreen.lock().ok().and_then(|f| *f);
    let rect = dock.outer_position().ok().zip(dock.outer_size().ok())
        .map(|(p, s)| Rect::new(p.x.into(), p.y.into(), s.width.into(), s.height.into()));
    let scene = visibility::Scene {
        fullscreen,
        foreground: state.foreground.lock().ok().and_then(|f| *f),
        reveal: state.reveal.lock().map(|r| *r).unwrap_or(false),
    };
    // The dock window carries a 10 px (logical) margin around the bar for its shadow.
    let inset = 10. * dock.scale_factor().unwrap_or(1.);
    let wanted = visibility::decide_scene(companion, hide, aside, rect, inset, scene);
    // Edge strip: on while the active window covers the bar (stepped aside, or revealed and still covered).
    let covered = companion && aside && fullscreen.is_none()
        && matches!((rect, scene.foreground), (Some(d), Some(w)) if visibility::overlaps(d, inset, w));
    let strip = rect.filter(|_| covered).and_then(|d| {
        let work = crate::placement::area(&dock.current_monitor().ok().flatten()?);
        let e = visibility::edge_strip(d, inset, work);
        Some([e.x, e.y, e.width, e.height, d.x + inset, d.y + inset, d.width - 2. * inset, d.height - 2. * inset].map(|v| v.round() as i64))
    });
    let changed = state.edge.lock().map(|mut last| {
        let changed = *last != Some(strip);
        *last = Some(strip);
        changed
    }).unwrap_or(false);
    if changed {
        send(app, match strip {
            Some(v) => json!({"op":"edge","enabled":true,"strip":&v[..4],"dock":&v[4..],"seq":0}),
            None => json!({"op":"edge","enabled":false,"seq":0}),
        });
    }
    if let Ok(mut hidden) = state.hidden_for_fullscreen.lock() {
        if wanted == Layer::Hidden {
            if dock.is_visible().unwrap_or(false) {
                *hidden = dock.hide().is_ok();
            }
        } else if *hidden {
            *hidden = false;
            let _ = crate::floating::reveal(&dock);
        }
    }
    if wanted == Layer::Hidden {
        *last = None; // whatever comes next is applied from scratch
        return;
    }
    if wanted == Layer::Behind {
        // Every time: the active window may be a different one that also covers the bar.
        if *last != Some(Layer::Behind) {
            let _ = dock.set_always_on_top(false);
        }
        below_foreground(&dock);
        *last = Some(wanted);
        return;
    }
    if wanted == Layer::Topmost {
        // The real window decides, not only the last layer applied: stepping aside places the dock with raw
        // SetWindowPos calls (and Tauri applies its own change asynchronously), so a dock remembered as "topmost"
        // could be left below the active window, e.g. when a reveal follows quickly after stepping aside.
        ensure_topmost(&dock);
    }
    if wanted == Layer::Normal && is_topmost(&dock) {
        *last = None; // the real window decides here too
    } else if *last == Some(wanted) || (last.is_none() && wanted == Layer::Normal && fullscreen.is_none()) {
        *last = Some(wanted);
        return;
    }
    let _ = dock.set_always_on_top(wanted == Layer::Topmost);
    if wanted == Layer::Normal {
        leave_topmost(&dock);
    }
    if wanted == Layer::Normal && fullscreen.is_some() {
        // «Mantener» during full screen: leaving the topmost band puts the dock above every normal window; place it
        // right below the full-screen (foreground) window instead.
        below_foreground(&dock);
    }
    *last = Some(wanted);
}

#[cfg(windows)]
fn below_foreground(dock: &WebviewWindow) {
    let Ok(hwnd) = dock.hwnd() else { return };
    unsafe {
        let fg = GetForegroundWindow();
        if !fg.is_null() && fg != hwnd.0 as *mut std::ffi::c_void {
            // SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
            SetWindowPos(hwnd.0 as _, fg, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200);
        }
    }
}
#[cfg(not(windows))]
fn below_foreground(_: &WebviewWindow) {}

/// The window toolkit skips the change when it believes it is already made, so the real window is corrected as well.
#[cfg(windows)]
fn is_topmost(dock: &WebviewWindow) -> bool {
    dock.hwnd().is_ok_and(|h| unsafe { GetWindowLongPtrW(h.0 as _, -20) } & 0x8 != 0)
}
#[cfg(windows)]
fn leave_topmost(dock: &WebviewWindow) {
    if let Ok(h) = dock.hwnd() {
        // HWND_NOTOPMOST; SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
        unsafe { SetWindowPos(h.0 as _, -2isize as _, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200) };
    }
}
#[cfg(not(windows))]
fn is_topmost(_: &WebviewWindow) -> bool {
    false
}
#[cfg(not(windows))]
fn leave_topmost(_: &WebviewWindow) {}

/// Puts the dock in the topmost band if it is not there, without activating it (no focus taken from the app).
#[cfg(windows)]
fn ensure_topmost(dock: &WebviewWindow) {
    let Ok(hwnd) = dock.hwnd() else { return };
    unsafe {
        if GetWindowLongPtrW(hwnd.0 as _, -20 /* GWL_EXSTYLE */) & 0x8 /* WS_EX_TOPMOST */ == 0 {
            // HWND_TOPMOST; SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
            SetWindowPos(hwnd.0 as _, -1isize as _, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200);
        }
    }
}
#[cfg(not(windows))]
fn ensure_topmost(_: &WebviewWindow) {}

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn AllowSetForegroundWindow(pid: u32) -> i32;
    fn GetForegroundWindow() -> *mut std::ffi::c_void;
    fn GetWindowLongPtrW(hwnd: *mut std::ffi::c_void, index: i32) -> isize;
    fn SetWindowPos(hwnd: *mut std::ffi::c_void, after: *mut std::ffi::c_void, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
}

/// «Aplicar» confirmation: the dock page painted the configuration with this fingerprint and, in companion mode, the
/// Windows agent answers. Returns the behaviour in force; an error means the change is saved but NOT active.
async fn confirm(app: &AppHandle, fingerprint: u64) -> Result<Value, String> {
    let state = app.state::<Taskbar>();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(4);
    while *state.painted.lock().map_err(err)? != Some(fingerprint) {
        if tokio::time::Instant::now() >= deadline {
            return Err("taskbar-not-applied".into());
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
    let (companion, hide, aside) = *state.policy.lock().map_err(err)?;
    if companion {
        let seq = state.seq.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = oneshot::channel();
        state.pending.lock().map_err(err)?.insert(seq, tx);
        let sent = match state.agent.lock().await.as_mut() {
            Some(a) => a.input.write_all(format!("{}\n", json!({"op":"ping","seq":seq})).as_bytes()).await.is_ok(),
            None => false,
        };
        let answered = sent && matches!(tokio::time::timeout(Duration::from_secs(5), rx).await, Ok(Ok(None)));
        if !answered {
            state.pending.lock().map_err(err)?.remove(&seq);
            return Err("taskbar-agent".into());
        }
    }
    // The agent handles its lines in order: its answer comes after the result of any pending AppBar request.
    let reserved = companion && state.snapshot.lock().map_err(err)?.get("appbar").is_some_and(|a| a["state"] == "on");
    Ok(json!({"companion":companion,"hideFullscreen":hide,"stepAside":aside,"reserved":reserved}))
}

// ───────── Practice of the taskbar replacement ─────────
//
// The replacement itself stays blocked. This proves its recovery with a window of NexSpace's own: a separate process
// (`--taskbar-guard`) hides and restores that window, never the Windows taskbar. It outlives this process on purpose
// (no kill_on_drop): losing the host is one of the cases it must recover from.

fn journal(app: &AppHandle) -> std::path::PathBuf {
    crate::floating::evidence_root(app).join("taskbar-practice.json")
}

fn say(app: &AppHandle, value: Value) {
    if let Ok(mut p) = app.state::<Taskbar>().practice.lock() {
        *p = value.clone();
    }
    if let Some(w) = app.get_webview_window("organize") {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('nx-practice',{{detail:{value}}}))"));
    }
}

/// At startup: a journal left behind means NexSpace and its guard both ended while the practice bar was hidden. The bar
/// was a window of the guard, so there is nothing to show again; the person is told the next time they look.
pub fn recover_practice(app: &AppHandle) {
    if std::fs::remove_file(journal(app)).is_ok() {
        say(app, json!({"state":"restored","reason":"startup"}));
    }
}

async fn practice(app: &AppHandle, action: &str) -> Result<Value, String> {
    let state = app.state::<Taskbar>();
    match action {
        "status" => {}
        "restore" => {
            if let Some(input) = state.guard.lock().await.as_mut() {
                let _ = input.write_all(b"restore\n").await;
            }
        }
        "start" => {
            let mut guard = state.guard.lock().await;
            if guard.is_some() {
                return Err("practice-running".into());
            }
            let exe = std::env::current_exe().map_err(|_| "core-path")?;
            let dir = exe.parent().ok_or("core-path")?;
            let mut child = Command::new(dir.join("core/NexSpace.CorePilot.exe"))
                .arg("--taskbar-guard").arg(journal(app))
                .creation_flags(0x08000000)
                .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
                .spawn().map_err(|_| "practice-start")?;
            *guard = Some(child.stdin.take().ok_or("practice-start")?);
            let output = child.stdout.take().ok_or("practice-start")?;
            drop(guard);
            say(app, json!({"state":"starting"}));
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let mut lines = BufReader::new(output).lines();
                let mut ended = false;
                while let Ok(Some(line)) = lines.next_line().await {
                    if let Ok(m) = serde_json::from_str::<Value>(&line) {
                        ended |= matches!(m["state"].as_str(), Some("restored" | "refused"));
                        say(&handle, m);
                    }
                }
                let _ = child.wait().await;
                *handle.state::<Taskbar>().guard.lock().await = None;
                if !ended {
                    // The guard failed: its window went with it, and the journal must not announce it again.
                    let _ = std::fs::remove_file(journal(&handle));
                    say(&handle, json!({"state":"restored","reason":"guard"}));
                }
            });
            // Heartbeat from the window thread: if it stops answering, the guard hears nothing and restores.
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    let (tx, rx) = oneshot::channel();
                    let asked = handle.run_on_main_thread(move || drop(tx.send(()))).is_ok();
                    let alive = asked && matches!(tokio::time::timeout(Duration::from_secs(2), rx).await, Ok(Ok(())));
                    match handle.state::<Taskbar>().guard.lock().await.as_mut() {
                        Some(input) if alive => {
                            let _ = input.write_all(b"beat\n").await;
                        }
                        Some(_) => {}
                        None => break,
                    }
                }
            });
        }
        _ => return Err("invalid-request".into()),
    }
    let last = state.practice.lock().map_err(err)?.clone();
    Ok(last)
}

#[tauri::command]
pub async fn taskbar(
    window: WebviewWindow,
    op: String,
    id: Option<String>,
    path: Option<String>,
    action: Option<String>,
    value: Option<f64>,
) -> Result<Value, String> {
    let app = window.app_handle();
    if window.label() == "organize" && op == "confirm" {
        return confirm(app, value.filter(|v| v.is_finite() && *v >= 0.).ok_or("invalid-request")? as u64).await;
    }
    if window.label() == "organize" && op == "practice" {
        return practice(app, action.as_deref().unwrap_or_default()).await;
    }
    if !matches!(window.label(), "dock" | "dockpanel" | "player") {
        return Err("invalid-window".into());
    }
    // reproductor-v3 · the player widget reads the media session, controls it and asks for the levels of its waves;
    // reproductor-v4 · and for the lyrics of the song (the agent reads the song from the session itself).
    if window.label() == "player" && !matches!(op.as_str(), "snapshot" | "media" | "levels" | "lyrics") {
        return Err("unsupported-operation".into());
    }
    let state = app.state::<Taskbar>();
    if op == "painted" {
        if window.label() == "dock" {
            *state.painted.lock().map_err(err)? = value.filter(|v| v.is_finite() && *v >= 0.).map(|v| v as u64);
        }
        return Ok(Value::Null);
    }
    if op == "snapshot" {
        let mut snap = state.snapshot.lock().map_err(err)?.clone();
        let icons = state.icons.lock().map_err(err)?.clone();
        snap.insert("images".into(), json!(icons));
        return Ok(Value::Object(snap));
    }
    if op == "fit" {
        // The bar hugs its content: store the natural length and re-place the dock when it really changed.
        let v = value.filter(|v| v.is_finite() && (100. ..=10000.).contains(v)).ok_or("invalid-request")?.round();
        // `action` carries the px a widened player lets the bar grow past its maximum (0..320).
        let grow = action.as_deref().and_then(|a| a.parse::<f64>().ok()).filter(|g| g.is_finite()).unwrap_or(0.).clamp(0., 320.).round();
        let changed = {
            let mut f = state.fit.lock().map_err(err)?;
            let mut g = state.grow.lock().map_err(err)?;
            let changed = f.map_or(true, |old| (old - v).abs() >= 2.) || (*g - grow).abs() >= 2.;
            if changed {
                *f = Some(v);
                *g = grow;
            }
            changed
        };
        if changed {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::floating::resync(&handle).await;
            });
        }
        return Ok(json!({ "fit": v, "changed": changed }));
    }
    if !matches!(op.as_str(), "activate" | "minimize" | "close" | "launch" | "media" | "start" | "settings" | "volume" | "refresh" | "icon" | "shell" | "stats" | "levels" | "lyrics") {
        return Err("unsupported-operation".into());
    }
    if id.as_ref().is_some_and(|i| i.len() > 24 || !i.bytes().all(|b| b.is_ascii_digit()))
        || path.as_ref().is_some_and(|p| p.len() > 400)
        || action.as_ref().is_some_and(|a| a.len() > 24)
    {
        return Err("invalid-request".into());
    }
    // The bar and its panel may both want the use of the computer: it is measured while either of them wants it
    // (one of them closing no longer stops the other's).
    let value = if op == "stats" { Some(if want_stats(window.label(), value == Some(1.)) { 1. } else { 0. }) } else { value };
    agent_call(app, &op, id, path, action, value).await
}

/// Windows that want the use of the computer (the bar's Equipo module and its panel).
static STATS: Mutex<Vec<String>> = Mutex::new(Vec::new());
fn want_stats(label: &str, on: bool) -> bool {
    let Ok(mut s) = STATS.lock() else { return on };
    s.retain(|l| l != label);
    if on {
        s.push(label.to_owned());
    }
    !s.is_empty()
}

async fn agent_call(app: &AppHandle, op: &str, id: Option<String>, path: Option<String>, action: Option<String>, value: Option<f64>) -> Result<Value, String> {
    let state = app.state::<Taskbar>();
    let seq = state.seq.fetch_add(1, Ordering::Relaxed) + 1;
    let (tx, rx) = oneshot::channel();
    state.pending.lock().map_err(err)?.insert(seq, tx);
    {
        let mut agent = state.agent.lock().await;
        let a = agent.as_mut().ok_or("taskbar-off")?;
        // The dock was just clicked, so this process owns the foreground and may pass it to the agent, which
        // then activates the chosen window (the supported path; no focus stealing tricks).
        #[cfg(windows)]
        if op == "activate" {
            unsafe { AllowSetForegroundWindow(a.pid) };
        }
        let line = json!({"op":op,"id":id,"path":path,"action":action,"target":action,"value":value,"seq":seq});
        a.input.write_all(format!("{line}\n").as_bytes()).await.map_err(|_| "taskbar-agent")?;
    }
    match tokio::time::timeout(Duration::from_secs(3), rx).await {
        Ok(Ok(None)) => Ok(Value::Null),
        Ok(Ok(Some(error))) => Err(error),
        _ => {
            state.pending.lock().map_err(err)?.remove(&seq);
            Err("timeout".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(layout: &str, top: bool) -> Config {
        Config { companion: true, layout: layout.into(), top, height: 64., width: 60., reserve: false, hide_fullscreen: true, step_aside: true, grow: 0. }
    }

    #[test]
    fn reads_the_document_and_never_enables_replacement_by_itself() {
        let data = |t: &str| json!({"ui":{"look":format!(r#"{{"taskbar":{t}}}"#)}});
        assert!(!config(&json!({"ui":{"look":""}})).companion);
        assert!(config(&data(r#"{"mode":"companion","position":"top","height":300}"#)).companion);
        assert_eq!(config(&data(r#"{"mode":"companion","height":300}"#)).height, 96.);
        assert!(config(&data(r#"{"position":"top"}"#)).top);
        assert_eq!(config(&data(r#"{"layout":"weird"}"#)).layout, "centered");
    }

    #[test]
    fn frames_stay_inside_the_work_area_for_every_layout() {
        let work = Rect::new(0., 0., 1920., 1032.);
        let ext = frame(work, 1., &cfg("extended", false), false, None, Some(900.));
        assert_eq!((ext.x, ext.width, ext.height), (8., 1904., 84.));
        assert_eq!(ext.y, 1032. - 84. - 4.);
        // Centred bars hug the content (plus the 20 px shadow margin) and stay centred.
        let hug = frame(work, 1., &cfg("centered", false), false, None, Some(900.));
        assert_eq!((hug.width, hug.x), (920., 500.));
        // Never wider than `width` % of the work area: the apps scroll inside.
        let capped = frame(work, 1., &cfg("centered", false), false, None, Some(3000.));
        assert_eq!(capped.width, 1152.);
        assert_eq!(capped.x, (1920. - 1152.) / 2.);
        // A widened player lets the bar grow past that maximum, never past the work area.
        let wide = Config { grow: 200., ..cfg("centered", false) };
        assert_eq!(frame(work, 1., &wide, false, None, Some(3000.)).width, 1352.);
        assert_eq!(frame(work, 1., &Config { grow: 9999., width: 100., ..cfg("centered", false) }, false, None, Some(3000.)).width, 1904.);
        assert_eq!(frame(work, 1., &wide, true, None, Some(3000.)).height, 1032. * 60. / 100., "vertical bars never grow");
        // Before the first report the bar takes the maximum; a tiny report is held at a minimum.
        assert_eq!(frame(work, 1., &cfg("centered", false), false, None, None).width, 1152.);
        assert_eq!(frame(work, 1., &cfg("centered", false), false, None, Some(100.)).width, 240.);
        let top = frame(work, 1.5, &cfg("compact", true), false, None, Some(600.));
        assert_eq!((top.y, top.width, top.height), (6., 930., 126.));
        let v = frame(work, 1., &cfg("extended", false), true, None, None);
        assert_eq!((v.x, v.y, v.width, v.height), (8., 8., 84., 1016.));
        let vh = frame(work, 1., &cfg("centered", false), true, None, Some(500.));
        assert_eq!((vh.x, vh.height, vh.y), (8., 520., (1032. - 520.) / 2.));
        let band = Rect::new(0., 990., 1920., 90.);
        let r = frame(Rect::new(0., 0., 1920., 990.), 1., &cfg("extended", false), false, Some(band), None);
        assert_eq!(r.y, 993.);
        for f in [ext, hug, capped, v, vh] {
            assert!(f.x >= 0. && f.y >= 0. && f.x + f.width <= 1920. && f.y + f.height <= 1032.);
        }
    }
}
