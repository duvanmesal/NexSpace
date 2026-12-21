use crate::{
    taskbar, updater,
    beta::{self, BetaPaths},
    core::Core,
    err,
    pilot_session::PilotSession,
    placement::{self, place, Rect},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{
    AppHandle, DragDropEvent, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

thread_local! {static HOTKEY:std::cell::RefCell<Option<global_hotkey::GlobalHotKeyManager>>=const{std::cell::RefCell::new(None)};}
#[derive(Default)]
struct Runtime {
    transition: tokio::sync::Mutex<()>,
    root: PathBuf,
    webview_data: PathBuf,
    /// ADR-036 (webview_process.rs): argumentos de WebView2, iguales para todas las vistas. Some = proceso de
    /// renderizado compartido (por defecto); None = uno por ventana (`NEXSPACE_WEBVIEW_PROCESS=separate`).
    webview_args: Option<String>,
    active: Mutex<Option<String>>,
    hotkey: Mutex<bool>,
    serial: AtomicU64,
    gestures: Mutex<HashMap<String, Gesture>>,
    /// Heights of the containers in the adaptive mode, by label.
    fitted: Mutex<HashMap<String, Fit>>,
    /// 0.3.0-beta.2 · where the user left each container and where it was placed to keep them apart (see `spacing`).
    homes: Mutex<HashMap<String, Home>>,
    /// The container dropped last, until the next layout uses it; and the ones left without room.
    dropped: Mutex<Option<String>>,
    crowded: Mutex<Vec<String>>,
    /// Dock band last laid out, by monitor. When the dock arrives somewhere new (moved, made vertical), the containers
    /// it lands on step aside; one the user drops over the band later may stay there.
    band: Mutex<HashMap<String, Rect>>,
    managed: Option<PilotSession>,
    trace_lock: Mutex<()>,
    /// 0.3.0-beta.2 · kind of the dock panel on screen, and the kind/time of the last one that closed.
    panel_kind: Mutex<Option<String>>,
    panel_closed: Mutex<Option<(String, std::time::Instant)>>,
    /// 0.3.0-beta.2 (L2) · the single reusable category window («catpanel») and the category it shows now:
    /// (profile, category id, open serial). None while it is hidden. Its scope is decided here, never by the page.
    category_view: Mutex<Option<(String, String, u64)>>,
    /// The menu on screen (or about to be), drawn in the shared menu window for the panel that owns it.
    menu: Mutex<Option<MenuView>>,
}
#[derive(Clone)]
struct MenuView {
    owner: String,
    serial: u64,
    /// CSS px inside the owner; no width: the pointer.
    anchor: Rect,
    payload: Value,
    shown: Option<std::time::Instant>,
}
/// Adaptive height, logical px: what shows every item on one page, the height of one row, and what the screen gives.
#[derive(Clone, Copy, PartialEq)]
struct Fit {
    wanted: f64,
    row: f64,
    granted: f64,
    /// The height already includes the page indicator (the user's limit of rows was reached).
    paged: bool,
}
/// Physical px. While the saved placement is still `placed`, the container belongs at `home`.
#[derive(Clone)]
struct Home {
    home: (f64, f64),
    placed: (f64, f64),
    monitor: String,
}
#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Action {
    op: String,
    profile: Option<String>,
    target: Option<String>,
    item: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    items: Option<Vec<String>>,
    name: Option<String>,
    link: Option<String>,
    flag: Option<bool>,
    #[serde(default)]
    offset: i32,
    #[serde(default)]
    category: bool,
    query: Option<String>,
    limit: Option<i32>,
    mode: Option<String>,
    index: Option<i32>,
    capacity: Option<i32>,
    ui: Option<Value>,
}
fn ident(value: &Value) -> Result<&str, String> {
    value
        .as_str()
        .filter(|v| v.len() == 36 && v.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
        .ok_or_else(|| "invalid-id".into())
}
fn group_label(profile: &str, id: &str) -> String {
    format!("group_{profile}_{id}")
}
fn scope(label: &str) -> Option<(&str, &str, &str)> {
    let mut bits = label.split('_');
    Some((bits.next()?, bits.next()?, bits.next()?))
}
/// 0.3.0-beta.2 (L2) · the open category is drawn in NexDock's single reused popup window (the same one as the
/// calendar, search and menus: only one of them is ever on screen), so categories cost no extra WebView.
const CATEGORY_VIEW: &str = "dockpanel";
/// Scope of a window: from its label, or — for the reused category window — the category it shows right now.
/// A hidden category window has no scope, so it cannot act on any category.
fn scope_of(app: &AppHandle, label: &str) -> Option<(String, String, String)> {
    if label == CATEGORY_VIEW {
        let view = app.state::<Runtime>().category_view.lock().ok()?.clone()?;
        return Some(("category".into(), view.0, view.1));
    }
    scope(label).map(|(k, p, i)| (k.to_owned(), p.to_owned(), i.to_owned()))
}
#[derive(Clone, Copy)]
struct Gesture {
    start: Rect,
    cursor: (f64, f64),
    resize: bool,
    scale: f64,
}

type MonitorLayout = Vec<(Option<String>, Rect, f64)>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SurfaceState {
    hwnd: usize,
    monitor: Option<String>,
    visible: bool,
    minimized: bool,
    bounds: [i32; 4],
    foreground: bool,
}

struct DisplayChange<'a> {
    previous: &'a MonitorLayout,
    current: &'a MonitorLayout,
    surfaces: &'a HashMap<String, SurfaceState>,
}

impl DisplayChange<'_> {
    fn lost(&self, name: &str) -> bool {
        self.previous.iter().any(|m| m.0.as_deref() == Some(name))
            && !self.current.iter().any(|m| m.0.as_deref() == Some(name))
    }

    fn should_reveal(&self, label: &str, hwnd: usize, saved_monitor: &str) -> bool {
        self.surfaces.get(label).is_some_and(|prior| {
            prior.hwnd == hwnd
                && prior.visible
                && !prior.minimized
                && (prior.monitor.as_deref().is_some_and(|name| self.lost(name))
                    || self.lost(saved_monitor))
        })
    }
}

#[cfg(test)]
mod display_tests {
    use super::*;

    #[test]
    fn only_reveals_the_same_previously_visible_surface_on_a_lost_monitor() {
        let work = Rect::new(0., 0., 800., 600.);
        let current = vec![(Some("primary".into()), work, 1.0)];
        let mut previous = current.clone();
        previous.push((Some("secondary".into()), work, 1.0));
        let make = |monitor: &str, visible, minimized| SurfaceState {
            hwnd: 1, monitor: Some(monitor.into()), visible, minimized,
            bounds: [0, 0, 100, 100], foreground: false,
        };
        let surfaces = HashMap::from([
            ("displaced".into(), make("secondary", true, false)),
            ("manual-minimized".into(), make("secondary", true, true)),
            ("hidden".into(), make("secondary", false, false)),
            ("unaffected".into(), make("primary", true, false)),
        ]);
        let lost = DisplayChange { previous: &previous, current: &current, surfaces: &surfaces };
        assert!(lost.should_reveal("displaced", 1, "secondary"));
        assert!(!lost.should_reveal("displaced", 2, "secondary"));
        assert!(!lost.should_reveal("manual-minimized", 1, "secondary"));
        assert!(!lost.should_reveal("hidden", 1, "secondary"));
        assert!(!lost.should_reveal("unaffected", 1, "primary"));
        let restored = DisplayChange { previous: &current, current: &previous, surfaces: &surfaces };
        assert!(!restored.should_reveal("displaced", 1, "secondary"));
    }
}

fn monitor_layout(layout: &MonitorLayout) -> Value {
    json!(layout.iter().map(|(device, area, scale)| {
        json!({"device":device,"work":[area.x,area.y,area.x+area.width,area.y+area.height],"scale":scale})
    }).collect::<Vec<_>>())
}

fn surface_states(app: &AppHandle) -> HashMap<String, SurfaceState> {
    let foreground = placement::foreground_handle();
    app.webview_windows().into_iter().filter_map(|(label, w)| {
        if label != "dock" && !label.starts_with("group_") {
            return None;
        }
        let hwnd = w.hwnd().ok()?.0 as usize;
        let (bounds, visible, minimized) = placement::observe_native(hwnd)?;
        let monitor = w.current_monitor().ok().flatten().and_then(|monitor| monitor.name().cloned());
        Some((label, SurfaceState {
            hwnd,
            monitor,
            visible,
            minimized,
            foreground: hwnd == foreground,
            bounds,
        }))
    }).collect()
}

fn centered(work: Rect, width: f64, height: f64) -> Rect {
    Rect::new(
        work.x + (work.width - width) / 2.,
        work.y + (work.height - height) / 2.,
        width,
        height,
    )
    .fit(work)
}

/// Liquid Glass 3.2 · how container windows are sized (stored in the appearance document, `UiPreferences.Look`).
#[derive(Clone, Copy, Debug, PartialEq)]
enum Sizing {
    /// Every container takes the logical size of one class.
    Uniform(f64, f64),
    /// The height follows the rows in use, up to the room available on the screen.
    Adaptive,
    /// The saved size, as the user left it.
    Custom,
}

/// ADR-032 · sizing of one container. With the grid, «Ajustar al contenido» is chosen per container (`look.grid.fit`);
/// an appearance saved before the grid keeps its old global mode until the Workspace migrates it.
fn sizing(data: &Value, g: &Value) -> Sizing {
    let settings = crate::grid::settings(data);
    let look = crate::grid::look(data);
    match settings.legacy.as_deref() {
        Some("uniform") => {
            let (w, h) = match look["frame"].as_str() {
                Some("compact") => (336., 272.),
                Some("large") => (488., 376.),
                _ => STANDARD_LOGICAL,
            };
            Sizing::Uniform(w, h)
        }
        _ if settings.fits(g["id"].as_str().unwrap_or_default()) => Sizing::Adaptive,
        _ => Sizing::Custom,
    }
}

/// Height of the frame the capacity is computed from (physical px): the class height in the uniform mode, the
/// saved height otherwise. Locked containers keep their saved size in every mode.
fn frame_height(group: &Value, mode: Sizing, scale: f64) -> f64 {
    match mode {
        Sizing::Uniform(_, h) if group["isPositionLocked"] != true => h * scale,
        _ => group["placement"]["height"].as_f64().unwrap_or(STANDARD_LOGICAL.1 * scale),
    }
}

fn saved_frame(group: &Value, work: Rect, scale: f64, mode: Sizing, fitted: Option<f64>) -> Rect {
    let p = &group["placement"];
    let locked = group["isPositionLocked"] == true;
    let width = match mode {
        Sizing::Uniform(w, _) if !locked => w * scale,
        _ => p["width"].as_f64().unwrap_or(STANDARD_LOGICAL.0 * scale),
    };
    let frame = frame_height(group, mode, scale);
    let height = if group["isCollapsed"] == true {
        52. * scale
    } else {
        match (mode, fitted) {
            (Sizing::Adaptive, Some(h)) if !locked => (h * scale).clamp(MIN_FIT_LOGICAL * scale, work.height.max(MIN_FIT_LOGICAL * scale)),
            _ => frame,
        }
    };
    Rect::new(p["x"].as_f64().unwrap_or(work.x), p["y"].as_f64().unwrap_or(work.y), width, height)
}

#[cfg(test)]
mod sizing_tests {
    use super::*;

    fn group(locked: bool, collapsed: bool) -> Value {
        json!({"placement":{"x":10.,"y":20.,"width":500.,"height":400.},"isPositionLocked":locked,"isCollapsed":collapsed})
    }
    fn look(text: &str) -> Value {
        json!({"ui":{"look":text}})
    }

    #[test]
    fn reads_the_mode_from_the_appearance_document() {
        let a = json!({"id":"a"});
        assert_eq!(sizing(&look(r#"{"sizing":"uniform","frame":"large"}"#), &a), Sizing::Uniform(488., 376.));
        assert_eq!(sizing(&look(r#"{"sizing":"uniform"}"#), &a), Sizing::Uniform(400., 288.));
        assert_eq!(sizing(&look(r#"{"sizing":"adaptive"}"#), &a), Sizing::Adaptive);
        assert_eq!(sizing(&look("not json"), &a), Sizing::Custom);
        assert_eq!(sizing(&json!({}), &a), Sizing::Custom);
        // ADR-032: once the grid exists the old mode is gone and «Ajustar al contenido» is per container.
        let grid = look(r#"{"sizing":"uniform","grid":{"fit":["a"]}}"#);
        assert_eq!(sizing(&grid, &a), Sizing::Adaptive);
        assert_eq!(sizing(&grid, &json!({"id":"b"})), Sizing::Custom);
    }

    #[test]
    fn fit_takes_a_switch_and_every_other_layout_operation_takes_ids() {
        let id = "434dc757-ad38-43e0-aad3-dfdd816d6ab1";
        assert!(layout_args("fit", None, Some("on")).is_ok());
        assert!(layout_args("fit", None, Some("off")).is_ok());
        assert!(layout_args("fit", None, Some(id)).is_err());
        assert!(layout_args("fit", None, None).is_err());
        assert!(layout_args("cells", None, None).is_ok());
        assert!(layout_args("match", Some(&[id.to_owned()]), Some(id)).is_ok());
        assert!(layout_args("match", None, Some("on")).is_err());
        assert!(layout_args("standard", Some(&["x".to_owned()]), None).is_err());
    }

    #[test]
    fn uniform_and_adaptive_respect_locks_positions_and_the_frame() {
        let work = Rect::new(0., 0., 1920., 1040.);
        let r = saved_frame(&group(false, false), work, 1.5, Sizing::Uniform(400., 288.), None);
        assert_eq!((r.x, r.y, r.width, r.height), (10., 20., 600., 432.));
        let locked = saved_frame(&group(true, false), work, 1.5, Sizing::Uniform(400., 288.), None);
        assert_eq!((locked.width, locked.height), (500., 400.));
        let fit = saved_frame(&group(false, false), work, 1., Sizing::Adaptive, Some(180.));
        assert_eq!((fit.x, fit.y, fit.width, fit.height), (10., 20., 500., 180.));
        // It may be taller than the saved frame (never than the screen), never shorter than the minimum, never on a locked container.
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Adaptive, Some(900.)).height, 900.);
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Adaptive, Some(4000.)).height, 1040.);
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Adaptive, Some(20.)).height, MIN_FIT_LOGICAL);
        assert_eq!(saved_frame(&group(true, false), work, 1., Sizing::Adaptive, Some(180.)).height, 400.);
        assert_eq!(saved_frame(&group(false, true), work, 1., Sizing::Adaptive, Some(180.)).height, 52.);
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Custom, Some(180.)).height, 400.);
    }
}

fn window(app: &AppHandle, label: &str, title: &str, r: Rect) -> Result<WebviewWindow, String> {
    build(app, label, title, r, true)
}
/// Windows of NexSpace are not application windows: the containers, NexDock, the widgets, the menus and the organize
/// mode have no button in the Windows taskbar. Only the Espacio de trabajo keeps one, while it is open.
fn on_taskbar(label: &str) -> bool {
    label == "organize"
}
/// Every show goes through here. Windows adds a button each time a hidden window appears, so it is taken away again
/// right after (`ITaskbarList::DeleteTab`, the documented way; tao repeats it if Explorer restarts).
pub(crate) fn reveal(view: &WebviewWindow) -> Result<(), String> {
    view.show().map_err(err)?;
    if !on_taskbar(view.label()) {
        view.set_skip_taskbar(true).map_err(err)?;
    }
    Ok(())
}
pub(crate) fn build(app: &AppHandle, label: &str, title: &str, r: Rect, show: bool) -> Result<WebviewWindow, String> {
    // Opened by Windows when the session starts: nothing takes the keyboard, and NexDock keeps the welcome and the
    // first-run card for when the person opens NexSpace.
    let quiet = label != "organize" && crate::autostart::launched();
    let mut spec = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App(format!("index.html?floating={label}{}", if quiet { "&quiet=1" } else { "" }).into()),
    )
    .title(title)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .visible(false)
    .skip_taskbar(!on_taskbar(label))
    .focused(!quiet)
    .background_color(tauri::window::Color(0, 0, 0, 0))
    .data_directory(app.state::<Runtime>().webview_data.clone())
    .on_navigation(|u| {
        u.host_str() == Some("tauri.localhost")
            && matches!(u.scheme(), "https" | "http")
            && u.path() == "/index.html"
    })
    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny);
    if let Some(args) = &app.state::<Runtime>().webview_args {
        spec = spec.additional_browser_args(args);
    }
    if quiet && show {
        // Only a window created visible can appear without being activated: it is born out of sight and then placed.
        spec = spec.visible(true).position(-30000., -30000.);
    }
    let view = spec.build()
    .map_err(|e| match e {
        tauri::Error::WindowLabelAlreadyExists(_) | tauri::Error::WebviewLabelAlreadyExists(_) => {
            "label-closing".into()
        }
        other => err(other),
    })?;
    crate::webview_watch::attach(app, &view);
    crate::webview_watch::watchdog(app, app.state::<Runtime>().webview_args.is_some());
    if let Err(error) = place(&view, r).and_then(|_| if show { reveal(&view) } else { Ok(()) }) {
        let _ = view.destroy();
        return Err(error);
    }
    Ok(view)
}
async fn create(
    app: &AppHandle,
    label: &str,
    title: &str,
    r: Rect,
) -> Result<WebviewWindow, String> {
    for _ in 0..80 {
        match window(app, label, title, r) {
            Err(e) if e == "label-closing" => tokio::time::sleep(Duration::from_millis(25)).await,
            result => return result,
        }
    }
    Err("window-timeout".into())
}
async fn create_hidden(app: &AppHandle, label: &str, title: &str, r: Rect) -> Result<WebviewWindow, String> {
    for _ in 0..80 {
        match build(app, label, title, r, false) {
            Err(e) if e == "label-closing" => tokio::time::sleep(Duration::from_millis(25)).await,
            result => return result,
        }
    }
    Err("window-timeout".into())
}

