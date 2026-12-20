/**
 * ADR-032 · Organizador en cuadrícula. Pure: no DOM, testable with `node --test`.
 *
 * Every monitor has one grid over its work area (minus the dock's band and a margin of at least 20 px): cells of 88
 * logical px with 16 px between them («Normales»), centred in what is left. A span of n cells measures n·88 + (n−1)·16,
 * so a standard container of 4 columns keeps its 400 px. Every piece (container, organizer, widget, player) is a
 * rectangle of whole cells. The same rules live in `src-tauri/src/grid.rs` for the snap when a piece is dropped.
 *
 * Coordinates are in the space of the input (physical px with `scale`, or logical px with scale 1).
 */
import { usable, type Box, type Screen } from "./arrange.ts";

export type CellSize = "compact" | "normal" | "large";
export const CELL_SIZES: CellSize[] = ["compact", "normal", "large"];
export const CELL_PX: Record<CellSize, number> = { compact: 72, normal: 88, large: 104 };
export const CELL_NAMES: Record<CellSize, string> = { compact: "Compactas", normal: "Normales", large: "Amplias" };
export const GRID_GAP = 16;

export type FreeMode = "auto" | "manual" | "none";
export const FREE_MODES: FreeMode[] = ["auto", "manual", "none"];

/** The grid settings, part of the appearance document (`look.grid`). Monitor keys as the host names them. */
export interface GridLook {
  /** «Encajar en la cuadrícula»: pieces snap when they are dropped. */
  snap: boolean;
  cell: CellSize;
  free: FreeMode;
  /** «A mano»: the free columns of each monitor (first, last), in cells of the current size. */
  freeCols: Record<string, [number, number]>;
  /** Reserved cells of each monitor as [column, row]; a monitor without an entry reserves its first column. */
  reserved: Record<string, [number, number][]>;
  /** Containers whose height follows their items («Ajustar al contenido»), by id. */
  fit: string[];
  /** The card after the update: not shown yet, or answered. */
  intro: "pending" | "done";
  /** The guide of the organize mode was seen. */
  guide: boolean;
}

export const DEFAULT_GRID: GridLook = { snap: true, cell: "normal", free: "auto", freeCols: {}, reserved: {}, fit: [], intro: "pending", guide: false };

const isKey = (k: string) => typeof k === "string" && k.length > 0 && k.length <= 200;
const int = (v: unknown, max = 400) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

export function normalizeGrid(raw: unknown): GridLook {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const freeCols: Record<string, [number, number]> = {};
  if (r.freeCols && typeof r.freeCols === "object") {
    for (const [k, v] of Object.entries(r.freeCols as Record<string, unknown>).slice(0, 16)) {
      if (!isKey(k) || !Array.isArray(v)) continue;
      const a = int(v[0]), b = int(v[1]);
      if (a !== null && b !== null && a <= b) freeCols[k] = [a, b];
    }
  }
  const reserved: Record<string, [number, number][]> = {};
  if (r.reserved && typeof r.reserved === "object") {
    for (const [k, v] of Object.entries(r.reserved as Record<string, unknown>).slice(0, 16)) {
      if (!isKey(k) || !Array.isArray(v)) continue;
      const cells: [number, number][] = [];
      for (const cell of v.slice(0, 2000)) {
        if (!Array.isArray(cell)) continue;
        const c = int(cell[0]), w = int(cell[1]);
        if (c !== null && w !== null && !cells.some(([x, y]) => x === c && y === w)) cells.push([c, w]);
      }
      reserved[k] = cells;
    }
  }
  const fit = Array.isArray(r.fit) ? [...new Set(r.fit.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200))].slice(0, 500) : [];
  return {
    snap: typeof r.snap === "boolean" ? r.snap : DEFAULT_GRID.snap,
    cell: CELL_SIZES.includes(r.cell as CellSize) ? (r.cell as CellSize) : DEFAULT_GRID.cell,
    free: FREE_MODES.includes(r.free as FreeMode) ? (r.free as FreeMode) : DEFAULT_GRID.free,
    freeCols,
    reserved,
    fit,
    intro: r.intro === "done" ? "done" : "pending",
    guide: r.guide === true,
  };
}

/** One monitor's grid: the top-left of cell (0, 0), how many cells fit and their size, all in the input's units. */
export interface GridMetrics {
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  cell: number;
  gap: number;
  pitch: number;
}

export function gridMetrics(screen: Screen, dock: Box | null, cell: CellSize = "normal"): GridMetrics {
  const [x, y, w, h] = usable(screen, dock);
  const size = CELL_PX[cell] * screen.scale;
  const gap = GRID_GAP * screen.scale;
  const pitch = size + gap;
  const cols = Math.max(1, Math.floor((w + gap) / pitch));
  const rows = Math.max(1, Math.floor((h + gap) / pitch));
  return { x0: x + (w - (cols * pitch - gap)) / 2, y0: y + (h - (rows * pitch - gap)) / 2, cols, rows, cell: size, gap, pitch };
}

