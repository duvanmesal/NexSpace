//! Separation between container windows (0.3.0-beta.2). Pure geometry, physical pixels, one monitor at a time.
//!
//! Every container has a *home*: the place the user gave it. The frames on screen are always computed again from
//! the homes, so a container pushed by a neighbour that grew returns when the neighbour shrinks, and solving twice
//! gives the same result (no repeated moves).
//!
//! Rules: containers that share a column (their widths overlap) keep their order and at least `gap` between them;
//! the ones in the way go down, in a chain. When the chain reaches the bottom it moves up instead. Position-locked
//! containers never move and nothing is placed over them.
use crate::placement::Rect;

/// Logical pixels between two containers of a column; the same as `ARRANGE_GAP` in engine/arrange.ts.
pub const GAP: f64 = 16.;

#[derive(Clone, Debug)]
pub struct Item {
    pub home: Rect,
    pub fixed: bool,
    /// The user put it over the dock's band: it may stay there.
    pub over_dock: bool,
}

#[derive(Debug)]
pub struct Solved {
    pub frames: Vec<Rect>,
    /// Containers that could not be separated from the others (no room left on the monitor).
    pub crowded: Vec<usize>,
}

const EPS: f64 = 0.51;

fn column(a: &Rect, b: &Rect) -> bool {
    a.x < b.x + b.width - EPS && b.x < a.x + a.width - EPS
}
fn collide(a: &Rect, b: &Rect, gap: f64) -> bool {
    column(a, b) && a.y < b.y + b.height + gap - EPS && b.y < a.y + a.height + gap - EPS
}
fn bottom(r: &Rect) -> f64 {
    r.y + r.height
}

/// Reading order of the movable containers (top to bottom); the list order breaks ties.
fn order(items: &[Item]) -> Vec<usize> {
    let mut ids: Vec<usize> = (0..items.len()).filter(|&i| !items[i].fixed).collect();
    ids.sort_by(|&a, &b| items[a].home.y.total_cmp(&items[b].home.y).then(a.cmp(&b)));
    ids
}

/// Area one container may use: the dock's band is avoided unless the user put the container there.
fn limits(item: &Item, area: Rect, free: Rect) -> (f64, f64) {
    let r = if item.over_dock { area } else { free };
    (r.y, bottom(&r))
}
/// Start frame of a container: inside the work area and, unless the user chose the dock's band, out of a vertical
/// dock's column (the free area is narrower than the work area only when the dock stands at a side).
fn start(item: &Item, area: Rect, free: Rect) -> Rect {
    if item.fixed {
        return item.home;
    }
    let mut r = item.home.fit(area);
    if !item.over_dock && r.width <= free.width + EPS {
        r.x = r.x.clamp(free.x, free.x + free.width - r.width);
    }
    r
}

/// Only pushes along the column. `None` when the containers of some column do not fit.
pub fn push(items: &[Item], area: Rect, free: Rect, gap: f64) -> Option<Vec<Rect>> {
    let mut out: Vec<Rect> = items.iter().map(|i| start(i, area, free)).collect();
    let ids = order(items);
    // Whether the container stays above this locked one (otherwise, below).
    let above = |i: usize, f: usize| items[i].home.y < items[f].home.y;
    let locked: Vec<usize> = (0..items.len()).filter(|&i| items[i].fixed).collect();
    for (n, &i) in ids.iter().enumerate() {
        let (top, _) = limits(&items[i], area, free);
        let mut y = out[i].y.max(top.min(bottom(&area) - out[i].height));
        for &f in &locked {
            if column(&out[i], &out[f]) && !above(i, f) {
                y = y.max(bottom(&out[f]) + gap);
            }
        }
        for &p in &ids[..n] {
            if column(&out[i], &out[p]) {
                y = y.max(bottom(&out[p]) + gap);
            }
        }
        out[i].y = y;
    }
    for n in (0..ids.len()).rev() {
        let i = ids[n];
        let (_, low) = limits(&items[i], area, free);
        let mut y = out[i].y.min(low - out[i].height);
        for &f in &locked {
            if column(&out[i], &out[f]) && above(i, f) {
                y = y.min(out[f].y - gap - out[i].height);
            }
        }
        for &s in &ids[n + 1..] {
            if column(&out[i], &out[s]) {
                y = y.min(out[s].y - gap - out[i].height);
            }
        }
        out[i].y = y;
    }
    for &i in &ids {
        if out[i].y < area.y - EPS || bottom(&out[i]) > bottom(&area) + EPS {
            return None;
        }
        if (0..out.len()).any(|j| j != i && collide(&out[i], &out[j], gap)) {
            return None;
        }
    }
    Some(out)
}

