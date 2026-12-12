import { test } from "node:test";
import assert from "node:assert/strict";
import { RAMP, barPath, coverTone, insetFor, levels } from "./obsidian.ts";

const kinds = (l: ReturnType<typeof levels>) => l.map((x) => `${x.from}-${x.to}${x.inset ? "·" : ""}`);

test("the bar is raised around Start and the player and slimmer elsewhere, with no gaps", () => {
  assert.deepEqual(kinds(levels(1000, [{ from: 10, to: 250 }, { from: 500, to: 800 }], 6)), ["0-250", "250-500·", "500-800", "800-1000·"]);
  for (const raised of [[], [{ from: 0, to: 1000 }], [{ from: 600, to: 990 }], [{ from: 300, to: 420 }, { from: 440, to: 700 }]])
    levels(1000, raised, 6).reduce((at, l) => (assert.equal(l.from, at), l.to), 0);
});
test("any order of modules works: ends, neighbours that merge and spans too short for a ramp", () => {
  assert.deepEqual(kinds(levels(1000, [], 6)), ["0-1000"]);
  assert.deepEqual(kinds(levels(1000, [{ from: 620, to: 980 }], 6)), ["0-620·", "620-1000"]);
  assert.deepEqual(kinds(levels(1000, [{ from: 440, to: 700 }, { from: 300, to: 420 }], 6)), ["0-300·", "300-700", "700-1000·"]);
  assert.deepEqual(kinds(levels(1000, [{ from: 400, to: 400 + RAMP }], 6)), ["0-1000"]);
});
test("the outline is closed, has no invalid number and never leaves the bar", () => {
  for (const height of [48, 64, 96])
    for (const length of [120, 400, 1500])
      for (const radius of [8, 32, 48]) {
        const d = barPath(10, 10, height, levels(length, [{ from: 0, to: length * 0.2 }, { from: length * 0.5, to: length * 0.8 }], insetFor(height)), radius);
        assert.match(d, /^M[\d .LCA-]+Z$/);
        assert.ok(!/NaN|Infinity/.test(d));
        for (const m of d.matchAll(/[MLC ]([\d.-]+) ([\d.-]+)(?=[LCAZ])/g)) {
          assert.ok(+m[1] >= 9.99 && +m[1] <= 10.01 + length, `x ${m[1]} in ${length}`);
          assert.ok(+m[2] >= 9.99 && +m[2] <= 10.01 + height, `y ${m[2]} in ${height}`);
        }
      }
});
test("the light of the cover takes its colour, and stays neutral with a grey or empty one", () => {
  const px = (...c: number[][]) => c.flatMap((x) => [...x, 255]);
  const [r, g, b] = coverTone(px([220, 60, 40], [20, 20, 20], [90, 90, 92])).match(/\w\w/g)!.map((h) => parseInt(h, 16));
  assert.ok(r === 255 && g < 140 && b < 140);
  assert.equal(coverTone(px([128, 128, 128], [10, 10, 10])), "#cfdcff");
  assert.equal(coverTone([]), "#cfdcff");
});
