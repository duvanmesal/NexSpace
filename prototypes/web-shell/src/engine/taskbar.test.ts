import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TASKBAR, dateShown, effectiveModules, fingerprint, setDate, setVariant, appPitch, batteryView, clickAction, clockParts, groupWindows, keepOrder, monthGrid, moveModule, nextTick, normalizeTaskbar, planDock, withShape,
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
  assert.deepEqual(n.modules.map((m) => m.id).sort(), ["apps", "categories", "clock", "media", "start", "stats", "system"]);
  assert.equal(n.modules.find((m) => m.id === "stats")!.enabled, false, "widgets are off until the person adds them");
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

test("batería: un PC de escritorio sin batería no muestra un estado de error ni un enchufe", () => {
  assert.deepEqual(batteryView({ state: "none", present: false, plugged: true, charging: false, percent: null }), { kind: "hidden" });
  assert.deepEqual(batteryView({ state: "unknown", present: false, plugged: null, charging: false, percent: null }), { kind: "hidden" });
  // Old agents without "state": no battery and no error → hidden.
  assert.deepEqual(batteryView({ present: false, plugged: true, charging: false, percent: null }), { kind: "hidden" });
});
test("batería: un fallo real de lectura se distingue de «no hay batería»", () => {
  const v = batteryView({ state: "error", present: false, plugged: null, charging: false, percent: null, error: true });
  assert.equal(v.kind, "error");
  assert.equal(batteryView({ present: false, plugged: null, charging: false, percent: null, error: true }).kind, "error");
});
test("batería: un portátil muestra porcentaje y carga", () => {
  const v = batteryView({ state: "present", present: true, plugged: true, charging: true, percent: 54 });
  assert.equal(v.kind, "battery");
  if (v.kind === "battery") { assert.equal(v.level, "medium"); assert.match(v.label, /54 %, cargando/); }
});
test("Compacta: pedir un módulo completo o la fecha cambia de verdad la barra (antes se guardaba y se ignoraba)", () => {
  const compact = normalizeTaskbar({ mode: "companion", layout: "compact" });
  assert.ok(effectiveModules(compact).every((m) => m.variant === "compact"));
  assert.equal(dateShown(compact), false);
  const media = setVariant(compact, "media", "full");
  assert.equal(media.layout, "centered");
  assert.deepEqual(effectiveModules(media).filter((m) => m.variant === "full").map((m) => m.id), ["media"]);
  const date = setDate(compact, true);
  assert.equal(dateShown(date), true);
  // A→B→A, y el resto de opciones intacto tras leer lo guardado.
  const back = normalizeTaskbar(JSON.parse(JSON.stringify(setVariant({ ...media, overlap: "keep" }, "media", "compact"))));
  assert.ok(effectiveModules(back).every((m) => m.variant === "compact"));
  assert.equal(back.overlap, "keep");
});
test("la huella que confirma «Aplicar» distingue cada opción y es la misma tras guardar y leer", () => {
  const a = normalizeTaskbar({ mode: "companion" });
  const variants = [a, { ...a, overlap: "keep" }, { ...a, fullscreen: "keep" }, { ...a, height: 80 }, { ...a, clock: { ...a.clock, seconds: true } }, setVariant(a, "media", "compact")] as typeof a[];
  assert.equal(new Set(variants.map((v) => fingerprint(v))).size, variants.length);
  for (const v of variants) assert.equal(fingerprint(normalizeTaskbar(JSON.parse(JSON.stringify(v)))), fingerprint(v));
});
test("NexDock se aparta por defecto de la ventana activa que lo cubre; «keep» se conserva", () => {
  assert.equal(normalizeTaskbar({}).overlap, "aside");
  assert.equal(normalizeTaskbar({ overlap: "keep" }).overlap, "keep");
  assert.equal(normalizeTaskbar({ overlap: "raro" }).overlap, "aside");
});

