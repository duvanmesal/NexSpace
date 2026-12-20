//! ADR-032 · Organizador en cuadrícula. The host side of the grid: the same rules as `src/engine/grid.ts`, used to
//! snap a container, a desktop widget or the player when it is dropped. Physical pixels unless a name says logical.
//!
//! Every monitor has one grid over its work area minus the dock's band and a margin of 20 px: cells of 88 logical px
//! with 16 px between them («Normales»), centred in what is left. A span of n cells is n·cell + (n−1)·gap.

use crate::placement::Rect;
use serde_json::Value;
use tauri::{AppHandle, Manager};

pub const GAP_LOGICAL: f64 = 16.;
pub const MARGIN_LOGICAL: f64 = 20.;
/// The smallest container: 3 × 2 cells (ADR-032 §3).
pub const CONTAINER_MIN: (u32, u32) = (3, 2);

pub fn cell_logical(name: &str) -> f64 {
    match name {
        "compact" => 72.,
        "large" => 104.,
        _ => 88.,
    }
}

/// What the appearance document says about the grid (`look.grid`), with the defaults of `DEFAULT_GRID`.
#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub snap: bool,
    /// Cell size, logical px.
    pub cell: f64,
    /// Containers whose height follows their items; None: the document predates the grid (see `fits`).
    pub fit: Option<Vec<String>>,
    /// The old global sizing mode, only read while `look.grid` does not exist yet.
    pub legacy: Option<String>,
}

pub fn look(data: &Value) -> Value {
    data["ui"]["look"].as_str().and_then(|t| serde_json::from_str(t).ok()).unwrap_or(Value::Null)
}

pub fn settings(data: &Value) -> Settings {
    let look = look(data);
    let g = &look["grid"];
    Settings {
        snap: g["snap"].as_bool().unwrap_or(true),
        cell: cell_logical(g["cell"].as_str().unwrap_or("normal")),
        fit: g["fit"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()),
        legacy: if g.is_object() { None } else { look["sizing"].as_str().map(str::to_owned) },
    }
}

impl Settings {
    /// «Ajustar al contenido» for this container. Before the grid existed it was the global «Adaptativo».
    pub fn fits(&self, id: &str) -> bool {
        match &self.fit {
            Some(list) => list.iter().any(|x| x == id),
            None => self.legacy.as_deref() == Some("adaptive"),
        }
    }
}

/// One monitor's grid.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Grid {
    pub x0: f64,
    pub y0: f64,
    pub cols: u32,
    pub rows: u32,
    pub cell: f64,
    pub gap: f64,
    pub pitch: f64,
}

/// The work area minus margins and minus the dock's band on that monitor (`usable` in engine/arrange.ts).
pub fn usable(work: Rect, scale: f64, dock: Option<Rect>) -> Rect {
    let m = MARGIN_LOGICAL * scale;
    let g = GAP_LOGICAL * scale;
    let (mut x, mut y, mut w, mut h) = (work.x + m, work.y + m, work.width - 2. * m, work.height - 2. * m);
    if let Some(d) = dock {
        let overlaps = d.x < work.x + work.width && work.x < d.x + d.width && d.y < work.y + work.height && work.y < d.y + d.height;
        if overlaps {
            let (cx, cy) = (d.x + d.width / 2., d.y + d.height / 2.);
            let (wx, wy) = (work.x + work.width / 2., work.y + work.height / 2.);
            if d.width >= d.height {
                if cy >= wy {
                    h = h.min(d.y - g - y);
                } else {
                    let top = d.y + d.height + g;
                    h -= (top - y).max(0.);
                    y = y.max(top);
                }
            } else if cx <= wx {
                let left = d.x + d.width + g;
                w -= (left - x).max(0.);
                x = x.max(left);
            } else {
                w = w.min(d.x - g - x);
            }
        }
    }
    Rect::new(x, y, w.max(0.), h.max(0.))
}

pub fn metrics(work: Rect, scale: f64, dock: Option<Rect>, cell_logical: f64) -> Grid {
    let a = usable(work, scale, dock);
    let cell = cell_logical * scale;
    let gap = GAP_LOGICAL * scale;
    let pitch = cell + gap;
    let cols = (((a.width + gap) / pitch).floor() as u32).max(1);
    let rows = (((a.height + gap) / pitch).floor() as u32).max(1);
    Grid {
        x0: a.x + (a.width - (cols as f64 * pitch - gap)) / 2.,
        y0: a.y + (a.height - (rows as f64 * pitch - gap)) / 2.,
        cols,
        rows,
        cell,
        gap,
        pitch,
    }
}

