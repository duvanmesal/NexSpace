import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TASKBAR, appPitch, clickAction, clockParts, groupWindows, monthGrid, moveModule, nextTick, normalizeTaskbar, planDock,
  type WindowInfo,
} from "./taskbar.ts";

const win = (id: string, app: string, extra: Partial<WindowInfo> = {}): WindowInfo => ({
  id, app, name: app.split("\\").pop()!, title: "Ventana " + id, icon: null, minimized: false, active: false, launchable: true, ...extra,
});

test("normalizeTaskbar repairs, clamps, keeps every module once and never enables replacement", () => {
  const n = normalizeTaskbar({
    mode: "replacement", height: 400, width: 5, icon: "x",
    modules: [{ id: "clock", enabled: false }, { id: "clock" }, { id: "weather" }, { id: "media", enabled: false, variant: "compact" }],
    pinned: [{ path: "C:\\Apps\\a.exe", name: "A" }, { path: "c:\\apps\\A.EXE" }, { path: "relative.exe" }, { path: "C:\\x\\script.bat" }],
  });
  assert.equal(n.mode, "companion");
  assert.equal(n.height, 96);
  assert.equal(n.width, 40);
  assert.equal(n.icon, DEFAULT_TASKBAR.icon);
  assert.deepEqual(n.modules.map((m) => m.id).sort(), ["apps", "categories", "clock", "media", "start", "system"]);
  assert.equal(n.modules.find((m) => m.id === "clock")!.enabled, true, "essential modules cannot be disabled");
  assert.deepEqual(n.modules.find((m) => m.id === "media"), { id: "media", enabled: false, variant: "compact" });
  assert.deepEqual(n.pinned, [{ path: "C:\\Apps\\a.exe", name: "A" }]);
  assert.deepEqual(normalizeTaskbar(undefined), DEFAULT_TASKBAR);
  assert.equal(normalizeTaskbar({ mode: "classic" }).mode, "classic");
});

test("moveModule reorders one place and ignores the ends", () => {
  const m = moveModule(DEFAULT_TASKBAR, "clock", -1);
  assert.deepEqual(m.modules.slice(-2).map((x) => x.id), ["clock", "system"]);
  assert.equal(moveModule(DEFAULT_TASKBAR, "start", -1), DEFAULT_TASKBAR);
});

test("planDock compacts then hides by priority and never hides essential modules", () => {
  const cfg = normalizeTaskbar({ mode: "companion" });
  const wide = planDock(cfg, 1880, { categories: 3, apps: 6 });
  assert.equal(wide.dropped.length, 0);
  assert.ok(wide.modules.every((m) => m.variant === "full"));
  const mid = planDock(cfg, 900, { categories: 3, apps: 6 });
  assert.ok(mid.modules.some((m) => m.variant === "compact"));
  const narrow = planDock(cfg, 560, { categories: 3, apps: 6 });
  for (const id of ["start", "apps", "clock"] as const) assert.ok(narrow.modules.some((m) => m.id === id), id + " stays");
  assert.ok(narrow.dropped.includes("categories"), "lowest priority goes first");
  assert.ok(narrow.appsRoom >= appPitch(cfg.icon) * 2 || narrow.dropped.length === 3);
  // Never wider than the room it was given (essential modules only, in compact form, at the minimum).
  const sum = narrow.modules.reduce((s, m) => s + m.size, 0);
  assert.ok(sum <= 560, String(sum));
  const vertical = planDock(cfg, 900, { vertical: true, categories: 3 });
  assert.ok(vertical.modules.every((m) => m.variant === "compact"));
});

test("groupWindows merges pinned and running apps without duplicates and supports separate mode", () => {
  const ws = [win("1", "c:\\apps\\edit.exe", { active: true }), win("2", "c:\\apps\\edit.exe"), win("3", "c:\\apps\\calc.exe", { minimized: true })];
  const pinned = [{ path: "C:\\Apps\\calc.exe", name: "Calc" }, { path: "C:\\Apps\\idle.exe", name: "Idle" }];
  const grouped = groupWindows(ws, pinned, "grouped");
  assert.deepEqual(grouped.map((e) => [e.name, e.windows.length, e.pinned]), [["Calc", 1, true], ["Idle", 0, true], ["edit.exe", 2, false]]);
  assert.equal(grouped[0].minimized, true);
  assert.equal(grouped[2].active, true);
  const separate = groupWindows(ws, pinned, "separate");
  assert.deepEqual(separate.map((e) => e.key), ["win:3", "pin:c:\\apps\\idle.exe", "win:1", "win:2"]);
});

test("clickAction: launch, activate, minimize the active window, list several", () => {
  const [calc, idle, edit] = groupWindows([win("1", "c:\\e.exe", { active: true }), win("2", "c:\\e.exe"), win("3", "c:\\c.exe")], [{ path: "C:\\c.exe", name: "C" }, { path: "C:\\i.exe", name: "I" }], "grouped");
  assert.deepEqual(clickAction(idle, true), { op: "launch", path: "C:\\i.exe" });
  assert.deepEqual(clickAction(calc, true), { op: "activate", id: "3" });
  assert.deepEqual(clickAction(edit, true), { op: "list" });
  const [single] = groupWindows([win("9", "c:\\e.exe", { active: true })], [], "grouped");
  assert.deepEqual(clickAction(single, true), { op: "minimize", id: "9" });
  assert.deepEqual(clickAction(single, false), { op: "activate", id: "9" });
});

test("clock helpers: formats, next tick and month grid", () => {
  const d = new Date(2026, 11, 6, 17, 42, 30, 500);
  assert.match(clockParts(d, { hour12: "24", seconds: false, date: true }, "es-ES").time, /^17:42$/);
  assert.match(clockParts(d, { hour12: "12", seconds: true, date: true }, "en-US").time, /5:42:30\s?PM/);
  assert.equal(nextTick(d, false), 29500 + 15);
  assert.equal(nextTick(d, true), 500 + 15);
  const grid = monthGrid(2026, 11); // December 2026 starts on Tuesday
  assert.deepEqual(grid[0], [null, 1, 2, 3, 4, 5, 6]);
  assert.equal(grid.flat().filter(Boolean).length, 31);
});
