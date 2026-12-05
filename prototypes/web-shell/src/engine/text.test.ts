import test from "node:test";
import assert from "node:assert/strict";
import { fold, highlightRanges, matchesShortcut, shortcutFromEvent } from "./text.ts";

const key = (key: string, mods: Partial<Record<"ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) =>
  ({ key, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

test("fold removes accents and case like NexCore does", () => {
  assert.equal(fold("MÚSICA Canción"), "musica cancion");
});

test("highlight ranges follow the original string, ignoring accents and case", () => {
  assert.deepEqual(highlightRanges("Presentación final", "presentacion"), [[0, 12]]);
  assert.deepEqual(highlightRanges("Informe anual", "inf anu"), [[0, 3], [8, 11]]);
  assert.deepEqual(highlightRanges("abc", ""), []);
  assert.deepEqual(highlightRanges("aaa", "aa"), [[0, 2]]);
});

test("overlapping tokens merge into one range", () => {
  assert.deepEqual(highlightRanges("banana", "ban nan"), [[0, 5]]);
});

test("shortcuts match exactly, including modifiers", () => {
  assert.ok(matchesShortcut(key("f", { ctrlKey: true }), "Ctrl+F"));
  assert.ok(!matchesShortcut(key("f", { ctrlKey: true, shiftKey: true }), "Ctrl+F"));
  assert.ok(matchesShortcut(key("F", { ctrlKey: true, shiftKey: true }), "Ctrl+Shift+F"));
  assert.ok(matchesShortcut(key("F3"), "F3"));
  assert.ok(!matchesShortcut(key("f"), "Ctrl+F"));
});

test("recorded shortcuts need a modifier unless they are function keys", () => {
  assert.equal(shortcutFromEvent(key("k", { ctrlKey: true, shiftKey: true })), "Ctrl+Shift+K");
  assert.equal(shortcutFromEvent(key("F5")), "F5");
  assert.equal(shortcutFromEvent(key("k")), null);
  assert.equal(shortcutFromEvent(key("Control", { ctrlKey: true })), null);
  assert.equal(shortcutFromEvent(key("Enter", { ctrlKey: true })), null);
});
