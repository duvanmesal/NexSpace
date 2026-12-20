/**
 * ADR-035 · CPU y GPU de un piloto abierto, escena por escena: canción en pausa, en silencio, olas, puntero y reproductor.
 * CPU en % de un núcleo. Turnos alternos; una escena que no se confirma se descarta. No ejecutar nada más mientras mide.
 *
 *   1. Abrir el piloto con WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<puerto> y NEXSPACE_TASKBAR_DEMO=1.
 *   2. Canción de demostración, sin audio: NexSpace.CorePilot.exe --test-window DEMO --media --covers
 *   3. node bench/Measure-Consumo.mjs <pid del piloto> <puerto> [repeticiones]
 *
 * El piloto debe tener NexDock Companion y algún contenedor en pantalla. Al terminar deja las olas en «suaves» y el
 * reproductor en la barra: usar una sesión aislada, nunca la de la persona.
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { connect, delay } from "./devtools.mjs";

const [pid, port = "9334", times = "3"] = process.argv.slice(2);
if (!pid) throw new Error("Uso: node bench/Measure-Consumo.mjs <pid> <puerto> [repeticiones]");
const list = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
const until = async (f, ms = 12000) => { const t0 = Date.now(); for (;;) { let v; try { v = await f(); } catch {} if (v || Date.now() - t0 > ms) return v; await delay(60); } };
const pages = {}; const view = async (k) => (pages[k] ??= await connect((await until(async () => (await list()).find((t) => t.url.split("floating=")[1] === k || t.url.endsWith(k)))).webSocketDebuggerUrl));
async function probe(pid) {
  const c = spawn("python", [fileURLToPath(new URL("./consumo_probe.py", import.meta.url)), String(pid)], { stdio: ["pipe", "pipe", "inherit"] });
  const it = createInterface({ input: c.stdout })[Symbol.asyncIterator](); await it.next();
  const mark = async () => { c.stdin.write("m\n"); return JSON.parse((await it.next()).value); };
  return { mark, end: () => c.stdin.end() };
}
const med = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
/** Turnos alternos: cada escena n veces; check devuelve false si la escena no era la que dice. */
async function compare(p, scenes, { n = 5, ms = 6000 } = {}) {
  const res = {}; const names = Object.keys(scenes);
  for (let r = 0; r < n; r++) for (const k of r % 2 ? [...names].reverse() : names) {
    await scenes[k].on?.(); await delay(1000); const ok0 = scenes[k].check ? await scenes[k].check() : true; await p.mark(); await delay(ms); const m = await p.mark(); const ok = ok0 && (scenes[k].check ? await scenes[k].check() : true);
    if (ok) (res[k] ??= []).push(m); else console.log("  descartada", k);
  }
  for (const k of names) { const l = res[k] ?? []; if (!l.length) { console.log(k, "SIN DATOS"); continue; } const roles = {}; for (const x of l) for (const r in x.roles) (roles[r] ??= []).push(x.roles[r]);
    console.log(k.padEnd(34), `CPU ${med(l.map((x) => x.cpu)).toFixed(1)} (${Math.min(...l.map((x) => x.cpu)).toFixed(1)}–${Math.max(...l.map((x) => x.cpu)).toFixed(1)})`, `GPU ${med(l.map((x) => x.gpu ?? 0)).toFixed(1)}`, `n=${l.length}`, Object.entries(roles).map(([r, v]) => r.replace("webview2-", "") + " " + (v.length === l.length ? med(v) : med([...v, ...Array(l.length - v.length).fill(0)])).toFixed(1)).filter((s) => !s.endsWith(" 0.0")).join(", ")); }
  return res;
}
const D = await view("dock");
const lib = (r) => D.read(`window.__TAURI_INTERNALS__.invoke("library", { request: ${JSON.stringify(r)} })`);
const getLook = async () => { const m = await lib({ op: "manifest" }); return { m, look: JSON.parse(m.ui.look) }; };
async function setBar(patch) { const { m, look } = await getLook(); if (Object.entries(patch).every(([k, v]) => JSON.stringify(look.taskbar[k]) === JSON.stringify(v))) return; look.taskbar = { ...look.taskbar, ...patch }; await lib({ op: "setUi", profile: m.profile, ui: { ...m.ui, look: JSON.stringify(look) } }); await delay(1800); }
const beat = (v, on) => v.read(`(() => { clearInterval(window.__beat); if (${on}) { let i = 0; window.__beat = setInterval(() => { const t = (i++ * 0.033); const b = Math.max(0, 1 - ((t * 2) % 1) * 3); dispatchEvent(new CustomEvent("nx-taskbar", { detail: { t: "levels", peak: 0.35 + 0.3 * b, bass: 0.12 + 0.55 * b, mid: 0.2 + 0.1 * Math.sin(t * 3), high: 0.08 + 0.12 * Math.abs(Math.sin(t * 7)) } })); }, 33); } return 1; })()`);
const media = (action) => D.read(`window.__TAURI_INTERNALS__.invoke("taskbar", { op: "media", action: ${JSON.stringify(action)} }).catch((e) => "error " + e)`);
const song = () => D.read(`document.querySelector("nav").innerHTML.includes("DEMO")`);
const player = () => view("player");
const n = +times; await until(song, 15000); const p = await probe(+pid);
const barOn = () => D.read(`!!document.querySelector('[data-module=media] [aria-label="Pausar"]')`);
const barPlay = async (yes) => { if ((await barOn()) !== yes) { await media("toggle"); await until(async () => (await barOn()) === yes, 5000); } };
const bar = (waves, play, snd) => ({ on: async () => { await setBar({ waves, playerPlace: "bar" }); await barPlay(play); await beat(D, snd); await delay(snd ? 1500 : 2500); }, check: async () => (await barOn()) === play });
console.log("── Barra"); await compare(p, { "canción en pausa": bar("subtle", false, false), "suena en silencio": bar("subtle", true, false), "olas suaves": bar("subtle", true, true), "olas vivas": bar("vivid", true, true), "olas tormenta": bar("storm", true, true) }, { n });
await beat(D, false); await barPlay(false); await setBar({ waves: "subtle" });
const G = await connect((await list()).find((t) => t.url.includes("floating=group_")).webSocketDebuggerUrl);
const over = (on) => G.read(`(() => { const t = document.querySelector(".nx-card"); t.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 200, clientY: ${on ? 12 : -500} })); ${on ? "" : `document.documentElement.dispatchEvent(new PointerEvent("pointerleave")); window.dispatchEvent(new Event("blur"));`} return 1; })()`);
console.log("── Puntero"); await compare(p, { "fuera": { on: () => over(false) }, "quieto en un contenedor": { on: async () => { await over(true); await delay(2000); } } }, { n }); await over(false);
console.log("── Reproductor flotante"); await setBar({ waves: "off", playerPlace: "widget", widgetKind: "card" }); const W = await player(); await until(() => W.read(`!!document.querySelector(".nx-pw")`)); await delay(1500);
const is = () => W.read(`document.querySelector(".nx-pw").dataset.playing !== undefined`);
const st = (kind, play, waves = "off", lyr) => ({ on: async () => { await setBar({ waves, playerPlace: "widget", widgetKind: kind }); await until(() => W.read(`document.querySelector(".nx-pw")?.dataset.kind === "${kind}"`)); if ((await is()) !== play) { await media("toggle"); await until(async () => (await is()) === play, 5000); } await beat(D, waves !== "off"); await beat(W, waves !== "off"); await W.read(`(() => { dispatchEvent(new CustomEvent("nx-taskbar", { detail: { t: "timeline", position: 1, length: 200, at: Date.now(), rate: 1, playing: ${play} } })); return 1; })()`); await delay(1200); }, check: async () => (await is()) === play && (await W.read(`document.querySelector(".nx-pw").dataset.kind`)) === kind });
await compare(p, { "portada en pausa": st("disc", false), "portada sonando": st("disc", true), "letra sonando": st("lyrics", true), "píldora, olas suaves": st("pill", true, "subtle") }, { n });
await beat(D, false); await beat(W, false); if (await is()) await media("toggle"); await setBar({ waves: "subtle", playerPlace: "bar", widgetKind: "pill" }); p.end(); process.exit();