impl Grid {
    pub fn span(&self, n: u32) -> f64 {
        n as f64 * self.cell + (n.max(1) - 1) as f64 * self.gap
    }
    /// Cells a length takes, rounded to the nearest (at least one).
    pub fn spans_of(&self, px: f64) -> u32 {
        (((px + self.gap) / self.pitch).round() as u32).max(1)
    }
    /// Rows a height needs, rounded up (a fitted height grows by whole rows).
    pub fn rows_for(&self, px: f64) -> u32 {
        (((px + self.gap) / self.pitch - 1e-6).ceil() as u32).max(1)
    }
    /// The nearest whole cells for `rect`; `size` keeps a size in cells, `min` is the smallest one.
    pub fn snap(&self, rect: Rect, size: Option<(u32, u32)>, min: (u32, u32)) -> (Rect, (u32, u32, u32, u32)) {
        let (w, h) = size.unwrap_or((self.spans_of(rect.width), self.spans_of(rect.height)));
        let w = w.max(min.0).min(self.cols);
        let h = h.max(min.1).min(self.rows);
        let c = ((rect.x - self.x0) / self.pitch).round().clamp(0., (self.cols - w) as f64) as u32;
        let r = ((rect.y - self.y0) / self.pitch).round().clamp(0., (self.rows - h) as f64) as u32;
        (self.cells(c, r, w, h), (c, r, w, h))
    }
    pub fn cells(&self, c: u32, r: u32, w: u32, h: u32) -> Rect {
        Rect::new(
            (self.x0 + c as f64 * self.pitch).round(),
            (self.y0 + r as f64 * self.pitch).round(),
            self.span(w).round(),
            self.span(h).round(),
        )
    }
}

/// A fitted height (logical) rounded up to whole rows of the given cell size.
pub fn whole_rows(height: f64, cell_logical: f64) -> f64 {
    let pitch = cell_logical + GAP_LOGICAL;
    let rows = (((height + GAP_LOGICAL) / pitch) - 1e-6).ceil().max(1.);
    rows * cell_logical + (rows - 1.) * GAP_LOGICAL
}

/// The dock's frame when it is visible (physical px).
pub fn dock(app: &AppHandle) -> Option<Rect> {
    app.get_webview_window("dock")
        .filter(|w| w.is_visible().unwrap_or(false))
        .and_then(|w| crate::placement::frame(&w).ok())
}

/// The grid of a monitor with today's dock.
pub fn of(app: &AppHandle, monitor: &tauri::window::Monitor, settings: &Settings) -> Grid {
    metrics(crate::placement::area(monitor), monitor.scale_factor(), dock(app), settings.cell)
}

/// Alt held while dropping places the piece by hand, that once.
pub fn alt_down() -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(key: i32) -> i16;
    }
    // VK_MENU
    (unsafe { GetAsyncKeyState(0x12) } as u16 & 0x8000) != 0
}

static CURRENT: std::sync::Mutex<Option<Settings>> = std::sync::Mutex::new(None);

/// Every layout reads the library; the grid settings it carries are kept for the widgets and the player, which
/// are moved without reading it. Returns true when the cell size changed.
pub fn remember(data: &Value) -> bool {
    let next = settings(data);
    let Ok(mut current) = CURRENT.lock() else { return false };
    let changed = current.as_ref().is_some_and(|c| c.cell != next.cell);
    *current = Some(next);
    changed
}
pub fn current() -> Settings {
    CURRENT.lock().ok().and_then(|c| c.clone()).unwrap_or(Settings { snap: true, cell: 88., fit: None, legacy: None })
}

/// Length of n cells in logical px.
pub fn span_logical(n: u32, cell_logical: f64) -> f64 {
    n as f64 * cell_logical + (n.max(1) - 1) as f64 * GAP_LOGICAL
}