/// Payload the dock sends with a panel request: a small JSON object of known keys (kind, app, query, at).
fn panel_payload(kind: &str, raw: Option<&str>) -> Result<Value, String> {
    let mut v: Value = match raw {
        Some(t) if t.len() <= 1024 => serde_json::from_str(t).map_err(|_| "invalid-request")?,
        Some(_) => return Err("invalid-request".into()),
        None => json!({}),
    };
    let obj = v.as_object_mut().ok_or("invalid-request")?;
    obj.retain(|k, x| matches!(k.as_str(), "app" | "query" | "at") && (x.is_string() || x.is_number()));
    obj.insert("kind".into(), json!(kind));
    if !obj.contains_key("at") {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
        obj.insert("at".into(), json!(now));
    }
    Ok(v)
}

/// Private folder of this session for logs and evidence.
pub(crate) fn evidence_root(app: &AppHandle) -> std::path::PathBuf {
    app.state::<Runtime>().root.clone()
}

/// Light dismiss: the panel is hidden (and emptied) rather than destroyed, so the next open is immediate.
fn hide_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("dockpanel") {
        if panel.is_visible().unwrap_or(false) {
            let state = app.state::<Runtime>();
            let kind = state.panel_kind.lock().ok().and_then(|k| k.clone());
            if let (Some(kind), Ok(mut closed)) = (kind, state.panel_closed.lock()) {
                *closed = Some((kind, std::time::Instant::now()));
            }
            let _ = panel.eval("window.__nxPanel && window.__nxPanel(null)");
            let _ = panel.hide();
            memory_target(&panel, true);
        }
    }
}

/// Creates the shared dock popup hidden, a moment after start, so even the first open is fast. It serves the
/// Companion panels (calendar, search, menus) and the categories of NexDock in both modes.
pub(crate) fn warm_panel(app: &AppHandle) {
    if app.get_webview_window("dockpanel").is_some() {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        if handle.get_webview_window("dockpanel").is_some() {
            return;
        }
        if let Ok(monitor) = placement::primary(&handle) {
            let work = placement::area(&monitor);
            let s = monitor.scale_factor();
            if let Ok(panel) = create_hidden(&handle, "dockpanel", "NexDock", Rect::new(work.x, work.y, 320. * s, 372. * s).fit(work)).await {
                memory_target(&panel, true);
            }
        }
    });
}

/// reproductor-v3 (approved 2026-12-12) · The player as its own floating widget: one small FLOATING window, created
/// hidden on first use and then only shown, moved and hidden. NexDock decides where it is and saves it in its
/// settings; the widget only reports where it is dragged (and NexDock docks it when it is let go near the bar).
/// It is not topmost and it has no taskbar button, like the containers. Positions are logical screen px.
const PLAYER_VIEW: &str = "player";
const PLAYER_SIZE: (f64, f64) = (392., 124.);
/// reproductor-v4 · each form of the widget has its own size (glass + 20 px of room); NexDock says which one.
static PLAYER_DIM: Mutex<(f64, f64)> = Mutex::new(PLAYER_SIZE);
fn player_dim() -> (f64, f64) {
    PLAYER_DIM.lock().map(|d| *d).unwrap_or(PLAYER_SIZE)
}

async fn ensure_player(app: &AppHandle) -> Result<WebviewWindow, String> {
    for _ in 0..80 {
        if let Some(view) = app.get_webview_window(PLAYER_VIEW) {
            return Ok(view);
        }
        match build(app, PLAYER_VIEW, "Reproductor", Rect::new(0., 0., PLAYER_SIZE.0, PLAYER_SIZE.1), false) {
            Ok(view) => {
                let (w, h) = player_dim();
                view.set_size(tauri::LogicalSize::new(w, h)).map_err(err)?;
                return Ok(view);
            }
            Err(e) if e == "label-closing" => tokio::time::sleep(Duration::from_millis(25)).await,
            Err(e) => return Err(e),
        }
    }
    Err("window-timeout".into())
}

/// A saved place on a monitor that is gone would leave the widget out of sight: then it goes above the bar's monitor.
fn player_on_screen(app: &AppHandle, x: f64, y: f64) -> (f64, f64) {
    let monitors = app.available_monitors().unwrap_or_default();
    let dim = player_dim();
    let (cx, cy) = (x + dim.0 / 2., y + dim.1 / 2.);
    let seen = monitors.iter().any(|m| {
        let s = m.scale_factor();
        let (p, z) = (m.position(), m.size());
        let (mx, my, mw, mh) = (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s);
        cx >= mx && cx <= mx + mw && cy >= my && cy <= my + mh
    });
    if seen {
        return (x, y);
    }
    match placement::primary(app) {
        Ok(m) => {
            let s = m.scale_factor();
            let work = placement::area(&m);
            ((work.x + work.width / 2.) / s - dim.0 / 2., (work.y + work.height) / s - dim.1 - 96.)
        }
        Err(_) => (x, y),
    }
}

fn tell_dock(app: &AppHandle, message: Value) {
    if let Some(dock) = app.get_webview_window("dock") {
        let _ = dock.eval(format!("window.dispatchEvent(new CustomEvent('nx-taskbar',{{detail:{message}}}))"));
    }
}

fn hide_player(app: &AppHandle) {
    if let Some(view) = app.get_webview_window(PLAYER_VIEW) {
        if view.is_visible().unwrap_or(false) {
            let _ = view.hide();
            memory_target(&view, true);
        }
    }
}

/// show / move / hide / absorb come from NexDock; move / end / dock / glide / absorbed from the widget itself.
/// reproductor-v4 · «absorb»: NexDock has opened the gap where the player goes back (x, y, w, h: that gap on the
/// screen) and the widget shrinks into it, gliding its window there («glide», not reported). When it is inside it
/// says «absorbed»: the window hides and NexDock shows the player in the gap, with the splash, in the same moment.
#[tauri::command]
async fn player_widget(window: WebviewWindow, op: String, x: Option<f64>, y: Option<f64>, w: Option<f64>, h: Option<f64>) -> Result<Value, String> {
    let app = window.app_handle();
    let from = window.label().to_owned();
    let allowed = match from.as_str() {
        "dock" => matches!(op.as_str(), "show" | "move" | "hide" | "absorb"),
        PLAYER_VIEW => matches!(op.as_str(), "move" | "end" | "dock" | "glide" | "absorbed" | "kind"),
        ARRANGE_VIEW => op == "place",
        _ => false,
    };
    if !allowed {
        return Err("invalid-window".into());
    }
    let at = match (x, y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x.abs() < 1e5 && y.abs() < 1e5 => Some((x.round(), y.round())),
        _ => None,
    };
    let size = match (w, h) {
        (Some(w), Some(h)) if (40. ..=900.).contains(&w) && (40. ..=900.).contains(&h) => Some((w.round(), h.round())),
        (None, None) => None,
        _ => return Err("invalid-request".into()),
    };
    match op.as_str() {
        "show" => {
            let (x, y) = at.ok_or("invalid-request")?;
            if let Some(dim) = size {
                if let Ok(mut d) = PLAYER_DIM.lock() {
                    *d = dim;
                }
            }
            let (x, y) = player_on_screen(app, x, y);
            let view = ensure_player(app).await?;
            let dim = player_dim();
            view.set_size(tauri::LogicalSize::new(dim.0, dim.1)).map_err(err)?;
            view.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
            if !view.is_visible().unwrap_or(false) {
                memory_target(&view, false);
                reveal(&view)?;
            }
        }
        "move" | "end" => {
            let (x, y) = at.ok_or("invalid-request")?;
            // ADR-032 · let go away from the bar, the player's glass takes the nearest cell (Alt: by hand). NexDock
            // still decides from where it was let go whether it goes back into the bar.
            let settings = crate::grid::current();
            let (sx, sy) = if op == "end" && from == PLAYER_VIEW && settings.snap && !crate::grid::alt_down() {
                crate::grid::snap_logical(app, &settings, (x, y), player_dim(), 10.)
            } else {
                (x, y)
            };
            if let Some(view) = app.get_webview_window(PLAYER_VIEW) {
                view.set_position(tauri::LogicalPosition::new(sx, sy)).map_err(err)?;
            }
            if from == PLAYER_VIEW {
                tell_dock(app, json!({"t": "player-widget", "phase": if op == "end" { "end" } else { "move" }, "x": x, "y": y, "sx": sx, "sy": sy}));
            }
        }
        "hide" => hide_player(app),
        // ADR-032 · «Listo» of the organize mode: the player goes there and NexDock saves it (it owns that setting).
        "place" => {
            let (x, y) = at.ok_or("invalid-request")?;
            if let Some(view) = app.get_webview_window(PLAYER_VIEW) {
                view.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
            }
            tell_dock(app, json!({"t": "player-place", "x": x, "y": y}));
        }
        // reproductor-v4 · a click on the widget: NexDock (which may save settings; the widget may not) picks the next form.
        // widgets-v2 · from its menu, a given form (x = its place in the list); a plain click passes none.
        "kind" => tell_dock(app, match x.filter(|v| v.is_finite() && (0. ..6.).contains(v)) {
            Some(i) => json!({"t": "player-kind", "to": i.round() as u64}),
            None => json!({"t": "player-kind"}),
        }),
        "glide" => {
            let (x, y) = at.ok_or("invalid-request")?;
            if let Some(view) = app.get_webview_window(PLAYER_VIEW) {
                view.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
            }
        }
        "absorb" => {
            let (x, y) = at.ok_or("invalid-request")?;
            let (w, h) = size.ok_or("invalid-request")?;
            match app.get_webview_window(PLAYER_VIEW).filter(|v| v.is_visible().unwrap_or(false)) {
                Some(view) => {
                    let message = json!({"t": "absorb", "x": x, "y": y, "w": w, "h": h});
                    view.eval(format!("window.dispatchEvent(new CustomEvent('nx-player',{{detail:{message}}}))")).map_err(err)?;
                }
                // Nothing to animate: the player simply appears in the bar.
                None => tell_dock(app, json!({"t": "player-arrived"})),
            }
        }
        "absorbed" => {
            hide_player(app);
            tell_dock(app, json!({"t": "player-arrived"}));
        }
        "dock" => {
            // reproductor-v4 · NexDock answers with «absorb» (the widget shrinks into the bar); without it, it just hides.
            if app.get_webview_window("dock").is_some() {
                tell_dock(app, json!({"t": "player-dock"}));
            } else {
                hide_player(app);
            }
        }
        _ => return Err("unsupported-operation".into()),
    }
    Ok(Value::Null)
}

/// Menus of the containers and categories live in this one reused window, so no container cuts them.
const MENU_VIEW: &str = "menu";
/// Transparent room around the menu, CSS px (`PAD` in MenuWindow.tsx).
const MENU_PAD: f64 = 8.;

/// Where a menu goes (physical px): below its anchor, above it, or else as far as it must slide to be whole, beside
/// a button. Always inside `work`; only a menu taller than the screen ends up shorter than `size`.
fn menu_frame(anchor: Rect, size: (f64, f64), work: Rect, gap: f64) -> Rect {
    let (w, h) = (size.0.min(work.width), size.1.min(work.height));
    let (right, bottom) = (work.x + work.width, work.y + work.height);
    let (a_right, a_bottom) = (anchor.x + anchor.width, anchor.y + anchor.height);
    let pointer = anchor.width == 0.;
    let (y, beside) = if a_bottom + gap + h <= bottom {
        (a_bottom + gap, false)
    } else if anchor.y - gap - h >= work.y {
        (anchor.y - gap - h, false)
    } else {
        (bottom - h, !pointer)
    };
    let x = if beside {
        if a_right + gap + w <= right { a_right + gap } else { anchor.x - gap - w }
    } else if pointer {
        if anchor.x + w <= right { anchor.x } else { anchor.x - w }
    } else {
        a_right - w
    };
    Rect::new(x, y, w, h).fit(work)
}

async fn ensure_menu(app: &AppHandle) -> Result<WebviewWindow, String> {
    for _ in 0..80 {
        if let Some(view) = app.get_webview_window(MENU_VIEW) {
            return Ok(view);
        }
        match build(app, MENU_VIEW, "Menú", Rect::new(0., 0., 320., 400.), false) {
            Ok(view) => {
                view.set_always_on_top(true).map_err(err)?;
                return Ok(view);
            }
            Err(e) if e == "label-closing" => tokio::time::sleep(Duration::from_millis(25)).await,
            Err(e) => return Err(e),
        }
    }
    Err("window-timeout".into())
}

/// Closes the menu; `tell` the owner when it was not the owner's idea.
fn close_menu(app: &AppHandle, tell: bool) {
    let Some(menu) = app.state::<Runtime>().menu.lock().ok().and_then(|mut m| m.take()) else { return };
    let owner = app.get_webview_window(&menu.owner);
    if let Some(view) = app.get_webview_window(MENU_VIEW) {
        // The keyboard goes back to the panel only if the menu still had it.
        if view.is_focused().unwrap_or(false) {
            if let Some(owner) = &owner {
                let _ = owner.set_focus();
            }
        }
        let _ = view.hide();
        let _ = view.eval("window.__nxMenu && window.__nxMenu(null)");
        memory_target(&view, true);
    }
    if tell {
        menu_event(app, &menu, json!({"type": "closed"}));
    }
}
fn menu_event(app: &AppHandle, menu: &MenuView, mut detail: Value) {
    detail["serial"] = json!(menu.serial);
    if let Some(owner) = app.get_webview_window(&menu.owner) {
        let _ = owner.eval(format!("window.dispatchEvent(new CustomEvent('menu-event',{{detail:{detail}}}))"));
    }
}

/// `show`/`hide` come from the panel that owns the menu; the rest, from the menu window.
#[tauri::command]
async fn menu(window: WebviewWindow, op: String, serial: u64, payload: Option<Value>) -> Result<(), String> {
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    let label = window.label().to_owned();
    if label != MENU_VIEW {
        match op.as_str() {
            "show" => {
                // widgets-v2 · the player widget and the desktop widgets own a menu too (their right-click menu).
                let widget = label == PLAYER_VIEW || crate::desk::kind_of(&label).is_some();
                if !widget && !matches!(scope_of(app, &label), Some((kind, _, _)) if kind == "group" || kind == "category") {
                    return Err("invalid-window".into());
                }
                let mut payload = payload.ok_or("invalid-request")?;
                if payload.to_string().len() > 128 * 1024 {
                    return Err("invalid-request".into());
                }
                let edge = |k: &str| payload["anchor"][k].as_f64().filter(|v| v.is_finite()).ok_or("invalid-request");
                let anchor = Rect::new(edge("x")?, edge("y")?, edge("width")?, edge("height")?);
                payload["serial"] = json!(serial);
                let view = ensure_menu(app).await?;
                {
                    let mut now = state.menu.lock().map_err(err)?;
                    let shown = now.as_ref().filter(|m| m.owner == label && m.serial == serial).and_then(|m| m.shown);
                    *now = Some(MenuView { owner: label, serial, anchor, payload: payload.clone(), shown });
                }
                memory_target(&view, false);
                view.eval(format!("window.__nxMenu && window.__nxMenu({payload})")).map_err(err)?;
            }
            "hide" => {
                let mine = state.menu.lock().map_err(err)?.as_ref().is_some_and(|m| m.owner == label && m.serial == serial);
                if mine {
                    close_menu(app, false);
                }
            }
            _ => return Err("unsupported-operation".into()),
        }
        return Ok(());
    }
    let Some(now) = state.menu.lock().map_err(err)?.clone() else { return Ok(()) };
    if op == "ready" {
        return window.eval(format!("window.__nxMenu && window.__nxMenu({})", now.payload)).map_err(err);
    }
    if now.serial != serial {
        return Ok(()); // a menu that is no longer the current one
    }
    match op.as_str() {
        "size" => {
            let payload = payload.ok_or("invalid-request")?;
            let side = |k: &str| payload[k].as_f64().filter(|v| v.is_finite() && *v > 0.).ok_or("invalid-request");
            let (width, height) = (side("width")?, side("height")?);
            let owner = app.get_webview_window(&now.owner).ok_or("not-found")?;
            let scale = owner.scale_factor().map_err(err)?;
            let origin = owner.inner_position().map_err(err)?;
            let anchor = Rect::new(
                f64::from(origin.x) + now.anchor.x * scale,
                f64::from(origin.y) + now.anchor.y * scale,
                now.anchor.width * scale,
                now.anchor.height * scale,
            );
            let monitor = app
                .monitor_from_point(anchor.x, anchor.y)
                .map_err(err)?
                .or(owner.current_monitor().map_err(err)?)
                .unwrap_or(placement::primary(app)?);
            let pad = MENU_PAD * scale;
            let work = placement::area(&monitor);
            let frame = menu_frame(anchor, (width * scale - 2. * pad, height * scale - 2. * pad), work, 4. * scale);
            place(&window, Rect::new(frame.x - pad, frame.y - pad, frame.width + 2. * pad, frame.height + 2. * pad))?;
            if now.shown.is_none() {
                reveal(&window)?;
                window.set_focus().map_err(err)?;
                if let Some(m) = state.menu.lock().map_err(err)?.as_mut().filter(|m| m.serial == serial) {
                    m.shown = Some(std::time::Instant::now());
                }
            }
        }
        "pick" => {
            let detail = payload.filter(Value::is_object).ok_or("invalid-request")?;
            // An action may open a dialog in the panel or in Windows: the panel gets the keyboard first.
            if detail["type"] == "click" && detail["keep"] != true {
                if let Some(owner) = app.get_webview_window(&now.owner) {
                    let _ = owner.set_focus();
                }
                let _ = window.hide();
            }
            menu_event(app, &now, detail);
        }
        "close" => close_menu(app, true),
        _ => return Err("unsupported-operation".into()),
    }
    Ok(())
}

