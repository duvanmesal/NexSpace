//! NexSpace 0.3.0-beta.2 · NexDock visibility policy (pure, unit-tested; applied by `taskbar::apply_layer`).
//!
//! Classic NexDock is a desktop launcher: a normal window like the containers. It is covered by the window the
//! user activates and comes back with the tray, the recovery hotkey or the next layout pass.
//!
//! Companion NexDock is a taskbar: it lives in the topmost layer so activating, maximizing or moving windows (on any
//! monitor) never buries it. It only gives way to a FULL-SCREEN window on ITS OWN monitor: hidden with «ocultar en
//! pantalla completa», or dropped to the normal layer with «mantener» (the full-screen window then covers it). It
//! comes back as soon as that window leaves full screen or loses the foreground. Everything is driven by events
//! from the agent (foreground, minimize, location of the foreground window): there is no timer that re-asserts
//! «always on top». A maximized window is not full screen; with the AppBar reservation it ends above the bar.
//!
//! 0.3.0-beta.2 · «Apartarse» (default): when the ACTIVE application window covers part of the bar (WhatsApp
//! maximized, a chat field at the bottom, any window dragged onto the band), NexDock steps right behind that
//! window, so the application's controls are never under it. It comes back on top when another window that does not
//! touch the band becomes active, on the desktop, with Ctrl+Mayús+Alt+Inicio or the tray, and while the pointer
//! rests on the screen edge next to it («reveal», until the pointer leaves it). «Mantener encima» keeps the old
//! always-on-top behaviour.
use crate::placement::Rect;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layer {
    Topmost,
    Normal,
    Hidden,
    /// Right below the active window (which covers part of the bar).
    Behind,
}

/// The full-screen window is on the dock's monitor when the dock's centre is inside that monitor.
pub fn same_monitor(dock: Rect, monitor: Rect) -> bool {
    let (cx, cy) = (dock.x + dock.width / 2., dock.y + dock.height / 2.);
    cx >= monitor.x && cx < monitor.x + monitor.width && cy >= monitor.y && cy < monitor.y + monitor.height
}

pub fn layer(companion: bool, hide_fullscreen: bool, fullscreen_here: bool) -> Layer {
    match (companion, fullscreen_here, hide_fullscreen) {
        (false, _, _) => Layer::Normal,
        (true, false, _) => Layer::Topmost,
        (true, true, true) => Layer::Hidden,
        (true, true, false) => Layer::Normal,
    }
}

/// Layer for the dock given the last full-screen report (monitor of the full-screen foreground window, if any).
pub fn decide(companion: bool, hide_fullscreen: bool, dock: Option<Rect>, fullscreen: Option<Rect>) -> Layer {
    let here = matches!((dock, fullscreen), (Some(d), Some(m)) if same_monitor(d, m));
    layer(companion, hide_fullscreen, here)
}

/// The bar is the dock window minus its shadow margin (`inset`). Windows touching it by less than 2 px (a
/// neighbouring edge) do not count.
pub fn overlaps(dock: Rect, inset: f64, window: Rect) -> bool {
    let (l, t, r, b) = (dock.x + inset, dock.y + inset, dock.x + dock.width - inset, dock.y + dock.height - inset);
    let w = (r.min(window.x + window.width) - l.max(window.x)).max(0.);
    let h = (b.min(window.y + window.height) - t.max(window.y)).max(0.);
    w >= 2. && h >= 2.
}

/// What the dock needs to know besides the mode: full screen, the active window frame and a running reveal.
#[derive(Clone, Copy, Debug, Default)]
pub struct Scene {
    pub fullscreen: Option<Rect>,
    pub foreground: Option<Rect>,
    pub reveal: bool,
}

/// Full policy. Full screen on the dock's monitor keeps its own rules; otherwise, with «apartarse», an active
/// window covering the bar puts the dock behind it unless the user is revealing it from the screen edge.
pub fn decide_scene(companion: bool, hide_fullscreen: bool, step_aside: bool, dock: Option<Rect>, inset: f64, scene: Scene) -> Layer {
    let base = decide(companion, hide_fullscreen, dock, scene.fullscreen);
    if base != Layer::Topmost || !step_aside || scene.reveal {
        return base;
    }
    match (dock, scene.foreground) {
        (Some(d), Some(w)) if overlaps(d, inset, w) => Layer::Behind,
        _ => Layer::Topmost,
    }
}

