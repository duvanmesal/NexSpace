import test from "node:test";
import assert from "node:assert/strict";
import { presentName } from "./labels.ts";

test("shortcut and Internet link extensions are hidden by default (Juegos container of the report)", () => {
  assert.deepEqual(presentName({ name: "The Forest.url", file: "The Forest.url" }), { text: "The Forest", full: "The Forest.url" });
  assert.deepEqual(presentName({ name: "Roblox Studio.lnk", file: "Roblox Studio.lnk" }), { text: "Roblox Studio", full: "Roblox Studio.lnk" });
  assert.deepEqual(presentName({ name: "World War Z.url", file: "World War Z.url" }), { text: "World War Z", full: "World War Z.url" });
});

test("programs keep their name unless NexCore found a trustworthy description", () => {
  assert.deepEqual(presentName({ name: "plutonium.exe", file: "plutonium.exe" }), { text: "plutonium.exe", full: null });
  assert.deepEqual(presentName({ name: "plutonium.exe", file: "plutonium.exe", friendly: "Plutonium Launcher" }), { text: "Plutonium Launcher", full: "plutonium.exe" });
  assert.equal(presentName({ name: "plutonium.exe", file: "plutonium.exe", friendly: "   " }).text, "plutonium.exe");
});

test("showing every extension restores the real file name", () => {
  assert.equal(presentName({ name: "The Forest.url", file: "The Forest.url" }, "show").text, "The Forest.url");
  assert.equal(presentName({ name: "plutonium.exe", file: "plutonium.exe", friendly: "Plutonium" }, "show").text, "plutonium.exe");
});

test("a name the user chose is shown exactly as typed; the real file goes to the tooltip", () => {
  assert.deepEqual(presentName({ name: "Mi juego favorito", file: "The Forest.url" }), { text: "Mi juego favorito", full: "Mi juego favorito · The Forest.url" });
  assert.deepEqual(presentName({ name: "Notas.lnk", file: "Otra cosa.lnk" }), { text: "Notas.lnk", full: "Notas.lnk · Otra cosa.lnk" });
});

test("documents, folders and odd names are left alone", () => {
  assert.deepEqual(presentName({ name: "Brief.txt", file: "Brief.txt" }), { text: "Brief.txt", full: null });
  assert.deepEqual(presentName({ name: "Proyectos", file: "Proyectos" }), { text: "Proyectos", full: null });
  assert.equal(presentName({ name: ".url", file: ".url" }).text, ".url");
  assert.equal(presentName({ name: "Versión 2. final", file: "Versión 2. final" }).text, "Versión 2. final");
  assert.deepEqual(presentName({ name: "Panel de control" }), { text: "Panel de control", full: null });
  // Case-insensitive file names on Windows.
  assert.equal(presentName({ name: "THE FOREST.URL", file: "The Forest.url" }).text, "THE FOREST");
});