/** Length of n cells. */
export const span = (m: GridMetrics, n: number) => n * m.cell + (n - 1) * m.gap;
/** How many cells a length takes, rounded to the nearest (at least one). */
export const spansOf = (m: GridMetrics, px: number) => Math.max(1, Math.round((px + m.gap) / m.pitch));
/** How many rows a height needs, rounded up: «Ajustar al contenido» grows by whole rows. */
export const rowsFor = (m: GridMetrics, px: number) => Math.max(1, Math.ceil((px + m.gap) / m.pitch - 1e-6));

/** A rectangle of whole cells: column, row, width and height in cells. */
export type Cells = [number, number, number, number];

export const cellBox = (m: GridMetrics, [c, r, w, h]: Cells): Box => [m.x0 + c * m.pitch, m.y0 + r * m.pitch, span(m, w), span(m, h)];

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The nearest whole cells for a rectangle; with `size` the size in cells is kept and only the place snaps. */
export function snapCells(m: GridMetrics, b: Box, size?: [number, number]): Cells {
  const w = clamp(size ? size[0] : spansOf(m, b[2]), 1, m.cols);
  const h = clamp(size ? size[1] : spansOf(m, b[3]), 1, m.rows);
  const c = clamp(Math.round((b[0] - m.x0) / m.pitch), 0, m.cols - w);
  const r = clamp(Math.round((b[1] - m.y0) / m.pitch), 0, m.rows - h);
  return [c, r, w, h];
}

export const cellsOverlap = (a: Cells, b: Cells) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

// ── Sizes of every piece, in cells ──

/** Desktop widgets: their sizes, the first is the default (ADR-032 §3). */
export type DeskKind = "clock" | "timer" | "stats" | "links" | "note";
export const DESK_SIZES: Record<DeskKind, [number, number][]> = {
  clock: [[4, 1], [2, 1], [4, 2], [2, 2], [4, 3]],
  timer: [[4, 1], [2, 1], [2, 2]],
  stats: [[4, 2], [2, 2], [4, 1]],
  links: [[4, 2], [4, 3], [4, 1], [1, 4]],
  note: [[4, 2], [2, 2], [4, 3]],
};
export const sizeName = ([w, h]: [number, number]) => `${w} × ${h}`;
export function deskSize(kind: DeskKind, raw: unknown): [number, number] {
  const sizes = DESK_SIZES[kind];
  if (Array.isArray(raw)) {
    const hit = sizes.find(([w, h]) => w === raw[0] && h === raw[1]);
    if (hit) return hit;
  }
  return sizes[0];
}

/** Player forms: the span each one takes and its glass inside it (logical px), anchored at the top-left. */
export type PlayerForm = "actual" | "pill" | "card" | "lyrics" | "disc" | "column";
export const PLAYER_CELLS: Record<PlayerForm, [number, number]> = { pill: [3, 1], actual: [4, 2], disc: [2, 2], card: [2, 3], lyrics: [4, 3], column: [1, 4] };
/** Glass heights that stay shorter than their span: the pill is one line, Actual has no third line. */
const PLAYER_SHORT: Partial<Record<PlayerForm, number>> = { pill: 60, actual: 148 };
export function playerGlass(form: PlayerForm, cell: CellSize = "normal"): { w: number; h: number } {
  const m = { cell: CELL_PX[cell], gap: GRID_GAP } as GridMetrics;
  const [w, h] = PLAYER_CELLS[form];
  return { w: span(m, w), h: Math.min(PLAYER_SHORT[form] ?? Infinity, span(m, h)) };
}

/** Container sizes offered in its menu: up to 8 × 6, at least 3 × 2. The standard one is 4 × 3. */
export const CONTAINER_MIN: [number, number] = [3, 2];
export const CONTAINER_MAX: [number, number] = [8, 6];
export const CONTAINER_STANDARD: [number, number] = [4, 3];

// ── Free zone from the wallpaper sample ──

/**
 * The columns of the wallpaper that stand out (light plus contrast) clearly above the rest, from the 48 × 27 sample
 * («Colores del fondo de pantalla»; read only, never kept). Null when nothing stands out or most of it does.
 * Returns the grid columns that cover that part of the screen.
 */
