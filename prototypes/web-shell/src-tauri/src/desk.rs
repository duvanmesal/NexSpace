//! widgets-v2 (aprobado 2026-12-17) · Los widgets del escritorio: Reloj, Temporizador de enfoque, Equipo, Accesos
//! y Nota rápida. Cada uno es una ventana FLOATING pequeña (sin botón en la barra de tareas, no siempre encima),
//! creada solo cuando la persona lo pone en el escritorio desde el Espacio de trabajo y destruida cuando lo quita:
//! un widget apagado no cuesta memoria.
//!
//! Lo que recuerdan (dónde están y sus pocos datos propios: el texto de la nota, la duración del temporizador, el
//! contenedor de Accesos) vive en `widgets.json`, junto al resto de datos de NexSpace. Nunca se guarda una ruta de
//! archivo: Accesos solo recuerda qué contenedor muestra; sus elementos son las referencias de ese contenedor.

use crate::{err, floating, logs, placement};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewWindow};

/// Los cinco widgets, en el orden en que se colocan la primera vez (una columna a la derecha de la pantalla).
pub const KINDS: [&str; 5] = ["clock", "timer", "stats", "links", "note"];
/// Aire alrededor del vidrio (px lógicos) para su sombra; el mismo número que `ROOM` en widgets/desk.ts.
const ROOM: f64 = 10.;
/// Lo más que ocupan los datos propios de un widget (la nota es lo único que crece).
const MAX_DATA: usize = 24 * 1024;

static FILE: OnceLock<PathBuf> = OnceLock::new();
static STATE: Mutex<Option<Value>> = Mutex::new(None);

pub fn label_of(kind: &str) -> String {
    format!("widget-{kind}")
}
/// `widget-clock` → `clock`; cualquier otra ventana → None.
pub fn kind_of(label: &str) -> Option<&'static str> {
    let rest = label.strip_prefix("widget-")?;
    KINDS.iter().copied().find(|k| *k == rest)
}
/// Vidrio de cada widget (px lógicos); la ventana suma `ROOM` por cada lado.
fn glass(kind: &str) -> (f64, f64) {
    match kind {
        "clock" => (272., 122.),
        "timer" => (272., 106.),
        "stats" => (272., 150.),
        "links" => (324., 176.),
        _ => (272., 196.),
    }
}
fn window_size(kind: &str) -> (f64, f64) {
    let (w, h) = glass(kind);
    (w + 2. * ROOM, h + 2. * ROOM)
}
fn title(kind: &str) -> &'static str {
    match kind {
        "clock" => "Reloj",
        "timer" => "Temporizador de enfoque",
        "stats" => "Equipo",
        "links" => "Accesos",
        _ => "Nota rápida",
    }
}

/// Llamado una vez al arrancar con la carpeta de datos de NexSpace.
pub fn open(root: &Path) {
    let _ = FILE.set(root.join("widgets.json"));
}

fn empty() -> Value {
    json!({ "v": 1, "on": {}, "data": {} })
}
/// Lo guardado, limpio: solo widgets conocidos, posiciones finitas y datos de tamaño razonable.
pub fn normalize(raw: &Value) -> Value {
    let mut out = empty();
    if let Some(on) = raw["on"].as_object() {
        for (k, at) in on {
            let Some(kind) = KINDS.iter().find(|x| *x == k) else { continue };
            let place = match (at["x"].as_f64(), at["y"].as_f64()) {
                (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x.abs() < 1e5 && y.abs() < 1e5 => json!({ "x": x.round(), "y": y.round() }),
                _ => Value::Null,
            };
            out["on"][*kind] = place;
        }
    }
    if let Some(data) = raw["data"].as_object() {
        for (k, v) in data {
            if KINDS.contains(&k.as_str()) && v.is_object() && v.to_string().len() <= MAX_DATA {
                out["data"][k.as_str()] = v.clone();
            }
        }
    }
    out
}

fn load() -> Value {
    let mut cache = match STATE.lock() {
        Ok(c) => c,
        Err(_) => return empty(),
    };
    if let Some(v) = cache.as_ref() {
        return v.clone();
    }
    let read = FILE
        .get()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .map(|v| normalize(&v))
        .unwrap_or_else(empty);
    *cache = Some(read.clone());
    read
}
fn store(next: Value) -> Result<(), String> {
    let next = normalize(&next);
    if let Some(file) = FILE.get() {
        let tmp = file.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(&next).map_err(err)?).map_err(|_| "widgets-write".to_owned())?;
        std::fs::rename(&tmp, file).map_err(|_| "widgets-write".to_owned())?;
    }
    *STATE.lock().map_err(err)? = Some(next);
    Ok(())
}
fn change(f: impl FnOnce(&mut Value)) -> Result<Value, String> {
    let mut v = load();
    f(&mut v);
    store(v)?;
    Ok(load())
}

