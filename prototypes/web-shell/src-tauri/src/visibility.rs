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
use crate::placement::Rect;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layer {
    Topmost,
    Normal,
    Hidden,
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
}