pub(crate) async fn ipc(app: &AppHandle, msg: Value) -> Result<Value, String> {
    app.state::<Core>().exchange(msg).await
}
/// ADR-036 · First request of the run: up to 30 s (the core may be starting slowly) and, if the channel itself
/// failed, one more attempt with a fresh core before giving up.
async fn start_core(app: &AppHandle) -> Result<Value, String> {
    let core = app.state::<Core>();
    let request = json!({"op":"startup"});
    match core.exchange_within(request.clone(), crate::core::STARTUP_LIMIT).await {
        Err(first) if crate::core::retryable(&first) => {
            crate::logs::warn("host", "host.startup-retry", &first, Value::Null);
            core.exchange_within(request, crate::core::STARTUP_LIMIT).await
        }
        other => other,
    }
}
/// Texto del aviso cuando NexSpace no puede arrancar (ADR-036). Mismo tono que los demás avisos de la app.
pub(crate) const STARTUP_FAILED: (&str, &str) = (
    "NexSpace",
    "NexSpace no pudo iniciarse porque su núcleo no respondió.\n\nVuelve a abrirla. Si sigue pasando, reinicia el equipo e inténtalo otra vez.",
);
/// Aviso nativo de Windows, delante de todo, que espera a que la persona lo cierre.
fn startup_failed_notice() {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(owner: isize, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    const MB_ICONWARNING: u32 = 0x30;
    const MB_SETFOREGROUND: u32 = 0x1_0000;
    const MB_TOPMOST: u32 = 0x4_0000;
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (title, text) = (wide(STARTUP_FAILED.0), wide(STARTUP_FAILED.1));
    unsafe {
        MessageBoxW(0, text.as_ptr(), title.as_ptr(), MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST);
    }
}
pub(crate) fn refresh(app: &AppHandle) {
    for w in app.webview_windows().values() {
        let _ = w.eval("window.dispatchEvent(new Event('library-changed'))");
    }
}
fn dismiss(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<Runtime>();
    state.active.lock().map_err(err)?.take();
    // The popup showing a category is hidden and emptied (its scope goes first, so a late request is refused).
    // When it shows a Companion panel instead (calendar…), it is left alone.
    let showing = state.category_view.lock().map_err(err)?.take().is_some();
    if let Some(view) = app.get_webview_window(CATEGORY_VIEW).filter(|_| showing) {
        let _ = view.eval("window.__nxCategory && window.__nxCategory(null)");
        if view.is_visible().unwrap_or(false) {
            view.hide().map_err(err)?;
            memory_target(&view, true);
        }
    }
    for (k, w) in app.webview_windows() {
        if k.starts_with("category_") {
            w.destroy().map_err(err)?;
        }
    }
    Ok(())
}

/// 0.3.0-beta.2 (L2) · a reused window kept hidden asks WebView2 to use as little memory as it can
/// (`MemoryUsageTargetLevel::Low`, WebView2 1.0.2210+); it goes back to normal right before it is shown.
/// Best effort: older runtimes simply ignore it.
pub(crate) fn memory_target(view: &WebviewWindow, low: bool) {
    let _ = view.with_webview(move |w| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;
        if let Ok(core) = w.controller().CoreWebView2() {
            if let Ok(v19) = core.cast::<ICoreWebView2_19>() {
                let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
                let _ = v19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

/// Shows the category window once its page has drawn the requested category (or after a safety delay).
fn reveal_category(app: &AppHandle, serial: u64) -> Result<(), String> {
    let current = app.state::<Runtime>().category_view.lock().map_err(err)?.as_ref().map(|v| v.2);
    if current != Some(serial) {
        return Ok(()); // closed or replaced meanwhile
    }
    let view = app.get_webview_window(CATEGORY_VIEW).ok_or("not-found")?;
    if !view.is_visible().unwrap_or(false) {
        reveal(&view)?;
        view.set_focus().map_err(err)?;
    }
    Ok(())
}
async fn sync(app: &AppHandle, recover: bool) -> Result<Value, String> {
    reconcile(app, recover, None).await
}
/// NexDock Taskbar: the agent's AppBar band changed, so the dock frame must follow.
pub async fn resync(app: &AppHandle) -> Result<Value, String> {
    sync(app, false).await
}

async fn reconcile(app: &AppHandle, recover: bool, change: Option<&DisplayChange<'_>>) -> Result<Value, String> {
    let state = app.state::<Runtime>();
    let _guard = state.transition.lock().await;
    let mut data = ipc(app, json!({"op":"manifest"})).await?;
    let profile_id = ident(&data["profile"])?.to_owned();
    let profile = profile_id.as_str();
    let groups = data["groups"].as_array().ok_or("invalid-library")?.clone();
    let categories = data["categories"].as_array().ok_or("invalid-library")?.clone();
    // ADR-032 · the widgets follow the size of the cells.
    if crate::grid::remember(&data) {
        crate::desk::resize_all(app);
    }
    if change.is_some() {
        trace_displays(app, "display-placement", json!({
            "profile":profile,"dockMonitor":data["dockMonitor"],
            "groups":groups.iter().map(|g| json!({"id":g["id"],"name":g["name"],"placement":g["placement"]}))
                .collect::<Vec<_>>()
        }));
    }
    for (label, w) in app.webview_windows() {
        if let Some((kind, p, id)) = scope(&label) {
            let keep = p == profile
                && if kind == "group" {
                    groups.iter().any(|g| g["id"] == id && g["shown"] == true)
                } else {
                    categories.iter().any(|c| c["id"] == id)
                };
            if !keep {
                w.destroy().map_err(err)?;
                if kind == "category" {
                    state.active.lock().map_err(err)?.take();
                }
            }
        }
    }
    // The reused category window closes when its category or profile is gone (same rule as the old windows).
    let shown = state.category_view.lock().map_err(err)?.clone();
    if let Some((p, id, _)) = shown {
        if p != profile || !categories.iter().any(|c| c["id"] == id.as_str()) {
            dismiss(app)?;
        }
    }
    let dock_key = data["dockMonitor"].as_str().unwrap_or_default();
    let dock_monitor = placement::named(app, dock_key)?;
    let work = placement::area(&dock_monitor);
    let scale = dock_monitor.scale_factor();
    let vertical = data["vertical"] == true;
    // NexDock Taskbar 1.0: in companion mode the dock is a modular bar sized by its own preferences.
    let mut bar = taskbar::config(&data);
    bar.grow = taskbar::grown(app);
    let dock = if bar.companion {
        taskbar::frame(work, scale, &bar, vertical, taskbar::reserved(app), taskbar::fitted(app))
    } else {
        dock_frame(
            work,
            scale,
            vertical,
            data["dock"]["size"].as_f64().unwrap_or(44.),
            data["dock"]["spacing"].as_f64().unwrap_or(8.),
            categories.len() + 2,
        )
    };
    taskbar::remember(app, &bar);
    let bounds = {
        let (p, z) = (dock_monitor.position(), dock_monitor.size());
        Rect::new(p.x.into(), p.y.into(), z.width.into(), z.height.into())
    };
    if let Err(e) = taskbar::ensure(app, &bar, (bar.height + 28.) * scale, bounds).await {
        // A missing or failing agent never blocks the dock: its modules show the provider as unavailable.
        trace_displays(app, "taskbar-agent", json!({"error": e}));
    }
    // The shared popup exists while something can use it: Companion panels or NexDock categories.
    if !bar.companion && categories.is_empty() {
        if let Some(panel) = app.get_webview_window("dockpanel") {
            let _ = panel.destroy();
        }
    } else {
        warm_panel(app);
    }
    if let Some(w) = app.get_webview_window("dock") {
        place_for_layout(&w, dock, dock_key, change).await?;
        if recover {
            w.unminimize().map_err(err)?;
            reveal(&w)?;
        }
    }
    // 0.3.0-beta.2 · layer of the dock for its mode (Companion: taskbar layer; Classic: normal window).
    taskbar::apply_layer(app);
    if groups.iter().any(|g| sizing(&data, g) == Sizing::Adaptive) {
        // Locking a fitted container keeps the size it has on screen instead of jumping to the old frame.
        for g in groups.iter().filter(|g| g["shown"] == true && g["isPositionLocked"] == true && g["isCollapsed"] != true && sizing(&data, g) == Sizing::Adaptive) {
            let id = ident(&g["id"])?;
            let label = group_label(profile, id);
            let Some(h) = state.fitted.lock().map_err(err)?.remove(&label).map(|f| f.granted) else { continue };
            let scale = placement::named(app, g["placement"]["monitorKey"].as_str().unwrap_or_default())?.scale_factor();
            let mut saved = g["placement"].clone();
            saved["height"] = json!((h * scale).round() as i64);
            ipc(app, json!({"op":"placement","profile":profile,"target":id,"placement":saved})).await?;
        }
        if groups.iter().any(|g| g["isPositionLocked"] == true) {
            data = ipc(app, json!({"op":"manifest"})).await?;
        }
    } else {
        state.fitted.lock().map_err(err)?.clear();
    }
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    for spot in separate(app, &data)? {
        let (g, rect) = (&groups[spot.index], spot.rect);
        let id = ident(&g["id"])?;
        let label = group_label(profile, id);
        let key = g["placement"]["monitorKey"].as_str().unwrap_or_default();
        spot.save(app, profile, g, recover).await?;
        if state.gestures.lock().map_err(err)?.contains_key(&label) {
            continue; // the user is dragging it
        }
        if let Some(w) = app.get_webview_window(&label) {
            place_for_layout(&w, rect, key, change).await?;
            w.set_title(g["name"].as_str().unwrap_or("NexSpace"))
                .map_err(err)?;
            if recover {
                w.unminimize().map_err(err)?;
                reveal(&w)?;
            }
        } else {
            create(app, &label, g["name"].as_str().unwrap_or("NexSpace"), rect).await?;
        }
    }
    if let Some(session) = &state.managed {
        let diagnostics = ipc(app, json!({"op":"diagnostics"})).await?;
        session.report(&diagnostics, &data["profile"], &data["groups"])?;
    }
    refresh(app);
    Ok(data)
}

/// NexDock frame (physical px). Item size 44 reproduces the original 60 px pitch and 70 px thickness; the pitch
/// is the button (item + 10) plus the gap the user chose (spacing − 2). `slots` counts every button: today the
/// two system buttons and one per category. Liquid Glass 3.2 keeps this in one pure function so the future
/// taskbar zones (open applications, clock and tray) only add slots here, and the desktop arrangement can
/// reserve the same band.
fn dock_frame(work: Rect, scale: f64, vertical: bool, item: f64, spacing: f64, slots: usize) -> Rect {
    let item = item.clamp(32., 64.);
    let spacing = spacing.clamp(4., 20.);
    let pitch = item + 8. + spacing;
    let length = (40. + slots as f64 * pitch) * scale;
    let thickness = (item + 26.) * scale;
    if vertical {
        Rect::new(work.x + 12. * scale, work.y + (work.height - length) / 2., thickness, length)
    } else {
        Rect::new(work.x + (work.width - length) / 2., work.y + work.height - (item + 43.) * scale, length, thickness)
    }
    .fit(work)
}

#[cfg(test)]
mod dock_tests {
    use super::*;

    #[test]
    fn dock_geometry_is_centred_scaled_and_never_leaves_the_work_area() {
        let work = Rect::new(0., 0., 1920., 1032.);
        let d = dock_frame(work, 1., false, 44., 8., 5);
        assert_eq!((d.width, d.height), (40. + 5. * 60., 70.));
        assert_eq!(d.x, (1920. - d.width) / 2.);
        assert_eq!(d.y, 1032. - 87.);
        let hi = dock_frame(work, 1.5, false, 44., 8., 5);
        assert_eq!((hi.width, hi.height), (d.width * 1.5, d.height * 1.5));
        let v = dock_frame(work, 1., true, 44., 8., 5);
        assert_eq!((v.x, v.width, v.height), (12., 70., 340.));
        // Out-of-range values are clamped; a huge dock is fitted to the work area.
        assert_eq!(dock_frame(work, 1., false, 500., 0., 5).height, 90.);
        let long = dock_frame(work, 1., false, 64., 20., 200);
        assert!(long.x >= 0. && long.x + long.width <= 1920.);
    }
}

/// One container of the layout: where it goes and, when that differs from what is saved, the position to save.
struct Spot {
    index: usize,
    rect: Rect,
    monitor: String,
    /// Moved to keep the containers apart: the new position is saved.
    moved: bool,
    /// Inside the work area, when the saved position is not (saved only when the windows are recovered).
    inside: Option<Rect>,
    /// It goes down from where it is saved.
    down: bool,
}
impl Spot {
    async fn save(&self, app: &AppHandle, profile: &str, group: &Value, recover: bool) -> Result<(), String> {
        let (at, rescue) = match (self.moved, self.inside.filter(|_| recover)) {
            (true, _) => (self.rect, false),
            (false, Some(r)) => (r, true),
            _ => return Ok(()),
        };
        let mut p = group["placement"].clone();
        p["x"] = json!(at.position().x);
        p["y"] = json!(at.position().y);
        p["monitorKey"] = json!(self.monitor);
        ipc(app, json!({"op":"placement","profile":profile,"target":ident(&group["id"])?,"placement":p,"flag":rescue})).await?;
        Ok(())
    }
}

/// Work area without the band of a horizontal dock.
fn free_area(work: Rect, dock: Option<Rect>, gap: f64) -> Rect {
    let mut free = work;
    match dock {
        Some(d) if d.width >= d.height => {
            if d.y + d.height / 2. >= work.y + work.height / 2. {
                free.height = (d.y - gap - work.y).clamp(1., work.height);
            } else {
                let top = (d.y + d.height + gap).clamp(work.y, work.y + work.height - 1.);
                free = Rect::new(work.x, top, work.width, work.y + work.height - top);
            }
        }
        // A vertical NexDock takes a column at the left or right edge: the containers keep out of that band.
        Some(d) => {
            if d.x + d.width / 2. >= work.x + work.width / 2. {
                free.width = (d.x - gap - work.x).clamp(1., work.width);
            } else {
                let left = (d.x + d.width + gap).clamp(work.x, work.x + work.width - 1.);
                free = Rect::new(left, work.y, work.x + work.width - left, work.height);
            }
        }
        None => {}
    }
    free
}

/// Whether a container frame enters the dock's band (it is outside the free area).
fn over_band(home: &Rect, height: f64, free: &Rect) -> bool {
    home.y < free.y || home.y + height > free.y + free.height || home.x < free.x || home.x + home.width > free.x + free.width
}

/// Adaptive height of a container (physical px): what it wants, one row, the page indicator if a first row less
/// makes it appear, and the least it may take.
#[derive(Clone, Copy)]
struct Grow {
    wanted: f64,
    row: f64,
    pager: f64,
    least: f64,
}
/// A container while the layout is computed (physical px).
struct Stage {
    index: usize,
    label: String,
    item: crate::spacing::Item,
    saved: (f64, f64),
    grow: Option<Grow>,
    /// The dock arrived over it: it steps aside and the new place becomes its home.
    evicted: bool,
}
impl Stage {
    /// One row less (the pager then needs its place), or None at one row.
    fn smaller(&self) -> Option<f64> {
        let Grow { wanted, row, pager, least } = self.grow?;
        let now = self.item.home.height;
        let mut next = now - row;
        if now >= wanted - 0.5 {
            next += pager;
        }
        // A short row (a list) may be lower than the page indicator: give up as many as it needs.
        while row > 0. && next >= now {
            next -= row;
        }
        (row > 0. && next >= wanted.min(least) - 0.5).then_some(next)
    }
}

/// Heights of the adaptive containers of one monitor, then every frame. A container grows while the screen has
/// room: first pushing its column, then (up to half the screen high) letting the ones without room in the column
/// move to a free place. Only after that the tallest one gives up a row, which is what creates pages.
fn allocate(stages: &mut [Stage], work: Rect, free: Rect, gap: f64) -> crate::spacing::Solved {
    use crate::spacing::{push, solve};
    fn shrink(stages: &mut [Stage], over: f64) -> bool {
        let pick = stages.iter().enumerate()
            .filter_map(|(i, s)| s.smaller().filter(|_| s.item.home.height > over + 0.5).map(|h| (i, h)))
            .max_by(|a, b| stages[a.0].item.home.height.total_cmp(&stages[b.0].item.home.height).then(b.0.cmp(&a.0)));
        match pick {
            Some((i, h)) => {
                stages[i].item.home.height = h;
                true
            }
            None => false,
        }
    }
    let items = |s: &[Stage]| s.iter().map(|s| s.item.clone()).collect::<Vec<_>>();
    while shrink(stages, free.height) {}
    // Only the containers of a column without room may give up rows.
    let mut columns: Vec<Vec<usize>> = vec![];
    for i in 0..stages.len() {
        let (a, w) = (stages[i].item.home.x, stages[i].item.home.width);
        let (touching, mut rest): (Vec<_>, Vec<_>) = columns.into_iter().partition(|c| {
            c.iter().any(|&j| a < stages[j].item.home.x + stages[j].item.home.width && stages[j].item.home.x < a + w)
        });
        let mut merged: Vec<usize> = touching.into_iter().flatten().collect();
        merged.push(i);
        merged.sort_unstable();
        rest.push(merged);
        columns = rest;
    }
    let heights = |s: &[Stage]| s.iter().map(|s| s.item.home.height).collect::<Vec<_>>();
    let wanted = heights(stages);
    let full = |s: &[Stage], c: &[usize]| push(&c.iter().map(|&i| s[i].item.clone()).collect::<Vec<_>>(), work, free, gap).is_none();
    let narrow = |stages: &mut [Stage], over: f64| {
        for c in &columns {
            while full(stages, c) {
                let others: Vec<(usize, Option<Grow>)> =
                    (0..stages.len()).filter(|i| !c.contains(i)).map(|i| (i, stages[i].grow.take())).collect();
                let done = !shrink(stages, over);
                for (i, g) in others {
                    stages[i].grow = g;
                }
                if done {
                    break;
                }
            }
        }
    };
    let half = free.height / 2.;
    narrow(stages, half);
    let spread = solve(&items(stages), work, free, gap, None);
    if spread.crowded.is_empty() {
        return spread;
    }
    narrow(stages, 0.);
    let tight = solve(&items(stages), work, free, gap, None);
    if tight.crowded.is_empty() {
        return tight;
    }
    // Rows were given up for nothing: the desktop was already too full. Give them back while it helps nobody.
    for (s, h) in stages.iter_mut().zip(wanted) {
        s.item.home.height = h.min(half.max(s.item.home.height));
    }
    loop {
        let last = solve(&items(stages), work, free, gap, None);
        if last.crowded.is_empty() || !shrink(stages, 0.) {
            return last;
        }
    }
}

/// Frames of every visible container, apart from each other (see `spacing`). Updates the homes, the granted heights
/// and the list of containers without room.
fn separate(app: &AppHandle, data: &Value) -> Result<Vec<Spot>, String> {
    let state = app.state::<Runtime>();
    let profile = ident(&data["profile"])?;
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    let mut fitted = state.fitted.lock().map_err(err)?;
    let mut homes = state.homes.lock().map_err(err)?;
    let shown = || groups.iter().enumerate().filter(|(_, g)| g["shown"] == true);
    // Until every panel has said how tall its content is, the frames would be the saved ones: nobody is moved yet.
    let mut ready = true;
    for (_, g) in shown() {
        if sizing(data, g) == Sizing::Adaptive {
            ready &= g["isPositionLocked"] == true || g["isCollapsed"] == true || fitted.contains_key(&group_label(profile, ident(&g["id"])?));
        }
    }
    let dock = app.get_webview_window("dock").and_then(|w| {
        let at = w.current_monitor().ok().flatten()?.name().cloned();
        Some((at, placement::frame(&w).ok()?))
    });
    let dropped = if ready { state.dropped.lock().map_err(err)?.take() } else { None };
    let mut spots = vec![];
    let mut lists: Vec<(tauri::window::Monitor, Vec<Stage>)> = vec![];
    for (index, g) in shown() {
        let mode = sizing(data, g);
        let label = group_label(profile, ident(&g["id"])?);
        let monitor = placement::named(app, g["placement"]["monitorKey"].as_str().unwrap_or_default())?;
        let (work, scale) = (placement::area(&monitor), monitor.scale_factor());
        let fit = fitted.get(&label).copied();
        // Every layout starts from the height each container wants; `allocate` decides what it gets.
        let mut frame = saved_frame(g, work, scale, mode, fit.map(|f| f.wanted));
        if let Some(f) = fit.filter(|_| mode == Sizing::Adaptive && g["isPositionLocked"] != true && g["isCollapsed"] != true) {
            frame.height = f.wanted * scale; // whole rows; `allocate` brings it down to what the screen gives
        }
        let fixed = g["isPositionLocked"] == true;
        if !ready {
            let mut slim = frame;
            if mode == Sizing::Adaptive && !fixed {
                slim.height = slim.height.min(MIN_FIT_LOGICAL * scale);
            }
            let inside = slim.fit(work);
            let outside = inside.x != frame.x || inside.y != frame.y;
            spots.push(Spot {
                index, rect: frame.fit(work), monitor: monitor_key(&monitor), moved: false,
                inside: outside.then_some(inside), down: false,
            });
            continue;
        }
        let saved = (frame.x, frame.y);
        let key = g["placement"]["monitorKey"].as_str().unwrap_or_default();
        let home = homes.get(&label).filter(|h| h.placed == saved && h.monitor == key && dropped.is_none() && !fixed).map_or(saved, |h| h.home);
        let mut item = crate::spacing::Item { home: Rect::new(home.0, home.1, frame.width, frame.height), fixed, over_dock: false };
        if fixed {
            item.home = item.home.fit(work);
        }
        let grow = fit.filter(|_| mode == Sizing::Adaptive && !fixed && g["isCollapsed"] != true)
            .map(|f| Grow {
                wanted: frame.height,
                row: f.row * scale,
                pager: if f.paged { 0. } else { PAGER_LOGICAL * scale },
                least: MIN_FIT_LOGICAL * scale,
            });
        let stage = Stage { index, label, item, saved, grow, evicted: false };
        match lists.iter_mut().find(|(m, _)| m.name() == monitor.name()) {
            Some((_, list)) => list.push(stage),
            None => lists.push((monitor, vec![stage])),
        }
    }
    if ready {
        state.crowded.lock().map_err(err)?.clear();
    }
    for (monitor, mut stages) in lists {
        let (work, scale) = (placement::area(&monitor), monitor.scale_factor());
        let gap = crate::spacing::GAP * scale;
        let band = dock.as_ref().filter(|(at, _)| at.as_ref() == monitor.name()).map(|(_, r)| *r);
        let free = free_area(work, band, gap);
        // The band changed since the last layout (the dock moved, or turned vertical): what it now covers moves away.
        let arrived = {
            let mut last = state.band.lock().map_err(err)?;
            let key = monitor_key(&monitor);
            let changed = match (band, last.get(&key)) {
                (Some(b), Some(prev)) => b != *prev,
                (Some(_), None) => true,
                _ => false,
            };
            let before = last.get(&key).copied();
            match band {
                Some(b) if ready => { last.insert(key, b); }
                None if ready => { last.remove(&key); }
                _ => {}
            }
            changed.then(|| before.map(|b| free_area(work, Some(b), gap)))
        };
        for s in &mut stages {
            let height = if s.grow.is_some() { MIN_FIT_LOGICAL * scale } else { s.item.home.height };
            s.item.over_dock = over_band(&s.item.home, height, &free);
            // It was not over the previous band (or there was none): the user did not choose the dock's place.
            if s.item.over_dock && !s.item.fixed && ready {
                if let Some(prev) = arrived {
                    if prev.is_none_or(|p| !over_band(&s.item.home, height, &p)) {
                        s.item.over_dock = false;
                        s.evicted = true;
                    }
                }
            }
        }
        if let Some(at) = dropped.as_ref().and_then(|d| stages.iter().position(|s| &s.label == d)).filter(|&i| !stages[i].item.fixed) {
            let items: Vec<_> = stages.iter().map(|s| s.item.clone()).collect();
            let me = crate::spacing::dropped(&items, at, work, free, gap);
            stages[at].item.home = me;
            for (i, s) in stages.iter_mut().enumerate() {
                let h = &mut s.item.home;
                // The neighbour it was dropped on makes room below it.
                if i != at && !s.item.fixed && h.x < me.x + me.width && me.x < h.x + h.width && h.y <= me.y && me.y < h.y + h.height + gap {
                    if h.y + h.height / 2. > me.y {
                        h.y = me.y + me.height + gap;
                    }
                }
            }
        }
        let solved = allocate(&mut stages, work, free, gap);
        if !solved.crowded.is_empty() {
            state.crowded.lock().map_err(err)?.extend(solved.crowded.iter().map(|&i| stages[i].label.clone()));
        }
        for (s, rect) in stages.iter().zip(&solved.frames) {
            let g = &groups[s.index];
            let key = g["placement"]["monitorKey"].as_str().unwrap_or_default();
            // A container whose monitor is disconnected is shown here, but its saved place is not touched.
            let present = monitor.name().is_some_and(|n| n == key) || key == "primary" || key.is_empty();
            let at = rect.position();
            let moved = !s.item.fixed && present && (f64::from(at.x) != s.saved.0.round() || f64::from(at.y) != s.saved.1.round());
            let placed = if moved { (f64::from(at.x), f64::from(at.y)) } else { s.saved };
            let home = if s.evicted && moved { (rect.x, rect.y) } else { (s.item.home.x, s.item.home.y) };
            homes.insert(s.label.clone(), Home { home, placed, monitor: if moved { monitor_key(&monitor) } else { key.into() } });
            if let (Some(grow), Some(f)) = (s.grow, fitted.get_mut(&s.label)) {
                f.granted = if (rect.height - grow.wanted).abs() < 0.5 { f.wanted.max(rect.height / scale) } else { rect.height / scale };
            }
            let inside = s.item.fixed.then(|| s.item.home).filter(|r| (r.x, r.y) != s.saved);
            spots.push(Spot { index: s.index, rect: *rect, monitor: monitor_key(&monitor), moved, inside, down: rect.y > s.saved.1 });
        }
    }
    // The ones that go down make room first, from the bottom up.
    spots.sort_by(|a, b| b.down.cmp(&a.down).then(b.rect.y.total_cmp(&a.rect.y)));
    Ok(spots)
}
fn monitor_key(m: &tauri::window::Monitor) -> String {
    m.name().cloned().unwrap_or_else(|| "primary".into())
}
async fn place_for_layout(window: &WebviewWindow, rect: Rect, saved_monitor: &str,
                          change: Option<&DisplayChange<'_>>) -> Result<(), String> {
    if let Some(change) = change {
        let hwnd = window.hwnd().map_err(err)?.0 as usize;
        // A dock the user hid with Alt+F4 stays hidden.
        if change.should_reveal(window.label(), hwnd, saved_monitor)
            && (window.label() != "dock" || window.is_visible().map_err(err)?)
        {
            return placement::reveal_displaced(window, rect).await;
        }
    }
    place(window, rect)
}
fn authorized(label: &str, owner: Option<(String, String, String)>, r: &Action) -> bool {
    // widgets-v2 · the desktop widgets read the settings; Accesos also reads and opens the references it shows.
    if crate::desk::kind_of(label).is_some() {
        return crate::desk::may_ask(label, &r.op, r.category);
    }
    // ADR-032 · the organize mode reads the library and saves the grid settings (in the appearance document).
    if label == ARRANGE_VIEW {
        return matches!(r.op.as_str(), "manifest" | "setUi");
    }
    // The player widget only reads the settings (its style and its waves).
    if label == PLAYER_VIEW {
        return r.op == "manifest";
    }
    // The taskbar panel (calendar, window list, search results) reads the library and opens what it finds.
    if label == "dockpanel" && (matches!(r.op.as_str(), "manifest" | "searchAll" | "open" | "setUi" | "findSystem" | "findIcons" | "openFound") || owner.is_none()) {
        return matches!(r.op.as_str(), "manifest" | "searchAll" | "open" | "setUi" | "findSystem" | "findIcons" | "openFound");
    }
    // Otherwise the dock popup shows a category (owner = that category) and follows the category rules below.
    if label == "dock" || label == "organize" {
        return matches!(r.op.as_str(), "manifest")
            || label == "dock" && r.op == "setUi"
            || label == "organize"
                && matches!(
                    r.op.as_str(),
                    "createGroup"
                        | "show"
                        | "createProfile"
                        | "renameProfile"
                        | "switchProfile"
                        | "createCategory"
                        | "editCategory"
                        | "deleteCategory"
                        | "moveCategory"
                        | "vertical"
                        | "searchAll"
                        | "open"
                        | "setUi"
                        | "dockSize"
                        | "dockSpacing"
                );
    }
    let Some((kind, p, id)) = owner else {
        return false;
    };
    let kind = kind.as_str();
    if r.profile.as_deref() != Some(p.as_str())
        || r.target.as_deref() != Some(id.as_str())
        || r.category != (kind == "category")
    {
        return false;
    }
    matches!(
        r.op.as_str(),
        "page"
            | "open"
            | "rename"
            | "remove"
            | "moveItem"
            | "search"
            | "organizePreview"
            | "organizeApply"
            | "organizeUndo"
            | "moveTo"
            | "removeItems"
            | "import"
            | "folderPlan"
            | "folderImport"
            | "folderJob"
            | "folderCancel"
    ) || kind == "group"
        && matches!(
            r.op.as_str(),
            "renameGroup" | "deleteGroup" | "collapse" | "lock" | "listView" | "rows" | "show" | "liveList" | "liveOpen" | "liveReveal" | "livePin"
        )
}
/// Applies or removes the native (DWM acrylic) material on the calling window and reports what DWM accepted.
/// Read-only detection decides; the system "Transparency effects" setting is never changed.
/// `NEXSPACE_FORCE_NATIVE_MATERIAL=1` is only for isolated pipeline tests: it ignores a disabled transparency
/// setting (DWM then paints its opaque fallback) and is never set by the product.
#[tauri::command]
fn material(window: WebviewWindow, native: bool) -> Result<Value, String> {
    let hwnd = window.hwnd().map_err(err)?.0 as *mut std::ffi::c_void;
    let force = std::env::var("NEXSPACE_FORCE_NATIVE_MATERIAL").as_deref() == Ok("1");
    // Windows with transparent room around their shape never get DWM acrylic, whatever the page asks.
    let native = native && crate::material::takes_native(window.label());
    Ok(crate::material::apply(hwnd, native, crate::material::support(), force))
}

#[tauri::command]
async fn library(window: WebviewWindow, request: Action) -> Result<Value, String> {
    if !authorized(window.label(), scope_of(window.app_handle(), window.label()), &request) {
        return Err("invalid-window".into());
    }
    let app = window.app_handle();
    let op = request.op.clone();
    let opened = (op == "open").then(|| request.item.clone()).flatten();
    let mut message = serde_json::to_value(request).map_err(err)?;
    if matches!(op.as_str(), "page" | "search" | "searchAll") {
        let scale = window.scale_factor().unwrap_or(1.0);
        message["iconPixels"] = json!(if scale > 1.5 {
            96
        } else if scale > 1.0 {
            64
        } else {
            48
        });
    }
    let mut result = ipc(app, message).await?;
    // ADR-034 · Accesos enseña primero lo último que se abrió.
    if let Some(item) = opened {
        crate::recent::note(app, &item);
    }
    if op == "page" && app.state::<Runtime>().crowded.lock().map_err(err)?.iter().any(|l| l == window.label()) {
        result["crowded"] = json!(true);
    }
    if op == "page" && window.label().starts_with("group_") {
        result["multipleDisplays"] = json!(app.available_monitors().is_ok_and(|m| m.len() > 1));
    }
    if op == "manifest" {
        let mut v = result;
        v["selected"] = json!(*app.state::<Runtime>().active.lock().map_err(err)?);
        v["hotkey"] = json!(*app.state::<Runtime>().hotkey.lock().map_err(err)?);
        return Ok(v);
    }
    if op == "vertical" {
        dismiss(app)?;
    }
    // Read-only operations must not refresh every window, or they would loop.
    // 0.3.0-beta.2 · folder import: planning, starting, polling and cancelling change nothing visible; only the
    // poll that applies a finished copy does (the reference then points at NexSpace's copy).
    let folder_read_only = matches!(op.as_str(), "folderPlan" | "folderImport" | "folderCancel")
        || op == "folderJob" && result["state"] != "done";
    if !folder_read_only && !matches!(
        op.as_str(),
        "open" | "page" | "search" | "searchAll" | "organizePreview" | "findSystem" | "findIcons" | "openFound" | "liveList" | "liveOpen" | "liveReveal"
    ) {
        sync(app, false).await?;
    }
    Ok(result)
}
async fn add_paths(
    app: &AppHandle,
    label: &str,
    paths: Vec<PathBuf>,
    source: &str,
    batch: Option<u64>,
) -> Result<(), String> {
    let (kind, p, id) = scope_of(app, label).ok_or("invalid-window")?;
    let mut failures = 0;
    let mut last = String::new();
    // 0.3.0-beta.2 · folders are added as links; the panel then offers NexSpace's own verified copy (with confirmation).
    let mut folders: Vec<Value> = Vec::new();
    for path in paths {
        let validated = path.is_absolute() && path.to_str().is_some();
        let result = if validated {
            ipc(
                app,
                json!({"op":"add","profile":p,"target":id,"category":kind=="category","path":path,"source":source}),
            )
            .await
        } else {
            Err("invalid-target".into())
        };
        let target = app
            .state::<Runtime>()
            .managed
            .is_some()
            .then(|| path.to_string_lossy());
        trace_drop(
            app,
            "nexcore",
            json!({"window":label,"source":source,"batch":batch,"target":target,
                "validated":validated,"ok":result.is_ok(),"error":result.as_ref().err()}),
        );
        match result {
            Ok(reply) if reply["folder"] == true => folders.push(reply),
            Ok(_) => {}
            Err(e) => {
                failures += 1;
                last = e;
            }
        }
    }
    refresh(app);
    if let (false, Some(view)) = (folders.is_empty(), app.get_webview_window(label)) {
        let _ = view.eval(format!(
            "window.dispatchEvent(new CustomEvent('folders-added',{{detail:{}}}))",
            Value::Array(folders)
        ));
    }
    if failures > 0 {
        Err(format!("{failures} · {last}"))
    } else {
        Ok(())
    }
}
fn trace_drop(app: &AppHandle, stage: &str, detail: Value) {
    if !beta::ENABLED && std::env::var_os("NEXSPACE_FLOATING_DROP_TRACE").is_some() {
        write_trace(app, "drop.jsonl", stage, detail);
    }
}

fn write_trace(app: &AppHandle, filename: &str, stage: &str, detail: Value) {
    use std::io::Write;
    let runtime = app.state::<Runtime>();
    let Ok(_lock) = runtime.trace_lock.lock() else {
        return;
    };
    let root = &runtime.root;
    if let Ok(mut log) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(root.join(filename))
    {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default();
        let _ = writeln!(
            log,
            "{}",
            json!({"ms":stamp.as_millis(),"stage":stage,"detail":detail,
                "session":runtime.managed.as_ref().map(|s| &s.id),"hostPid":std::process::id(),
                "build":option_env!("NEXSPACE_BUILD_ID").unwrap_or("unversioned")})
        );
    }
}

fn trace_displays(app: &AppHandle, stage: &str, detail: Value) {
    if app.state::<Runtime>().managed.is_some() {
        write_trace(app, "monitors.jsonl", stage, detail);
    }
}

fn native_drop(win: &tauri::Window, event: &DragDropEvent) {
    // mockups-estilos-logo · a picture dropped on NexDock goes to the logo (the page decides whether it fell on it).
    if win.label() == "dock" {
        return crate::logo::drag(win, event);
    }
    let app = win.app_handle();
    let label = win.label();
    let accepted = scope_of(app, label).is_some_and(|(kind, _, _)| matches!(kind.as_str(), "group" | "category"));
    let scale = win.scale_factor().unwrap_or(1.0);
    let batch = matches!(event, DragDropEvent::Drop { .. }).then(|| {
        app.state::<Runtime>()
            .serial
            .fetch_add(1, Ordering::Relaxed)
            + 1
    });
    if let DragDropEvent::Enter { paths, position } | DragDropEvent::Drop { paths, position } =
        event
    {
        trace_drop(
            app,
            if matches!(event, DragDropEvent::Enter { .. }) {
                "enter"
            } else {
                "drop"
            },
            json!({"window":label,"accepted":accepted,"batch":batch,"count":paths.len(),"physical":[position.x,position.y],
                "logical":[position.x/scale,position.y/scale],"scale":scale}),
        );
    }
    if !accepted {
        return;
    }
    let Some(view) = app.get_webview_window(label) else {
        return;
    };
    let active = match event {
        DragDropEvent::Enter { paths, .. } => !paths.is_empty(),
        DragDropEvent::Leave | DragDropEvent::Drop { .. } => false,
        _ => return,
    };
    let _ = view.eval(format!(
        "document.documentElement.classList.toggle('receiving-drop',{active})"
    ));
    if let DragDropEvent::Drop { paths, .. } = event {
        let app = app.clone();
        let label = label.to_owned();
        let paths = paths.clone();
        tauri::async_runtime::spawn(async move {
            let result = add_paths(&app, &label, paths, "ole-drop", batch).await;
            trace_drop(
                &app,
                "persisted",
                json!({"window":label,"batch":batch,"result":result}),
            );
            if let (Some(w), Err(e)) = (app.get_webview_window(&label), result) {
                let _ = w.eval(format!(
                    "window.dispatchEvent(new CustomEvent('drop-error',{{detail:{}}}))",
                    json!(e)
                ));
            }
        });
    }
}

/// 0.3.0-beta.2 · Windows «Open» dialog that returns the shortcuts the user chose, not their destinations
/// (`FOS_NODEREFERENCELINKS`): a «.lnk» added or located stays a shortcut, as with drag-and-drop. Local file-system
/// items only. `None` when cancelled. Runs on its own (blocking) thread with its own COM apartment.
fn pick_files(owner: isize, title: &str, multiple: bool) -> Result<Option<Vec<PathBuf>>, String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_ALLOWMULTISELECT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_NODEREFERENCELINKS, FOS_PATHMUSTEXIST, SIGDN_FILESYSPATH};
    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let result = (|| -> windows::core::Result<Option<Vec<PathBuf>>> {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            let mut options = dialog.GetOptions()? | FOS_NODEREFERENCELINKS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_FILEMUSTEXIST;
            if multiple {
                options |= FOS_ALLOWMULTISELECT;
            }
            dialog.SetOptions(options)?;
            dialog.SetTitle(&HSTRING::from(title))?;
            if let Err(e) = dialog.Show(Some(HWND(owner as *mut _))) {
                // HRESULT_FROM_WIN32(ERROR_CANCELLED): the user closed the dialog.
                return if e.code().0 as u32 == 0x8007_04C7 { Ok(None) } else { Err(e) };
            }
            let items = dialog.GetResults()?;
            let mut paths = Vec::new();
            for i in 0..items.GetCount()? {
                let name = items.GetItemAt(i)?.GetDisplayName(SIGDN_FILESYSPATH)?;
                let text = name.to_string();
                CoTaskMemFree(Some(name.0 as *const _));
                paths.push(PathBuf::from(text?));
            }
            Ok(Some(paths))
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        result.map_err(err)
    }
}

#[tauri::command]
async fn pick(window: WebviewWindow, folder: bool, item: Option<String>) -> Result<(), String> {
    let (kind, p, id) = scope_of(window.app_handle(), window.label()).ok_or("invalid-window")?;
    let owner = window.clone();
    // 0.3.0-beta.2 · «Localizar»: pick the new location of ONE broken reference; only its target changes.
    if let Some(item) = item {
        if item.len() != 36 {
            return Err("invalid-id".into());
        }
        let hwnd = window.hwnd().map_err(err)?.0 as isize;
        let picked = tauri::async_runtime::spawn_blocking(move || {
            if folder {
                Ok(rfd::FileDialog::new().set_parent(&owner).set_title("Localizar el nuevo destino").pick_folder())
            } else {
                pick_files(hwnd, "Localizar el nuevo destino", false).map(|p| p.and_then(|mut v| v.pop()))
            }
        })
        .await
        .map_err(err)??;
        if let Some(path) = picked.filter(|p| p.is_absolute()) {
            ipc(window.app_handle(), json!({"op":"relink","profile":p,"target":id,"category":kind=="category","item":item,"path":path})).await?;
            refresh(window.app_handle());
        }
        return Ok(());
    }
    let hwnd = window.hwnd().map_err(err)?.0 as isize;
    let paths = tauri::async_runtime::spawn_blocking(move || {
        if folder {
            Ok(rfd::FileDialog::new().set_parent(&owner).set_title("Añadir referencias").pick_folder().map(|p| vec![p]))
        } else {
            pick_files(hwnd, "Añadir referencias", true)
        }
    })
    .await
    .map_err(err)??;
    if let Some(paths) = paths {
        add_paths(window.app_handle(), window.label(), paths, "picker", None).await?;
    }
    Ok(())
}
/// reproductor-v4 · «Carpeta de letras» in the settings: only chooses a folder and returns its path. Nothing is read
/// here; NexCore later reads .lrc files from it (never writes, moves or copies anything).
#[tauri::command]
async fn lyrics_folder(window: WebviewWindow) -> Result<Option<String>, String> {
    if window.label() != "organize" {
        return Err("invalid-window".into());
    }
    let owner = window.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || rfd::FileDialog::new().set_parent(&owner).set_title("Carpeta con archivos de letra (.lrc)").pick_folder())
        .await
        .map_err(err)?;
    Ok(picked.filter(|p| p.is_absolute()).map(|p| p.to_string_lossy().into_owned()).filter(|p| p.len() < 400))
}
/// Drag of the Espacio de trabajo window: the point held in the header stays under the physical cursor (also when the
/// monitor's DPI changes) and the window stays inside the work area. Its position is not saved (it opens centred).
fn move_organizer(window: &WebviewWindow, phase: &str, resize: bool) -> Result<Value, String> {
    if resize || !matches!(phase, "begin" | "update" | "end") {
        return Err("unsupported-operation".into());
    }
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    let label = window.label().to_owned();
    if phase == "begin" {
        let start = placement::frame(window)?;
        let cursor = placement::cursor()?;
        let scale = window.scale_factor().map_err(err)?;
        state.gestures.lock().map_err(err)?.insert(label, Gesture { start, cursor, resize: false, scale });
        return Ok(Value::Null);
    }
    let gesture = {
        let mut gestures = state.gestures.lock().map_err(err)?;
        if phase == "end" { gestures.remove(&label) } else { gestures.get(&label).copied() }
    };
    let Some(gesture) = gesture else { return Ok(Value::Null) };
    let cursor = placement::cursor()?;
    let monitor = app.monitor_from_point(cursor.0, cursor.1).map_err(err)?.unwrap_or(placement::primary(app)?);
    let ratio = monitor.scale_factor() / gesture.scale;
    let mut rect = gesture.start;
    rect.x = cursor.0 - (gesture.cursor.0 - gesture.start.x) * ratio;
    rect.y = cursor.1 - (gesture.cursor.1 - gesture.start.y) * ratio;
    rect.width *= ratio;
    rect.height *= ratio;
    place(window, rect.fit(placement::area(&monitor))).map(|_| Value::Null)
}
#[tauri::command]
async fn frame(
    window: WebviewWindow,
    phase: String,
    resize: bool,
    dx: f64,
    dy: f64,
) -> Result<Value, String> {
    // Espacio de trabajo: moved by its header like a container (begin / update / end), never resized or saved.
    if window.label() == "organize" {
        return move_organizer(&window, &phase, resize);
    }
    let (kind, p, id) = scope(window.label()).ok_or("invalid-window")?;
    if kind != "group" {
        return Err("invalid-window".into());
    }
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    let label = window.label().to_owned();
    if phase == "fit" || phase == "fit-paged" {
        return fit(&window, id, dy, dx, resize, phase == "fit-paged").await;
    }
    if phase == "begin" {
        let start = placement::frame(&window)?;
        let cursor = placement::cursor()?;
        let scale = window.scale_factor().map_err(err)?;
        state.gestures.lock().map_err(err)?.insert(
            label,
            Gesture {
                start,
                cursor,
                resize,
                scale,
            },
        );
        return Ok(Value::Null);
    }

    let (desired, monitor) = if phase == "next-monitor" {
        let current = window
            .current_monitor()
            .map_err(err)?
            .unwrap_or(placement::primary(app)?);
        let monitors = app.available_monitors().map_err(err)?;
        let next = monitors
            .iter()
            .find(|m| m.name() != current.name())
            .cloned()
            .ok_or("second-monitor-unavailable")?;
        let rect = placement::frame(&window)?;
        let ratio = next.scale_factor() / current.scale_factor();
        (
            centered(
                placement::area(&next),
                rect.width * ratio,
                rect.height * ratio,
            ),
            next,
        )
    } else if phase == "key" {
        let scale = window.scale_factor().map_err(err)?;
        let mut rect = placement::frame(&window)?;
        rect.width += dx.clamp(-48., 48.) * scale;
        rect.height += dy.clamp(-48., 48.) * scale;
        let monitor = window
            .current_monitor()
            .map_err(err)?
            .unwrap_or(placement::primary(app)?);
        (rect, monitor)
    } else {
        let Some(gesture) = ({
            let mut gestures = state.gestures.lock().map_err(err)?;
            if phase == "end" {
                gestures.remove(&label)
            } else {
                gestures.get(&label).copied()
            }
        }) else {
            return Ok(Value::Null);
        };
        let cursor = placement::cursor()?;
        let mut rect = gesture.start;
        let (x, y) = (cursor.0 - gesture.cursor.0, cursor.1 - gesture.cursor.1);
        let monitor = if gesture.resize {
            rect.width += x;
            rect.height += y;
            window.current_monitor().map_err(err)?
        } else {
            rect.x += x;
            rect.y += y;
            app.monitor_from_point(cursor.0, cursor.1).map_err(err)?
        }
        .unwrap_or(placement::primary(app)?);
        if !gesture.resize {
            let ratio = monitor.scale_factor() / gesture.scale;
            // Keep the point held in the header under the physical cursor when DPI changes.
            rect.x = cursor.0 - (gesture.cursor.0 - gesture.start.x) * ratio;
            rect.y = cursor.1 - (gesture.cursor.1 - gesture.start.y) * ratio;
            rect.width *= ratio;
            rect.height *= ratio;
        }
        (rect, monitor)
    };
    let scale = monitor.scale_factor();
    let mut rect = desired;
    rect.width = rect.width.max(320. * scale);
    rect.height = if resize {
        rect.height.max(220. * scale)
    } else {
        rect.height
    };
    let rect = rect.fit(placement::area(&monitor));
    if phase == "update" {
        return place(&window, rect).map(|_| Value::Null);
    }

    let data = ipc(app, json!({"op":"manifest"})).await?;
    let g = data["groups"]
        .as_array()
        .and_then(|groups| groups.iter().find(|g| g["id"] == id))
        .ok_or("not-found")?;
    // A fitted (adaptive) container keeps its own saved height: the one on screen belongs to its content. Saving it
    // when the container was only moved made one row its maximum, so the next item opened a second page.
    let fitted = sizing(&data, g) == Sizing::Adaptive && g["isPositionLocked"] != true;
    // ADR-032 · dropped, resized or stepped with the keyboard, the container takes whole cells of its monitor's grid
    // (Alt held places it by hand, that once). A fitted or collapsed container keeps the height its content gives.
    let settings = crate::grid::settings(&data);
    let rect = if settings.snap && g["isPositionLocked"] != true && !crate::grid::alt_down() {
        let grid = crate::grid::of(app, &monitor, &settings);
        let size = if phase == "key" {
            let before = placement::frame(&window)?;
            let step = |d: f64, n: u32| if d > 0. { n + 1 } else if d < 0. { n.saturating_sub(1) } else { n };
            Some((step(dx, grid.spans_of(before.width)), step(dy, grid.spans_of(before.height))))
        } else {
            None
        };
        let (mut snapped, _) = grid.snap(rect, size, crate::grid::CONTAINER_MIN);
        if fitted || g["isCollapsed"] == true {
            snapped.height = rect.height;
        }
        place(&window, snapped)?;
        snapped
    } else {
        rect
    };
    // A click on the header is not a move.
    if !resize && (g["placement"]["x"] != json!(rect.position().x) || g["placement"]["y"] != json!(rect.position().y)) {
        *state.dropped.lock().map_err(err)? = Some(window.label().to_owned());
    }
    let expanded_height = if g["isCollapsed"] == true || fitted {
        g["placement"]["height"].clone()
    } else {
        json!(rect.size().height)
    };
    ipc(app,json!({"op":"placement","profile":p,"target":id,"placement":{
        "monitorKey":monitor.name().map(String::as_str).unwrap_or("primary"),
        "x":rect.position().x,"y":rect.position().y,"width":rect.size().width,"height":expanded_height
    }})).await?;
    sync(app, false).await?;
    Ok(Value::Null)
}

/// Adaptive height. `height` is the logical height that shows every item on one page (0: an empty container, the
/// saved frame) and `row` the height of one more row. The answer says what the screen gives: less than asked means
/// that there is no more room, and only then the panel uses pages. Adding an item, resizing the container, showing a
/// neighbour and changing the mode all end here. `search` asks only for room to read the results: it moves nobody.
async fn fit(window: &WebviewWindow, id: &str, height: f64, row: f64, search: bool, paged: bool) -> Result<Value, String> {
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    let _guard = state.transition.lock().await;
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    let g = groups.iter().find(|g| g["id"] == id).ok_or("not-found")?;
    let mode = sizing(&data, g);
    let cell = crate::grid::settings(&data).cell;
    let scale = window.scale_factor().map_err(err)?;
    let label = window.label().to_owned();
    if !height.is_finite() || !row.is_finite() || state.gestures.lock().map_err(err)?.contains_key(&label) {
        return Ok(Value::Null); // being dragged: the panel asks again when it is dropped
    }
    let frame = frame_height(g, mode, scale) / scale;
    if mode != Sizing::Adaptive || g["isPositionLocked"] == true {
        return Ok(Value::Null); // the next layout forgets the height; for a locked container it saves it first
    }
    if g["isCollapsed"] == true || g["shown"] != true {
        return Ok(Value::Null);
    }
    if search {
        let me = placement::frame(window)?;
        let monitor = window.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?);
        let work = placement::area(&monitor);
        let mut low = work.y + work.height;
        for (other, w) in app.webview_windows() {
            if other != label && other.starts_with("group_") && w.is_visible().unwrap_or(false) {
                let r = placement::frame(&w)?;
                if r.y >= me.y + me.height && r.x < me.x + me.width && me.x < r.x + r.width {
                    low = low.min(r.y - crate::spacing::GAP * scale);
                }
            }
        }
        let rect = Rect { height: (frame * scale).min(low - me.y).max(me.height), ..me };
        place(window, rect)?;
        return Ok(Value::Null);
    }
    // ADR-032 · a fitted container grows by whole rows of the grid.
    let wanted = crate::grid::whole_rows(if height > 0. { height.clamp(MIN_FIT_LOGICAL, 100_000.) } else { frame }, cell);
    let before = {
        let mut fitted = state.fitted.lock().map_err(err)?;
        let before = fitted.clone();
        fitted.insert(label.clone(), Fit { wanted, row: if height > 0. { row.clamp(0., 400.) } else { 0. }, granted: wanted, paged });
        before
    };
    let profile = ident(&data["profile"])?;
    for spot in separate(app, &data)? {
        let g = &groups[spot.index];
        spot.save(app, profile, g, false).await?;
        let other = group_label(profile, ident(&g["id"])?);
        if state.gestures.lock().map_err(err)?.contains_key(&other) {
            continue;
        }
        if let Some(w) = app.get_webview_window(&other) {
            place(&w, spot.rect)?;
        }
    }
    let now = state.fitted.lock().map_err(err)?.clone();
    for (other, f) in &now {
        // A neighbour whose height changed recalculates its pages.
        if *other != label && before.get(other).is_some_and(|b| (b.granted - f.granted).abs() > 0.5) {
            if let Some(w) = app.get_webview_window(other) {
                let _ = w.eval("window.dispatchEvent(new Event('library-changed'))");
            }
        }
    }
    Ok(json!({"wanted": height, "granted": now.get(&label).map_or(wanted, |f| f.granted)}))
}

/// Standard container size in logical pixels; each monitor scales it to physical pixels.
const STANDARD_LOGICAL: (f64, f64) = (400., 288.);
/// Smallest adaptive height (logical px); matches `MIN_FIT_HEIGHT` in engine/layout.ts.
const MIN_FIT_LOGICAL: f64 = 132.;
/// Height of the page indicator (logical px); matches `PAGER_HEIGHT` in engine/layout.ts.
const PAGER_LOGICAL: f64 = 38.;
const MINIMUM_LOGICAL: (f64, f64) = (320., 220.);

fn to_logical(width: f64, height: f64, scale: f64) -> (f64, f64) {
    let scale = if scale > 0. { scale } else { 1. };
    (width / scale, height / scale)
}
fn to_physical(logical: (f64, f64), scale: f64) -> (f64, f64) {
    let scale = if scale > 0. { scale } else { 1. };
    (
        logical.0.max(MINIMUM_LOGICAL.0) * scale,
        logical.1.max(MINIMUM_LOGICAL.1) * scale,
    )
}

/// Frame of one container after «Igualar tamaños» and the expanded height to save (physical px, whole pixels:
/// NexCore stores integers and rejects «288.0»). A collapsed container only changes its width on screen, but its
/// saved expanded height takes the new size. A position-locked container never moves: it shrinks to the space left
/// from its corner instead. Every other container is kept inside the work area as before.
fn equalized(current: Rect, size: (f64, f64), work: Rect, collapsed: bool, locked: bool) -> (Rect, i64) {
    let mut rect = current;
    rect.width = size.0;
    if !collapsed {
        rect.height = size.1;
    }
    let rect = if locked {
        let room = |start: f64, origin: f64, span: f64| (origin + span - start).max(1.0);
        Rect::new(
            rect.x.round(),
            rect.y.round(),
            rect.width.min(room(rect.x, work.x, work.width)).round(),
            rect.height.min(room(rect.y, work.y, work.height)).round(),
        )
    } else {
        let r = rect.fit(work);
        Rect::new(r.x.round(), r.y.round(), r.width.round(), r.height.round())
    };
    let expanded = if collapsed {
        let top = if locked { (work.y + work.height - rect.y).max(1.0) } else { work.height.max(1.0) };
        size.1.min(top).round()
    } else {
        rect.height
    };
    (rect, expanded as i64)
}

/// Resizes container windows to one common logical size. Positions and lock state are kept; the saved
/// expanded height changes even when a container is collapsed, so expanding it later honours the new size.
/// Returns how many containers were resized, so the interface never reports a change that did not happen.
async fn equalize(
    app: &AppHandle,
    ids: Option<&[String]>,
    reference: Option<&str>,
) -> Result<usize, String> {
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?.to_owned();
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    let logical = match reference {
        None => STANDARD_LOGICAL,
        Some(id) => {
            // Only a visible container can be the reference: the interface lists no other.
            let g = groups.iter().find(|g| g["id"] == id && g["shown"] == true).ok_or("not-found")?;
            let monitor = placement::named(app, g["placement"]["monitorKey"].as_str().unwrap_or_default())?;
            to_logical(
                g["placement"]["width"].as_f64().ok_or("invalid-library")?,
                g["placement"]["height"].as_f64().ok_or("invalid-library")?,
                monitor.scale_factor(),
            )
        }
    };
    let mut resized = 0;
    for g in groups.iter().filter(|g| g["shown"] == true) {
        let id = ident(&g["id"])?;
        if ids.is_some_and(|list| !list.iter().any(|x| x == id)) {
            continue;
        }
        let label = group_label(&profile, id);
        let Some(w) = app.get_webview_window(&label) else { continue };
        let monitor = w.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?);
        let size = to_physical(logical, monitor.scale_factor());
        let collapsed = g["isCollapsed"] == true;
        let locked = g["isPositionLocked"] == true;
        let (rect, expanded) = equalized(placement::frame(&w)?, size, placement::area(&monitor), collapsed, locked);
        // Saved first: if NexCore refuses it, the window is left as it was instead of showing an unsaved size.
        ipc(app,json!({"op":"placement","profile":profile,"target":id,"placement":{
            "monitorKey":monitor.name().map(String::as_str).unwrap_or("primary"),
            "x":rect.position().x,"y":rect.position().y,"width":rect.size().width,"height":expanded
        }})).await?;
        place(&w, rect)?;
        resized += 1;
    }
    sync(app, false).await?;
    Ok(resized)
}

/// Liquid Glass 3.2 · read-only geometry for the desktop arrangement preview: work areas, the dock frame and the
/// real frame of every visible container (fitted heights included). Physical pixels.
async fn geometry(app: &AppHandle) -> Result<Value, String> {
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?.to_owned();
    let monitors = app.available_monitors().map_err(err)?;
    let primary = placement::primary(app)?;
    let key = |m: &tauri::window::Monitor| m.name().cloned().unwrap_or_else(|| "primary".into());
    let screens: Vec<Value> = monitors.iter().map(|m| {
        let a = placement::area(m);
        json!({"key":key(m),"primary":m.name() == primary.name(),"work":[a.x,a.y,a.width,a.height],"scale":m.scale_factor()})
    }).collect();
    let dock = app.get_webview_window("dock").filter(|w| w.is_visible().unwrap_or(false))
        .and_then(|w| placement::frame(&w).ok()).map(|r| json!([r.x, r.y, r.width, r.height]));
    let mut groups = vec![];
    for g in data["groups"].as_array().ok_or("invalid-library")?.iter().filter(|g| g["shown"] == true) {
        let id = ident(&g["id"])?;
        let Some(w) = app.get_webview_window(&group_label(&profile, id)) else { continue };
        let r = placement::frame(&w)?;
        let monitor = w.current_monitor().map_err(err)?.unwrap_or(primary.clone());
        groups.push(json!({"id":id,"name":g["name"],"rect":[r.x,r.y,r.width,r.height],"monitor":key(&monitor),
            "locked":g["isPositionLocked"] == true}));
    }
    // ADR-032 · the player as a widget (its window, physical px) for the organize mode.
    let player = app.get_webview_window(PLAYER_VIEW).filter(|w| w.is_visible().unwrap_or(false))
        .and_then(|w| placement::frame(&w).ok()).map(|r| json!([r.x, r.y, r.width, r.height]));
    Ok(json!({"monitors":screens,"dock":dock,"groups":groups,"player":player}))
}

/// Moves containers to the given top-left corners (physical px). Sizes, locked containers and the items inside
/// each container are never changed; every position is kept inside the work area of its monitor.
async fn arrange(app: &AppHandle, moves: &[Value]) -> Result<Value, String> {
    if moves.len() > 200 {
        return Err("invalid-id".into());
    }
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?.to_owned();
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    let mut moved = 0;
    for m in moves {
        let id = ident(&m["id"])?;
        let (x, y) = (m["x"].as_f64().ok_or("invalid-placement")?, m["y"].as_f64().ok_or("invalid-placement")?);
        if !x.is_finite() || !y.is_finite() {
            return Err("invalid-placement".into());
        }
        let Some(g) = groups.iter().find(|g| g["id"] == id && g["shown"] == true) else { continue };
        if g["isPositionLocked"] == true {
            continue;
        }
        let Some(w) = app.get_webview_window(&group_label(&profile, id)) else { continue };
        let current = placement::frame(&w)?;
        let monitor = app.monitor_from_point(x + 1., y + 1.).map_err(err)?.unwrap_or(placement::primary(app)?);
        // ADR-032 · the organize mode may also give a new size (whole cells); a fitted or collapsed container keeps
        // the height its content or its header gives.
        let size = |v: &Value, now: f64| v.as_f64().filter(|n| n.is_finite() && *n >= 40. && *n <= 16384.).unwrap_or(now);
        let width = size(&m["width"], current.width);
        let height = size(&m["height"], current.height);
        let rect = Rect::new(x, y, width, if g["isCollapsed"] == true { current.height } else { height }).fit(placement::area(&monitor));
        place(&w, rect)?;
        let mut saved = g["placement"].clone();
        saved["x"] = json!(rect.position().x);
        saved["y"] = json!(rect.position().y);
        saved["width"] = json!(rect.size().width);
        if m["height"].is_number() && g["isCollapsed"] != true {
            saved["height"] = json!(rect.size().height);
        }
        saved["monitorKey"] = json!(monitor.name().map(String::as_str).unwrap_or("primary"));
        ipc(app, json!({"op":"placement","profile":profile,"target":id,"placement":saved})).await?;
        moved += 1;
    }
    sync(app, false).await?;
    Ok(json!({"moved": moved}))
}

/// ADR-032 · a container takes `cols` × `rows` cells of its monitor's grid, keeping its nearest place. A fitted or
/// collapsed container keeps the height its content or its header gives.
async fn cells(app: &AppHandle, window: &WebviewWindow, id: &str, cols: u32, rows: u32) -> Result<Value, String> {
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?.to_owned();
    let g = data["groups"].as_array().and_then(|a| a.iter().find(|g| g["id"] == id)).ok_or("not-found")?;
    if g["isPositionLocked"] == true {
        return Err("locked".into());
    }
    let settings = crate::grid::settings(&data);
    let monitor = window.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?);
    let grid = crate::grid::of(app, &monitor, &settings);
    let before = placement::frame(window)?;
    let (mut rect, _) = grid.snap(before, Some((cols, rows)), crate::grid::CONTAINER_MIN);
    let keep = sizing(&data, g) == Sizing::Adaptive || g["isCollapsed"] == true;
    if keep {
        rect.height = before.height;
    }
    place(window, rect)?;
    let mut saved = g["placement"].clone();
    saved["monitorKey"] = json!(monitor.name().map(String::as_str).unwrap_or("primary"));
    saved["x"] = json!(rect.position().x);
    saved["y"] = json!(rect.position().y);
    saved["width"] = json!(rect.size().width);
    if !keep {
        saved["height"] = json!(rect.size().height);
    }
    ipc(app, json!({"op":"placement","profile":profile,"target":id,"placement":saved})).await?;
    sync(app, false).await?;
    Ok(json!({ "cells": [cols, rows] }))
}