/// Widgets encendidos, en el orden de `KINDS`.
fn enabled() -> Vec<&'static str> {
    let on = load()["on"].clone();
    KINDS.iter().copied().filter(|k| on.get(*k).is_some()).collect()
}

/// Primer sitio de un widget: una columna junto al borde derecho del monitor principal, en el orden de `KINDS`.
fn default_at(app: &AppHandle, kind: &str) -> (f64, f64) {
    let Ok(m) = placement::primary(app) else { return (80., 80.) };
    let s = m.scale_factor();
    let work = placement::area(&m);
    let (w, _) = window_size(kind);
    let mut y = work.y / s + 24.;
    for k in KINDS.iter().take_while(|k| **k != kind) {
        y += window_size(k).1 - 2. * ROOM + 12.;
    }
    ((work.x + work.width) / s - w - 24., y)
}
/// Un sitio guardado en un monitor que ya no está dejaría el widget fuera de la vista: vuelve a su primer sitio.
fn on_screen(app: &AppHandle, kind: &str, at: (f64, f64)) -> (f64, f64) {
    let (w, h) = window_size(kind);
    let (cx, cy) = (at.0 + w / 2., at.1 + h / 2.);
    let seen = app.available_monitors().unwrap_or_default().iter().any(|m| {
        let s = m.scale_factor();
        let (p, z) = (m.position(), m.size());
        let (mx, my, mw, mh) = (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s);
        cx >= mx && cx <= mx + mw && cy >= my && cy <= my + mh
    });
    if seen { at } else { default_at(app, kind) }
}

async fn ensure(app: &AppHandle, kind: &str) -> Result<WebviewWindow, String> {
    let label = label_of(kind);
    for _ in 0..80 {
        if let Some(view) = app.get_webview_window(&label) {
            return Ok(view);
        }
        let (w, h) = window_size(kind);
        match floating::build(app, &label, title(kind), placement::Rect::new(0., 0., w, h), false) {
            Ok(view) => {
                view.set_skip_taskbar(true).map_err(err)?;
                return Ok(view);
            }
            Err(e) if e == "label-closing" => tokio::time::sleep(Duration::from_millis(25)).await,
            Err(e) => return Err(e),
        }
    }
    Err("window-timeout".into())
}

async fn show(app: &AppHandle, kind: &str) -> Result<(), String> {
    let saved = load()["on"][kind].clone();
    let at = match (saved["x"].as_f64(), saved["y"].as_f64()) {
        (Some(x), Some(y)) => on_screen(app, kind, (x, y)),
        _ => default_at(app, kind),
    };
    let view = ensure(app, kind).await?;
    let (w, h) = window_size(kind);
    view.set_size(tauri::LogicalSize::new(w, h)).map_err(err)?;
    view.set_position(tauri::LogicalPosition::new(at.0, at.1)).map_err(err)?;
    if !view.is_visible().unwrap_or(false) {
        floating::memory_target(&view, false);
        view.show().map_err(err)?;
    }
    Ok(())
}

