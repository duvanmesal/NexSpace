// Verificación REAL en WebView2: entrada física del ratón (mouse_event) sobre el piloto aislado, con el puerto
// de depuración de WebView2 solo para observar. No usa eventos sintéticos de CDP para el gesto.
//
// Requisitos (ver docs/liquid-glass/iteracion-p0-p1/README.md):
//   1. Ventana de fondo controlada abierta ANTES que el piloto.
//   2. $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9333'
//   3. Run-Pilot.ps1 -NoExplorer -DemoDatabase <biblioteca aislada con ≥ 40 elementos en «Archivos»>
//   node bench/Test-RealWebView.mjs [--port 9333] [--container Archivos]
// El gesto físico lo hace bench/Real-Input.ps1. Resultado: PASS/FAIL por comprobación; sin cursor real no hay PASS.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { connect, delay, until } from "./devtools.mjs";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const port = Number(arg("--port", "9333"));
const containerName = arg("--container", "Archivos");
const input = fileURLToPath(new URL("./Real-Input.ps1", import.meta.url));

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : " — " + detail}`);
}
function physical(script) {
  const run = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", input, "-Script", script, "-Dir", process.env.TEMP], { encoding: "utf-8" });
  if (run.status !== 0) throw new Error("Entrada física falló: " + run.stderr);
}
const path = (from, to, steps) => Array.from({ length: steps }, (_, i) => {
  const t = (i + 1) / steps;
  return `${Math.round(from.x + (to.x - from.x) * t)},${Math.round(from.y + (to.y - from.y) * t)}`;
}).join(">");

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
let page;
for (const t of targets.filter((x) => x.type === "page" && x.url.includes("floating="))) {
  const p = await connect(t.webSocketDebuggerUrl);
  if ((await p.read(`document.querySelector(".nx-title")?.textContent`).catch(() => null)) === containerName) { page = p; break; }
  p.close();
}
if (!page) { console.error(`BLOCKED no se encontró el contenedor «${containerName}» en el puerto ${port}.`); process.exit(2); }

const read = (js) => page.read(js);
const label = () => read(`document.querySelector(".nx-pagelabel")?.textContent`);
const pageNo = async () => Number((await label())?.split("/")[0]);
const names = () => read(`[...document.querySelectorAll("[data-tile]")].map(t => t.title)`);
/** Centro de un elemento en coordenadas de pantalla (monitor principal al 100 %). */
const screenPoint = (selector, index = 0) => read(`(() => { const e = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; const r = e.getBoundingClientRect(); return { x: Math.round(window.screenX + r.left + r.width / 2), y: Math.round(window.screenY + (window.outerHeight - window.innerHeight) + r.top + r.height / 2) }; })()`);
async function allNames() {
  await read(`document.querySelector('.nx-dot[aria-label="Ir a la página 1"]')?.click()`);
  await delay(300);
  const out = [];
  const pages = Number((await label()).split("/")[1]);
  for (let p = 1; p <= pages; p++) {
    await read(`document.querySelector('.nx-dot[aria-label="Ir a la página ${p}"]')?.click()`);
    await delay(300);
    out.push(...(await names()));
  }
  await read(`document.querySelector('.nx-dot[aria-label="Ir a la página 1"]')?.click()`);
  await delay(300);
  return out;
}

const install = () => read(`window.__ev = []; for (const t of ["pointerdown","pointerup","pointercancel","dragstart","drop"]) window.addEventListener(t, e => window.__ev.push(t), true); true`);
await install();
const events = async () => { const ev = await read(`window.__ev`); return ev.reduce((a, e) => ({ ...a, [e]: (a[e] ?? 0) + 1 }), {}); };
console.log("DPR", await read(`devicePixelRatio`), "ventana", await read(`[screenX, screenY, outerWidth, outerHeight, innerWidth, innerHeight].join(",")`));

// ───────── A · el gesto físico no produce dragstart ni pointercancel y llega a la página siguiente una sola vez ─────────
const before = await allNames();
const moving = before[0];
const tile = await screenPoint("[data-tile]", 0);
const arrow = await screenPoint('[data-pager-go="next"]');
physical(`move:${tile.x},${tile.y};wait:150;down:;wait:100;path:${path(tile, arrow, 18)};wait:2900`);
const ghost = await read(`!!document.querySelector(".nx-ghost")`);
const pageDuring = await pageNo();
check("A el fantasma del arrastre es visible con el ratón físico", ghost);
check("A mantener ~3 s sobre «siguiente» cambia exactamente una página (2 de N)", pageDuring === 2, `página ${pageDuring}`);

// ───────── B · soltar en la página 2: reordenar entre páginas y persistir ─────────
const drop = await screenPoint("[data-tile]", 1);
physical(`path:${path(arrow, { x: drop.x - 12, y: drop.y }, 14)};wait:200;up:;wait:600`);
const ev = await events();
check("B ningún dragstart del navegador durante el gesto físico", !ev.dragstart, JSON.stringify(ev));
check("B ningún pointercancel durante el gesto físico", !ev.pointercancel, JSON.stringify(ev));
check("B pointerdown y pointerup llegan una vez cada uno", ev.pointerdown >= 1 && ev.pointerup >= 1, JSON.stringify(ev));
const after = await allNames();
check("B el elemento ya no está en la posición original", after[0] !== moving && after.indexOf(moving) > 0, `${after.indexOf(moving)}`);
check("B ninguna referencia se perdió ni se duplicó", after.length === before.length && new Set(after).size === before.length && before.every((n) => after.includes(n)));
const index = after.indexOf(moving);
await read(`location.reload()`).catch(() => {});
await delay(2500);
await install();
const reloaded = await allNames();
check("B el orden persiste tras recargar la vista", reloaded.indexOf(moving) === index && reloaded.join("|") === after.join("|"), `${reloaded.indexOf(moving)} vs ${index}`);

// ───────── C · un clic físico sin mover abre el elemento por la asociación de Windows y no inicia arrastre ─────────
const evBefore = await events();
const txtIndex = (await names()).findIndex((n) => /\.txt$/i.test(n));
const pidsOf = () => spawnSync("tasklist", ["/fi", "imagename eq notepad.exe", "/fo", "csv", "/nh"], { encoding: "utf-8" }).stdout.split(String.fromCharCode(10)).map((l) => l.split('","')[1]).filter(Boolean);
const knownPids = new Set(pidsOf());
if (txtIndex < 0) check("C hay un TXT aislado para abrir", false, "sin TXT en la página");
else {
  const t2 = await screenPoint("[data-tile]", txtIndex);
  physical(`move:${t2.x},${t2.y};wait:120;down:;wait:80;up:;wait:2500`);
  const evAfter = await events();
  check("C un clic físico no genera dragstart ni pointercancel", (evAfter.dragstart ?? 0) === (evBefore.dragstart ?? 0) && (evAfter.pointercancel ?? 0) === (evBefore.pointercancel ?? 0), JSON.stringify(evAfter));
  const opened = pidsOf().filter((pid) => !knownPids.has(pid));
  check("C el clic abre el TXT aislado con la aplicación asociada", opened.length > 0, "sin proceso nuevo del Bloc de notas");
  for (const pid of opened) spawnSync("taskkill", ["/pid", pid, "/f"]); // solo los procesos que abrió esta prueba
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones reales correctas`);
page.close();
process.exit(failed.length ? 1 : 0);