export function freeZone(pixels: ArrayLike<number>, sw: number, sh: number, m: GridMetrics, screen: Box, order: "bgra" | "rgba" = "bgra"): [number, number] | null {
  if (sw < 4 || sh < 2 || pixels.length < sw * sh * 4) return null;
  const [ri, bi] = order === "bgra" ? [2, 0] : [0, 2];
  const score: number[] = [];
  for (let x = 0; x < sw; x++) {
    let sum = 0, sq = 0;
    for (let y = 0; y < sh; y++) {
      const i = (y * sw + x) * 4;
      const l = (0.2126 * pixels[i + ri] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + bi]) / 255;
      sum += l;
      sq += l * l;
    }
    const mean = sum / sh;
    score.push(mean + Math.sqrt(Math.max(0, sq / sh - mean * mean)));
  }
  const sorted = [...score].sort((a, b) => a - b);
  const base = sorted[Math.floor(sw / 2)];
  const top = sorted[sw - 1];
  if (top - base < 0.08) return null;
  const peak = score.indexOf(top);
  const limit = base + (top - base) * 0.35;
  let a = peak, b = peak;
  while (a > 0 && score[a - 1] >= limit) a--;
  while (b < sw - 1 && score[b + 1] >= limit) b++;
  if ((b - a + 1) / sw > 0.6) return null;
  const left = screen[0] + (a / sw) * screen[2];
  const right = screen[0] + ((b + 1) / sw) * screen[2];
  const c0 = clamp(Math.floor((left - m.x0) / m.pitch), 0, m.cols - 1);
  const c1 = clamp(Math.ceil((right - m.x0 - m.cell) / m.pitch), c0, m.cols - 1);
  return [c0, c1];
}

// ── Pieces and arrangement ──

export type PieceKind = "container" | "organizer" | "widget" | "player";
export interface Piece {
  id: string;
  kind: PieceKind;
  name: string;
  /** Where it is now, in cells (already snapped). */
  at: Cells;
  locked?: boolean;
  /** Other sizes it may take when an arrangement has no room for the current one (widgets: their small sizes). */
  sizes?: [number, number][];
}

/** Cells nobody may be placed in by an arrangement: the reserved cells and the free zone. */
export interface Blocked {
  reserved: [number, number][];
  free: [number, number] | null;
}

/** The reserved cells of a monitor: its own list, or its first column. */
export function reservedOf(g: GridLook, key: string, m: GridMetrics): [number, number][] {
  const own = g.reserved[key];
  if (own) return own.filter(([c, r]) => c < m.cols && r < m.rows);
  return Array.from({ length: m.rows }, (_, r) => [0, r] as [number, number]);
}

class Occupancy {
  private cells: Uint8Array;
  private m: GridMetrics;
  constructor(m: GridMetrics) {
    this.m = m;
    this.cells = new Uint8Array(m.cols * m.rows);
  }
  mark([c, r, w, h]: Cells, v = 1) {
    for (let x = c; x < c + w; x++) for (let y = r; y < r + h; y++) if (x >= 0 && y >= 0 && x < this.m.cols && y < this.m.rows) this.cells[y * this.m.cols + x] = v;
  }
  free([c, r, w, h]: Cells) {
    if (c < 0 || r < 0 || c + w > this.m.cols || r + h > this.m.rows) return false;
    for (let x = c; x < c + w; x++) for (let y = r; y < r + h; y++) if (this.cells[y * this.m.cols + x]) return false;
    return true;
  }
}

function base(m: GridMetrics, blocked: Blocked, fixed: Piece[], keepFree = true) {
  const o = new Occupancy(m);
  for (const [c, r] of blocked.reserved) o.mark([c, r, 1, 1]);
  if (keepFree && blocked.free) o.mark([blocked.free[0], 0, blocked.free[1] - blocked.free[0] + 1, m.rows]);
  for (const p of fixed) o.mark(p.at);
  return o;
}

export type Proposal = "columns" | "right" | "left";
export const PROPOSALS: { id: Proposal; name: string; text: string }[] = [
  { id: "columns", name: "Columnas", text: "Contenedores a los lados, widgets alineados debajo de ellos." },
  { id: "right", name: "Todo a la derecha", text: "Deja libre la parte izquierda; los widgets pequeños hacen una tira." },
  { id: "left", name: "Todo a la izquierda", text: "Deja libre la parte derecha; los widgets pequeños hacen una tira." },
];

export interface Arrangement {
  ok: boolean;
  /** Why it does not fit (shown under a disabled proposal). */
  reason?: string;
  at: Record<string, Cells>;
}

/** Big pieces first, then by reading order; ties by id: the same input gives the same plan. */
function order(pieces: Piece[]) {
  const big = (p: Piece) => (p.kind === "container" || p.kind === "organizer" ? 0 : 1);
  return [...pieces].sort((a, b) => big(a) - big(b) || a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.id.localeCompare(b.id));
}

