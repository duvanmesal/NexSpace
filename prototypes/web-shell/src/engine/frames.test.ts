import { test } from "node:test";
import assert from "node:assert/strict";
import { along, dueAt } from "./frames.ts";

test("ADR-035 · 30 a second stays 30 a second, also when a frame comes late", () => {
  let due = -Infinity, now = 1000;
  const times: number[] = [];
  for (let i = 0; i < 31; i++) {
    due = dueAt(due, now, 30);
    times.push(due);
    now = due + (i % 3) * 4; // the screen answers 0, 4 or 8 ms late
  }
  assert.ok(Math.abs(times[30] - times[0] - 1000) < 1e-6);
});

test("ADR-035 · after a pause the next frame is at once, with no burst to catch up", () => {
  const due = dueAt(1000, 9000, 30);
  assert.equal(due, 9000);
  assert.ok(dueAt(due, 9001, 30) > 9033);
});

test("ADR-035 · easing covers the same way at 30, 60 or 240 frames a second", () => {
  const after = (fps: number) => {
    let v = 0;
    for (let i = 0; i < fps / 5; i++) v += (1 - v) * along(0.08, 1 / fps);
    return v;
  };
  assert.ok(Math.abs(after(30) - after(240)) < 1e-9 && Math.abs(after(60) - after(240)) < 1e-9);
});
