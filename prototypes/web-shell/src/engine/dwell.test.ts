import test from "node:test";
import assert from "node:assert/strict";
import { DwellGate, DWELL_COOLDOWN, DWELL_DELAY } from "./dwell.ts";

test("no activa antes del retardo y activa una sola vez", () => {
  const g = new DwellGate();
  g.enter("next", 0);
  assert.equal(g.poll(DWELL_DELAY - 1), null);
  assert.equal(g.poll(DWELL_DELAY), "next");
  assert.equal(g.poll(DWELL_DELAY + 5000), null, "no se repite mientras el puntero sigue encima");
  assert.equal(g.remaining(DWELL_DELAY + 10), null);
});

test("volver a entrar permite otra activación tras el enfriamiento", () => {
  const g = new DwellGate();
  g.enter("next", 0);
  assert.equal(g.poll(DWELL_DELAY), "next");
  g.leave();
  g.enter("next", DWELL_DELAY + 10);
  assert.equal(g.poll(DWELL_DELAY + 10 + DWELL_DELAY), null, "el enfriamiento retrasa la cuenta");
  assert.equal(g.poll(DWELL_DELAY + DWELL_COOLDOWN + DWELL_DELAY), "next");
});

test("pasar rápido por la flecha no activa nada", () => {
  const g = new DwellGate();
  g.enter("next", 0);
  g.leave();
  assert.equal(g.poll(5000), null);
  assert.equal(g.remaining(100), null);
});

test("cambiar de objetivo reinicia la cuenta", () => {
  const g = new DwellGate();
  g.enter("prev", 0);
  g.enter("next", 500);
  assert.equal(g.poll(DWELL_DELAY), null);
  assert.equal(g.poll(500 + DWELL_DELAY), "next");
});
