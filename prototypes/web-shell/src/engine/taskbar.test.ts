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
  assert.deepEqual(n.modules.map((m) => m.id).sort(), ["apps", "categories", "clock", "logo", "media", "start", "stats", "system"]);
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
  // A vertical bar keeps the chosen variants when they fit, and compacts only what does not (the setting stays).
  const tall = planDock(cfg, 1400, { vertical: true, categories: 3, apps: 3 });
  assert.ok(tall.modules.every((m) => m.variant === cfg.modules.find((c) => c.id === m.id)!.variant), JSON.stringify(tall.modules));
  const short = planDock(cfg, 700, { vertical: true, categories: 3, apps: 3 });
  assert.ok(short.modules.some((m) => m.variant === "compact"));
  assert.ok(cfg.modules.every((m) => m.variant === "full" || !m.enabled));
  // Everything planned fits the column: no module spills out of the ends.
  const used = short.modules.reduce((s, m) => s + m.size, 0) + (short.modules.length - 1) * (cfg.gap + 1) + 40;
  assert.ok(used <= 700, String(used));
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

test("0.3.0-beta.3 · the player can be placed in any gap and widened by dragging, with spare room only", async () => {
  const { placeModule, PLAYER_EXTRA_MAX } = await import("./taskbar.ts");
  const ids = (c: typeof DEFAULT_TASKBAR) => c.modules.map((m) => m.id).join();
  assert.equal(ids(placeModule(DEFAULT_TASKBAR, "media", "apps")), "start,logo,categories,media,apps,stats,system,clock");
  assert.equal(ids(placeModule(DEFAULT_TASKBAR, "media", "start")), "media,start,logo,categories,apps,stats,system,clock");
  assert.equal(ids(placeModule(DEFAULT_TASKBAR, "media", null)), "start,logo,categories,apps,stats,system,clock,media");
  assert.equal(placeModule(DEFAULT_TASKBAR, "media", "stats"), DEFAULT_TASKBAR, "already there: nothing changes");
  assert.equal(placeModule(DEFAULT_TASKBAR, "media", "media"), DEFAULT_TASKBAR);
  const wide = planDock(DEFAULT_TASKBAR, 1800, { apps: 3, categories: 3 });
  const open = planDock(DEFAULT_TASKBAR, 1800, { apps: 3, categories: 3, extra: 180 });
  const size = (p: typeof wide) => p.modules.find((m) => m.id === "media")!.size;
  assert.equal(size(open), size(wide) + 180);
  assert.equal(size(planDock({ ...DEFAULT_TASKBAR, playerExtra: 90 }, 1800, { apps: 3, categories: 3 })), size(wide) + 90, "the saved width is used");
  assert.equal(size(planDock(DEFAULT_TASKBAR, 1800, { apps: 3, categories: 3, extra: 9999 })), size(wide) + PLAYER_EXTRA_MAX);
  assert.deepEqual(open.modules.map((m) => m.id), wide.modules.map((m) => m.id), "opening never pushes a module out");
  const tight = planDock(DEFAULT_TASKBAR, 900, { apps: 3, categories: 3, extra: PLAYER_EXTRA_MAX });
  const tightClosed = planDock(DEFAULT_TASKBAR, 900, { apps: 3, categories: 3 });
  assert.deepEqual(tight.modules.map((m) => m.id + m.variant), tightClosed.modules.map((m) => m.id + m.variant));
  assert.ok(size(tight) - size(tightClosed) <= PLAYER_EXTRA_MAX);
  assert.equal(size(tight) - size(tightClosed), tightClosed.playerRoom, "it grows up to the room there is, which the plan reports");
  assert.equal(wide.playerRoom, PLAYER_EXTRA_MAX);
  // At 1400 px the player is full but the apps can spare only a little: a bar that hugs its content may grow for it.
  const snug = planDock(DEFAULT_TASKBAR, 1400, { apps: 3, categories: 3 });
  const grown = planDock(DEFAULT_TASKBAR, 1400, { apps: 3, categories: 3, extra: 200, grow: 400 });
  assert.ok(snug.playerRoom > 0 && snug.playerRoom < 200);
  assert.equal(grown.playerRoom, PLAYER_EXTRA_MAX);
  assert.equal(size(grown) - size(snug), 200);
  assert.equal(grown.appsRoom, snug.appsRoom - snug.playerRoom, "the apps only give their spare room");
  assert.equal(planDock(DEFAULT_TASKBAR, 900, { apps: 3, categories: 3, extra: 200, grow: 400 }).playerRoom, 0, "a compact player is not widened");
  assert.equal(normalizeTaskbar({}).playerExtra, 0);
  assert.equal(normalizeTaskbar({ playerExtra: 123.6 }).playerExtra, 124);
  assert.equal(normalizeTaskbar({ playerExtra: 5000 }).playerExtra, PLAYER_EXTRA_MAX);
  assert.equal(normalizeTaskbar({ playerExtra: -4 }).playerExtra, -4, "reproductor-v4: it may be narrower than normal");
  assert.equal(normalizeTaskbar({ playerExtra: -5000 }).playerExtra, -258);
  assert.equal(normalizeTaskbar({}).waves, "subtle");
  assert.equal(normalizeTaskbar({ waves: "vivid" }).waves, "vivid");
  assert.equal(normalizeTaskbar({ waves: "loud" }).waves, "subtle");
  assert.equal(normalizeTaskbar({ waves: "storm" }).waves, "storm");
});

