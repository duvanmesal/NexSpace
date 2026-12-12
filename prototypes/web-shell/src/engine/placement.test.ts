import test from "node:test";
import assert from "node:assert/strict";
import { placeMenu } from "./placement.ts";

const win = { x: 0, y: 0, width: 386, height: 272 };
const inside = (p: ReturnType<typeof placeMenu>, h: number, w: number) =>
  p.left >= 0 && p.left + w <= win.width && p.top >= 0 && p.top + Math.min(h, p.maxHeight) <= win.height;

test("prefiere abrir debajo del ancla cuando cabe", () => {
  const p = placeMenu({ x: 300, y: 4, width: 28, height: 28 }, win, { width: 200, height: 120 });
  assert.equal(p.side, "below");
  assert.ok(inside(p, 120, 200));
});

test("un menú alto se limita al espacio y se desplaza por dentro", () => {
  const p = placeMenu({ x: 300, y: 4, width: 28, height: 28 }, win, { width: 220, height: 600 });
  assert.ok(p.maxHeight <= win.height - 16);
  assert.ok(inside(p, 600, 220));
});

test("se voltea arriba cuando abajo no hay espacio", () => {
  const p = placeMenu({ x: 300, y: 230, width: 28, height: 28 }, win, { width: 200, height: 150 });
  assert.equal(p.side, "above");
  assert.ok(p.top >= 8);
});

test("nunca sale por los lados", () => {
  const left = placeMenu({ x: 0, y: 10, width: 10, height: 10 }, win, { width: 300, height: 80 });
  const right = placeMenu({ x: 380, y: 10, width: 4, height: 4 }, win, { width: 300, height: 80 });
  assert.ok(left.left >= 8 && right.left + 300 <= win.width - 8);
});

test("en una ventana de 320×220 el menú sigue dentro", () => {
  const small = { x: 0, y: 0, width: 320, height: 220 };
  const p = placeMenu({ x: 280, y: 4, width: 28, height: 28 }, small, { width: 260, height: 500 });
  assert.ok(p.left >= 0 && p.left + 260 <= 320 && p.top + p.maxHeight <= 220);
});

test("un menú contextual se desplaza sobre el ancla antes de recortarse (toda la altura de la ventana)", () => {
  // Clic a media altura: 230 px no caben ni debajo ni encima, pero sí en la ventana.
  const p = placeMenu({ x: 200, y: 136, width: 0, height: 0 }, win, { width: 236, height: 230 });
  assert.ok(p.maxHeight >= 230, String(p.maxHeight));
  assert.ok(inside(p, 230, 236));
});

test("junto al puntero el menú se abre a su derecha y se corre si toca el borde", () => {
  assert.equal(placeMenu({ x: 40, y: 20, width: 0, height: 0 }, win, { width: 236, height: 100 }).left, 40);
  assert.equal(placeMenu({ x: 380, y: 20, width: 0, height: 0 }, win, { width: 236, height: 100 }).left, win.width - 8 - 236);
});
