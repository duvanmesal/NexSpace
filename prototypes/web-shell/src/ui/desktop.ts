import { invoke } from "@tauri-apps/api/core";
import { request, type Manifest } from "../bridge";
import type { Box } from "../engine/arrange";
import { normalizeLook, type Look } from "../engine/look";
import {
  DEFAULT_GRID, PLAYER_CELLS, cellBox, freeZone, gridMetrics, reservedOf, snapCells, settle, spansOf, rowsFor,
  type Blocked, type Cells, type GridLook, type GridMetrics, type Piece, type PlayerForm,
} from "../engine/grid";
import { listDeskWidgets, placeDeskWidget, DESK_WIDGETS, type DeskKind, type DeskPlaced } from "../widgets/desk";

/**
 * ADR-032 · everything that can be on the desktop, in cells: containers, organizers, desktop widgets and the
 * player. Read from the host (frames in physical px, widgets in logical px) and applied back by «Listo».
 */
export type Screen = { key: string; primary?: boolean; work: Box; scale: number };
export type Geometry = {
  monitors: Screen[];
  dock: Box | null;
  groups: { id: string; name: string; rect: Box; monitor: string; locked: boolean }[];
  player: Box | null;
};
export type Desktop = { geo: Geometry; placed: DeskPlaced; look: Look; grid: GridLook; manifest: Manifest; organizers: string[]; wall: number[] | null };

/** Glass of the player inside its window (logical px), as `ROOM` in taskbar/widget.ts. */
const PLAYER_ROOM = 10;

/** `wall`: read the wallpaper sample (in memory, 48 × 27, never stored); "auto" only when the free zone is automatic. */
export async function readDesktop(wall: boolean | "auto" = false): Promise<Desktop> {
  const [geo, desk, manifest, organizers] = await Promise.all([
    invoke<Geometry>("layout", { op: "geometry", targets: null, reference: null, moves: null }),
    listDeskWidgets().catch(() => ({ on: [], placed: {} as DeskPlaced })),
    request<Manifest>("manifest", {}),
    invoke<{ ids: string[] }>("organizer", { op: "list", target: null, data: null }).then((r) => r.ids).catch(() => [] as string[]),
  ]);
  const look = normalizeLook(manifest.ui?.look, manifest.ui);
  const read = wall === true || (wall === "auto" && (look.grid?.free ?? DEFAULT_GRID.free) === "auto");
  const sample = read ? await invoke<{ pixels: number[] | null }>("wallpaper_sample", { carousel: false }).then((s) => s.pixels).catch(() => null) : null;
  return { geo, placed: desk.placed ?? {}, look, grid: look.grid ?? DEFAULT_GRID, manifest, organizers, wall: sample };
}

export type PieceMeta = {
  kind: Piece["kind"];
  name: string;
  /** Container id, widget kind or "player". */
  ref: string;
  /** Sizes a widget may take (cells). */
  sizes?: [number, number][];
  /** «Ajustar al contenido»: its height follows its items. */
  fits?: boolean;
  /** Player form. */
  form?: PlayerForm;
};
export type Layout = { screen: Screen; m: GridMetrics; pieces: Piece[]; meta: Record<string, PieceMeta>; blocked: Blocked };

const inside = (s: Screen, x: number, y: number) => x >= s.work[0] && x < s.work[0] + s.work[2] && y >= s.work[1] && y < s.work[1] + s.work[3];
const centre = (b: Box): [number, number] => [b[0] + b[2] / 2, b[1] + b[3] / 2];

/** The grid of a monitor and the pieces on it, each at its nearest cells. */
export function layoutOf(d: Desktop, screenKey?: string | null): Layout {
  const screen = d.geo.monitors.find((s) => s.key === screenKey) ?? d.geo.monitors.find((s) => s.primary) ?? d.geo.monitors[0];
  const dock = d.geo.dock && inside(screen, ...centre(d.geo.dock)) ? d.geo.dock : null;
  const m = gridMetrics(screen, dock, d.grid.cell);
  const pieces: Piece[] = [];
  const meta: Record<string, PieceMeta> = {};
  const fit = new Set(d.grid.fit);
  const legacyFit = !d.look.grid && d.look.sizing === "adaptive";
  for (const g of d.geo.groups) {
    if (!inside(screen, ...centre(g.rect))) continue;
    const id = "g:" + g.id;
    const organizer = d.organizers.includes(g.id);
    pieces.push({ id, kind: organizer ? "organizer" : "container", name: g.name, at: snapCells(m, g.rect), locked: g.locked });
    meta[id] = { kind: organizer ? "organizer" : "container", name: g.name, ref: g.id, fits: legacyFit || fit.has(g.id) };
  }
  for (const [kind, p] of Object.entries(d.placed) as [DeskKind, NonNullable<DeskPlaced[DeskKind]>][]) {
    if (!p.at) continue;
    const s = screen.scale;
    const glass: Box = [(p.at.x + p.room) * s, (p.at.y + p.room) * s, (p.window[0] - 2 * p.room) * s, (p.window[1] - 2 * p.room) * s];
    if (!inside(screen, ...centre(glass))) continue;
    const id = "w:" + kind;
    pieces.push({ id, kind: "widget", name: DESK_WIDGETS[kind].name, at: snapCells(m, glass, p.cells), sizes: p.sizes });
    meta[id] = { kind: "widget", name: DESK_WIDGETS[kind].name, ref: kind, sizes: p.sizes };
  }
  const tb = d.look.taskbar;
  if (d.geo.player && tb.playerPlace === "widget" && inside(screen, ...centre(d.geo.player))) {
    const r = PLAYER_ROOM * screen.scale;
    const glass: Box = [d.geo.player[0] + r, d.geo.player[1] + r, d.geo.player[2] - 2 * r, d.geo.player[3] - 2 * r];
    const form = tb.widgetKind as PlayerForm;
    pieces.push({ id: "p", kind: "player", name: "Reproductor", at: snapCells(m, glass, PLAYER_CELLS[form]) });
    meta.p = { kind: "player", name: "Reproductor", ref: "player", form };
  }
  return { screen, m, pieces, meta, blocked: blockedOf(d, screen, m) };
}