/// Snaps a piece given in logical px whose glass sits `room` px inside its window: the glass's top-left goes to
/// the nearest cell of the monitor under its centre. Returns the window's new logical top-left.
pub fn snap_logical(app: &AppHandle, settings: &Settings, at: (f64, f64), window: (f64, f64), room: f64) -> (f64, f64) {
    let centre = (at.0 + window.0 / 2., at.1 + window.1 / 2.);
    let monitors = app.available_monitors().unwrap_or_default();
    let found = monitors.iter().find(|m| {
        let s = m.scale_factor();
        let (p, z) = (m.position(), m.size());
        let (mx, my, mw, mh) = (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s);
        centre.0 >= mx && centre.0 < mx + mw && centre.1 >= my && centre.1 < my + mh
    });
    let Some(monitor) = found.cloned().or_else(|| crate::placement::primary(app).ok()) else { return at };
    let s = monitor.scale_factor();
    let g = of(app, &monitor, settings);
    let glass = Rect::new((at.0 + room) * s, (at.1 + room) * s, (window.0 - 2. * room) * s, (window.1 - 2. * room) * s);
    let span = (g.spans_of(glass.width), g.rows_for(glass.height));
    let (r, _) = g.snap(glass, Some(span), (1, 1));
    ((r.x / s - room).round(), (r.y / s - room).round())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const WORK: Rect = Rect { x: 0., y: 0., width: 1920., height: 1080. };
    const DOCK: Rect = Rect { x: 656., y: 1003., width: 607., height: 62. };

    #[test]
    fn same_grid_as_the_interface() {
        // grid.test.ts: 1920 × 1080 with the dock below → 18 × 9, x0 32, y0 43.5, pitch 104.
        let g = metrics(WORK, 1., Some(DOCK), 88.);
        assert_eq!((g.cols, g.rows, g.pitch, g.x0, g.y0), (18, 9, 104., 32., 43.5));
        assert_eq!(g.span(4), 400.);
        let big = metrics(Rect::new(0., 0., 2880., 1620.), 1.5, Some(Rect::new(984., 1504., 910., 93.)), 88.);
        assert_eq!((big.cols, big.pitch), (18, 156.));
    }

    #[test]
    fn snaps_to_the_nearest_cells_inside_the_grid() {
        let g = metrics(WORK, 1., Some(DOCK), 88.);
        let (r, cells) = g.snap(Rect::new(35., 84., 398., 290.), None, CONTAINER_MIN);
        assert_eq!(cells, (0, 0, 4, 3));
        assert_eq!((r.x, r.y, r.width, r.height), (32., 44., 400., 296.));
        let (_, cells) = g.snap(Rect::new(5000., 5000., 400., 200.), None, CONTAINER_MIN);
        assert_eq!(cells, (14, 7, 4, 2));
        let (_, cells) = g.snap(Rect::new(32., 44., 100., 60.), None, CONTAINER_MIN);
        assert_eq!((cells.2, cells.3), (3, 2), "never smaller than 3 × 2");
        let (_, cells) = g.snap(Rect::new(32., 44., 100., 60.), Some((2, 1)), (1, 1));
        assert_eq!((cells.2, cells.3), (2, 1), "a widget keeps its size");
        assert_eq!(g.rows_for(193.), 3);
        assert_eq!(g.rows_for(192.), 2);
    }

    #[test]
    fn fitted_heights_grow_by_whole_rows() {
        assert_eq!(whole_rows(150., 88.), 192.);
        assert_eq!(whole_rows(192., 88.), 192.);
        assert_eq!(whole_rows(193., 88.), 296.);
        assert_eq!(whole_rows(10., 88.), 88.);
    }

    #[test]
    fn reads_the_settings_and_the_old_sizing_mode() {
        let data = |look: Value| json!({"ui":{"look": look.to_string()}});
        let s = settings(&data(json!({"sizing":"adaptive"})));
        assert!(s.snap);
        assert_eq!(s.cell, 88.);
        assert!(s.fits("any"), "before the grid, Adaptativo fits every container");
        let s = settings(&data(json!({"sizing":"adaptive","grid":{"snap":false,"cell":"compact","fit":["a"]}})));
        assert!(!s.snap);
        assert_eq!(s.cell, 72.);
        assert!(s.fits("a") && !s.fits("b"));
        assert!(!settings(&json!({})).fits("a"));
    }
}
