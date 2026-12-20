import { test } from "node:test";
import assert from "node:assert/strict";
import type { Box } from "./arrange.ts";
import {
  cellBox, cellsOverlap, deskSize, firstFree, freeZone, gridMetrics, normalizeGrid, playerGlass, propose, reservedOf,
  rowsFor, settle, snapCells, span, spansOf, whereIs, DEFAULT_GRID, type Cells, type Piece,
} from "./grid.ts";

const screen = { key: "A", work: [0, 0, 1920, 1080] as Box, scale: 1, primary: true };
const dock: Box = [656, 1003, 607, 62];
const m = gridMetrics(screen, dock);

test("1920 × 1080 with the dock below: 18 × 9 cells of 88 px, centred", () => {
  assert.equal(m.cols, 18);
  assert.equal(m.rows, 9);
  assert.equal(m.pitch, 104);
  assert.equal(span(m, 4), 400, "a standard container keeps its 400 px");
  assert.ok(m.x0 >= 20 && m.y0 >= 20);
  assert.ok(m.y0 + span(m, 9) <= dock[1] - 16, "the rows end above the dock's band");
  assert.ok(Math.abs(m.x0 - (1920 - (m.x0 + span(m, 18)))) < 1, "centred");
});

test("scale 1.5 gives the same cells in physical pixels", () => {
  const big = gridMetrics({ key: "B", work: [0, 0, 2880, 1620], scale: 1.5 }, [984, 1504, 910, 93]);
  assert.equal(big.cols, 18);
  assert.equal(big.pitch, 156);
});

test("snap: nearest cells, sizes rounded, always inside the grid", () => {
  assert.deepEqual(snapCells(m, [m.x0 + 3, m.y0 + 40, 398, 290]), [0, 0, 4, 3]);
  assert.deepEqual(snapCells(m, [m.x0 + 60, m.y0 + 60, 400, 296]), [1, 1, 4, 3]);
  assert.deepEqual(snapCells(m, [5000, 5000, 400, 200]), [14, 7, 4, 2], "pushed back inside");
  assert.deepEqual(snapCells(m, [m.x0, m.y0, 10, 10], [2, 1]), [0, 0, 2, 1], "a given size is kept");
  assert.equal(spansOf(m, 296), 3);
  assert.equal(rowsFor(m, 193), 3, "one pixel more than two rows needs a third");
  assert.equal(rowsFor(m, 192), 2);
  const b = cellBox(m, [1, 0, 4, 3]);
  assert.deepEqual(b, [m.x0 + 104, m.y0, 400, 296]);
});

test("settings are cleaned and default to snapping with normal cells", () => {
  assert.deepEqual(normalizeGrid(null), DEFAULT_GRID);
  const g = normalizeGrid({ snap: false, cell: "huge", free: "manual", freeCols: { A: [6, 11], B: [5, 2], "": [1, 1] }, reserved: { A: [[0, 0], [0, 0], [1, "x"], [2, 3]] }, fit: ["a", "a", 3, "b"], intro: "done", guide: true });
  assert.equal(g.snap, false);
  assert.equal(g.cell, "normal");
  assert.deepEqual(g.freeCols, { A: [6, 11] });
  assert.deepEqual(g.reserved, { A: [[0, 0], [2, 3]] });
  assert.deepEqual(g.fit, ["a", "b"]);
  assert.equal(g.intro, "done");
});

test("the first column is reserved unless the monitor has its own list", () => {
  assert.equal(reservedOf(DEFAULT_GRID, "A", m).length, 9);
  assert.ok(reservedOf(DEFAULT_GRID, "A", m).every(([c]) => c === 0));
  assert.deepEqual(reservedOf({ ...DEFAULT_GRID, reserved: { A: [[3, 2], [40, 1]] } }, "A", m), [[3, 2]]);
});

test("widget and player sizes", () => {
  assert.deepEqual(deskSize("clock", null), [4, 1]);
  assert.deepEqual(deskSize("note", [2, 2]), [2, 2]);
  assert.deepEqual(deskSize("note", [9, 9]), [4, 2], "an unknown size falls back to the default");
  assert.deepEqual(playerGlass("pill"), { w: 296, h: 60 });
  assert.deepEqual(playerGlass("lyrics"), { w: 400, h: 296 });
  assert.deepEqual(playerGlass("column"), { w: 88, h: 400 });
  assert.deepEqual(playerGlass("card"), { w: 192, h: 296 });
});

