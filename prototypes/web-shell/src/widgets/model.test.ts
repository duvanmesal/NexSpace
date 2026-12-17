import test from "node:test";
import assert from "node:assert/strict";
import { deskKindOf, formatClock, timerStep, type TimerState } from "./model.ts";

const run = (s: Partial<TimerState>): TimerState => ({ phase: "work", round: 1, running: true, left: 0, total: 25 * 60000, endsAt: 1000, ...s });

test("widgets: solo se reconocen las cinco ventanas de widget", () => {
  assert.equal(deskKindOf("widget-clock"), "clock");
  assert.equal(deskKindOf("widget-links"), "links");
  assert.equal(deskKindOf("widget-"), null);
  assert.equal(deskKindOf("player"), null);
  assert.equal(deskKindOf("widget-clockx"), null);
});

test("widgets: el reloj da la hora y la fecha larga en español", () => {
  const { time, date } = formatClock(new Date(2026, 11, 16, 21, 47), "es");
  assert.equal(time, "21:47");
  assert.equal(date, "miércoles, 16 de diciembre");
});

test("widgets: el temporizador no cambia antes de tiempo ni en pausa", () => {
  const s = run({ endsAt: 5000 });
  assert.equal(timerStep(s, 4000, 25), s);
  const paused = run({ running: false, endsAt: 0 });
  assert.equal(timerStep(paused, 99999, 25), paused);
});

test("widgets: tras el enfoque empieza el descanso, y el largo tras la cuarta ronda", () => {
  assert.deepEqual(timerStep(run({ round: 1 }), 2000, 25), { phase: "break", round: 1, running: true, left: 5 * 60000, total: 5 * 60000, endsAt: 2000 + 5 * 60000 });
  assert.equal(timerStep(run({ round: 4 }), 2000, 25).phase, "long");
  assert.equal(timerStep(run({ round: 4 }), 2000, 25).total, 15 * 60000);
});

test("widgets: tras el descanso la siguiente ronda espera en pausa", () => {
  assert.deepEqual(timerStep(run({ phase: "break", round: 2 }), 2000, 50), { phase: "work", round: 3, running: false, left: 50 * 60000, total: 50 * 60000, endsAt: 0 });
  const after = timerStep(run({ phase: "long", round: 4 }), 2000, 25);
  assert.equal(after.round, 1);
  assert.equal(after.running, false);
});
