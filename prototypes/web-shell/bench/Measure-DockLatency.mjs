// 0.3.0-beta.2 · Latencia de los paneles de NexDock (calendario y búsqueda) y del IPC, en el piloto aislado.
// Arranca el piloto (biblioteca de fixtures, agente en modo DEMO: solo procesos de prueba), activa el modo
// Companion mediante setUi en la biblioteca AISLADA, mide y detiene el piloto. El puerto 9333 solo observa.
//
//   node bench/Measure-DockLatency.mjs --label antes|despues [--opens 8] [--out <dir>]
//
// Métrica principal (igual antes y después): «clic → primer fotograma con el contenido del panel».
//   · Origen: la hora del clic que el propio NexDock guarda en el payload del panel (`at`, Date.now()).
//   · Fin: el primer fotograma pintado con `.nx-cal` (o el resultado de búsqueda) en la ventana del panel:
//     si el panel es una página nueva, su First Contentful Paint (performance, época absoluta); si la página ya
//     existía (panel precalentado), el requestAnimationFrame posterior al render que registra el panel.
// El clic llega por CDP (Input.dispatchMouseEvent), que recorre la canalización de entrada del navegador pero no la
// cola de Windows: la cifra no incluye la latencia del ratón físico (igual en ambas mediciones).
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, delay, until } from "./devtools.mjs";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const label = arg("--label", "medicion");
const opens = Number(arg("--opens", "8"));
const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(arg("--out", join(root, "../../artifacts/tauri-nexcore/evidence/beta2-latency")));
const port = 9333;
const ps = (script) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
  encoding: "utf-8", cwd: root,
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, NEXSPACE_TASKBAR_DEMO: "1" },
}).stdout;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
// «floating=dock» must not match «floating=dockpanel» (0.3.0-beta.2 creates the panel hidden in advance).
const matches = (url, fragment) => {
  if (fragment.endsWith("_")) return url.includes(fragment);
  const value = new URL(url).searchParams.get("floating");
  return "floating=" + value === fragment;
};
const find = async (fragment) => { const t = (await pages().catch(() => [])).find((p) => matches(p.url, fragment)); return t ? connect(t.webSocketDebuggerUrl) : null; };

