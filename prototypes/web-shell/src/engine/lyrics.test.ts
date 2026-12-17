import { test } from "node:test";
import assert from "node:assert/strict";
import { lineAt, lineEnd, positionAt, songKey, wordsLit, type LyricLine } from "./lyrics.ts";

const lines: LyricLine[] = [[0, ""], [4, "las luces de la ciudad"], [8, "y el asfalto brilla"], [12.5, "subo el volumen"]];

test("reproductor-v4 · the line sung now, with the instrumental start and the end", () => {
  assert.equal(lineAt(lines, -1), -1);
  assert.equal(lineAt(lines, 0), 0);
  assert.equal(lineAt(lines, 3.99), 0);
  assert.equal(lineAt(lines, 4), 1);
  assert.equal(lineAt(lines, 12.49), 2);
  assert.equal(lineAt(lines, 99), 3);
  assert.equal(lineAt([], 5), -1);
  assert.equal(lineEnd(lines, 1), 8);
  assert.equal(lineEnd(lines, 3, 200), 200, "the last line lasts until the song ends");
  assert.equal(lineEnd(lines, 3), 16.5);
});

test("words light up across the line and are all lit before the next one", () => {
  const text = "las luces de la ciudad";
  assert.equal(wordsLit(text, 4, 8, 3.9), 0);
  assert.equal(wordsLit(text, 4, 8, 4), 1, "the first word lights with the line");
  const mid = wordsLit(text, 4, 8, 5.5);
  assert.ok(mid > 1 && mid < 5);
  assert.equal(wordsLit(text, 4, 8, 7.3), 5, "all lit at 80 % of the line");
  assert.equal(wordsLit("", 4, 8, 6), 0);
  for (let t = 4; t < 8; t += 0.1) assert.ok(wordsLit(text, 4, 8, t) >= wordsLit(text, 4, 8, t - 0.1), "never goes back");
});

test("the position moves on with the clock while playing, at its speed, inside the song", () => {
  const t = { position: 30, length: 200, at: 1_000_000, rate: 1, playing: true };
  assert.equal(positionAt(t, 1_000_000), 30);
  assert.equal(positionAt(t, 1_002_500), 32.5);
  assert.equal(positionAt({ ...t, rate: 2 }, 1_001_000), 32);
  assert.equal(positionAt({ ...t, playing: false }, 1_009_000), 30, "paused: it stays");
  assert.equal(positionAt(t, 1_000_000 + 500_000), 200, "never past the end");
  assert.equal(positionAt(t, 999_000), 30, "a clock behind the report does not go back");
  assert.equal(positionAt(null, 5), 0);
  assert.equal(positionAt({ ...t, rate: Number.NaN }, 1_001_000), 31, "a strange speed counts as normal");
  assert.equal(songKey("A", "B"), "A\u0001B");
});