/// ADR-032 · «Ajustar al contenido» lives in the appearance document (`look.grid.fit`). The first time the grid is
/// written, the old global «Adaptativo» becomes the list of every container (and «Uniforme» goes away).
async fn set_fit(app: &AppHandle, id: &str, on: bool) -> Result<Value, String> {
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?.to_owned();
    let mut ui = data["ui"].clone();
    if !ui.is_object() {
        return Err("invalid-library".into());
    }
    let mut look = crate::grid::look(&data);
    if !look.is_object() {
        look = json!({});
    }
    if !look["grid"].is_object() {
        let all: Vec<Value> = if look["sizing"] == "adaptive" {
            data["groups"].as_array().into_iter().flatten().map(|g| g["id"].clone()).collect()
        } else {
            vec![]
        };
        look["grid"] = json!({"snap": true, "cell": "normal", "free": "auto", "freeCols": {}, "reserved": {}, "fit": all, "intro": "pending", "guide": false});
        look["sizing"] = json!("custom");
    }
    let mut fit: Vec<Value> = look["grid"]["fit"].as_array().cloned().unwrap_or_default();
    fit.retain(|x| x != id);
    if on {
        fit.push(json!(id));
    }
    look["grid"]["fit"] = Value::Array(fit);
    ui["look"] = json!(look.to_string());
    ipc(app, json!({"op":"setUi","profile":profile,"ui":ui})).await?;
    sync(app, false).await?;
    Ok(json!({ "fit": on }))
}