test("reproductor-v3: player place, pull-out, widget position and mouse reaction normalise safely", () => {
  const d = normalizeTaskbar({});
  assert.equal(d.playerPlace, "bar");
  assert.equal(d.playerPull, true);
  assert.equal(d.playerWidget, null);
  assert.equal(d.pointer, "liquid");
  assert.equal(normalizeTaskbar({ playerPlace: "widget" }).playerPlace, "widget");
  assert.equal(normalizeTaskbar({ playerPlace: "desk" }).playerPlace, "bar");
  assert.equal(normalizeTaskbar({ playerPull: false }).playerPull, false);
  assert.equal(normalizeTaskbar({ playerPull: "no" }).playerPull, true);
  assert.deepEqual(normalizeTaskbar({ playerWidget: { x: 120.4, y: -30.6 } }).playerWidget, { x: 120, y: -31 });
  assert.equal(normalizeTaskbar({ playerWidget: { x: NaN, y: 4 } }).playerWidget, null);
  assert.equal(normalizeTaskbar({ playerWidget: { x: 1e7, y: 4 } }).playerWidget, null);
  assert.equal(normalizeTaskbar({ playerWidget: [1, 2] }).playerWidget, null);
  assert.equal(normalizeTaskbar({ pointer: "light" }).pointer, "light");
  assert.equal(normalizeTaskbar({ pointer: "laser" }).pointer, "liquid");
});

test("reproductor-v4 · the player can be made narrower than «Completo», down to PLAYER_MIN, and the apps get that room", async () => {
  const { PLAYER_MIN, PLAYER_SHRINK_MAX, WIDGET_KINDS } = await import("./taskbar.ts");
  const size = (p: ReturnType<typeof planDock>) => p.modules.find((m) => m.id === "media")!.size;
  for (const look of [DEFAULT_TASKBAR, { ...DEFAULT_TASKBAR, mediaArt: "cover" as const }, { ...DEFAULT_TASKBAR, mediaArt: "cover" as const, shape: "classic" as const }]) {
    const normal = planDock(look, 1800, { apps: 3, categories: 3 });
    const narrow = planDock(look, 1800, { apps: 3, categories: 3, extra: -60 });
    assert.equal(size(narrow), size(normal) - 60);
    assert.equal(narrow.appsRoom, normal.appsRoom + 60, "the apps get the room the player gave");
    assert.equal(normal.playerShrink, Math.min(PLAYER_SHRINK_MAX, size(normal) - PLAYER_MIN));
    assert.equal(size(planDock(look, 1800, { apps: 3, categories: 3, extra: -9999 })), PLAYER_MIN, "never narrower than the smallest player");
    assert.equal(size(planDock({ ...look, playerExtra: -100 }, 1800, { apps: 3, categories: 3 })), size(normal) - 100, "the saved width is used");
  }
  // A compact or vertical player is not narrowed (it has its own size).
  assert.equal(planDock(DEFAULT_TASKBAR, 900, { apps: 3, categories: 3, extra: -100 }).playerShrink, 0);
  assert.equal(planDock(DEFAULT_TASKBAR, 900, { vertical: true, apps: 3, categories: 3, extra: -100 }).playerShrink, 0);
  // The widget settings come back as they were saved, and safely by default.
  const n = normalizeTaskbar({});
  assert.deepEqual([n.widgetKind, n.lyrics, n.lyricsSource, n.lyricsFolder], ["pill", true, "web", null], "the widget starts small and finds lyrics automatically (file first, then online)");
  for (const k of WIDGET_KINDS) assert.equal(normalizeTaskbar({ widgetKind: k }).widgetKind, k);
  assert.equal(normalizeTaskbar({ widgetKind: "huge" }).widgetKind, "pill");
  assert.equal(normalizeTaskbar({ lyricsSource: "web", lyricsFolder: "C:\\Letras" }).lyricsSource, "web");
  assert.equal(normalizeTaskbar({ lyricsFolder: 3 }).lyricsFolder, null);
});