/// Quita un widget del escritorio: deja de estar encendido y su ventana se destruye (su nota o su duración se quedan).
pub fn disable(app: &AppHandle, kind: &str) -> Result<(), String> {
    change(|v| {
        if let Some(on) = v["on"].as_object_mut() {
            on.remove(kind);
        }
    })?;
    if let Some(view) = app.get_webview_window(&label_of(kind)) {
        let _ = view.destroy();
    }
    logs::info("host", "widget.off", "Widget quitado del escritorio", json!({ "kind": kind }));
    tell_organizer(app);
    Ok(())
}
async fn enable(app: &AppHandle, kind: &str) -> Result<(), String> {
    change(|v| {
        if v["on"].get(kind).is_none() {
            v["on"][kind] = Value::Null;
        }
    })?;
    show(app, kind).await?;
    logs::info("host", "widget.on", "Widget puesto en el escritorio", json!({ "kind": kind }));
    tell_organizer(app);
    Ok(())
}
fn tell_organizer(app: &AppHandle) {
    if let Some(org) = app.get_webview_window("organize") {
        let _ = org.eval("window.dispatchEvent(new Event('nx-widgets'))");
    }
}

/// Al arrancar: vuelven los widgets que estaban en el escritorio.
pub fn restore(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1800)).await;
        for kind in enabled() {
            if let Err(e) = show(&handle, kind).await {
                logs::warn("host", "widget.restore", "Un widget no pudo volver al escritorio", json!({ "kind": kind, "code": e }));
            }
        }
    });
}

/// Espacio libre de la unidad del sistema (bytes): lo único nuevo que lee el widget Equipo.
#[cfg(windows)]
fn disk() -> Option<(u64, u64, String)> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let drive = std::env::var("SystemDrive").ok().filter(|d| d.len() == 2 && d.ends_with(':')).unwrap_or_else(|| "C:".into());
    let (mut free, mut total) = (0u64, 0u64);
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(format!("{drive}\\")), Some(&mut free), Some(&mut total), None) }.ok()?;
    Some((free, total, drive))
}
#[cfg(not(windows))]
fn disk() -> Option<(u64, u64, String)> {
    None
}

/// Uso del procesador entre esta lectura y la anterior (0-100). La primera lectura no tiene con qué comparar.
static CPU: Mutex<Option<(u64, u64)>> = Mutex::new(None);
#[cfg(windows)]
fn cpu() -> Option<u8> {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::GetSystemTimes;
    let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    let n = |f: FILETIME| ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64;
    // El tiempo de núcleo incluye el ocioso.
    let (idle, busy_all) = (n(idle), n(kernel) + n(user));
    let mut last = CPU.lock().ok()?;
    let before = last.replace((idle, busy_all))?;
    let (di, dt) = (idle.saturating_sub(before.0), busy_all.saturating_sub(before.1));
    (dt > 0).then(|| (100. * (1. - di as f64 / dt as f64)).round().clamp(0., 100.) as u8)
}
#[cfg(not(windows))]
fn cpu() -> Option<u8> {
    None
}
/// Memoria física en uso y total, en bytes.
#[cfg(windows)]
fn memory() -> Option<(u64, u64)> {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    unsafe { GlobalMemoryStatusEx(&mut m) }.ok()?;
    Some((m.ullTotalPhys.saturating_sub(m.ullAvailPhys), m.ullTotalPhys))
}
#[cfg(not(windows))]
fn memory() -> Option<(u64, u64)> {
    None
}