/// ADR-032 · the organize mode: one FLOATING window over the work area of one monitor (never HWND_BOTTOM, never
/// topmost). The windows of NexSpace stay where they are; the mode draws a card for each and moves nothing until
/// «Listo». `payload`: «intro» for the first-run card, «screen:<key>» to move to another monitor.
const ARRANGE_VIEW: &str = "arrange";
async fn open_arrange(app: &AppHandle, from: &WebviewWindow, payload: Option<&str>) -> Result<(), String> {
    let monitors = app.available_monitors().map_err(err)?;
    let wanted = payload.and_then(|p| p.strip_prefix("screen:"));
    let monitor = match wanted.and_then(|k| monitors.iter().find(|m| m.name().map(String::as_str) == Some(k))) {
        Some(m) => m.clone(),
        None => from.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?),
    };
    let work = placement::area(&monitor);
    let detail = json!({ "intro": payload == Some("intro"), "suggest": payload == Some("suggest"), "screen": monitor.name() });
    let view = match app.get_webview_window(ARRANGE_VIEW) {
        Some(view) => {
            place(&view, work)?;
            view.eval(format!("window.dispatchEvent(new CustomEvent('nx-arrange',{{detail:{detail}}}))")).map_err(err)?;
            view
        }
        None => {
            let view = create(app, ARRANGE_VIEW, "Organizar el escritorio", work).await?;
            // Read when the page starts; if it already started, the event tells it.
            view.eval(format!("window.__nxArrange={detail};window.dispatchEvent(new CustomEvent('nx-arrange',{{detail:{detail}}}))")).map_err(err)?;
            view
        }
    };
    view.set_focus().map_err(err)?;
    crate::logs::info("host", "arrange.open", "Modo organizar abierto", json!({ "intro": payload == Some("intro"), "screens": monitors.len() }));
    Ok(())
}