export function blockedOf(d: Desktop, screen: Screen, m: GridMetrics): Blocked {
  const free =
    d.grid.free === "none" ? null
    : d.grid.free === "manual" ? d.grid.freeCols[screen.key] ?? null
    : d.wall ? freeZone(d.wall, 48, 27, m, screen.work)
    : null;
  return { reserved: reservedOf(d.grid, screen.key, m), free };
}

/** «Alinear mis piezas»: each piece to its nearest cells; whatever then overlaps moves to the nearest free place. */
export function aligned(l: Layout): Record<string, Cells> {
  let pieces = l.pieces.map((p) => ({ ...p }));
  for (const p of l.pieces) {
    const s = settle(l.m, pieces, p.id, l.blocked);
    pieces = pieces.map((q) => ({ ...q, at: s.at[q.id] }));
  }
  return Object.fromEntries(pieces.map((p) => [p.id, p.at]));
}

/** Applies new cells to the pieces that changed. Containers through NexCore, widgets and player through the host. */
export async function applyCells(l: Layout, next: Record<string, Cells>, force = false) {
  const same = (a: Cells, b: Cells) => a.every((v, i) => v === b[i]);
  const moves: { id: string; x: number; y: number; width: number; height?: number }[] = [];
  const s = l.screen.scale;
  for (const p of l.pieces) {
    const to = next[p.id];
    const meta = l.meta[p.id];
    if (!to || p.locked || (!force && same(to, p.at))) continue;
    const b = cellBox(l.m, to);
    if (meta.kind === "container" || meta.kind === "organizer") {
      moves.push({ id: meta.ref, x: Math.round(b[0]), y: Math.round(b[1]), width: Math.round(b[2]), ...(meta.fits ? {} : { height: Math.round(b[3]) }) });
    } else if (meta.kind === "widget") {
      await placeDeskWidget(meta.ref as DeskKind, { x: Math.round(b[0] / s - 10), y: Math.round(b[1] / s - 10) }, [to[2], to[3]]);
    } else {
      await invoke("player_widget", { op: "place", x: Math.round(b[0] / s - PLAYER_ROOM), y: Math.round(b[1] / s - PLAYER_ROOM), w: null, h: null });
    }
  }
  if (moves.length) await invoke("layout", { op: "arrange", targets: null, reference: null, moves });
}

/** Saves the grid settings. The first time, the old sizing modes become cells (ADR-032 §3). */
export async function saveGrid(d: Desktop, patch: Partial<GridLook>) {
  const manifest = await request<Manifest>("manifest", {});
  const ui = manifest.ui!;
  const now = normalizeLook(ui.look, ui);
  const base = now.grid ?? { ...DEFAULT_GRID, fit: now.sizing === "adaptive" ? d.geo.groups.map((g) => g.id) : [] };
  const grid = { ...base, ...patch };
  await request("setUi", { profile: manifest.profile, ui: { ...ui, look: JSON.stringify({ ...now, sizing: "custom", grid }) } });
  return grid;
}

/** Size in cells of a container frame (physical px). */
export const cellsOfFrame = (m: GridMetrics, rect: Box): [number, number] => [spansOf(m, rect[2]), rowsFor(m, rect[3])];

/** «Deshacer» of the Workspace: where everything was before the last «Listo» (localStorage is shared by windows). */
export const UNDO_GRID_KEY = "nx-grid-undo";

export const KIND_WORDS: Record<Piece["kind"], string> = { container: "Contenedor", organizer: "Organizador", widget: "Widget", player: "Reproductor" };