/// Nearest place to `home` where the frame touches nothing in `taken`.
fn nearest(home: Rect, taken: &[Rect], area: Rect, free: Rect, gap: f64) -> Option<Rect> {
    let start = home.fit(area);
    let clear = |r: &Rect| {
        r.x >= free.x - EPS && r.x + r.width <= free.x + free.width + EPS && r.y >= free.y - EPS && bottom(r) <= bottom(&free) + EPS
            && !taken.iter().any(|t| r.x < t.x + t.width + gap - EPS && t.x < r.x + r.width + gap - EPS && collide_y(r, t, gap))
    };
    let mut xs = vec![start.x, free.x + gap, free.x + free.width - gap - start.width, start.x.clamp(free.x, (free.x + free.width - start.width).max(free.x))];
    let mut ys = vec![start.y, free.y + gap, bottom(&free) - gap - start.height];
    for t in taken {
        xs.extend([t.x, t.x + t.width + gap, t.x - gap - start.width, t.x + t.width - start.width]);
        ys.extend([t.y, bottom(t) + gap, t.y - gap - start.height]);
    }
    let mut best: Option<(f64, Rect)> = None;
    for &x in &xs {
        for &y in &ys {
            let r = Rect::new(x, y, start.width, start.height);
            let d = (x - start.x).powi(2) + (y - start.y).powi(2);
            if clear(&r) && best.is_none_or(|(b, _)| d < b) {
                best = Some((d, r));
            }
        }
    }
    best.map(|b| b.1)
}
fn collide_y(a: &Rect, b: &Rect, gap: f64) -> bool {
    a.y < bottom(b) + gap - EPS && b.y < bottom(a) + gap - EPS
}

/// Frames without overlaps. First by pushing along the columns; if a column has no room left, the containers that
/// do not fit take the nearest free place; what fits nowhere stays where it was and is reported. `first` (the
/// container the user has just used) keeps its place over the others.
pub fn solve(items: &[Item], area: Rect, free: Rect, gap: f64, first: Option<usize>) -> Solved {
    if let Some(frames) = push(items, area, free, gap) {
        return Solved { frames, crowded: vec![] };
    }
    let mut frames: Vec<Rect> = items.iter().map(|i| start(i, area, free)).collect();
    let mut taken: Vec<Rect> = items.iter().filter(|i| i.fixed).map(|i| i.home).collect();
    let mut crowded = vec![];
    let mut ids = order(items);
    if let Some(at) = first.and_then(|f| ids.iter().position(|&i| i == f)) {
        let f = ids.remove(at);
        ids.insert(0, f);
    }
    for i in ids {
        let start = frames[i];
        let mut down = start;
        for _ in 0..items.len() + 1 {
            match taken.iter().find(|t| collide(&down, t, gap)) {
                Some(t) => down.y = bottom(t) + gap,
                None => break,
            }
        }
        let (_, low) = limits(&items[i], area, free);
        let fits = bottom(&down) <= low + EPS && !taken.iter().any(|t| collide(&down, t, gap));
        match if fits { Some(down) } else { nearest(start, &taken, area, free, gap) } {
            Some(r) => frames[i] = r,
            None => crowded.push(i),
        }
        taken.push(frames[i]);
    }
    Solved { frames, crowded }
}

