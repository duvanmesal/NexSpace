import { test } from "node:test";
import assert from "node:assert/strict";
import { equalizeMessage, equalizeScope } from "./equalize.ts";

const visible = ["a", "b", "c"];

test("without a selection the action applies to every visible container", () => {
  assert.deepEqual(equalizeScope(visible, [], ""), { targets: ["a", "b", "c"], selected: [], reference: "" });
});

test("a selection applies only to the selected visible containers", () => {
  assert.deepEqual(equalizeScope(visible, ["c", "a"], "b").targets, ["c", "a"]);
});

test("regression: a selected container that was hidden, deleted or is from another profile no longer counts", () => {
  // Beta.2: the note said «Se aplica a los 1 seleccionados», nothing changed and the toast still announced success.
  const s = equalizeScope(visible, ["hidden", "deleted"], "");
  assert.deepEqual(s.selected, []);
  assert.deepEqual(s.targets, ["a", "b", "c"]);
  assert.deepEqual(equalizeScope(visible, ["b", "hidden", "b"], "").targets, ["b"]);
});

test("regression: a reference that is no longer visible falls back to the standard size the selector shows", () => {
  // Beta.2: the selector showed «Tamaño estándar» but the hidden container's size was applied.
  assert.equal(equalizeScope(visible, [], "hidden").reference, "");
  assert.equal(equalizeScope(visible, [], "b").reference, "b");
});

test("no visible containers: nothing to target", () => {
  assert.deepEqual(equalizeScope([], ["a"], "a"), { targets: [], selected: [], reference: "" });
});

test("the message reports what really changed and never announces a success with zero changes", () => {
  assert.deepEqual(equalizeMessage("standard", 0), { text: "No se cambió ningún contenedor: no hay contenedores visibles en la selección.", changed: false });
  assert.equal(equalizeMessage("match", undefined).changed, false);
  assert.equal(equalizeMessage("standard", 1).text, "Tamaño estándar aplicado a 1 contenedor.");
  assert.equal(equalizeMessage("match", 4).text, "Tamaños igualados (4 contenedores).");
});
