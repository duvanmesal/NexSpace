import test from "node:test";
import assert from "node:assert/strict";
import { spotOf, stepForTab, tourSteps } from "./tour.ts";
import { DEFAULT_LOOK, normalizeLook, profileBody, serializeLook } from "./look.ts";

test("the tour follows the section the person opens", () => {
  const steps = tourSteps("classic");
  const dock = steps.findIndex((s) => s.id === "dock");
  assert.equal(stepForTab(steps, "look", dock), dock);
  assert.equal(steps[stepForTab(steps, "look", 0)].id, "look");
  assert.equal(steps[stepForTab(steps, "containers", dock)].id, "containers");
  assert.equal(stepForTab(steps, "containers", 2), 2, "a step of the same section stays");
  assert.equal(stepForTab(steps, "unknown", 3), 3);
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length);
});

test("the NexDock step describes the mode in use", () => {
  const dock = (mode: "classic" | "companion") => tourSteps(mode).find((s) => s.id === "dock")!;
  assert.equal(dock("classic").section, "dock");
  assert.equal(dock("companion").section, "dock", "0.3.0-beta.3: one NexDock section for both kinds");
  assert.match(dock("companion").title, /experimental/);
  assert.equal(tourSteps("classic").length, tourSteps("companion").length);
});

test("only known windows and parts can be highlighted", () => {
  assert.deepEqual(spotOf("dock:123"), { spot: "dock", part: null });
  assert.deepEqual(spotOf("group.options:1"), { spot: "group", part: "options" });
  assert.deepEqual(spotOf("group.evil:1"), { spot: "group", part: null });
  assert.equal(spotOf("menu:1"), null);
  assert.equal(spotOf(null), null);
});

test("the welcome resumes at the step it reached", () => {
  for (const mark of ["pending", "dock", "offer"] as const) assert.equal(normalizeLook(serializeLook({ ...DEFAULT_LOOK, welcome: mark })).welcome, mark);
});

test("the pending welcome survives other changes and never counts as a saved theme", () => {
  const fresh = normalizeLook('{"welcome":"pending"}');
  assert.deepEqual(fresh, { ...DEFAULT_LOOK, welcome: "pending" });
  assert.equal(normalizeLook(serializeLook({ ...fresh, theme: "light" })).welcome, "pending");
  assert.equal(normalizeLook("").welcome, undefined, "an existing library without the mark never sees it");
  assert.equal(normalizeLook({ v: 1, welcome: "yes" }).welcome, undefined);
  assert.ok(!("welcome" in profileBody(fresh)), "visual profiles do not carry it");
  assert.equal(normalizeLook('{"welcome":"pending"}', { material: "solid" }).preset, "solid");
  const { welcome: _w, ...done } = fresh;
  assert.equal(normalizeLook(serializeLook(done)).welcome, undefined);
});
