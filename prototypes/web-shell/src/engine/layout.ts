/**
 * Pure layout maths for container pages. No DOM, no React: everything here is deterministic so it can be
 * unit-tested with `node --test`. All sizes are CSS (logical) pixels, which makes the result independent of
 * the monitor scale: Windows reports the same logical size whatever the DPI.
 */
export type ViewMode = "grid" | "list";
export type Density = "compact" | "comfortable" | "large";

export interface DensitySpec {
  /** Minimum tile width; the real width stretches to fill the row. */
  tileMinW: number;
  tileH: number;
  rowH: number;
  /** Icon edge. */
  art: number;
  gap: number;
}

export const DENSITY: Record<Density, DensitySpec> = {
  compact: { tileMinW: 72, tileH: 70, rowH: 30, art: 28, gap: 4 },
  comfortable: { tileMinW: 84, tileH: 80, rowH: 34, art: 32, gap: 6 },
  large: { tileMinW: 106, tileH: 100, rowH: 42, art: 44, gap: 8 },
};

/** Height reserved for the page indicator when more than one page exists. */
export const PAGER_HEIGHT = 38;

export interface Area {
  width: number;
  height: number;
}
export interface Capacity {
  cols: number;
  rows: number;
  perPage: number;
}
export interface PagePlan extends Capacity {
  pages: number;
  /** True when the items do not fit on one page, so the pager must be drawn. */
  showPager: boolean;
}

const whole = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/** How many items fit in `area` when no pager is shown. Always at least one slot. */
export function gridCapacity(area: Area, mode: ViewMode, density: Density | DensitySpec): Capacity {
  const d = typeof density === "string" ? DENSITY[density] : density;
  const width = whole(area.width);
  const height = whole(area.height);
  const cols = mode === "list" ? 1 : Math.max(1, Math.floor((width + d.gap) / (d.tileMinW + d.gap)));
  const cell = mode === "list" ? d.rowH : d.tileH;
  const rows = Math.max(1, Math.floor((height + d.gap) / (cell + d.gap)));
  return { cols, rows, perPage: cols * rows };
}

/**
 * The page plan for `total` items. If everything fits there is a single page and no pager. Otherwise the
 * pager steals `PAGER_HEIGHT` and the capacity is recomputed, so the visible grid never overflows.
 * `maxRows` is the limit the user chose for an adaptive container.
 */
export function planPages(total: number, area: Area, mode: ViewMode, density: Density | DensitySpec, maxRows = Infinity): PagePlan {
  const count = whole(total);
  const capped = (c: Capacity): Capacity => (c.rows > maxRows ? { cols: c.cols, rows: maxRows, perPage: c.cols * maxRows } : c);
  const full = capped(gridCapacity(area, mode, density));
  if (count <= full.perPage) return { ...full, pages: 1, showPager: false };
  const reduced = capped(gridCapacity({ width: area.width, height: whole(area.height) - PAGER_HEIGHT }, mode, density));
  return { ...reduced, pages: Math.ceil(count / reduced.perPage), showPager: true };
}

export const pageCount = (total: number, perPage: number) => Math.max(1, Math.ceil(whole(total) / Math.max(1, whole(perPage))));
export const clampPage = (page: number, pages: number) => Math.min(Math.max(0, whole(page)), Math.max(1, pages) - 1);
export const pageStart = (page: number, perPage: number) => whole(page) * Math.max(1, whole(perPage));
export const pageOfIndex = (index: number, perPage: number) => Math.floor(whole(index) / Math.max(1, whole(perPage)));

/** After a resize, keep showing the page that contains what the user was looking at first. */
export const rebasePage = (firstVisibleIndex: number, newPerPage: number) => pageOfIndex(firstVisibleIndex, newPerPage);

/**
 * Final absolute index after dropping the item at `from` before/after the item currently at `target`.
 * The server removes the item first and then inserts it, so moving forward shifts the slot back by one.
 */
export function dropIndex(from: number, target: number, after: boolean): number {
  const slot = after ? target + 1 : target;
  return from < slot ? slot - 1 : slot;
}

/** Page after the list changed (item removed or page size changed): never beyond the last page. */
export const pageAfterChange = (page: number, total: number, perPage: number) => clampPage(page, pageCount(total, perPage));

/** Maps a wheel event to a page step, or 0 when it should be ignored (tiny or mostly vertical scroll on one page). */
export function wheelStep(deltaX: number, deltaY: number, pages: number, threshold = 24): -1 | 0 | 1 {
  if (pages <= 1) return 0;
  const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
  if (Math.abs(delta) < threshold) return 0;
  return delta > 0 ? 1 : -1;
}

/** "1 / 3" */
export const pageLabel = (page: number, pages: number) => `${page + 1} / ${pages}`;
/**
 * Page dots shown under a container: all of them up to `max`, otherwise a window of `max` around the current page.
 * The end dots of a window are drawn smaller when there are more pages beyond them («edge»), so the footer never
 * fills up and the counter always fits on one line.
 */
export function dotWindow(current: number, pages: number, max = 5): Array<{ page: number; edge: boolean }> {
  if (pages <= max) return Array.from({ length: pages }, (_, page) => ({ page, edge: false }));
  const first = Math.min(Math.max(0, current - Math.floor(max / 2)), pages - max);
  return Array.from({ length: max }, (_, i) => {
    const page = first + i;
    return { page, edge: (i === 0 && page > 0) || (i === max - 1 && page < pages - 1) };
  });
}

/** Equal-sized slots for the standard container; the host scales these logical values per monitor. */
export const STANDARD_SIZE = { width: 400, height: 288 } as const;

/** Smallest height an adaptive container may take (header, one row and its margins stay usable). */
export const MIN_FIT_HEIGHT = 132;

/** Height of one more row (physical scale is applied by the host). */
export const rowPitch = (mode: ViewMode, spec: DensitySpec) => (mode === "list" ? spec.rowH : spec.tileH) + spec.gap;

/**
 * Adaptive height: the logical window height that shows every item on one page, or `maxRows` rows and the pager
 * when they need more, whatever the current size is. `null` for an empty container (its empty state uses the frame). Whether the screen has that room is the
 * host's answer, never a limit assumed here. `chrome` is everything that is not the item area, measured.
 */
export function fitHeight(total: number, width: number, mode: ViewMode, spec: DensitySpec, chrome: number, maxRows = Infinity): number | null {
  const rows = fitRows(total, width, mode, spec);
  if (rows === 0) return null;
  const pager = rows > maxRows ? PAGER_HEIGHT : 0;
  return Math.max(MIN_FIT_HEIGHT, Math.ceil(chrome + Math.min(rows, maxRows) * rowPitch(mode, spec) - spec.gap + pager));
}
/** Rows that all the items take at this width. */
export const fitRows = (total: number, width: number, mode: ViewMode, spec: DensitySpec) =>
  Math.ceil(whole(total) / gridCapacity({ width, height: 0 }, mode, spec).cols);

/** Answer of the host to a height: less than `wanted` means that the screen has no more room. */
export interface Grant {
  wanted: number;
  granted: number;
}
/**
 * Height the pages of an adaptive container are computed from. Until the host answers, everything is expected to
 * fit on one page, unless the last answer already was "no more room" for less than this.
 */
export function fitArea(wanted: number, grant: Grant | undefined, chrome: number): number {
  if (!grant) return wanted - chrome;
  const full = grant.granted >= grant.wanted - 0.5;
  if (full) return wanted - chrome; // it all fitted: whatever comes next is asked to the host first
  return Math.min(wanted, grant.granted) - chrome;
}
