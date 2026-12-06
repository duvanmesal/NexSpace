/**
 * Liquid Glass 3.2 · desktop arrangement of the container windows. Pure: no DOM, testable with `node --test`.
 *
 * The plan only moves windows (top-left corners, physical pixels). It never resizes them, never moves locked
 * containers and never touches the items inside a container. Each container stays on its own monitor.
 * Layout: columns along the left and right edges of the work area (the centre stays free, as in the approved
 * reference), the dock's band is reserved, locked containers are obstacles, and the current reading order
 * (left to right, top to bottom) is kept.
 */
export type Box = [number, number, number, number]; // x, y, width, height

export interface Screen {
  key: string;
  work: Box;
  scale: number;
  primary?: boolean;
}
export interface Placed {
  id: string;
  name?: string;
  rect: Box;
  monitor: string;
  locked: boolean;
}
export interface Geometry {
  monitors: Screen[];
  dock: Box | null;
  groups: Placed[];
}
export interface Move {
  id: string;
  x: number;
  y: number;
}
export interface ArrangePlan {
  moves: Move[];
  /** Containers whose position changes by more than 2 px. */
  changed: number;
  /** Containers that did not fit without overlapping (they are cascaded and reported). */
  overflow: number;
  /** Final frames, for the preview. */
  frames: Record<string, Box>;
}

export const ARRANGE_MARGIN = 20; // logical px from the work-area edge
export const ARRANGE_GAP = 16; // logical px between containers and around the dock

const right = (b: Box) => b[0] + b[2];
const bottom = (b: Box) => b[1] + b[3];
export const overlaps = (a: Box, b: Box) => a[0] < right(b) && b[0] < right(a) && a[1] < bottom(b) && b[1] < bottom(a);
const inflate = (b: Box, d: number): Box => [b[0] - d, b[1] - d, b[2] + 2 * d, b[3] + 2 * d];
const centre = (b: Box): [number, number] => [b[0] + b[2] / 2, b[1] + b[3] / 2];

/** Usable area of one monitor: margins, minus the band the dock occupies on that monitor. */
export function usable(screen: Screen, dock: Box | null): Box {
  const m = ARRANGE_MARGIN * screen.scale;
  const g = ARRANGE_GAP * screen.scale;
  let [x, y, w, h] = screen.work;
  x += m;
  y += m;
  w -= 2 * m;
  h -= 2 * m;
  if (dock && overlaps(dock, screen.work)) {
    const [cx, cy] = centre(dock);
    const [wx, wy] = centre(screen.work);
    if (dock[2] >= dock[3]) {
      // Horizontal dock: reserve its band at the edge it sits on.
      if (cy >= wy) h = Math.min(h, dock[1] - g - y);
      else {
        const top = bottom(dock) + g;
        h -= Math.max(0, top - y);
        y = Math.max(y, top);
      }
    } else if (cx <= wx) {
      const left = right(dock) + g;
      w -= Math.max(0, left - x);
      x = Math.max(x, left);
    } else w = Math.min(w, dock[0] - g - x);
  }
  return [x, y, Math.max(0, w), Math.max(0, h)];
}

/**
 * Order of the current layout in the plan's own column sequence (left 1, right 1, left 2…): the side is the half
 * the container's centre is on, the column its distance from that edge, then top to bottom. Arranging an
 * arranged desktop therefore changes nothing.
 */
function readingOrder(groups: Placed[], area: Box) {
  const band = Math.max(1, area[2] / 8);
  const key = (g: Placed) => {
    const leftSide = centre(g.rect)[0] < area[0] + area[2] / 2;
    const distance = leftSide ? g.rect[0] - area[0] : right(area) - right(g.rect);
    return Math.max(0, Math.floor(distance / band)) * 2 + (leftSide ? 0 : 1);
  };
  return [...groups].sort((a, b) => key(a) - key(b) || a.rect[1] - b.rect[1] || a.id.localeCompare(b.id));
}