/// `targets` and `reference` are container ids, except for «fit», whose `reference` is the switch: "on" or "off".
fn layout_args(op: &str, targets: Option<&[String]>, reference: Option<&str>) -> Result<(), String> {
    let targets = targets.unwrap_or_default();
    if targets.len() > 200 {
        return Err("invalid-id".into());
    }
    for id in targets {
        ident(&json!(id))?;
    }
    match (op, reference) {
        ("fit", Some("on" | "off")) => Ok(()),
        ("fit", _) => Err("invalid-request".into()),
        (_, Some(id)) => ident(&json!(id)).map(|_| ()),
        (_, None) => Ok(()),
    }
}

#[tauri::command]
async fn layout(
    window: WebviewWindow,
    op: String,
    targets: Option<Vec<String>>,
    reference: Option<String>,
    moves: Option<Vec<Value>>,
) -> Result<Value, String> {
    let app = window.app_handle();
    layout_args(&op, targets.as_deref(), reference.as_deref())?;
    let done = |r: Result<usize, String>| r.map(|n| json!({ "resized": n }));
    match (op.as_str(), scope(window.label())) {
        // A container restores its own default size.
        ("reset", Some(("group", _, id))) => done(equalize(app, Some(&[id.to_owned()]), None).await),
        // A container shares its size with every other visible container.
        ("match-this", Some(("group", _, id))) => done(equalize(app, None, Some(id)).await),
        // ADR-032 · «Tamaño en la cuadrícula»: columns × rows of its monitor's grid (moves carries [{cols, rows}]).
        ("cells", Some(("group", _, id))) => {
            let m = moves.as_deref().and_then(|m| m.first()).ok_or("invalid-request")?;
            let cols = m["cols"].as_u64().filter(|n| (1..=24).contains(n)).ok_or("invalid-request")? as u32;
            let rows = m["rows"].as_u64().filter(|n| (1..=16).contains(n)).ok_or("invalid-request")? as u32;
            cells(app, &window, id, cols, rows).await
        }
        // ADR-032 · «Ajustar al contenido» of this container (reference: "on" or "off").
        ("fit", Some(("group", _, id))) => set_fit(app, id, reference.as_deref() == Some("on")).await,
        // ADR-032 · the organize mode reads where everything is and applies «Listo».
        _ if window.label() == ARRANGE_VIEW => match op.as_str() {
            "geometry" => geometry(app).await,
            "arrange" => arrange(app, moves.as_deref().unwrap_or_default()).await,
            _ => Err("unsupported-operation".into()),
        },
        _ if window.label() == "organize" => match op.as_str() {
            "standard" => done(equalize(app, targets.as_deref(), None).await),
            "match" => done(equalize(app, targets.as_deref(), Some(reference.as_deref().ok_or("invalid-id")?)).await),
            "geometry" => geometry(app).await,
            "arrange" => arrange(app, moves.as_deref().unwrap_or_default()).await,
            _ => Err("unsupported-operation".into()),
        },
        _ => Err("invalid-window".into()),
    }
}

