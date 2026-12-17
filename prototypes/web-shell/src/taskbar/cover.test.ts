import { test } from "node:test";
import assert from "node:assert/strict";
import { coverPaint, playerMaterial, readCover } from "./cover.ts";

const solid = (n: number, rgb: [number, number, number]) => {
  const d = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) d.set([...rgb, 255], i * 4);
  return d;
};

test("0.3.0-beta.3 · the material follows the style and the theme", () => {
  assert.equal(playerMaterial({ preset: "liquid", glass: "neon", theme: "dark" }, true), "electric");
  assert.equal(playerMaterial({ preset: "liquid", glass: "aurora", theme: "system" }, true), "aurora");
  assert.equal(playerMaterial({ preset: "liquid", glass: "onyx", theme: "dark" }, true), "onyx");
  assert.equal(playerMaterial({ preset: "liquid", glass: "clear", theme: "light" }, true), "clear");
  assert.equal(playerMaterial({ preset: "liquid", glass: "neon", theme: "system" }, false), "clear", "light Windows theme: light glass");
  assert.equal(playerMaterial({ preset: "fluent", glass: "clear", theme: "dark" }, true), "plain");
});

test("0.3.0-beta.3 · a cover is tinted toward the style by hue distance and its ring only when it agrees", () => {
  const purple = readCover(solid(8, [140, 60, 220]), 8);
  const green = readCover(solid(8, [40, 200, 90]), 8);
  const grey = readCover(solid(8, [128, 128, 128]), 8);
  assert.ok(grey.color < 0.06);
  // Neon Eléctrico (285°): a purple cover keeps its colour (low tint) and lends it to the ring.
  const p = coverPaint(purple, "electric");
  assert.ok(p.tint <= 0.15, `purple tint ${p.tint}`);
  assert.match(p.ring, /^hsl\(/);
  // A green cover is far from the style: strong tint, the style's accent on the ring.
  const g = coverPaint(green, "electric");
  assert.ok(g.tint >= 0.4, `green tint ${g.tint}`);
  assert.equal(g.ring, "#62dcff");
  // Black and white takes the style's colours; minimal finishes stay almost monochrome.
  assert.equal(coverPaint(grey, "aurora").tint, 0.5);
  assert.equal(coverPaint(grey, "aurora").song, "transparent");
  assert.equal(coverPaint(purple, "onyx").tint, 0.4);
  // Without a reading: the style's own values.
  assert.equal(coverPaint(undefined, "clear").ring, "#2f72ff");
  // The veil keeps up under white text on a white cover, and under Diamante's dark text on a dark cover.
  const white = readCover(solid(8, [250, 250, 250]), 8);
  const black = readCover(solid(8, [8, 8, 8]), 8);
  assert.equal(coverPaint(white, "electric").keep, 0.8);
  assert.equal(coverPaint(black, "electric").keep, 0);
  assert.equal(coverPaint(black, "clear").keep, 0.8);
  assert.equal(coverPaint(white, "clear").keep, 0);
  assert.equal(coverPaint(undefined, "aurora").keep, 0.8);
  for (const info of [purple, green, grey]) {
    const f = coverPaint(info, "plain").focus;
    assert.ok(f >= 20 && f <= 80);
  }
});