test("mockups-estilos-logo · the logo is off by default, moves like the player, widens up to LOGO_EXTRA_MAX and keeps only safe picture names", async () => {
  const { normalizeTaskbar, placeModule, planDock, logoSize, LOGO_EXTRA_MAX, LOGO_FILE, DEFAULT_TASKBAR } = await import("./taskbar.ts");
  const d = normalizeTaskbar({});
  assert.equal(d.modules.find((m) => m.id === "logo")!.enabled, false, "the logo is added in Personalizar NexDock › Módulos");
  assert.deepEqual([d.logoExtra, d.logoImage, d.logoAnimate, d.logoFocus], [0, null, "always", "center"]);
  // Older documents without the logo get it, switched off, after Inicio.
  const old = normalizeTaskbar({ modules: [{ id: "start", enabled: true, variant: "full" }, { id: "clock", enabled: true, variant: "full" }] });
  assert.equal(old.modules.find((m) => m.id === "logo")!.enabled, false);
  // Only names NexSpace gives its copies: never a path.
  for (const bad of ["C:\\Users\\x\\foto.gif", "../logo-0123456789abcdef.gif", "logo-0123456789abcdef.exe", "logo-xyz.png", 5])
    assert.equal(normalizeTaskbar({ logoImage: bad }).logoImage, null, String(bad));
  assert.equal(normalizeTaskbar({ logoImage: "logo-0123456789abcdef.gif" }).logoImage, "logo-0123456789abcdef.gif");
  assert.ok(LOGO_FILE.test("logo-0123456789abcdef.webp"));
  assert.equal(normalizeTaskbar({ logoExtra: 9999 }).logoExtra, LOGO_EXTRA_MAX);
  assert.equal(normalizeTaskbar({ logoExtra: -40 }).logoExtra, 0);
  assert.equal(normalizeTaskbar({ logoAnimate: "loop" }).logoAnimate, "always");
  assert.equal(normalizeTaskbar({ logoFocus: "left" }).logoFocus, "left");
  assert.equal(normalizeTaskbar({ logoFocus: "diagonal" }).logoFocus, "center");
  // On the bar: anywhere, like the player.
  const on = { ...DEFAULT_TASKBAR, modules: DEFAULT_TASKBAR.modules.map((m) => (m.id === "logo" ? { ...m, enabled: true } : m)) };
  const ids = (c: typeof DEFAULT_TASKBAR) => c.modules.map((m) => m.id).join();
  assert.equal(ids(placeModule(on, "logo", null)), "start,categories,apps,media,stats,system,clock,logo");
  assert.equal(ids(placeModule(on, "logo", "clock")), "start,categories,apps,media,stats,system,logo,clock");
  const plain = planDock(on, 1800, { apps: 3, categories: 3 });
  const logo = plain.modules.find((m) => m.id === "logo")!;
  assert.equal(logo.size, logoSize(on));
  assert.ok(plain.logoRoom > 0 && plain.logoRoom <= LOGO_EXTRA_MAX, "a long bar has room for a longer logo");
  const wide = planDock({ ...on, logoExtra: 120 }, 1800, { apps: 3, categories: 3 });
  assert.equal(wide.modules.find((m) => m.id === "logo")!.size, logo.size + 120);
  assert.equal(planDock(on, 1800, { apps: 3, categories: 3, vertical: true }).logoRoom, 0, "vertical bars do not widen it");
  assert.equal(planDock(DEFAULT_TASKBAR, 1800, { apps: 3 }).modules.some((m) => m.id === "logo"), false, "off: not on the bar");
});

test("a «Completo» player is kept before compacting it: the apps scroll sooner and a hugging bar grows", () => {
  // The case reported in the pilot: 1920 px at 80 %, «Fondo del reproductor» in Obsidian (490 px), 4+ apps.
  const cfg = normalizeTaskbar({ mode: "companion", shape: "obsidian", layout: "centered", width: 80, icon: 30, mediaArt: "cover" });
  const length = 1536 - 48;
  for (const apps of [4, 6, 12]) {
    const p = planDock(cfg, length, { categories: 3, apps, grow: 1920 - 64 - length });
    assert.equal(p.modules.find((m) => m.id === "media")?.variant, "full", `${apps} apps`);
    assert.deepEqual(p.squeezed, []);
    assert.ok(p.appsRoom >= 2 * appPitch(30) + 56, "room for two icons and the arrows");
  }
  // A narrower screen: the bar grows past its «Ancho» to keep the player, and says how much.
  const small = planDock(cfg, Math.round(1600 * 0.8) - 48, { categories: 3, apps: 6, grow: 1600 - 64 - (Math.round(1600 * 0.8) - 48) });
  assert.equal(small.modules.find((m) => m.id === "media")?.variant, "full");
  assert.ok(small.grown > 0);
  // Without room even then (no growth allowed), it is compacted and reported as squeezed.
  const tight = planDock(cfg, 900, { categories: 3, apps: 6 });
  assert.equal(tight.modules.find((m) => m.id === "media")?.variant, "compact");
  assert.ok(tight.squeezed.includes("media"));
});