/** A 48 × 27 BGRA sample: black with a bright band in columns 18..28. */
function sample(bright: (x: number) => boolean) {
  const px = new Uint8Array(48 * 27 * 4);
  for (let y = 0; y < 27; y++) for (let x = 0; x < 48; x++) {
    const i = (y * 48 + x) * 4;
    const v = bright(x) ? ((x * 7 + y * 13) % 5 === 0 ? 255 : 170) : 8;
    px[i] = v * 0.2; px[i + 1] = v * 0.7; px[i + 2] = v; px[i + 3] = 255;
  }
  return px;
}

test("free zone: a bright centre becomes free columns; a flat or mostly bright wallpaper has none", () => {
  const z = freeZone(sample((x) => x >= 18 && x <= 28), 48, 27, m, screen.work);
  assert.ok(z, "found");
  const [a, b] = z!;
  assert.ok(a >= 5 && a <= 8 && b >= 9 && b <= 12, `centre columns, got ${a}..${b}`);
  assert.equal(freeZone(sample(() => false), 48, 27, m, screen.work), null);
  assert.equal(freeZone(sample((x) => x > 4), 48, 27, m, screen.work), null);
});

const small: Record<string, [number, number][]> = { clock: [[2, 1]], stats: [[2, 2]], note: [[2, 2]], player: [[2, 1]] };
const piece = (id: string, kind: Piece["kind"], at: Cells, locked = false): Piece => ({ id, kind, name: id, at, locked, sizes: small[id] });
const desk = () => [
  piece("apps", "container", [0, 0, 4, 3]),
  piece("games", "container", [0, 3, 4, 3]),
  piece("files", "container", [14, 0, 4, 3]),
  piece("clock", "widget", [11, 0, 4, 1]),
  piece("stats", "widget", [6, 0, 3, 2]),
  piece("note", "widget", [14, 4, 4, 2]),
  piece("player", "player", [13, 8, 3, 1]),
];
const blocked = { reserved: reservedOf(DEFAULT_GRID, "A", m), free: [6, 11] as [number, number] };
const noOverlaps = (at: Record<string, Cells>) => {
  const all = Object.values(at);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!cellsOverlap(all[i], all[j]), `${all[i]} × ${all[j]}`);
};
const clear = (at: Record<string, Cells>) => {
  for (const [c, r, w, h] of Object.values(at)) {
    assert.ok(c >= 1, "never on the reserved column");
    assert.ok(c + w - 1 < 6 || c > 11, "never on the free zone");
    assert.ok(c + w <= m.cols && r + h <= m.rows);
  }
};

test("«Columnas»: both sides, no overlaps, nothing on the free zone or the icons' column", () => {
  const p = propose(m, desk(), blocked, "columns");
  assert.ok(p.ok);
  noOverlaps(p.at);
  clear(p.at);
  assert.ok(p.at.apps[0] < 6 && p.at.files[0] > 11, "each keeps its side");
  assert.deepEqual(propose(m, desk(), blocked, "columns"), p, "deterministic");
});

test("«Todo a la derecha» fits; «Todo a la izquierda» does not when the free zone leaves 5 columns", () => {
  const r = propose(m, desk(), blocked, "right");
  assert.ok(r.ok);
  noOverlaps(r.at);
  clear(r.at);
  for (const [c] of Object.values(r.at)) assert.ok(c > 11);
  assert.deepEqual(r.at.clock.slice(2), [2, 1], "the clock takes its small size to fit the strip");
  const l = propose(m, desk(), blocked, "left");
  assert.equal(l.ok, false);
  assert.match(l.reason!, /foco de tu fondo/);
});

test("locked pieces never move and nothing is put over them", () => {
  const pieces = desk().map((p) => (p.id === "files" ? { ...p, at: [14, 2, 4, 3] as Cells, locked: true } : p));
  const p = propose(m, pieces, blocked, "columns");
  assert.ok(p.ok);
  assert.deepEqual(p.at.files, [14, 2, 4, 3]);
  noOverlaps(p.at);
});

test("dropping a piece on another moves the other to the nearest free place", () => {
  const pieces = desk().map((p) => (p.id === "clock" ? { ...p, at: [0, 2, 4, 1] as Cells } : p));
  const s = settle(m, pieces, "clock", blocked);
  assert.deepEqual(s.at.clock, [0, 2, 4, 1], "the dropped piece stays");
  assert.ok(!cellsOverlap(s.at.apps, s.at.clock));
  assert.equal(s.stuck.length, 0);
});

test("a new piece goes to the first free place; words say where", () => {
  const at = firstFree(m, desk(), blocked, [4, 3])!;
  assert.ok(at);
  for (const p of desk()) assert.ok(!cellsOverlap(p.at, at));
  assert.equal(whereIs(m, [1, 0, 4, 3]), "arriba a la izquierda");
  assert.equal(whereIs(m, [14, 7, 4, 2]), "abajo a la derecha");
  assert.equal(whereIs(m, [7, 4, 4, 1]), "en el centro");
});