/** Plans the arrangement of every unlocked visible container. Deterministic for the same input. */
export function planArrangement(geo: Geometry): ArrangePlan {
  const moves: Move[] = [];
  const frames: Record<string, Box> = {};
  let overflow = 0;
  for (const g of geo.groups) frames[g.id] = g.rect;
  const primary = geo.monitors.find((m) => m.primary) ?? geo.monitors[0];
  for (const screen of geo.monitors) {
    const mine = geo.groups.filter((g) => (geo.monitors.some((m) => m.key === g.monitor) ? g.monitor : primary?.key) === screen.key);
    const free = mine.filter((g) => !g.locked);
    if (!free.length) continue;
    const area = usable(screen, geo.dock);
    const gap = ARRANGE_GAP * screen.scale;
    const obstacles = mine.filter((g) => g.locked).map((g) => inflate(g.rect, gap / 2));
    const order = readingOrder(free, area);

    // Columns needed if every container stacked as tall as possible, at least two (left and right) when there are
    // two or more containers, so the centre of the desktop stays free.
    let perColumn = 0;
    for (let used = 0; perColumn < order.length; perColumn++) {
      used += order[perColumn].rect[3] + (perColumn ? gap : 0);
      if (used > area[3]) break;
    }
    perColumn = Math.max(1, perColumn);
    const columns = Math.max(Math.ceil(order.length / perColumn), Math.min(order.length, 2));
    const share = Math.ceil(order.length / columns);

    // Column k alternates sides: 0 → left, 1 → right, 2 → second from the left…
    const placedBoxes: Box[] = [...obstacles];
    let leftEdge = area[0];
    let rightEdge = right(area);
    let queue = [...order];
    for (let k = 0; queue.length && k < columns + order.length; k++) {
      const fromLeft = k % 2 === 0;
      const members = queue.slice(0, k < columns ? share : queue.length);
      const width = Math.max(...members.map((g) => g.rect[2]));
      if (rightEdge - leftEdge < width) break;
      const x = fromLeft ? leftEdge : rightEdge - width;
      let y = area[1];
      const taken: Placed[] = [];
      for (const g of members) {
        let box: Box = [fromLeft ? x : rightEdge - g.rect[2], y, g.rect[2], g.rect[3]];
        // Slide below any obstacle in the way.
        for (let guard = 0; guard < 50; guard++) {
          const hit = placedBoxes.find((o) => overlaps(o, box));
          if (!hit) break;
          box = [box[0], bottom(hit) + gap / 2, box[2], box[3]];
        }
        if (bottom(box) > bottom(area) + 0.5) break;
        placedBoxes.push(box);
        frames[g.id] = box;
        moves.push({ id: g.id, x: Math.round(box[0]), y: Math.round(box[1]) });
        taken.push(g);
        y = bottom(box) + gap;
      }
      queue = queue.filter((g) => !taken.includes(g));
      if (fromLeft) leftEdge = x + width + gap;
      else rightEdge = x - gap;
    }
    // What did not fit is cascaded from the top-left of the free band and reported.
    queue.forEach((g, i) => {
      const step = 28 * screen.scale * i;
      const box: Box = [Math.min(area[0] + step, right(area) - g.rect[2]), Math.min(area[1] + step, bottom(area) - g.rect[3]), g.rect[2], g.rect[3]];
      frames[g.id] = box;
      moves.push({ id: g.id, x: Math.round(box[0]), y: Math.round(box[1]) });
      overflow++;
    });
  }
  const before = new Map(geo.groups.map((g) => [g.id, g.rect]));
  const changed = moves.filter((m) => {
    const r = before.get(m.id)!;
    return Math.abs(r[0] - m.x) > 2 || Math.abs(r[1] - m.y) > 2;
  }).length;
  return { moves, changed, overflow, frames };
}

/** The moves that put every container back where it was (undo of the last arrangement). */
export const undoMoves = (geo: Geometry): Move[] =>
  geo.groups.filter((g) => !g.locked).map((g) => ({ id: g.id, x: Math.round(g.rect[0]), y: Math.round(g.rect[1]) }));