const launch = ps(`./Run-Pilot.ps1 -NoExplorer 2>$null | Out-String`);
const session = /"id":\s*"([0-9a-f]+)"/.exec(launch)?.[1];
if (!session) { console.error("BLOCKED el piloto no arrancó: " + launch.slice(-400)); process.exit(2); }
const result = { label, session, at: new Date().toISOString(), calendar: [], search: [], ipc: {} };
try {
  const dock = await until(() => find("floating=dock"), "No apareció NexDock.", 30_000);
  await until(() => dock.read(`!!document.querySelector(".nx-dock, .nx-taskbar")`), "NexDock sin contenido.", 30_000);
  // Companion en la biblioteca aislada del piloto (la del usuario no se toca).
  await dock.read(`(async () => { const i = window.__TAURI_INTERNALS__.invoke; const m = await i("library", { request: { op: "manifest" } });
    const look = (() => { try { return JSON.parse(m.ui.look || "{}"); } catch { return {}; } })();
    look.v = 1; look.taskbar = { ...(look.taskbar || {}), mode: "companion" };
    try { await i("library", { request: { op: "setUi", profile: m.profile, ui: { ...m.ui, look: JSON.stringify(look) } } }); return true; } catch (e) { return "setUi: " + String(e) + " ui=" + JSON.stringify(m.ui).slice(0, 300); } })()`).then((r) => { if (r !== true) throw new Error(r); });
  await delay(2500);
  const bar = await until(async () => (await find("floating=dock")) ?? null, "NexDock no volvió.", 15_000);
  await until(() => bar.read(`!!document.querySelector(".nx-tb-time")`), "La barra Companion no apareció.", 20_000);
  await delay(1500);

  // IPC: ida y vuelta de manifest (NexCore) y snapshot (agente de la barra), 20 muestras cada una.
  result.ipc = await bar.read(`(async () => { const i = window.__TAURI_INTERNALS__.invoke; const t = async (f) => { const s = []; for (let k = 0; k < 20; k++) { const a = performance.now(); await f(); s.push(performance.now() - a); } s.sort((x, y) => x - y); return { median: +s[10].toFixed(1), max: +s[19].toFixed(1) }; };
    return { manifest: await t(() => i("library", { request: { op: "manifest" } })), snapshot: await t(() => i("taskbar", { op: "snapshot" })) }; })()`);

  async function measure(kind, open, ready) {
    const samples = [];
    for (let n = 0; n < opens; n++) {
      await open();
      const panel = await until(() => find("floating=dockpanel"), `No apareció el panel (${kind}).`, 10_000);
      const sample = await until(() => panel.read(`(() => {
          if (!document.querySelector(${JSON.stringify(ready)})) return null;
          const p = JSON.parse(localStorage.getItem("nx-dockpanel") || "null");
          const fcp = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
          const shown = window.__nxPanelShown;
          if (shown && p && shown.at === p.at) return { ms: Math.round(shown.paint - p.at), via: "raf", reused: true, visibility: document.visibilityState, visibleMs: window.__nxPanelVisible && window.__nxPanelVisible >= p.at ? Math.round(window.__nxPanelVisible - p.at) : null };
          if (fcp && p && performance.timeOrigin + fcp.startTime >= p.at) return { ms: Math.round(performance.timeOrigin + fcp.startTime - p.at), via: "fcp", reused: false };
          return null; })()`), `El panel (${kind}) no pintó contenido.`, 10_000);
      samples.push(sample);
      await panel.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "dismiss" }).catch(() => 0), true`).catch(() => 0);
      panel.close();
      await until(async () => { const p = await find("floating=dockpanel"); if (!p) return true; const v = await p.read(`document.visibilityState`).catch(() => "hidden"); p.close(); return v === "hidden"; }, "El panel no se cerró.", 5_000).catch(() => 0);
      await delay(400);
    }
    return samples;
  }
  const clickOn = (selector) => async () => {
    const pt = await bar.read(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    await bar.click(pt);
  };
  result.calendar = await measure("calendar", clickOn(".nx-tb-clock, [aria-label$='Abrir calendario']"), ".nx-cal");
  // shownMs: the host's «dockpanel» command returns only after ShowWindow (panel.show()) and focus: the round trip is
  // an upper bound of «request → window visible on screen» measured on the host side (WebView2 keeps reporting
  // document.visibilityState = "visible" for a hidden host window, so the page cannot measure it).
  const shown = [];
  result.search = await measure("search", async () => shown.push(await bar.read(`(async () => { const p = JSON.stringify({ kind: "search", at: Date.now() }); localStorage.setItem("nx-dockpanel", p); const a = performance.now(); await window.__TAURI_INTERNALS__.invoke("surface", { op: "dockpanel", category: "search", anchor: 200, payload: p }); return Math.round(performance.now() - a); })()`)), ".nx-dockpanel[data-kind='search'] input, .nx-dockpanel[data-kind='search']");
  result.search.forEach((s, i) => { s.shownMs = shown[i] ?? null; });
  // Categorías de NexDock (ventana emergente de una categoría): clic → primer fotograma con fichas.
  result.category = [];
  for (let n = 0; n < Math.min(opens, 5); n++) {
    const t0 = await bar.read(`(async () => { const m = await window.__TAURI_INTERNALS__.invoke("library", { request: { op: "manifest" } }); const t = Date.now(); await window.__TAURI_INTERNALS__.invoke("surface", { op: "category", profile: m.profile, category: m.categories[0].id, anchor: 120 }); return t; })()`);
    const pop = await until(() => find("floating=category_"), "No apareció la categoría.", 10_000);
    const ms = await until(() => pop.read(`(() => { if (!document.querySelector("[data-tile], .nx-empty, .nx-title")) return null; const f = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint"); return f ? Math.round(performance.timeOrigin + f.startTime - ${t0}) : null; })()`), "La categoría no pintó.", 10_000);
    result.category.push({ ms, via: "fcp" });
    await pop.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "dismiss" }).catch(() => 0), true`).catch(() => 0);
    pop.close();
    await bar.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "category" }).catch(() => 0), true`).catch(() => 0);
    await until(async () => !(await find("floating=category_")), "La categoría no se cerró.", 5_000).catch(() => 0);
    await delay(400);
  }
  const summary = (s) => ({ first: s[0]?.ms ?? null, medianLater: median(s.slice(1).map((x) => x.ms)), max: Math.max(...s.map((x) => x.ms)), via: [...new Set(s.map((x) => x.via))], shownFirst: s[0]?.shownMs ?? null, shownMedianLater: median(s.slice(1).map((x) => x.shownMs).filter((x) => x != null)) });
  result.summary = { calendar: summary(result.calendar), search: summary(result.search), category: summary(result.category), ipc: result.ipc };
} finally {
  ps(`./Run-Pilot.ps1 -StopSession ${session} 2>$null | Out-String`);
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${label}.json`), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.summary, null, 2));
