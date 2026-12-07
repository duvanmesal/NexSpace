// 0.3.0-beta.2 · NexDock panels and category windows: time until the window really appears on screen with its
// content, and memory of the pilot's process tree. Same method for any build (beta.1 baseline or beta.2).
//
//   node bench/Measure-Beta2.mjs --label beta1|beta2 [--pilot-dir <web-shell folder of the build>] [--opens 8]
//                                [--cycles 30] [--out <dir>]
//
// The pilot is isolated (fixture library in %TEMP%, taskbar agent in DEMO mode). Companion is enabled with setUi in
// that isolated library. The DevTools port only observes the pages; a Win32 poller (pilot_probe.py watch) records
// when each window of the host becomes visible.
//
// «Appears» = max(window visible, content drawn):
//   · window visible: first visibility transition of that window after the request (Win32, ~1 ms polling);
//   · content drawn: First Contentful Paint of a new page (a window built for this open) or, for a reused window,
//     the frame after its content was rendered (__nxPanelShown / __nxCategoryDrawn).
// The request time is Date.now() in the dock page right before the click / command (same clock as the poller).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { connect, delay, until } from "./devtools.mjs";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const label = arg("--label", "medicion");
const opens = Number(arg("--opens", "8"));
const cycles = Number(arg("--cycles", "30"));
// --shots <dir>: screen captures of the first two category opens at fixed times after the click (before/after evidence).
const shotsDir = process.argv.includes("--shots") ? resolve(arg("--shots", ".")) : null;
const here = fileURLToPath(new URL("../", import.meta.url));
const pilotDir = resolve(arg("--pilot-dir", here));
const out = resolve(arg("--out", join(here, "../../artifacts/tauri-nexcore/evidence/beta2-performance")));
const port = 9333;
const ps = (script) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
  encoding: "utf-8", cwd: pilotDir,
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, NEXSPACE_TASKBAR_DEMO: "1" },
}).stdout;
const probe = (...a) => JSON.parse(spawnSync("python", ["-X", "utf8", join(here, "bench/pilot_probe.py"), ...a], { encoding: "utf-8" }).stdout);
const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
const floatingOf = (url) => { try { return new URL(url).searchParams.get("floating"); } catch { return null; } };
const find = async (test) => { const t = (await pages().catch(() => [])).find((p) => test(floatingOf(p.url) ?? "")); return t ? connect(t.webSocketDebuggerUrl) : null; };

const launch = ps(`./Run-Pilot.ps1 -NoExplorer 2>$null | Out-String`);
const session = /"id":\s*"([0-9a-f]+)"/.exec(launch)?.[1];
const hostPid = Number(/"hostPid":\s*(\d+)/.exec(launch)?.[1]);
if (!session || !hostPid) { console.error("BLOCKED el piloto no arrancó: " + launch.slice(-400)); process.exit(2); }
const result = { label, session, build: /"build":\s*"([^"]+)"/.exec(launch)?.[1], at: new Date().toISOString(), memory: {}, calendar: [], search: [], category: [] };

// Win32 visibility transitions of the host's windows.
const events = [];
const watcher = spawn("python", ["-X", "utf8", join(here, "bench/pilot_probe.py"), "watch", String(hostPid)], { stdio: ["pipe", "pipe", "ignore"] });
createInterface({ input: watcher.stdout }).on("line", (line) => { try { events.push(JSON.parse(line)); } catch {} });
const shownAfter = (t0, test) => events.find((e) => e.t >= t0 && e.visible && test(e))?.t ?? null;
const hiddenAfter = (t0, test) => events.find((e) => e.t >= t0 && !e.visible && test(e))?.t ?? null;

