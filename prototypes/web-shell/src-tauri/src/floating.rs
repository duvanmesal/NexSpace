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
    active: Mutex<Option<String>>,
    hotkey: Mutex<bool>,
    serial: AtomicU64,
    gestures: Mutex<HashMap<String, Gesture>>,
    /// Liquid Glass 3.2 · logical heights asked by containers in the adaptive mode (label → height).
    fitted: Mutex<HashMap<String, f64>>,
    managed: Option<PilotSession>,
    trace_lock: Mutex<()>,
    /// 0.3.0-beta.2 · kind of the dock panel on screen, and the kind/time of the last one that closed.
    panel_kind: Mutex<Option<String>>,
    panel_closed: Mutex<Option<(String, std::time::Instant)>>,
    /// 0.3.0-beta.2 (L2) · the single reusable category window («catpanel») and the category it shows now:
    /// (profile, category id, open serial). None while it is hidden. Its scope is decided here, never by the page.
    category_view: Mutex<Option<(String, String, u64)>>,
}
#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Action {
    op: String,
    profile: Option<String>,
    target: Option<String>,
    item: Option<String>,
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
    /// The height follows the rows in use, never above the saved frame.
    Adaptive,
    /// The saved size, as the user left it.
    Custom,
}

fn sizing(data: &Value) -> Sizing {
    let look: Value = data["ui"]["look"]
        .as_str()
        .and_then(|text| serde_json::from_str(text).ok())
        .unwrap_or(Value::Null);
    match look["sizing"].as_str() {
        Some("uniform") => {
            let (w, h) = match look["frame"].as_str() {
                Some("compact") => (336., 272.),
                Some("large") => (488., 376.),
                _ => STANDARD_LOGICAL,
            };
            Sizing::Uniform(w, h)
        }
        Some("adaptive") => Sizing::Adaptive,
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
            (Sizing::Adaptive, Some(h)) if !locked => (h * scale).clamp(MIN_FIT_LOGICAL * scale, frame.max(MIN_FIT_LOGICAL * scale)),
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
        assert_eq!(sizing(&look(r#"{"sizing":"uniform","frame":"large"}"#)), Sizing::Uniform(488., 376.));
        assert_eq!(sizing(&look(r#"{"sizing":"uniform"}"#)), Sizing::Uniform(400., 288.));
        assert_eq!(sizing(&look(r#"{"sizing":"adaptive"}"#)), Sizing::Adaptive);
        assert_eq!(sizing(&look("not json")), Sizing::Custom);
        assert_eq!(sizing(&json!({})), Sizing::Custom);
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
        // Never taller than the frame, never shorter than the minimum, never on a locked container.
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Adaptive, Some(900.)).height, 400.);
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Adaptive, Some(20.)).height, MIN_FIT_LOGICAL);
        assert_eq!(saved_frame(&group(true, false), work, 1., Sizing::Adaptive, Some(180.)).height, 400.);
        assert_eq!(saved_frame(&group(false, true), work, 1., Sizing::Adaptive, Some(180.)).height, 52.);
        assert_eq!(saved_frame(&group(false, false), work, 1., Sizing::Custom, Some(180.)).height, 400.);
    }
}

fn window(app: &AppHandle, label: &str, title: &str, r: Rect) -> Result<WebviewWindow, String> {
    build(app, label, title, r, true)
}
fn build(app: &AppHandle, label: &str, title: &str, r: Rect, show: bool) -> Result<WebviewWindow, String> {
    let view = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App(format!("index.html?floating={label}").into()),
    )
    .title(title)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .visible(false)
    .background_color(tauri::window::Color(0, 0, 0, 0))
    .data_directory(app.state::<Runtime>().webview_data.clone())
    .on_navigation(|u| {
        u.host_str() == Some("tauri.localhost")
            && matches!(u.scheme(), "https" | "http")
            && u.path() == "/index.html"
    })
    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
    .build()
    .map_err(|e| match e {
        tauri::Error::WindowLabelAlreadyExists(_) | tauri::Error::WebviewLabelAlreadyExists(_) => {
            "label-closing".into()
        }
        other => err(other),
    })?;
    if let Err(error) = place(&view, r).and_then(|_| if show { view.show().map_err(err) } else { Ok(()) }) {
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

async fn ipc(app: &AppHandle, msg: Value) -> Result<Value, String> {
    app.state::<Core>().exchange(msg).await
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
        view.show().map_err(err)?;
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
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?;
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    let categories = data["categories"].as_array().ok_or("invalid-library")?;
    let mode = sizing(&data);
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
    let bar = taskbar::config(&data);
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
            w.show().map_err(err)?;
        }
    }
    // 0.3.0-beta.2 · layer of the dock for its mode (Companion: taskbar layer; Classic: normal window).
    taskbar::apply_layer(app);
    for g in groups.iter().filter(|g| g["shown"] == true) {
        let id = ident(&g["id"])?;
        let label = group_label(profile, id);
        let p = &g["placement"];
        let key = p["monitorKey"].as_str().unwrap_or_default();
        let monitor = placement::named(app, key)?;
        let work = placement::area(&monitor);
        let fitted = state.fitted.lock().map_err(err)?.get(&label).copied();
        let saved = saved_frame(g, work, monitor.scale_factor(), mode, fitted);
        let rect = saved.fit(work);
        if recover && (saved.x != rect.x || saved.y != rect.y) {
            let mut corrected = p.clone();
            corrected["x"] = json!(rect.position().x);
            corrected["y"] = json!(rect.position().y);
            corrected["monitorKey"] =
                json!(monitor.name().map(String::as_str).unwrap_or("primary"));
            ipc(app,json!({"op":"placement","profile":profile,"target":id,"placement":corrected,"flag":true})).await?;
        }
        if let Some(w) = app.get_webview_window(&label) {
            place_for_layout(&w, rect, key, change).await?;
            w.set_title(g["name"].as_str().unwrap_or("NexSpace"))
                .map_err(err)?;
            if recover {
                w.unminimize().map_err(err)?;
                w.show().map_err(err)?;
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
    // The taskbar panel (calendar, window list, search results) reads the library and opens what it finds.
    if label == "dockpanel" && (matches!(r.op.as_str(), "manifest" | "searchAll" | "open" | "setUi") || owner.is_none()) {
        return matches!(r.op.as_str(), "manifest" | "searchAll" | "open" | "setUi");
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
            | "import"
    ) || kind == "group"
        && matches!(
            r.op.as_str(),
            "renameGroup" | "deleteGroup" | "collapse" | "lock" | "listView" | "show"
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
    Ok(crate::material::apply(hwnd, native, crate::material::support(), force))
}

#[tauri::command]
async fn library(window: WebviewWindow, request: Action) -> Result<Value, String> {
    if !authorized(window.label(), scope_of(window.app_handle(), window.label()), &request) {
        return Err("invalid-window".into());
    }
    let app = window.app_handle();
    let op = request.op.clone();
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
    if !matches!(
        op.as_str(),
        "open" | "page" | "search" | "searchAll" | "organizePreview"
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
        if let Err(e) = result {
            failures += 1;
            last = e;
        }
    }
    refresh(app);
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
#[tauri::command]
async fn frame(
    window: WebviewWindow,
    phase: String,
    resize: bool,
    dx: f64,
    dy: f64,
) -> Result<Value, String> {
    let (kind, p, id) = scope(window.label()).ok_or("invalid-window")?;
    if kind != "group" {
        return Err("invalid-window".into());
    }
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    let label = window.label().to_owned();
    if phase == "fit" {
        return fit(&window, id, dy).await;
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
    let expanded_height = if g["isCollapsed"] == true {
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

/// Liquid Glass 3.2 · adaptive height. `height` > 0 asks for that logical height, 0 returns to the frame height
/// and a negative value only reads the frame. The top-left corner never moves and nothing is persisted: the
/// saved placement stays the frame, so leaving the adaptive mode restores the user's size.
async fn fit(window: &WebviewWindow, id: &str, height: f64) -> Result<Value, String> {
    let app = window.app_handle();
    let state = app.state::<Runtime>();
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let g = data["groups"].as_array().and_then(|groups| groups.iter().find(|g| g["id"] == id)).ok_or("not-found")?;
    let mode = sizing(&data);
    let scale = window.scale_factor().map_err(err)?;
    let frame = frame_height(g, mode, scale) / scale;
    if height < 0. {
        return Ok(json!({"frame": frame}));
    }
    let label = window.label().to_owned();
    let active = mode == Sizing::Adaptive && height > 0. && height.is_finite() && g["isPositionLocked"] != true && g["isCollapsed"] != true;
    {
        let mut fitted = state.fitted.lock().map_err(err)?;
        if active {
            fitted.insert(label, height.min(4000.));
        } else {
            fitted.remove(&label);
        }
    }
    if g["isCollapsed"] != true {
        let monitor = window.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?);
        let work = placement::area(&monitor);
        let current = placement::frame(window)?;
        let wanted = saved_frame(g, work, scale, mode, active.then_some(height));
        let rect = Rect::new(current.x, current.y, wanted.width, wanted.height);
        if (rect.width - current.width).abs() > 0.5 || (rect.height - current.height).abs() > 0.5 {
            place(window, rect)?;
        }
    }
    Ok(json!({"frame": frame, "fitted": active}))
}

/// Standard container size in logical pixels; each monitor scales it to physical pixels.
const STANDARD_LOGICAL: (f64, f64) = (400., 288.);
/// Smallest adaptive height (logical px); matches `MIN_FIT_HEIGHT` in engine/layout.ts.
const MIN_FIT_LOGICAL: f64 = 132.;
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

/// Resizes container windows to one common logical size. Positions and lock state are kept; the saved
/// expanded height changes even when a container is collapsed, so expanding it later honours the new size.
async fn equalize(
    app: &AppHandle,
    ids: Option<&[String]>,
    reference: Option<&str>,
) -> Result<(), String> {
    let data = ipc(app, json!({"op":"manifest"})).await?;
    let profile = ident(&data["profile"])?.to_owned();
    let groups = data["groups"].as_array().ok_or("invalid-library")?;
    let logical = match reference {
        None => STANDARD_LOGICAL,
        Some(id) => {
            let g = groups.iter().find(|g| g["id"] == id).ok_or("not-found")?;
            let monitor = placement::named(app, g["placement"]["monitorKey"].as_str().unwrap_or_default())?;
            to_logical(
                g["placement"]["width"].as_f64().ok_or("invalid-library")?,
                g["placement"]["height"].as_f64().ok_or("invalid-library")?,
                monitor.scale_factor(),
            )
        }
    };
    for g in groups.iter().filter(|g| g["shown"] == true) {
        let id = ident(&g["id"])?;
        if ids.is_some_and(|list| !list.iter().any(|x| x == id)) {
            continue;
        }
        let label = group_label(&profile, id);
        let Some(w) = app.get_webview_window(&label) else { continue };
        let monitor = w.current_monitor().map_err(err)?.unwrap_or(placement::primary(app)?);
        let (width, height) = to_physical(logical, monitor.scale_factor());
        let collapsed = g["isCollapsed"] == true;
        let mut rect = placement::frame(&w)?;
        rect.width = width;
        if !collapsed {
            rect.height = height;
        }
        let rect = rect.fit(placement::area(&monitor));
        place(&w, rect)?;
        ipc(app,json!({"op":"placement","profile":profile,"target":id,"placement":{
            "monitorKey":monitor.name().map(String::as_str).unwrap_or("primary"),
            "x":rect.position().x,"y":rect.position().y,"width":rect.size().width,
            "height":if collapsed { g["placement"]["height"].clone() } else { json!(height.round()) }
        }})).await?;
    }
    sync(app, false).await?;
    Ok(())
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
    Ok(json!({"monitors":screens,"dock":dock,"groups":groups}))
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
        let rect = Rect::new(x, y, current.width, current.height).fit(placement::area(&monitor));
        place(&w, rect)?;
        let mut saved = g["placement"].clone();
        saved["x"] = json!(rect.position().x);
        saved["y"] = json!(rect.position().y);
        saved["monitorKey"] = json!(monitor.name().map(String::as_str).unwrap_or("primary"));
        ipc(app, json!({"op":"placement","profile":profile,"target":id,"placement":saved})).await?;
        moved += 1;
    }
    sync(app, false).await?;
    Ok(json!({"moved": moved}))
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
    if let Some(list) = &targets {
        if list.len() > 200 {
            return Err("invalid-id".into());
        }
        for id in list {
            ident(&json!(id))?;
        }
    }
    if let Some(id) = &reference {
        ident(&json!(id))?;
    }
    let done = |r: Result<(), String>| r.map(|_| Value::Null);
    match (op.as_str(), scope(window.label())) {
        // A container restores its own default size.
        ("reset", Some(("group", _, id))) => done(equalize(app, Some(&[id.to_owned()]), None).await),
        // A container shares its size with every other visible container.
        ("match-this", Some(("group", _, id))) => done(equalize(app, None, Some(id)).await),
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
                "start" => (300., 260.),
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
            panel.show().map_err(err)?;
            panel.set_focus().map_err(err)?;
        }
        "dismiss" if window.label() == "dockpanel" => hide_panel(app),
        "dismiss" if window.label() == "organize" => window.destroy().map_err(err)?,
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
            target.show().map_err(err)?;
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
        show_succeeded = w.show().is_ok();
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
    let builder = tauri::Builder::default();
    // The updater exists only in the installable beta (its configuration lives in tauri.beta.conf.json).
    let builder = if beta::ENABLED { builder.plugin(tauri_plugin_updater::Builder::new().build()) } else { builder };
    builder
        .manage(updater::Updates::default())
        .invoke_handler(tauri::generate_handler![library, pick, frame, surface, layout, material, taskbar::taskbar, updater::updates])
        .on_window_event(|win, event| {
            if matches!(event, WindowEvent::Destroyed) {
                if let Ok(mut work) = win.state::<Runtime>().gestures.lock() {
                    work.remove(win.label());
                }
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
                if label == "dock" {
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
                root,
                managed,
                ..Default::default()
            });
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
                    ipc(&a, json!({"op":"startup"})).await?;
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
                    if let Some(paths) = a.try_state::<BetaPaths>() {
                        let _ = std::fs::write(paths.data.join("logs/startup-error.txt"), error);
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
                watch_displays(a).await;
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("NexSpace floating host")
        .run(|app, event| {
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
    let rect = saved_frame(g, work, monitor.scale_factor(), sizing(&data), None).fit(work);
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
}