test("the shape of the bar is kept and confirmed; a bar already in use keeps the classic one until the person chooses", () => {
  assert.equal(normalizeTaskbar(undefined).shape, "obsidian");
  assert.equal(normalizeTaskbar({ mode: "classic" }).shape, "obsidian");
  assert.equal(normalizeTaskbar({ mode: "companion" }).shape, "classic");
  assert.equal(normalizeTaskbar({ mode: "replacement" }).shape, "classic");
  for (const shape of ["obsidian", "classic"] as const) assert.equal(normalizeTaskbar({ mode: "companion", shape }).shape, shape);
  assert.equal(normalizeTaskbar({ mode: "companion", shape: "redonda" }).shape, "classic");
  const a = normalizeTaskbar({ mode: "companion", shape: "obsidian" });
  assert.notEqual(fingerprint(a), fingerprint({ ...a, shape: "classic" }));
});
test("changing the shape back and forth changes nothing else", () => {
  const mine = normalizeTaskbar({
    mode: "companion", shape: "classic", height: 80, gap: 6, mediaArt: "cover", labels: true, overlap: "keep", pinned: [{ path: "C:\\a\\b.exe", name: "B" }],
    modules: [{ id: "clock" }, { id: "media", enabled: false }, { id: "start", variant: "compact" }], clock: { hour12: "24", seconds: true, date: false },
  });
  const there = withShape(mine, "obsidian");
  assert.deepEqual({ ...there, shape: "classic" }, mine);
  assert.deepEqual(withShape(there, "classic"), mine);
  // From the classic dock, asking for a shape asks for the bar.
  assert.deepEqual(withShape(normalizeTaskbar({ height: 72 }), "classic"), { ...normalizeTaskbar({ height: 72 }), mode: "companion", shape: "classic" });
});

test("the cover mode is kept, repaired and changes the fingerprint; older documents keep the thumbnail", () => {
  assert.equal(normalizeTaskbar({ mode: "companion" }).mediaArt, "thumbnail");
  assert.equal(normalizeTaskbar({ mediaArt: "cover" }).mediaArt, "cover");
  assert.equal(normalizeTaskbar({ mediaArt: "poster" }).mediaArt, "thumbnail");
  assert.notEqual(fingerprint(normalizeTaskbar({})), fingerprint(normalizeTaskbar({ mediaArt: "cover" })));
});

test("packaged apps can be pinned by their AppUserModelID; anything else that is not a program cannot", () => {
  const paths = normalizeTaskbar({ pinned: ["shell:appsfolder\\Contoso.App_8wekyb3d8bbwe!App", "shell:startup", "shell:appsfolder\\x!y & calc", "C:\\a\\b.exe"].map((path) => ({ path, name: "x" })) }).pinned.map((p) => p.path);
  assert.deepEqual(paths, ["shell:appsfolder\\Contoso.App_8wekyb3d8bbwe!App", "C:\\a\\b.exe"]);
  const e = groupWindows([win("1", "shell:appsfolder\\contoso.app_8wekyb3d8bbwe!app")], [{ path: paths[0], name: "Contoso" }], "grouped");
  assert.equal(e.length, 1);
  assert.equal(e[0].pinned, true);
});

test("a change of focus does not move the icons; new applications go last and pinned ones first", () => {
  const list = (...apps: string[]) => apps.map((a, i) => win(String(i), a));
  const keys = (es: { key: string }[]) => es.map((e) => e.key.slice(-1));
  const pin = [{ path: "C:\\p.exe", name: "P" }];
  const one = keepOrder(groupWindows(list("a", "b", "c"), [], "grouped"), []);
  assert.deepEqual(keys(one), ["a", "b", "c"]);
  const two = keepOrder(groupWindows(list("c", "d", "a", "b"), [], "grouped"), one.map((e) => e.key));
  assert.deepEqual(keys(two), ["a", "b", "c", "d"]);
  const three = keepOrder(groupWindows(list("d", "c", "a"), pin, "grouped"), two.map((e) => e.key));
  assert.deepEqual(three.map((e) => e.pinned), [true, false, false, false]);
  assert.deepEqual(keys(three).slice(1), ["a", "c", "d"]);
});
