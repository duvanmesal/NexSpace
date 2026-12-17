import { test } from "node:test";
import assert from "node:assert/strict";
import { filterLines, lineText, mergeLines, parseLines, partOf, type LogLevel, type LogPart } from "./logs.ts";

const raw = [
  `{"t":"2026-12-16T17:43:39.261Z","lvl":"info","src":"host","ev":"host.start","msg":"NexSpace arrancó","session":"a","n":1}`,
  `{"t":"2026-12-16T17:44:40.512Z","lvl":"error","src":"ui:dock","ev":"ui.error","msg":"TypeError: Canción rota","session":"a","n":2,"data":{"site":"index.js:1:2"}}`,
  `roto`,
  `{"t":"2026-12-16T17:44:41.000Z","lvl":"debug","src":"taskbar","ev":"taskbar.out.foreground","msg":"","session":"a","n":3}`,
  `{"t":"2026-12-16T17:44:42.000Z","lvl":"warn","src":"core","ev":"core.backup","msg":"No se pudo crear la copia","session":"a","n":4,"lost":2}`,
];
const all = <T,>(xs: T[]) => new Set(xs);

test("registros R2 · lines are read, filtered by level, part and text (without accents or case) and never repeated", () => {
  const lines = parseLines(raw);
  assert.equal(lines.length, 4, "a broken line is skipped");
  assert.deepEqual(lines.map((l) => partOf(l.src)), ["host", "ui", "taskbar", "core"]);
  const every = { levels: all<LogLevel>(["error", "warn", "info", "debug"]), parts: all<LogPart>(["host", "core", "taskbar", "ui"]), text: "" };
  assert.equal(filterLines(lines, every).length, 4);
  assert.deepEqual(filterLines(lines, { ...every, levels: all<LogLevel>(["error", "warn"]) }).map((l) => l.n), [2, 4]);
  assert.deepEqual(filterLines(lines, { ...every, parts: all<LogPart>(["ui"]) }).map((l) => l.n), [2]);
  assert.deepEqual(filterLines(lines, { ...every, text: "CANCION" }).map((l) => l.n), [2], "accents and case are ignored");
  assert.deepEqual(filterLines(lines, { ...every, text: "index.js" }).map((l) => l.n), [2], "the data fields are searched too");
  // The same lines again (a read that overlaps the live mode) add nothing; new ones go at the end; the cap drops the oldest.
  assert.equal(mergeLines(lines, parseLines(raw)), lines);
  const more = parseLines([`{"t":"2026-12-16T17:45:00.000Z","lvl":"info","src":"host","ev":"host.exit","msg":"","session":"a","n":5}`]);
  assert.deepEqual(mergeLines(lines, more).map((l) => l.n), [1, 2, 3, 4, 5]);
  assert.deepEqual(mergeLines(lines, more, 3).map((l) => l.n), [3, 4, 5]);
  // Another run with the same numbers is not a repeat.
  assert.equal(mergeLines(lines, parseLines([raw[0].replace(`"session":"a"`, `"session":"b"`)])).length, 5);
  assert.equal(lineText(lines[3]), "2026-12-16T17:44:42.000Z Aviso core core.backup · No se pudo crear la copia (antes se perdieron 2 líneas)");
  assert.equal(lineText(lines[1]), `2026-12-16T17:44:40.512Z Error ui:dock ui.error · TypeError: Canción rota {"site":"index.js:1:2"}`);
});