/// 2 px strip along the work-area edge the dock is attached to, as long as the bar. Resting the pointer there
/// reveals a dock that stepped aside.
pub fn edge_strip(dock: Rect, inset: f64, work: Rect) -> Rect {
    let bottom = (work.y + work.height) - (dock.y + dock.height);
    let top = dock.y - work.y;
    let left = dock.x - work.x;
    if left < bottom.min(top) {
        return Rect::new(work.x, dock.y + inset, 2., (dock.height - 2. * inset).max(2.));
    }
    let y = if top < bottom { work.y } else { work.y + work.height - 2. };
    Rect::new(dock.x + inset, y, (dock.width - 2. * inset).max(2.), 2.)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Two 1920 × 1080 monitors side by side, the secondary on the left (the user's reported layout), taskbar on
    // auto-hide so the work area equals the monitor.
    const PRIMARY: Rect = Rect { x: 0., y: 0., width: 1920., height: 1080. };
    const LEFT: Rect = Rect { x: -1920., y: 0., width: 1920., height: 1080. };
    fn dock_on_primary() -> Rect {
        Rect::new(384., 988., 1152., 84.)
    }

    #[test]
    fn classic_is_a_normal_window_whatever_happens() {
        for fs in [None, Some(PRIMARY), Some(LEFT)] {
            assert_eq!(decide(false, true, Some(dock_on_primary()), fs), Layer::Normal);
        }
    }

    #[test]
    fn companion_stays_on_top_when_focus_moves_to_another_monitor() {
        // Chrome maximized or full screen on the other monitor: NexDock is not affected.
        assert_eq!(decide(true, true, Some(dock_on_primary()), Some(LEFT)), Layer::Topmost);
        assert_eq!(decide(true, true, Some(dock_on_primary()), None), Layer::Topmost);
    }

    #[test]
    fn companion_yields_only_to_full_screen_on_its_own_monitor() {
        assert_eq!(decide(true, true, Some(dock_on_primary()), Some(PRIMARY)), Layer::Hidden);
        // «Mantener»: visible, but the full-screen window covers it (not permanently above full screen).
        assert_eq!(decide(true, false, Some(dock_on_primary()), Some(PRIMARY)), Layer::Normal);
        // Dock moved to the left monitor: now only full screen there counts.
        let left_dock = Rect::new(-1536., 988., 1152., 84.);
        assert_eq!(decide(true, true, Some(left_dock), Some(PRIMARY)), Layer::Topmost);
        assert_eq!(decide(true, true, Some(left_dock), Some(LEFT)), Layer::Hidden);
    }

    #[test]
    fn unknown_dock_position_never_hides_it() {
        assert_eq!(decide(true, true, None, Some(PRIMARY)), Layer::Topmost);
    }

    #[test]
    fn monitor_edges_use_the_dock_centre() {
        assert!(same_monitor(Rect::new(-10., 0., 40., 40.), PRIMARY)); // centre at x = 10
        assert!(!same_monitor(Rect::new(-30., 0., 40., 40.), PRIMARY)); // centre at x = -10
        assert!(same_monitor(Rect::new(-30., 0., 40., 40.), LEFT));
    }

    // WhatsApp maximized on the primary monitor (visible frame = work area above the Windows taskbar).
    const WORK: Rect = Rect { x: 0., y: 0., width: 1920., height: 1032. };
    fn dock_in_work() -> Rect {
        Rect::new(384., 940., 1152., 84.)
    }
    fn scene(foreground: Option<Rect>) -> Scene {
        Scene { fullscreen: None, foreground, reveal: false }
    }

    #[test]
    fn steps_behind_a_maximized_active_window_that_covers_the_bar() {
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., scene(Some(WORK))), Layer::Behind);
        // «Mantener encima»: the old behaviour.
        assert_eq!(decide_scene(true, true, false, Some(dock_in_work()), 10., scene(Some(WORK))), Layer::Topmost);
    }

    #[test]
    fn stays_on_top_when_the_active_window_does_not_touch_the_bar() {
        let small = Rect::new(200., 100., 800., 600.);
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., scene(Some(small))), Layer::Topmost);
        // The desktop, the Windows taskbar or NexSpace itself are reported as no window.
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., scene(None)), Layer::Topmost);
        // Maximized on the OTHER monitor: the dock's band is not covered.
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., scene(Some(LEFT))), Layer::Topmost);
    }

    #[test]
    fn a_window_dragged_onto_the_band_also_gets_priority() {
        let low = Rect::new(500., 700., 600., 300.); // bottom at 1000 > bar top 950
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., scene(Some(low))), Layer::Behind);
        // Touching only the shadow margin (bar top is 950) does not count.
        let near = Rect::new(500., 640., 600., 305.); // bottom at 945
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., scene(Some(near))), Layer::Topmost);
    }

    #[test]
    fn edge_reveal_brings_it_back_on_top_and_full_screen_rules_still_win() {
        let mut s = scene(Some(WORK));
        s.reveal = true;
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., s), Layer::Topmost);
        s.fullscreen = Some(PRIMARY);
        assert_eq!(decide_scene(true, true, true, Some(dock_in_work()), 10., s), Layer::Hidden);
        // Classic mode never changes.
        assert_eq!(decide_scene(false, true, true, Some(dock_in_work()), 10., scene(Some(WORK))), Layer::Normal);
    }

    #[test]
    fn edge_strip_follows_the_attached_edge() {
        assert_eq!(edge_strip(dock_in_work(), 10., WORK), Rect::new(394., 1030., 1132., 2.));
        let top = Rect::new(384., 4., 1152., 84.);
        assert_eq!(edge_strip(top, 10., WORK), Rect::new(394., 0., 1132., 2.));
        let left = Rect::new(8., 200., 84., 600.);
        assert_eq!(edge_strip(left, 10., WORK), Rect::new(0., 210., 2., 580.));
    }
}