/// `list` / `set` llegan del Espacio de trabajo; `read` / `save` / `move` / `end` / `close` / `load` de cada widget,
/// y solo sobre sí mismo. Posiciones: px lógicos de la esquina superior izquierda de la ventana.
#[tauri::command]
pub async fn desk_widget(window: WebviewWindow, op: String, kind: Option<String>, on: Option<bool>, x: Option<f64>, y: Option<f64>, data: Option<Value>) -> Result<Value, String> {
    let app = window.app_handle();
    let label = window.label().to_owned();
    if label == "organize" {
        return match op.as_str() {
            "list" => Ok(json!({ "on": enabled() })),
            "set" => {
                let kind = kind.as_deref().and_then(|k| KINDS.iter().copied().find(|x| *x == k)).ok_or("invalid-request")?;
                if on.ok_or("invalid-request")? { enable(app, kind).await? } else { disable(app, kind)? }
                Ok(json!({ "on": enabled() }))
            }
            _ => Err("unsupported-operation".into()),
        };
    }
    let mine = kind_of(&label).ok_or("invalid-window")?;
    let at = match (x, y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x.abs() < 1e5 && y.abs() < 1e5 => Some((x.round(), y.round())),
        _ => None,
    };
    match op.as_str() {
        "read" => Ok(load()["data"][mine].clone()),
        "save" => {
            let data = data.filter(Value::is_object).ok_or("invalid-request")?;
            if data.to_string().len() > MAX_DATA {
                return Err("too-large".into());
            }
            change(|v| v["data"][mine] = data)?;
            Ok(Value::Null)
        }
        "move" | "end" => {
            let (x, y) = at.ok_or("invalid-request")?;
            window.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
            if op == "end" {
                change(|v| {
                    if v["on"].get(mine).is_some() {
                        v["on"][mine] = json!({ "x": x, "y": y });
                    }
                })?;
            }
            Ok(Value::Null)
        }
        "close" => {
            disable(app, mine)?;
            Ok(Value::Null)
        }
        // Equipo lee el equipo él mismo: el agente de NexDock solo corre con la barra Taskbar, y el widget también
        // tiene que funcionar con NexDock clásico.
        "load" if mine == "stats" => {
            let (used, total) = memory().unwrap_or((0, 0));
            Ok(json!({
                "cpu": cpu(),
                "memory": if total > 0 { json!({ "used": used, "total": total }) } else { Value::Null },
                "disk": disk().map(|(free, total, drive)| json!({ "free": free, "total": total, "drive": drive })),
            }))
        }
        _ => Err("unsupported-operation".into()),
    }
}

/// Lo único que un widget pide a la biblioteca: el estilo (todos) y, Accesos, las referencias del contenedor que
/// muestra y abrirlas con un clic. Nunca crea, cambia ni quita nada.
pub fn may_ask(label: &str, op: &str, category: bool) -> bool {
    match kind_of(label) {
        Some("links") => op == "manifest" || (matches!(op, "page" | "open") && !category),
        Some(_) => op == "manifest",
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_only_name_known_widgets() {
        assert_eq!(kind_of("widget-clock"), Some("clock"));
        assert_eq!(kind_of("widget-note"), Some("note"));
        assert_eq!(kind_of("widget-"), None);
        assert_eq!(kind_of("widget-clockx"), None);
        assert_eq!(kind_of("player"), None);
        assert_eq!(label_of("links"), "widget-links");
    }

    #[test]
    fn what_is_saved_is_cleaned() {
        let raw = json!({
            "on": { "clock": { "x": 10.4, "y": -3.6 }, "timer": null, "evil": { "x": 1, "y": 2 }, "note": { "x": "a" }, "stats": { "x": 1e9, "y": 0 } },
            "data": { "note": { "text": "hola" }, "links": "no", "paths": { "a": "C:\\x" } }
        });
        let v = normalize(&raw);
        assert_eq!(v["on"]["clock"], json!({ "x": 10.0, "y": -4.0 }));
        assert!(v["on"]["timer"].is_null() && v["on"].get("timer").is_some());
        assert!(v["on"].get("evil").is_none());
        assert!(v["on"]["note"].is_null());
        assert!(v["on"]["stats"].is_null());
        assert_eq!(v["data"]["note"]["text"], "hola");
        assert!(v["data"].get("links").is_none() && v["data"].get("paths").is_none());
    }

    #[test]
    fn a_huge_note_is_not_kept() {
        let big = "x".repeat(MAX_DATA + 10);
        let v = normalize(&json!({ "data": { "note": { "text": big } } }));
        assert!(v["data"].get("note").is_none());
    }

    #[test]
    fn widgets_only_read_the_library() {
        for kind in KINDS {
            let label = label_of(kind);
            assert!(may_ask(&label, "manifest", false), "{kind}");
            for op in ["setUi", "remove", "rename", "createGroup", "deleteGroup", "moveItem", "import", "removeItems", "searchAll"] {
                assert!(!may_ask(&label, op, false), "{kind} {op}");
            }
        }
        assert!(may_ask("widget-links", "page", false) && may_ask("widget-links", "open", false));
        assert!(!may_ask("widget-links", "page", true) && !may_ask("widget-links", "open", true));
        assert!(!may_ask("widget-note", "open", false) && !may_ask("widget-clock", "page", false));
        assert!(!may_ask("player", "manifest", false));
    }
}