#[tauri::command]
async fn surface(
    window: WebviewWindow,
    op: String,
    profile: Option<String>,
    category: Option<String>,
    anchor: Option<f64>,
    payload: Option<String>,
) -> Result<(), String> {
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    match op.as_str() {
        // The dock and any container may bring up the manager (a container opens its own appearance there).
        "organize" if matches!(window.label(), "dock" | "dockpanel") || matches!(scope(window.label()), Some(("group", _, _))) => {
            if let Some(w) = app.get_webview_window("organize") {
                w.set_focus().map_err(err)?;
            } else {
                let monitor = window
                    .current_monitor()
                    .map_err(err)?
                    .unwrap_or(placement::primary(app)?);
                let scale = monitor.scale_factor();
                create(
                    app,
                    "organize",
                    "Organizar NexSpace",
                    // Wide enough for Appearance (sections + live preview); `centered` keeps it inside the work area.
                    centered(placement::area(&monitor), 720. * scale, 600. * scale),
                )
                .await?;
            }
        }
        "category" if window.label() == "dock" => {
            let _guard = state.transition.lock().await;
            let data = ipc(app, json!({"op":"manifest"})).await?;
            let p = ident(&data["profile"])?;
            if profile.as_deref() != Some(p) {
                return Err("stale-profile".into());
            }
            let id = category.ok_or("missing-category")?;
            let cat = data["categories"]
                .as_array()
                .and_then(|a| a.iter().find(|c| c["id"] == id))
                .ok_or("not-found")?;
            let selected = state.active.lock().map_err(err)?.as_deref() == Some(&id);
            dismiss(app)?;
            if !selected {
                let pos = window.inner_position().map_err(err)?;
                let monitor = window
                    .current_monitor()
                    .map_err(err)?
                    .unwrap_or(placement::primary(app)?);
                let scale = monitor.scale_factor();
                let a = anchor.unwrap_or(36.);
                let (x, y) = if data["vertical"] == true {
                    (
                        f64::from(pos.x) + 74. * scale,
                        f64::from(pos.y) + (a - 135.) * scale,
                    )
                } else {
                    (
                        f64::from(pos.x) + (a - 128.) * scale,
                        f64::from(pos.y) - 276. * scale,
                    )
                };
                let r = Rect::new(x, y, 256. * scale, 272. * scale).fit(placement::area(&monitor));
                // 0.3.0-beta.2 (L2): one reused window for every category. It is placed and told which category to
                // draw while hidden; it becomes visible when the page reports the content drawn («reveal»).
                hide_panel(app); // a Companion panel (calendar…) on screen gives way to the category
                *state.panel_kind.lock().map_err(err)? = None;
                let view = match app.get_webview_window(CATEGORY_VIEW) {
                    Some(v) => v,
                    None => create_hidden(app, CATEGORY_VIEW, "Categoría", r).await?,
                };
                place(&view, r)?;
                memory_target(&view, false);
                let _ = view.set_title(cat["name"].as_str().unwrap_or("Categoría"));
                let serial = state.serial.fetch_add(1, Ordering::Relaxed) + 1;
                *state.category_view.lock().map_err(err)? = Some((p.to_owned(), id.clone(), serial));
                *state.active.lock().map_err(err)? = Some(id.clone());
                let hook = json!({"profile": p, "id": id, "serial": serial});
                view.eval(format!("window.__nxCategory && window.__nxCategory({hook})")).map_err(err)?;
                // Safety net: a page that never reports (still loading, script error) is shown anyway.
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(1500)).await;
                    let _ = reveal_category(&handle, serial);
                });
            }
            refresh(app);
        }
        // The category page drew the category it was asked for: show it now.
        "reveal" if window.label() == CATEGORY_VIEW => {
            let serial = payload.as_deref().and_then(|v| v.parse::<u64>().ok()).ok_or("invalid-request")?;
            reveal_category(app, serial)?;
        }
        // The category page asks which category to draw (first load of a window created on demand).
        "categoryScope" if window.label() == CATEGORY_VIEW => {
            if let Some((p, id, serial)) = state.category_view.lock().map_err(err)?.clone() {
                let hook = json!({"profile": p, "id": id, "serial": serial});
                window.eval(format!("window.__nxCategory && window.__nxCategory({hook})")).map_err(err)?;
            }
        }
        "dismiss"
            if window.label().starts_with("category_")
                || window.label() == CATEGORY_VIEW && state.category_view.lock().map_err(err)?.is_some() =>
        {
            let category = scope_of(app, window.label()).map(|(_, _, id)| id);
            dismiss(app)?;
            refresh(app);
            if let (Some(dock), Some(id)) = (app.get_webview_window("dock"), category) {
                let _ = dock.set_focus();
                let selector = format!("[data-category='{id}']");
                let _ = dock.eval(format!(
                    "document.querySelector({})?.focus()",
                    json!(selector)
                ));
            }
        }
        // NexDock Taskbar: one shared panel above (or beside) the bar for the calendar, the windows of an app,
        // search results and context menus. The kind travels in `category`; the panel reads its payload from
        // shared storage. Opening the same kind again closes it.
        "dockpanel" if window.label() == "dock" => {
            let kind = category.as_deref().unwrap_or_default();
            let (w, h) = match kind {
                "calendar" => (320., 372.),
                "windows" => (340., 300.),
                "search" => (460., 460.),
                "menu" => (280., 260.),
                // mockups-estilos-logo · the logo's menu: picture, animation, framing, move, size, remove.
                "logo" => (300., 720.),
                "start" => (300., 260.),
                "system" => (320., 424.),
                _ => return Err("unsupported-operation".into()),
            };
            // 0.3.0-beta.2: the panel is created once (hidden, see `warm_panel`) and reused: opening it only moves,
            // fills and shows an existing WebView instead of building a new one (≈ 0.8 s per open before).
            let payload = panel_payload(kind, payload.as_deref())?;
            let pos = window.outer_position().map_err(err)?;
            let size = window.outer_size().map_err(err)?;
            let monitor = window.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?);
            let scale = monitor.scale_factor();
            let work = placement::area(&monitor);
            let (pw, ph) = (w * scale, h * scale);
            let a = anchor.unwrap_or(0.) * scale;
            let vertical = size.height > size.width;
            let r = if vertical {
                Rect::new(f64::from(pos.x) + f64::from(size.width) + 4. * scale, f64::from(pos.y) + a - ph / 2., pw, ph)
            } else if f64::from(pos.y) < work.y + work.height / 2. {
                Rect::new(f64::from(pos.x) + a - pw / 2., f64::from(pos.y) + f64::from(size.height) + 4. * scale, pw, ph)
            } else {
                Rect::new(f64::from(pos.x) + a - pw / 2., f64::from(pos.y) - ph - 4. * scale, pw, ph)
            };
            // Clicking the button of the panel that just closed (light dismiss on that same click) closes it.
            if let Ok(mut last) = state.panel_closed.lock() {
                if let Some((k, at)) = last.take() {
                    if k == kind && at.elapsed() < Duration::from_millis(350) {
                        return Ok(());
                    }
                }
            }
            // The popup may be showing a category: that category closes (only one popup at a time).
            let showing_category = state.category_view.lock().map_err(err)?.is_some();
            if showing_category {
                dismiss(app)?;
                refresh(app);
            }
            let panel = match app.get_webview_window("dockpanel") {
                Some(p) => p,
                None => create_hidden(app, "dockpanel", "NexDock", r.fit(work)).await?,
            };
            place(&panel, r.fit(work))?;
            let _ = panel.set_title("NexDock");
            memory_target(&panel, false);
            *state.panel_kind.lock().map_err(err)? = Some(kind.to_owned());
            // The page renders the new content (its `__nxPanel` hook) before the window becomes visible.
            panel.eval(format!("window.__nxPanel ? window.__nxPanel({payload}) : (localStorage.setItem('nx-dockpanel', JSON.stringify({payload})), location.reload())")).map_err(err)?;
            reveal(&panel)?;
            panel.set_focus().map_err(err)?;
        }
        "dismiss" if window.label() == "dockpanel" => hide_panel(app),
        "dismiss" if window.label() == "organize" || window.label() == ARRANGE_VIEW => window.destroy().map_err(err)?,
        // ADR-032 · el modo organizar (o, con payload «intro», la tarjeta de la primera vez) sobre una pantalla.
        "arrange" if matches!(window.label(), "dock" | "dockpanel" | "organize" | PLAYER_VIEW | ARRANGE_VIEW)
            || crate::desk::kind_of(window.label()).is_some()
            || matches!(scope(window.label()), Some(("group", _, _))) =>
        {
            open_arrange(app, &window, payload.as_deref()).await?
        }
        "focus" if window.label() == "organize" => {
            let label = group_label(
                profile.as_deref().ok_or("invalid-id")?,
                category.as_deref().ok_or("invalid-id")?,
            );
            let (_, p, id) = scope(&label).ok_or("invalid-id")?;
            if p.len() != 36 || id.len() != 36 {
                return Err("invalid-id".into());
            }
            let target = app.get_webview_window(&label).ok_or("not-found")?;
            let _ = target.unminimize();
            reveal(&target)?;
            target.set_focus().map_err(err)?;
        }
        "recover" => {
            sync(app, true).await?;
        }
        "quit" if window.label() == "organize" || window.label() == "dock" => app.exit(0),
        "ready" if !std::env::args().any(|arg| arg.starts_with("--floating-cycles=")) => (),
        "ready" => {
            let n = state.serial.fetch_add(1, Ordering::Relaxed);
            std::fs::write(
                state.root.join(format!("{}.ready", window.label())),
                n.to_string(),
            )
            .map_err(err)?;
        }
        _ => return Err("unsupported-operation".into()),
    }
    Ok(())
}
fn dock_visibility(app: &AppHandle) -> Option<bool> {
    app.get_webview_window("dock")?.is_visible().ok()
}

// Always surface the dock first, including when the IPC child is unavailable.
fn recover(app: &AppHandle, tray_attempt: Option<u64>) {
    let mut show_succeeded = false;
    if let Some(w) = app.get_webview_window("dock") {
        if let Ok(monitor) = placement::primary(app) {
            let work = placement::area(&monitor);
            let scale = monitor.scale_factor();
            if !w.is_visible().unwrap_or(false) || w.current_monitor().ok().flatten().is_none() {
                let _ = place(
                    &w,
                    Rect::new(
                        work.x + work.width / 2. - 160. * scale,
                        work.y + work.height - 87. * scale,
                        320. * scale,
                        70. * scale,
                    )
                    .fit(work),
                );
            }
        }
        let _ = w.unminimize();
        show_succeeded = reveal(&w).is_ok();
        let _ = w.set_focus();
    }
    if let Some(attempt) = tray_attempt {
        write_trace(app, "tray.jsonl", "tray-recovered", json!({
            "attempt": attempt, "showSucceeded": show_succeeded, "dockIsVisible": dock_visibility(app)
        }));
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if sync(&app, true).await.is_err() {
            // Reading the manifest again is safe after the old pipe has been discarded.
            let _ = sync(&app, true).await;
        }
    });
}
async fn watch_displays(app: AppHandle) {
    let mut previous: Option<(MonitorLayout, HashMap<String, SurfaceState>)> = None;
    loop {
        if app
            .state::<Runtime>()
            .managed
            .as_ref()
            .is_some_and(PilotSession::stop_requested)
            || app.try_state::<BetaPaths>().is_some_and(|paths| paths.stop_requested())
        {
            app.exit(0);
            return;
        }
        if let Ok(monitors) = app.available_monitors() {
            let mut layout: Vec<_> = monitors
                .iter()
                .map(|monitor| {
                    (
                        monitor.name().cloned(),
                        placement::area(monitor),
                        monitor.scale_factor(),
                    )
                })
                .collect();
            layout.sort_by(|left, right| left.0.cmp(&right.0));
            if !layout.is_empty() {
                if previous.is_none() {
                    trace_displays(&app, "display-baseline", json!({
                        "current":monitor_layout(&layout),"windows":surface_states(&app)
                    }));
                }
                if let Some((last, surfaces)) = previous.as_ref().filter(|(last, _)| last != &layout) {
                    let change = DisplayChange { previous: last, current: &layout, surfaces };
                    trace_displays(&app, "display-changed", json!({
                        "previous":monitor_layout(last),"current":monitor_layout(&layout),
                        "previousWindows":surfaces,"windows":surface_states(&app),
                        "foregroundHwnd":placement::foreground_handle()
                    }));
                    let _ = dismiss(&app);
                    let result = reconcile(&app, false, Some(&change)).await;
                    trace_displays(&app, "display-reconciled", json!({
                        "error":result.as_ref().err(),"current":monitor_layout(&layout),
                        "windows":surface_states(&app),"foregroundHwnd":placement::foreground_handle()
                    }));
                    if result.is_err() {
                        // A transient manifest or placement error must not consume the change.
                        tokio::time::sleep(Duration::from_secs(1)).await;
                        continue;
                    }
                }
                previous = Some((layout, surface_states(&app)));
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

pub fn run() {
    crate::autostart::settle();
    let builder = tauri::Builder::default();
    // The updater exists only in the installable beta (its configuration lives in tauri.beta.conf.json).
    let builder = if beta::ENABLED { builder.plugin(tauri_plugin_updater::Builder::new().build()) } else { builder };
    builder
        .manage(updater::Updates::default())
        .invoke_handler(tauri::generate_handler![library, pick, frame, surface, menu, layout, material, player_widget, lyrics_folder, taskbar::taskbar, updater::updates, crate::logs::log, crate::logs::logs_read, crate::logs::logs_verbose, crate::logs::logs_folder, crate::report::report_preview, crate::report::report_create, crate::report::report_reveal, crate::logo::logo_take, crate::logo::logo_pick, crate::logo::logo_read, crate::logo::logo_clear, crate::logo::logo_move, crate::wallpaper::wallpaper_sample, crate::wallpaper::wallpaper_pick_image, crate::desk::desk_widget, crate::organizer::organizer, crate::autostart::autostart])
        .on_window_event(|win, event| {
            if matches!(event, WindowEvent::Destroyed) {
                if let Ok(mut work) = win.state::<Runtime>().gestures.lock() {
                    work.remove(win.label());
                }
            }
            match event {
                // The owner of the menu is gone.
                WindowEvent::Destroyed => {
                    let app = win.app_handle();
                    if app.state::<Runtime>().menu.lock().is_ok_and(|m| m.as_ref().is_some_and(|m| m.owner == win.label())) {
                        close_menu(app, false);
                    }
                }
                // The menu closes when it loses the keyboard, or when another NexSpace window gets it.
                WindowEvent::Focused(on) if *on != (win.label() == MENU_VIEW) => {
                    let app = win.app_handle().clone();
                    let up = |app: &AppHandle| {
                        app.state::<Runtime>().menu.lock().ok().and_then(|m| m.as_ref().and_then(|m| m.shown.map(|at| (m.serial, at))))
                    };
                    if let Some((serial, at)) = up(&app).filter(|(_, at)| !*on || at.elapsed() > Duration::from_millis(250)) {
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(Duration::from_millis(120)).await;
                            let focused = app.get_webview_window(MENU_VIEW).is_some_and(|v| v.is_focused().unwrap_or(false));
                            if !focused && up(&app) == Some((serial, at)) {
                                close_menu(&app, true);
                            }
                        });
                    }
                }
                _ => (),
            }
            if let WindowEvent::DragDrop(drop) = event {
                native_drop(win, drop);
            }
            // The taskbar panel is light-dismiss: it closes when it loses the focus (unless it got it back).
            if matches!(event, WindowEvent::Focused(false)) && win.label() == "dockpanel" {
                let app = win.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(150)).await;
                    // A category in the popup is not light-dismiss (as before); only the Companion panels are.
                    let category = app.state::<Runtime>().category_view.lock().map(|v| v.is_some()).unwrap_or(false);
                    if let Some(panel) = app.get_webview_window("dockpanel").filter(|_| !category) {
                        if !panel.is_focused().unwrap_or(false) && panel.is_visible().unwrap_or(false) {
                            hide_panel(&app);
                        }
                    }
                });
            }
            if matches!(event, WindowEvent::Focused(false))
                && (win.label() == CATEGORY_VIEW || matches!(scope(win.label()), Some(("group" | "category", _, _))))
            {
                if let Some(view) = win.app_handle().get_webview_window(win.label()) {
                    let _ = view.eval("window.dispatchEvent(new Event('panel-focus-lost'))");
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let label = win.label().to_owned();
                if label == MENU_VIEW {
                    api.prevent_close();
                    close_menu(win.app_handle(), true);
                } else if let Some(kind) = crate::desk::kind_of(&label) {
                    // widgets-v2 · Alt+F4 on a desktop widget takes it off the desktop (its own data stays).
                    api.prevent_close();
                    let _ = crate::desk::disable(win.app_handle(), kind);
                } else if label == PLAYER_VIEW {
                    // Closing the widget (Alt+F4) puts the player back in the bar.
                    api.prevent_close();
                    hide_player(win.app_handle());
                    tell_dock(win.app_handle(), json!({"t": "player-dock"}));
                } else if label == "dock" {
                    api.prevent_close();
                    let tracing = PilotSession::tray_tracing();
                    let was_visible = tracing.then(|| win.is_visible().ok()).flatten();
                    let hidden = win.hide();
                    if tracing {
                        write_trace(win.app_handle(), "tray.jsonl", "dock-hidden", json!({
                            "dockWasVisible": was_visible, "hideSucceeded": hidden.is_ok(),
                            "dockIsVisible": win.is_visible().ok()
                        }));
                    }
                } else if label == CATEGORY_VIEW {
                    api.prevent_close();
                    let a = win.app_handle().clone();
                    let _ = dismiss(&a);
                    hide_panel(&a);
                    refresh(&a);
                } else if let Some((kind, profile, id)) = scope(&label) {
                    api.prevent_close();
                    let a = win.app_handle().clone();
                    if kind == "category" {
                        let _ = dismiss(&a);
                        refresh(&a);
                    } else {
                        let request =
                            json!({"op":"show","profile":profile,"target":id,"flag":false});
                        tauri::async_runtime::spawn(async move {
                            if ipc(&a, request).await.is_ok() {
                                let _ = sync(&a, false).await;
                            }
                        });
                    }
                }
            }
        })
        .setup(|app| {
            use global_hotkey::{
                hotkey::{Code, HotKey, Modifiers},
                GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState,
            };
            use tauri::{
                menu::{Menu, MenuItem},
                tray::TrayIconBuilder,
            };
            // mockups-gif-adaptativo · hears Windows' «the wallpaper changed»; reads nothing until a window asks.
            crate::wallpaper::watch(app.handle().clone());
            let beta_data = if beta::ENABLED {
                let Some(paths) = BetaPaths::open(app.handle())? else {
                    app.handle().exit(0);
                    return Ok(());
                };
                let data = paths.data.clone();
                app.manage(paths);
                Some(data)
            } else {
                None
            };
            app.manage(Core::floating(beta_data.clone(), app.package_info().version.to_string()));
            updater::start(app.handle());
            app.manage(taskbar::Taskbar::default());
            let managed = if beta::ENABLED { None } else { PilotSession::open()? };
            let root = if let Some(data) = &beta_data {
                data.join("logs")
            } else if let Some(session) = &managed {
                session.evidence.clone()
            } else {
                std::env::temp_dir().join(format!(
                "NexSpace-Floating-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)?
                    .as_nanos()
                ))
            };
            std::fs::create_dir_all(&root)?;
            // Registro común (plan R1): beta → data/logs; piloto → evidence; otro → la carpeta temporal de la ejecución.
            crate::logs::open(&root);
            crate::logo::open(&root);
            crate::desk::open(&root);
            crate::recent::open(&root);
            crate::organizer::open(&root);
            crate::autostart::open(&root);
            crate::desk::restore(app.handle());
            let webview_args = crate::webview_process::from_env();
            crate::logs::info("host", "host.start", "NexSpace arrancó", json!({
                "version": app.package_info().version.to_string(),
                "build": option_env!("NEXSPACE_BUILD_ID").unwrap_or("unversioned"),
                "mode": if beta_data.is_some() { "beta" } else if managed.is_some() { "pilot" } else { "lab" },
                "webviewProcess": crate::webview_process::mode(&webview_args)
            }));
            let diagnostic = std::env::args().any(|a| {
                a.starts_with("--floating-cycles=")
                    || matches!(a.as_str(), "--verify-floating-ipc" | "--floating-lifecycle")
            });
            let webview_data = if let Some(data) = &beta_data {
                data.join("webview")
            } else if diagnostic || managed.is_some() {
                root.join("webview")
            } else {
                std::env::current_exe()?
                    .parent()
                    .ok_or("missing-app-directory")?
                    .join("pilot-data/webview")
            };
            app.manage(Runtime {
                webview_data,
                webview_args,
                root,
                managed,
                ..Default::default()
            });
            taskbar::recover_practice(app.handle());
            const TRAY_RESTORE: &str = "nexspace-tray-restore";
            const TRAY_QUIT: &str = "nexspace-tray-quit";
            let restore =
                MenuItem::with_id(app, TRAY_RESTORE, "Recuperar ventanas", true, None::<&str>)?;
            let quit = MenuItem::with_id(
                app,
                TRAY_QUIT,
                if beta::ENABLED { "Cerrar NexSpace" } else { "Cerrar NexSpace experimental" },
                true,
                None::<&str>,
            )?;
            let menu = Menu::with_items(app, &[&restore, &quit])?;
            let tooltip = if beta::ENABLED { "NexSpace" } else if PilotSession::tray_tracing() || std::env::var_os("NEXSPACE_FLOATING_DROP_TRACE").is_some() {
                "NexSpace · ensayo de aceptación"
            } else {
                "NexSpace experimental"
            };
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip(tooltip);
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone())
            }
            tray.on_menu_event(|a, e| {
                if e.id().as_ref() == TRAY_RESTORE {
                    let attempt = PilotSession::tray_tracing().then(|| {
                        let attempt = a.state::<Runtime>().serial.fetch_add(1, Ordering::Relaxed) + 1;
                        write_trace(a, "tray.jsonl", "tray-recover", json!({
                            "attempt": attempt, "dockWasVisible": dock_visibility(a)
                        }));
                        attempt
                    });
                    recover(a, attempt)
                } else if e.id().as_ref() == TRAY_QUIT {
                    if PilotSession::tray_tracing() {
                        write_trace(a, "tray.jsonl", "tray-quit", json!({}));
                    } else {
                        trace_drop(a, "tray-quit", json!({}));
                    }
                    a.exit(0)
                }
            })
            .build(app)?;
            let hot = HotKey::new(
                Some(Modifiers::CONTROL | Modifiers::SHIFT | Modifiers::ALT),
                Code::Home,
            );
            if let Ok(m) = GlobalHotKeyManager::new() {
                if m.register(hot).is_ok() {
                    let a = app.handle().clone();
                    GlobalHotKeyEvent::set_event_handler(Some(move |e: GlobalHotKeyEvent| {
                        if e.id == hot.id() && e.state == HotKeyState::Pressed {
                            recover(&a, None)
                        }
                    }));
                    HOTKEY.with(|slot| *slot.borrow_mut() = Some(m));
                    *app.state::<Runtime>().hotkey.lock().unwrap() = true;
                }
            }
            let monitor = placement::primary(app.handle())?;
            let work = placement::area(&monitor);
            let scale = monitor.scale_factor();
            if let Some(count) = std::env::args()
                .find_map(|s| {
                    s.strip_prefix("--floating-cycles=")
                        .and_then(|v| v.parse::<u32>().ok())
                })
                .filter(|n| !beta::ENABLED && matches!(n, 100 | 300))
            {
                window(
                    app.handle(),
                    "organize",
                    "NexSpace · ensayo",
                    centered(work, 450. * scale, 420. * scale),
                )?;
                let a = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let result = cycles(&a, count).await;
                    let _ = std::fs::write(
                        a.state::<Runtime>().root.join("cycles.result"),
                        format!("{:?}", result),
                    );
                    a.exit(if result.is_ok() { 0 } else { 1 });
                });
                return Ok(());
            }
            window(
                app.handle(),
                "dock",
                "NexDock",
                Rect::new(
                    work.x + work.width / 2. - 160. * scale,
                    work.y + work.height - 87. * scale,
                    320. * scale,
                    70. * scale,
                )
                .fit(work),
            )?;
            if PilotSession::tray_tracing() {
                write_trace(app.handle(), "tray.jsonl", "tray-ready",
                            json!({"dockIsVisible": dock_visibility(app.handle())}));
            }
            let a = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if !beta::ENABLED && std::env::args().any(|s| s == "--verify-floating-ipc") {
                    let result = a.state::<Core>().verify_disconnect().await;
                    let _ = std::fs::write(
                        a.state::<Runtime>().root.join("ipc.result"),
                        format!("{result:?}"),
                    );
                    a.exit(if result.is_ok() { 0 } else { 1 });
                    return;
                }
                let started = async {
                    start_core(&a).await?;
                    let manifest = sync(&a, false).await?;
                    if let Some(paths) = a.try_state::<BetaPaths>().filter(|paths| paths.smoke) {
                        let core = ipc(&a, json!({"op":"diagnostics"})).await?;
                        paths.report(&json!({
                            "hostPid":std::process::id(),"corePid":core["corePid"],"database":core["database"],
                            "build":option_env!("NEXSPACE_BUILD_ID"),"profile":manifest["profile"],
                            "windows":a.webview_windows().into_iter()
                                .filter_map(|(name, window)| window.is_visible().ok().filter(|visible| *visible).map(|_| name))
                                .collect::<Vec<_>>(),
                            "groups":manifest["groups"]
                        })).map_err(err)?;
                    }
                    Ok::<_, String>(manifest)
                }.await;
                if let Err(error) = started {
                    crate::logs::error("host", "host.startup", &error, Value::Null);
                    crate::autostart::failed(&error);
                    if let Some(paths) = a.try_state::<BetaPaths>() {
                        let _ = std::fs::write(paths.data.join("logs/startup-error.txt"), &error);
                        // ADR-036 · no se cierra en silencio: la persona sabe qué pasó y qué hacer. La prueba de humo
                        // (sin nadie delante) sigue cerrándose sin preguntar.
                        if !paths.smoke {
                            crate::logs::flush(Duration::from_millis(300));
                            let _ = tauri::async_runtime::spawn_blocking(startup_failed_notice).await;
                        }
                        a.exit(1);
                        return;
                    }
                    if let Some(session) = &a.state::<Runtime>().managed {
                        let _ = std::fs::write(session.evidence.join("startup-error.txt"), error);
                        a.exit(1);
                        return;
                    }
                }
                if !beta::ENABLED && std::env::args().any(|s| s == "--floating-lifecycle") {
                    let result = lifecycle(&a).await;
                    let _ = std::fs::write(
                        a.state::<Runtime>().root.join("lifecycle.result"),
                        format!("{result:?}"),
                    );
                    a.exit(if result.is_ok() { 0 } else { 1 });
                    return;
                }
                // Ready before the first menu is asked for.
                if let Ok(view) = ensure_menu(&a).await {
                    memory_target(&view, true);
                }
                watch_displays(a).await;
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("NexSpace floating host")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                crate::logs::info("host", "host.exit", "NexSpace se cerró", Value::Null);
                crate::logs::flush(std::time::Duration::from_millis(300));
            }
            if beta::ENABLED && matches!(event, tauri::RunEvent::Exit) {
                if let Some(core) = app.try_state::<Core>() {
                    tauri::async_runtime::block_on(core.shutdown());
                }
            }
        });
}

