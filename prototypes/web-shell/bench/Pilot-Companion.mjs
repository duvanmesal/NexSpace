// 0.3.0-beta.2 · Arranca el piloto aislado con NexDock en modo Companion (biblioteca de fixtures, agente DEMO) y
// deja la sesión abierta. Imprime {session, hostPid}. Detener con: ./Run-Pilot.ps1 -StopSession <session>
//   node bench/Pilot-Companion.mjs [--fullscreen hide|keep] [--reserve]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { connect, delay, until } from "./devtools.mjs";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const root = fileURLToPath(new URL("../", import.meta.url));
const port = 9333;
const ps = (script) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
  encoding: "utf-8", cwd: root, env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, NEXSPACE_TASKBAR_DEMO: "1" },
}).stdout;
const launch = ps(`./Run-Pilot.ps1 -NoExplorer 2>$null | Out-String`);
const session = /"id":\s*"([0-9a-f]+)"/.exec(launch)?.[1];
const hostPid = Number(/"process":\s*\[\s*(\d+)/.exec(launch)?.[1] ?? /"hostPid":\s*(\d+)/.exec(launch)?.[1]);
if (!session) { console.error("BLOCKED " + launch.slice(-300)); process.exit(2); }
const find = async () => { const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === "page" && p.url.includes("floating=dock") && !p.url.includes("dockpanel")); return t ? connect(t.webSocketDebuggerUrl) : null; };
const dock = await until(find, "NexDock no apareció.", 30_000);
await until(() => dock.read(`!!document.querySelector(".nx-dock, .nx-taskbar")`), "NexDock sin contenido.", 30_000);
const fullscreen = arg("--fullscreen", "hide");
const reserve = process.argv.includes("--reserve");
const r = await dock.read(`(async () => { const i = window.__TAURI_INTERNALS__.invoke; const m = await i("library", { request: { op: "manifest" } });
  const look = (() => { try { return JSON.parse(m.ui.look || "{}"); } catch { return {}; } })();
  look.v = 1; look.taskbar = { ...(look.taskbar || {}), mode: "companion", fullscreen: ${JSON.stringify(fullscreen)}, reserve: ${reserve} };
  await i("library", { request: { op: "setUi", profile: m.profile, ui: { ...m.ui, look: JSON.stringify(look) } } }); return true; })()`);
await delay(3000);
console.log(JSON.stringify({ session, hostPid, companion: r, fullscreen, reserve, launch: launch.slice(0, 2000) }));
process.exit(0);
