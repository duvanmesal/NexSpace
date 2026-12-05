import test from "node:test";
import assert from "node:assert/strict";
import { contrast, ensureContrast, luminance, parseHex, readableInk, toHex } from "./color.ts";

test("parses and prints hex", () => {
  assert.deepEqual(parseHex("#7fd1c2"), [127, 209, 194]);
  assert.equal(toHex([127, 209, 194]), "#7fd1c2");
  assert.equal(parseHex("red"), null);
  assert.equal(parseHex("#12345"), null);
});

test("WCAG contrast matches the reference extremes", () => {
  assert.ok(Math.abs(contrast([0, 0, 0], [255, 255, 255]) - 21) < 0.001);
  assert.equal(luminance([255, 255, 255]), 1);
});

test("readable ink flips on light and dark backgrounds", () => {
  assert.deepEqual(readableInk([250, 250, 250]), [0, 0, 0]);
  assert.deepEqual(readableInk([20, 20, 30]), [255, 255, 255]);
});

test("any accent is nudged until it is legible on the dark glass", () => {
  const glass: [number, number, number] = [27, 31, 38];
  for (const hex of ["#000000", "#101040", "#336699", "#7fd1c2", "#ffffff"]) {
    const fixed = ensureContrast(parseHex(hex)!, glass, 4.5);
    assert.ok(contrast(fixed, glass) >= 4.5, hex);
  }
});

test("a legible accent is left untouched", () => {
  const accent = parseHex("#7fd1c2")!;
  assert.deepEqual(ensureContrast(accent, [27, 31, 38], 3), accent);
});