async fn cycles(app: &AppHandle, count: u32) -> Result<(), String> {
    use std::io::Write;
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let g = &data["groups"][0];
    let label = group_label(ident(&data["profile"])?, ident(&g["id"])?);
    let root = app.state::<Runtime>().root.clone();
    let mut log = std::fs::File::create(root.join("cycles.tsv")).map_err(err)?;
    let ready = root.join(format!("{label}.ready"));
    let monitor = placement::named(
        app,
        g["placement"]["monitorKey"].as_str().unwrap_or_default(),
    )?;
    let work = placement::area(&monitor);
    let rect = saved_frame(g, work, monitor.scale_factor(), sizing(&data, g), None).fit(work);
    for i in 1..=count {
        let last = std::fs::read_to_string(&ready).ok();
        let w = create(app, &label, g["name"].as_str().unwrap_or("NexSpace"), rect).await?;
        let deadline = std::time::Instant::now() + Duration::from_secs(8);
        loop {
            if std::fs::read_to_string(&ready)
                .ok()
                .is_some_and(|v| Some(v) != last)
            {
                break;
            }
            if std::time::Instant::now() > deadline {
                return Err("render-timeout".into());
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
        w.destroy().map_err(err)?;
        tokio::time::sleep(Duration::from_millis(100)).await;
        writeln!(log, "group\t{i}").map_err(err)?;
    }
    std::fs::write(root.join("settling"), "1").map_err(err)?;
    let idle = std::env::args()
        .find_map(|arg| arg.strip_prefix("--floating-idle=")?.parse::<u64>().ok())
        .unwrap_or(10)
        .clamp(1, 180);
    tokio::time::sleep(Duration::from_secs(idle)).await;
    Ok(())
}

async fn lifecycle(app: &AppHandle) -> Result<(), String> {
    if std::env::var_os("NEXSPACE_FLOATING_TEST_DIR").is_none() {
        return Err("isolated-library-required".into());
    }
    let initial = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&initial["profile"])?;
    let category = ident(&initial["categories"][0]["id"])?;
    let alternate = ipc(
        app,
        json!({"op":"createProfile","profile":profile,"name":"Prueba de ciclo"}),
    )
    .await?;
    let alternate = ident(&alternate)?;
    let dock = app.get_webview_window("dock").ok_or("dock-missing")?;
    for _ in 0..20 {
        surface(
            dock.clone(),
            "category".into(),
            Some(profile.into()),
            Some(category.into()),
            Some(118.),
            None,
        )
        .await?;
        let shown = app.state::<Runtime>().category_view.lock().map_err(err)?.clone();
        if app.get_webview_window(CATEGORY_VIEW).is_none()
            || shown.map(|(p, c, _)| (p, c)) != Some((profile.to_owned(), category.to_owned()))
        {
            return Err("popover-missing".into());
        }
        ipc(
            app,
            json!({"op":"switchProfile","profile":profile,"target":alternate}),
        )
        .await?;
        sync(app, false).await?;
        if app.webview_windows().keys().any(|key| scope(key).is_some())
            || app.state::<Runtime>().category_view.lock().map_err(err)?.is_some()
        {
            return Err("old-profile-window".into());
        }
        ipc(
            app,
            json!({"op":"switchProfile","profile":alternate,"target":profile}),
        )
        .await?;
        sync(app, false).await?;
    }
    app.state::<Core>().verify_disconnect().await?;
    dock.hide().map_err(err)?;
    recover(app, None);
    if !dock.is_visible().map_err(err)? {
        return Err("dock-not-restored".into());
    }
    Ok(())
}

#[cfg(test)]
mod menu_tests {
    use super::*;
    const WORK: Rect = Rect { x: 0., y: 0., width: 1920., height: 1040. };
    fn frame(anchor: Rect, size: (f64, f64)) -> [f64; 4] {
        let r = menu_frame(anchor, size, WORK, 4.);
        [r.x, r.y, r.width, r.height]
    }
    #[test]
    fn a_menu_goes_below_or_above_its_button_and_never_leaves_the_screen() {
        let size = (240., 300.);
        assert_eq!(frame(Rect::new(500., 40., 28., 28.), size), [288., 72., 240., 300.]);
        assert_eq!(frame(Rect::new(500., 900., 28., 28.), size), [288., 596., 240., 300.]);
        assert_eq!(frame(Rect::new(20., 40., 28., 28.), size)[0], 0.);
        // Neither above nor below: whole, beside the button.
        assert_eq!(frame(Rect::new(500., 500., 28., 28.), (240., 700.)), [532., 340., 240., 700.]);
        assert_eq!(frame(Rect::new(1880., 500., 28., 28.), (240., 700.)), [1636., 340., 240., 700.]);
        // Taller than the screen: the whole screen, and it scrolls.
        assert_eq!(frame(Rect::new(500., 500., 28., 28.), (240., 2000.))[1..], [0., 240., 1040.]);
    }
    #[test]
    fn a_context_menu_opens_at_the_pointer_towards_the_side_with_room() {
        assert_eq!(frame(Rect::new(500., 100., 0., 0.), (240., 300.)), [500., 104., 240., 300.]);
        assert_eq!(frame(Rect::new(1900., 1000., 0., 0.), (240., 300.)), [1660., 696., 240., 300.]);
        assert_eq!(frame(Rect::new(500., 500., 0., 0.), (240., 700.)), [500., 340., 240., 700.]);
    }
    #[test]
    fn a_second_monitor_keeps_its_own_edges() {
        let left = Rect::new(-1280., 0., 1280., 984.);
        let r = menu_frame(Rect::new(-20., 900., 0., 0.), (240., 300.), left, 4.);
        assert_eq!((r.x, r.y), (-260., 596.));
    }
}

#[cfg(test)]
mod size_tests {
    use super::*;

    #[test]
    fn standard_size_scales_to_each_monitor_without_changing_its_logical_size() {
        for scale in [1.0, 1.25, 1.5, 2.0, 3.0] {
            let (w, h) = to_physical(STANDARD_LOGICAL, scale);
            assert_eq!(to_logical(w, h, scale), STANDARD_LOGICAL);
        }
    }

    #[test]
    fn equalized_sizes_never_go_below_the_usable_minimum() {
        let (w, h) = to_physical((100., 50.), 1.5);
        assert_eq!((w, h), (MINIMUM_LOGICAL.0 * 1.5, MINIMUM_LOGICAL.1 * 1.5));
    }

    #[test]
    fn invalid_scale_falls_back_to_one() {
        assert_eq!(to_logical(386., 272., 0.), (386., 272.));
        assert_eq!(to_physical(STANDARD_LOGICAL, -1.), STANDARD_LOGICAL);
    }

    const WORK: Rect = Rect { x: 0., y: 0., width: 1920., height: 1040. };

    #[test]
    fn equalized_heights_are_whole_numbers_that_nexcore_accepts() {
        // Regression (beta.2): «288.0» was sent to NexCore, which stores integers; the request failed after the first
        // window had already been resized, so only one container changed and nothing was saved.
        let (rect, saved) = equalized(Rect::new(10., 20., 500., 400.), to_physical(STANDARD_LOGICAL, 1.25), WORK, false, false);
        assert_eq!((rect.width, rect.height, saved), (500., 360., 360));
        assert!(json!(saved).is_i64());
        assert!(json!(rect.size().width).is_u64() && json!(rect.position().x).is_i64());
        let (_, odd) = equalized(Rect::new(0., 0., 400., 300.), to_physical((386.4, 271.6), 1.5), WORK, false, false);
        assert!(json!(odd).is_i64());
    }

    #[test]
    fn a_collapsed_container_keeps_its_strip_and_saves_the_new_expanded_height() {
        let (rect, saved) = equalized(Rect::new(10., 20., 500., 52.), (600., 432.), WORK, true, false);
        assert_eq!((rect.width, rect.height), (600., 52.));
        assert_eq!(saved, 432);
    }

    #[test]
    fn what_is_saved_is_what_is_shown_when_the_size_does_not_fit_the_screen() {
        let (rect, saved) = equalized(Rect::new(100., 100., 400., 300.), (2400., 1600.), WORK, false, false);
        assert_eq!((rect.x, rect.y, rect.width, rect.height), (0., 0., 1920., 1040.));
        assert_eq!(saved, 1040);
        let (_, collapsed) = equalized(Rect::new(100., 100., 400., 52.), (2400., 1600.), WORK, true, false);
        assert_eq!(collapsed, 1040);
    }

    #[test]
    fn a_position_locked_container_never_moves_and_shrinks_to_the_room_left() {
        let start = Rect::new(1500., 700., 400., 288.);
        let (rect, saved) = equalized(start, (600., 432.), WORK, false, true);
        assert_eq!((rect.x, rect.y), (1500., 700.));
        assert_eq!((rect.width, rect.height, saved), (420., 340., 340));
        // With room enough it simply takes the size.
        let (free, _) = equalized(Rect::new(100., 100., 400., 288.), (600., 432.), WORK, false, true);
        assert_eq!((free.x, free.y, free.width, free.height), (100., 100., 600., 432.));
        // An unlocked container in the same corner is moved back inside the work area, as before.
        let (moved, _) = equalized(start, (600., 432.), WORK, false, false);
        assert_eq!((moved.x, moved.y, moved.width, moved.height), (1320., 608., 600., 432.));
    }

    #[test]
    fn a_reference_from_a_hidpi_monitor_maps_to_the_same_logical_size_elsewhere() {
        let logical = to_logical(579., 408., 1.5);
        assert_eq!(logical, (386., 272.));
        assert_eq!(to_physical(logical, 1.0), (386., 272.));
    }
}

#[cfg(test)]
mod dock_popup_tests {
    use super::*;

    const P: &str = "00000000-0000-0000-0000-000000000001";
    const A: &str = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const B: &str = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    fn req(op: &str, target: Option<&str>) -> Action {
        Action { op: op.into(), profile: Some(P.into()), target: target.map(Into::into), category: true, ..Default::default() }
    }
    fn showing(id: &str) -> Option<(String, String, String)> {
        Some(("category".into(), P.into(), id.into()))
    }

    #[test]
    fn the_dock_popup_without_a_category_keeps_its_panel_permissions_only() {
        assert!(authorized("dockpanel", None, &req("manifest", None)));
        assert!(authorized("dockpanel", None, &req("searchAll", None)));
        assert!(!authorized("dockpanel", None, &req("page", Some(A))));
        assert!(!authorized("dockpanel", None, &req("remove", Some(A))));
    }

    #[test]
    fn the_dock_popup_acts_only_on_the_category_the_host_assigned() {
        assert!(authorized("dockpanel", showing(A), &req("page", Some(A))));
        assert!(authorized("dockpanel", showing(A), &req("import", Some(A))));
        // A stale page still drawing the previous category cannot touch it, nor any other.
        assert!(!authorized("dockpanel", showing(A), &req("page", Some(B))));
        assert!(!authorized("dockpanel", showing(A), &req("remove", Some(B))));
        // Container-only operations stay refused for a category.
        assert!(!authorized("dockpanel", showing(A), &req("renameGroup", Some(A))));
        // The panel operations keep working while a category is shown.
        assert!(authorized("dockpanel", showing(A), &req("manifest", None)));
    }

    /// reproductor-v3 · the player widget only reads the settings: nothing of the library, nothing that writes.
    #[test]
    fn the_player_widget_only_reads_the_settings() {
        assert!(authorized("player", None, &req("manifest", None)));
        for op in ["setUi", "page", "remove", "import", "searchAll", "renameGroup"] {
            assert!(!authorized("player", None, &req(op, Some(A))), "{op}");
            assert!(!authorized("player", None, &req(op, None)), "{op}");
        }
    }
}
