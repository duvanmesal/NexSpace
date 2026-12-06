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
 */
export function planPages(total: number, area: Area, mode: ViewMode, density: Density | DensitySpec): PagePlan {
  const count = whole(total);
  const full = gridCapacity(area, mode, density);
  if (count <= full.perPage) return { ...full, pages: 1, showPager: false };
  const reduced = gridCapacity({ width: area.width, height: whole(area.height) - PAGER_HEIGHT }, mode, density);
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

/** Equal-sized slots for the standard container; the host scales these logical values per monitor. */
export const STANDARD_SIZE = { width: 400, height: 288 } as const;

/** Smallest height an adaptive container may take (header, one row and its margins stay usable). */
export const MIN_FIT_HEIGHT = 132;

/**
 * Liquid Glass 3.2 · adaptive height. Returns the logical window height that shows exactly the rows in use, or
 * `null` when the container keeps its frame height:
 * - more than one page: every page but the last is full, so the frame height is kept and paging never jumps;
 * - empty container: the empty state needs the room.
 * `chrome` is everything that is not the item area (header, borders, paddings), measured by the panel.
 */
export function fitHeight(total: number, plan: PagePlan, mode: ViewMode, spec: DensitySpec, chrome: number, frame: number): number | null {
  const count = whole(total);
  if (count === 0 || plan.pages > 1) return null;
  const rows = mode === "list" ? count : Math.ceil(count / Math.max(1, plan.cols));
  const cell = mode === "list" ? spec.rowH : spec.tileH;
  const content = rows * cell + Math.max(0, rows - 1) * spec.gap;
  const wanted = Math.ceil(chrome + content);
  return Math.min(whole(frame) || wanted, Math.max(MIN_FIT_HEIGHT, wanted));
}