try {
  const dock = await until(() => find((f) => f === "dock"), "No apareció NexDock.", 30_000);
  await until(() => dock.read(`!!document.querySelector(".nx-dock, .nx-taskbar")`), "NexDock sin contenido.", 30_000);
  await dock.read(`(async () => { const i = window.__TAURI_INTERNALS__.invoke; const m = await i("library", { request: { op: "manifest" } });
    const look = (() => { try { return JSON.parse(m.ui.look || "{}"); } catch { return {}; } })();
    look.v = 1; look.taskbar = { ...(look.taskbar || {}), mode: "companion" };
    await i("library", { request: { op: "setUi", profile: m.profile, ui: { ...m.ui, look: JSON.stringify(look) } } }); return true; })()`);
  await delay(2500);
  const bar = await until(() => find((f) => f === "dock"), "NexDock no volvió.", 15_000);
  await until(() => bar.read(`!!document.querySelector(".nx-tb-time")`), "La barra Companion no apareció.", 20_000);
  await delay(8000); // warm-up windows (beta.2: panel at 1.5 s, category window at 3 s) and idle
  result.memory.idle = probe("memory", String(hostPid));
  const manifest = await bar.read(`window.__TAURI_INTERNALS__.invoke("library", { request: { op: "manifest" } })`);
  const cats = manifest.categories.map((c) => ({ id: c.id, name: c.name }));
  result.categories = cats.length;

  const isPanel = (e) => e.title === "NexDock" && e.rect && e.rect[3] > 200;
  async function dockPanel(kind, open, ready) {
    const samples = [];
    for (let n = 0; n < opens; n++) {
      const t0 = await open();
      const page = await until(() => find((f) => f === "dockpanel"), `No apareció el panel (${kind}).`, 10_000);
      const content = await until(() => page.read(`(() => {
          if (!document.querySelector(${JSON.stringify(ready)})) return null;
          const s = window.__nxPanelShown;
          if (s && s.at >= ${t0}) return { at: s.paint, via: "raf" };
          const f = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
          if (f && performance.timeOrigin + f.startTime >= ${t0}) return { at: performance.timeOrigin + f.startTime, via: "fcp" };
          return null; })()`), `El panel (${kind}) no pintó.`, 10_000);
      await until(() => shownAfter(t0, isPanel), `El panel (${kind}) no se hizo visible.`, 5_000).catch(() => null);
      const visible = shownAfter(t0, isPanel);
      samples.push({ visibleMs: visible && Math.round(visible - t0), contentMs: Math.round(content.at - t0), via: content.via,
        appearsMs: visible && Math.round(Math.max(visible, content.at) - t0) });
      await page.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "dismiss" }).catch(() => 0), true`).catch(() => 0);
      page.close();
      const t1 = Date.now();
      await until(() => hiddenAfter(t1 - 5, isPanel) ?? (events.filter(isPanel).at(-1)?.visible === false), "El panel no se cerró.", 5_000).catch(() => 0);
      await delay(400);
    }
    return samples;
  }
  const at = (selector) => bar.read(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  // The Companion bar re-fits its width (e.g. after a category closes): read the clock's position before each click.
  const clickClock = async () => { const pt = await at(".nx-tb-clock, [aria-label$='Abrir calendario']"); const t0 = await bar.read("Date.now()"); await bar.click(pt); return t0; };
  result.calendar = await dockPanel("calendar", clickClock, ".nx-cal");
  result.search = await dockPanel("search", () => bar.read(`(async () => { const t = Date.now(); const p = JSON.stringify({ kind: "search", at: t }); localStorage.setItem("nx-dockpanel", p); await window.__TAURI_INTERNALS__.invoke("surface", { op: "dockpanel", category: "search", anchor: 200, payload: p }); return t; })()`), ".nx-dockpanel[data-kind='search']");

  // Category windows: open a DIFFERENT category each time (the realistic case for one reused window).
  const isCategoryPage = (f) => f === "catpanel" || f.startsWith("category_");
  async function category(n) {
    const cat = cats[n % cats.length];
    let shots = null;
    if (shotsDir && n < 2) {
      const grabber = spawn("python", ["-X", "utf8", join(here, "bench/pilot_probe.py"), "shots", String(hostPid), cat.name, join(shotsDir, `${label}-categoria${n + 1}`), "100,250,500,900,1500"], { stdio: ["pipe", "pipe", "ignore"] });
      let text = "";
      grabber.stdout.on("data", (d) => (text += d));
      shots = new Promise((ok) => grabber.on("exit", () => ok(text)));
      grabber.stdin.write("go\n");
    }
    const t0 = await bar.read(`(async () => { const t = Date.now(); await window.__TAURI_INTERNALS__.invoke("surface", { op: "category", profile: ${JSON.stringify(manifest.profile)}, category: ${JSON.stringify(cat.id)}, anchor: 120 }); return t; })()`);
    const isWin = (e) => e.title === cat.name;
    await until(() => shownAfter(t0, isWin), `La categoría ${n} no se hizo visible.`, 6_000);
    const page = await until(() => find((f) => f === "dockpanel" || f === `category_${manifest.profile}_${cat.id}`), "Sin página de categoría.", 6_000);
    const content = await until(() => page.read(`(() => {
        if (!document.querySelector("[data-tile], .nx-empty, .nx-title")) return null;
        const d = window.__nxCategoryDrawn;
        if (d && d.at >= ${t0}) return { at: d.at, via: "reveal" };
        const f = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
        if (f && performance.timeOrigin + f.startTime >= ${t0}) return { at: performance.timeOrigin + f.startTime, via: "fcp" };
        return null; })()`), "La categoría no pintó.", 6_000);
    page.close();
    if (shots) { try { (result.shots ??= []).push({ category: n + 1, frames: JSON.parse(await shots) }); } catch { /* reported as missing */ } }
    const visible = shownAfter(t0, isWin);
    // Close it the way the dock does (pressing the same category again).
    await bar.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "category", profile: ${JSON.stringify(manifest.profile)}, category: ${JSON.stringify(cat.id)}, anchor: 120 }).catch(() => 0), true`);
    const t1 = Date.now();
    await until(() => hiddenAfter(t1 - 5, isWin), "La categoría no se cerró.", 5_000).catch(() => 0);
    await delay(300);
    return { category: n % cats.length, visibleMs: Math.round(visible - t0), contentMs: Math.round(content.at - t0), via: content.via,
      appearsMs: Math.round(Math.max(visible, content.at) - t0) };
  }
  for (let n = 0; n < opens; n++) result.category.push(await category(n));
  result.memory.afterUse = probe("memory", String(hostPid));

  // Repeated use: open and close the calendar and a category many times, then look for growth or leftovers.
  result.memory.during = [];
  for (let n = 0; n < cycles; n++) {
    if (n > 0 && n % 20 === 0) result.memory.during.push({ cycle: n, ...probe("memory", String(hostPid)) });
    const t0 = await clickClock();
    const p = await until(() => find((f) => f === "dockpanel"), "Sin panel.", 5_000);
    await until(() => p.read(`(() => { const s = window.__nxPanelShown; return !!document.querySelector(".nx-cal") && (!s || s.at >= ${t0} || !!performance.getEntriesByType("paint").find((e) => performance.timeOrigin + e.startTime >= ${t0})); })()`), "Sin calendario.", 5_000);
    await p.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "dismiss" }).catch(() => 0), true`).catch(() => 0);
    p.close();
    await delay(250);
    await category(n);
  }
  await delay(3000);
  result.memory.afterCycles = probe("memory", String(hostPid));
  result.cycles = cycles;
  const pagesLeft = (await pages()).map((p) => floatingOf(p.url));
  result.pagesAfterCycles = pagesLeft;

  const sum = (s) => ({ appearsFirst: s[0]?.appearsMs ?? null, appearsMedianLater: median(s.slice(1).map((x) => x.appearsMs)),
    appearsMax: Math.max(...s.map((x) => x.appearsMs ?? 0)), visibleMedian: median(s.map((x) => x.visibleMs)),
    contentMedian: median(s.map((x) => x.contentMs)), via: [...new Set(s.map((x) => x.via))] });
  const mem = (m) => ({ total: m.privateTotalMB, ...m.privateMB, workingSet: m.workingSetTotalMB, workingSetWebview2: m.workingSetMB?.webview2, processes: m.processCount, renderers: m.webviewRenderers, windows: m.windows });
  result.summary = { calendar: sum(result.calendar), search: sum(result.search), category: sum(result.category),
    memory: { idle: mem(result.memory.idle), afterUse: mem(result.memory.afterUse), afterCycles: mem(result.memory.afterCycles) } };
} finally {
  watcher.stdin.end();
  ps(`./Run-Pilot.ps1 -StopSession ${session} 2>$null | Out-String`);
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${label}.json`), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.summary, null, 2));