/// Place of a container the user has just dropped. It goes under a neighbour when it was dropped over its lower
/// half, beside it when it only touched its edge, and to the nearest free place when it landed on a locked one;
/// otherwise it stays (the neighbours make room).
pub fn dropped(items: &[Item], at: usize, area: Rect, free: Rect, gap: f64) -> Rect {
    let mut me = items[at].home;
    let others: Vec<&Item> = items.iter().enumerate().filter(|(i, _)| *i != at).map(|(_, o)| o).collect();
    let touches = |r: &Rect| others.iter().any(|o| collide(r, &o.home, gap));
    if !touches(&me) {
        return me;
    }
    let edge = gap * 4.;
    let mut slides: Vec<f64> = others.iter().filter(|o| collide(&me, &o.home, gap))
        .flat_map(|o| [o.home.x + o.home.width + gap, o.home.x - gap - me.width])
        .filter(|x| (x - me.x).abs() <= edge).collect();
    slides.sort_by(|a, b| (a - me.x).abs().total_cmp(&(b - me.x).abs()));
    for x in slides {
        let r = Rect { x, ..me };
        if r.fit(area) == r && !touches(&r) {
            return r;
        }
    }
    let locked: Vec<Rect> = others.iter().filter(|o| o.fixed).map(|o| o.home).collect();
    if locked.iter().any(|l| collide(&me, l, gap)) {
        let all: Vec<Rect> = others.iter().map(|o| o.home).collect();
        return nearest(me, &all, area, free, gap).or_else(|| nearest(me, &locked, area, free, gap)).unwrap_or(me);
    }
    if let Some(o) = others.iter().filter(|o| collide(&me, &o.home, gap) && me.y >= o.home.y + o.home.height / 2.)
        .max_by(|a, b| bottom(&a.home).total_cmp(&bottom(&b.home)))
    {
        me.y = bottom(&o.home) + gap;
    }
    me
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Rect = Rect { x: 0., y: 0., width: 1920., height: 1040. };
    fn it(x: f64, y: f64, w: f64, h: f64) -> Item {
        Item { home: Rect::new(x, y, w, h), fixed: false, over_dock: false }
    }
    fn lock(x: f64, y: f64, w: f64, h: f64) -> Item {
        Item { home: Rect::new(x, y, w, h), fixed: true, over_dock: false }
    }
    fn ys(r: &[Rect]) -> Vec<f64> {
        r.iter().map(|r| r.y).collect()
    }
    fn run(items: &[Item]) -> Option<Vec<Rect>> {
        push(items, AREA, AREA, GAP)
    }

    #[test]
    fn growing_pushes_the_column_down_in_a_chain_and_shrinking_brings_it_back() {
        let at = |h| vec![it(20., 60., 400., h), it(20., 218., 400., 142.), it(20., 376., 400., 142.), it(500., 60., 400., 900.)];
        assert_eq!(ys(&run(&at(142.)).unwrap()), [60., 218., 376., 60.]);
        assert_eq!(ys(&run(&at(228.)).unwrap()), [60., 304., 462., 60.], "gap of 16 all along the chain, the other column stays");
        assert_eq!(ys(&run(&at(142.)).unwrap()), [60., 218., 376., 60.]);
    }

    #[test]
    fn solving_the_result_again_changes_nothing() {
        let first = run(&[it(20., 60., 400., 300.), it(60., 200., 400., 142.), it(20., 210., 300., 142.)]).unwrap();
        let again: Vec<Item> = first.iter().map(|r| it(r.x, r.y, r.width, r.height)).collect();
        assert_eq!(run(&again).unwrap(), first);
    }

    #[test]
    fn a_column_at_the_bottom_moves_up_and_never_leaves_the_work_area() {
        let r = run(&[it(20., 700., 400., 228.), it(20., 880., 400., 142.)]).unwrap();
        assert_eq!(ys(&r), [1040. - 142. - 16. - 228., 1040. - 142.]);
        assert!(run(&[it(20., 0., 400., 600.), it(20., 500., 400., 500.)]).is_none(), "a full column does not fit");
    }

    #[test]
    fn locked_containers_never_move_and_are_never_covered() {
        let r = run(&[it(20., 300., 400., 228.), lock(20., 500., 400., 142.)]).unwrap();
        assert_eq!(ys(&r), [500. - 16. - 228., 500.], "it goes up to stay above the locked one");
        assert!(run(&[it(20., 10., 400., 228.), lock(20., 200., 400., 142.)]).is_none());
        let s = solve(&[it(20., 10., 400., 228.), lock(20., 200., 400., 142.)], AREA, AREA, GAP, None);
        assert!(s.crowded.is_empty() && s.frames[1].y == 200. && !collide(&s.frames[0], &s.frames[1], GAP));
    }

    #[test]
    fn what_fits_nowhere_is_reported() {
        let full = Rect::new(0., 0., 500., 400.);
        let s = solve(&[lock(0., 0., 500., 300.), it(20., 100., 400., 200.)], full, full, GAP, None);
        assert_eq!(s.crowded, [1]);
        assert!(s.frames[1].y >= 0. && bottom(&s.frames[1]) <= 400.);
    }

    #[test]
    fn the_dock_band_is_avoided_unless_the_user_chose_it() {
        let free = Rect::new(0., 0., 1920., 940.);
        assert!(push(&[it(20., 700., 400., 240.)], AREA, free, GAP).unwrap()[0].y == 700.);
        assert_eq!(push(&[Item { over_dock: true, ..it(20., 880., 400., 142.) }], AREA, free, GAP).unwrap()[0].y, 880.);
        let r = push(&[it(20., 500., 400., 300.), it(20., 700., 400., 142.)], AREA, free, GAP).unwrap();
        assert!(bottom(&r[1]) <= 940.);
    }

    #[test]
    fn a_vertical_dock_pushes_containers_sideways_out_of_its_column() {
        // Dock column at the right edge: free area ends at x = 1820.
        let free = Rect::new(0., 0., 1820., 1040.);
        let r = push(&[it(1600., 100., 400., 300.), it(20., 100., 400., 300.)], AREA, free, GAP).unwrap();
        assert_eq!(r[0].x, 1420., "it moves left until it clears the dock");
        assert_eq!(r[1].x, 20., "the others stay");
        assert_eq!(push(&[Item { over_dock: true, ..it(1500., 100., 400., 300.) }], AREA, free, GAP).unwrap()[0].x, 1500., "chosen by the user: it stays");
        let r = push(&[lock(1500., 100., 400., 300.)], AREA, free, GAP).unwrap();
        assert_eq!(r[0].x, 1500., "a locked one never moves");
        // Dock at the left edge, and two containers that end in the same column after moving: they stack.
        let left = Rect::new(100., 0., 1820., 1040.);
        let r = push(&[it(0., 100., 400., 300.), it(100., 200., 400., 300.)], AREA, left, GAP).unwrap();
        assert!(r.iter().all(|r| r.x >= 100.) && !collide(&r[0], &r[1], GAP));
    }
    #[test]
    fn dropping_goes_below_beside_or_keeps_its_place() {
        let d = |a: Item| dropped(&[it(100., 100., 400., 300.), a], 1, AREA, AREA, GAP);
        assert_eq!(d(it(100., 350., 400., 142.)).y, 416., "over the lower half: below");
        assert_eq!(d(it(100., 110., 400., 142.)).y, 110., "over the upper half: the other one makes room");
        assert_eq!(d(it(480., 110., 400., 142.)).x, 516., "a touch on the edge: beside");
        let l = dropped(&[lock(100., 100., 400., 300.), it(120., 120., 400., 142.)], 1, AREA, AREA, GAP);
        assert!(!collide(&l, &Rect::new(100., 100., 400., 300.), GAP));
    }
}
