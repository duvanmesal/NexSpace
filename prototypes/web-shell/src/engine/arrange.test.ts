import { test } from "node:test";
import assert from "node:assert/strict";
import { overlaps, planArrangement, undoMoves, usable, type Box, type Geometry } from "./arrange.ts";

const work: Box = [0, 0, 1920, 1032];
const dock: Box = [760, 950, 400, 70];
const geo = (groups: Geometry["groups"], extra: Partial<Geometry> = {}): Geometry => ({
  monitors: [{ key: "A", work, scale: 1, primary: true }],
  dock,
  groups,
  ...extra,
});
const box = (id: string, x: number, y: number, w = 400, h = 288, locked = false) => ({ id, rect: [x, y, w, h] as Box, monitor: "A", locked });

test("the dock band is reserved on its edge", () => {
  const area = usable({ key: "A", work, scale: 1 }, dock);
  assert.deepEqual(area.slice(0, 3), [20, 20, 1880]);
  assert.ok(area[1] + area[3] <= dock[1] - 16);
  const side = usable({ key: "A", work, scale: 1 }, [12, 300, 70, 400]);
  assert.ok(side[0] >= 12 + 70 + 16);
});

test("containers go to the left and right edges without overlaps, keeping the reading order", () => {
  const input = geo([box("a", 600, 300), box("b", 30, 40), box("c", 900, 500), box("d", 100, 600)]);
  const plan = planArrangement(input);
  assert.equal(plan.overflow, 0);
  const frames = Object.values(plan.frames);
  for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) assert.ok(!overlaps(frames[i], frames[j]));
  for (const f of frames) assert.ok(!overlaps(f, dock), "never over the dock");
  // b and d were leftmost → left column; a, c → right column.
  assert.equal(plan.frames.b[0], 20);
  assert.equal(plan.frames.d[0], 20);
  assert.ok(plan.frames.b[1] < plan.frames.d[1]);
  assert.equal(plan.frames.a[0] + 400, 1900);
  assert.equal(plan.frames.c[0] + 400, 1900);
});

test("locked containers never move and act as obstacles", () => {
  const input = geo([box("lock", 20, 20, 400, 288, true), box("x", 700, 400), box("y", 900, 100)]);
  const plan = planArrangement(input);
  assert.ok(!plan.moves.some((m) => m.id === "lock"));
  assert.deepEqual(plan.frames.lock, [20, 20, 400, 288]);
  for (const id of ["x", "y"]) assert.ok(!overlaps(plan.frames[id], plan.frames.lock));
});

test("sizes are never changed and each container stays on its monitor", () => {
  const two: Geometry = {
    monitors: [{ key: "A", work, scale: 1, primary: true }, { key: "B", work: [1920, 0, 2560, 1400], scale: 1.5 }],
    dock,
    groups: [box("a", 300, 300, 500, 400), { id: "b", rect: [2500, 600, 600, 432], monitor: "B", locked: false }],
  };
  const plan = planArrangement(two);
  assert.deepEqual(plan.frames.a.slice(2), [500, 400]);
  assert.deepEqual(plan.frames.b.slice(2), [600, 432]);
  assert.ok(plan.frames.b[0] >= 1920 + 30, "B keeps the container and uses its own (scaled) margin");
});

test("too many containers are cascaded and reported, the plan is stable and undo restores", () => {
  const many = geo(Array.from({ length: 14 }, (_, i) => box("g" + i, 40 * i, 30 * i)));
  const plan = planArrangement(many);
  assert.ok(plan.overflow > 0);
  assert.equal(plan.moves.length, 14);
  assert.deepEqual(planArrangement(many), plan);
  const six = geo(Array.from({ length: 6 }, (_, i) => box("s" + i, 70 * i, 40 * i, 380 + i * 4, 240)));
  const first = planArrangement(six);
  assert.equal(first.overflow, 0);
  const arranged = geo(six.groups.map((g) => ({ ...g, rect: first.frames[g.id] })));
  assert.equal(planArrangement(arranged).changed, 0, "arranging twice changes nothing");
  assert.deepEqual(undoMoves(many).find((m) => m.id === "g3"), { id: "g3", x: 120, y: 90 });
});