/** First place from one edge, column band by column band, top to bottom. */
function pack(m: GridMetrics, o: Occupancy, p: Piece, edge: "left" | "right", limit: [number, number]): Cells | null {
  const sizes: [number, number][] = [[p.at[2], p.at[3]], ...(p.sizes ?? []).filter(([w, h]) => w !== p.at[2] || h !== p.at[3])];
  for (const [w, h] of sizes) {
    const cs: number[] = [];
    if (edge === "left") for (let c = limit[0]; c + w - 1 <= limit[1]; c++) cs.push(c);
    else for (let c = limit[1] - w + 1; c >= limit[0]; c--) cs.push(c);
    for (const c of cs) for (let r = 0; r + h <= m.rows; r++) {
      const cand: Cells = [c, r, w, h];
      if (o.free(cand)) return cand;
    }
  }
  return null;
}

export function propose(m: GridMetrics, pieces: Piece[], blocked: Blocked, plan: Proposal): Arrangement {
  const fixed = pieces.filter((p) => p.locked);
  const o = base(m, blocked, fixed);
  const at: Record<string, Cells> = {};
  for (const p of fixed) at[p.id] = p.at;
  const free = blocked.free;
  const leftSide: [number, number] = [0, free ? free[0] - 1 : m.cols - 1];
  const rightSide: [number, number] = [free ? free[1] + 1 : 0, m.cols - 1];
  const middle = m.x0 + (m.cols * m.pitch) / 2;
  for (const p of order(pieces.filter((x) => !x.locked))) {
    let sides: ["left" | "right", [number, number]][];
    if (plan === "right") sides = [["right", rightSide]];
    else if (plan === "left") sides = [["left", leftSide]];
    else {
      const centre = m.x0 + (p.at[0] + p.at[2] / 2) * m.pitch;
      sides = centre < middle ? [["left", leftSide], ["right", rightSide]] : [["right", rightSide], ["left", leftSide]];
    }
    let spot: Cells | null = null;
    for (const [edge, limit] of sides) if (limit[0] <= limit[1] && (spot = pack(m, o, p, edge, limit))) break;
    if (!spot) return { ok: false, reason: free ? "No cabe: taparía el foco de tu fondo." : "No cabe en esta pantalla.", at: {} };
    o.mark(spot);
    at[p.id] = spot;
  }
  return { ok: true, at };
}

/**
 * After a piece is dropped by hand: whatever it covers moves to the nearest free place (nearest first, then up and
 * left), avoiding the reserved cells, the free zone if it can and locked pieces. The dropped piece stays where it
 * was put. Pieces with no room left keep their place (they will overlap) and are listed.
 */
export function settle(m: GridMetrics, pieces: Piece[], movedId: string, blocked: Blocked): { at: Record<string, Cells>; stuck: string[] } {
  const at: Record<string, Cells> = {};
  for (const p of pieces) at[p.id] = p.at;
  const moved = pieces.find((p) => p.id === movedId);
  const stuck: string[] = [];
  if (!moved) return { at, stuck };
  const hit = pieces.filter((p) => p.id !== movedId && !p.locked && cellsOverlap(p.at, moved.at));
  if (!hit.length) return { at, stuck };
  for (const p of hit) {
    const others = pieces.filter((q) => q.id !== p.id).map((q) => ({ ...q, at: at[q.id] }));
    let best: Cells | null = null;
    for (const keepFree of [true, false]) {
      const o = base(m, blocked, others, keepFree);
      let bestD = Infinity;
      for (let c = 0; c + p.at[2] <= m.cols; c++) for (let r = 0; r + p.at[3] <= m.rows; r++) {
        const cand: Cells = [c, r, p.at[2], p.at[3]];
        if (!o.free(cand)) continue;
        const d = Math.abs(c - p.at[0]) + Math.abs(r - p.at[1]);
        if (d < bestD) { bestD = d; best = cand; }
      }
      if (best) break;
    }
    if (best) at[p.id] = best;
    else stuck.push(p.id);
  }
  return { at, stuck };
}

/** The first free place for a new piece (reading order: top to bottom, left to right), avoiding blocked cells. */
export function firstFree(m: GridMetrics, pieces: Piece[], blocked: Blocked, size: [number, number]): Cells | null {
  const o = base(m, blocked, pieces);
  for (let c = 0; c + size[0] <= m.cols; c++) for (let r = 0; r + size[1] <= m.rows; r++) {
    const cand: Cells = [c, r, size[0], size[1]];
    if (o.free(cand)) return cand;
  }
  return null;
}

/** «Arriba a la izquierda», «abajo a la derecha»…: where a place is, in words. */
export function whereIs(m: GridMetrics, [c, r, w, h]: Cells) {
  const x = (c + w / 2) / m.cols, y = (r + h / 2) / m.rows;
  const v = y < 1 / 3 ? "arriba" : y > 2 / 3 ? "abajo" : "en el centro";
  const hz = x < 1 / 3 ? "a la izquierda" : x > 2 / 3 ? "a la derecha" : v === "en el centro" ? "" : "en el centro";
  return [v, hz].filter(Boolean).join(" ");
}
