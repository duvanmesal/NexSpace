// Bienvenida inicial en la aplicación REAL: sesiones aisladas y temporales, creadas y cerradas por esta prueba. El
// ratón y el teclado se envían a WebView2 por DevTools (no es entrada física).
//   node bench/Test-Bienvenida.mjs <carpeta de la build> <puerto libre> [--db <biblioteca anterior>] [--shots <carpeta>]
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { connect, delay, until } from "./devtools.mjs";

const [build, port] = process.argv.slice(2);
const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const shots = option("--shots");
let bad = 0, total = 0;
const ok = (name, value, detail = "") => { total++; if (!value) bad++; console.log((value ? "PASS " : "FAIL ") + name + (value ? "" : " | " + (typeof detail === "string" ? detail : JSON.stringify(detail)))); };

const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((p) => p.type === "page");
const ends = (end) => async () => (await pages().catch(() => [])).find((p) => p.url.endsWith("floating=" + end));
const win = async (end) => connect((await until(ends(end), "sin ventana " + end, 20000)).webSocketDebuggerUrl);

let current;
/** A new isolated library. `db`: a copy of an existing one, as after an update. */
function session(db) {
  const id = randomUUID().replaceAll("-", "");
  const root = join(tmpdir(), "NexSpace-Phase4-pilot-" + id);
  mkdirSync(join(root, "evidence"), { recursive: true });
  const env = { ...process.env, NEXSPACE_FLOATING_TEST_DIR: root, NEXSPACE_PILOT_SESSION_ID: id, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port };
  execFileSync(join(build, "core", "NexSpace.CorePilot.exe"), ["--prepare-floating", ...(db ? [db] : [])], { env, windowsHide: true });
  let child;
  return (current = {
    async start() {
      for (const f of ["stop.json", "ready.json"]) rmSync(join(root, "evidence", f), { force: true });
      child = spawn(join(build, "nexspace-tauri-lab.exe"), [], { cwd: build, env, stdio: "ignore" });
      this.pid = child.pid;
      this.exit = new Promise((r) => child.once("exit", r));
      return (this.dock = await win("dock"));
    },
    async stop() {
      writeFileSync(join(root, "evidence", "stop.json"), JSON.stringify({ session: id }));
      const closed = await Promise.race([this.exit.then(() => true), delay(20000)]);
      if (!closed) throw new Error("La sesión de prueba no se cerró.");
      current = undefined;
      await delay(800);
    },
  });
}
const manifest = (page) => page.read(`window.__TAURI_INTERNALS__.invoke("library", { request: { op: "manifest" } })`);
const look = async (page) => JSON.parse((await manifest(page)).ui.look || "{}");
const ink = (page) => page.read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-ink").trim()`);
const has = (page, sel) => page.read(`!!document.querySelector(${JSON.stringify(sel)})`);
const key = async (page, k, vk, text) => {
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: vk, text });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: vk });
  await delay(350);
};
const enter = (page) => key(page, "Enter", 13, "\r");
const esc = (page) => key(page, "Escape", 27);
const click = async (page, find) => {
  const p = await page.read(`(() => { const e = ${find}; if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (!p) throw new Error("No existe " + find);
  await page.click(p);
  await delay(450);
};
const byText = (t) => `[...document.querySelectorAll("button")].find(b => !b.hidden && b.textContent.trim() === ${JSON.stringify(t)})`;
const shot = async (page, name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  const { data } = await page.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(shots, name + ".png"), Buffer.from(data, "base64"));
};
/** Windows service processes of NexDock that belong to this session. */
const agents = (pid) => Number(execFileSync("powershell", ["-NoProfile", "-Command", `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid} AND Name='NexSpace.CorePilot.exe'" | Where-Object { $_.CommandLine -like '*--taskbar*' }).Count`], { windowsHide: true }).toString().trim());
const docks = async () => (await pages()).filter((p) => p.url.endsWith("floating=dock")).length;
const choice = (page) => page.read(`document.querySelector('[data-dock-mode][aria-checked="true"]')?.dataset.dockMode`);
const pickMode = (page, mode) => click(page, `document.querySelector('[data-dock-mode="${mode}"]')`);
const title = (page) => page.read(`document.querySelector(".nx-tour h2")?.textContent ?? null`);
/** Real size of the manager window, in physical pixels (Win32). */
const resize = (pid, w, h) => execFileSync("python", ["-c", `
import ctypes,sys
from ctypes import wintypes as t
u=ctypes.windll.user32; pid,w,h=map(int,sys.argv[1:]); found=[]
@ctypes.WINFUNCTYPE(ctypes.c_bool,t.HWND,t.LPARAM)
def f(x,_):
    p=t.DWORD(); u.GetWindowThreadProcessId(x,ctypes.byref(p)); b=ctypes.create_unicode_buffer(99); u.GetWindowTextW(x,b,99)
    if p.value==pid and b.value=="Organizar NexSpace": found.append(x)
    return True
u.EnumWindows(f,0)
assert found
u.SetWindowPos(found[0],0,0,0,w,h,0x16)
`, String(pid), String(w), String(h)]);

async function firstStart() {
  const s = session();
  let dock = await s.start();
  const t0 = Date.now();
  let org = await win("organize");
  await until(() => has(org, ".nx-welcome"), "sin bienvenida", 15000);
  ok("A1 el primer arranque abre la bienvenida por sí solo", true);
  console.log(`     (${Date.now() - t0} ms tras conectar con NexDock)`);
  ok("A1 la biblioteca nueva está pendiente de saludo", (await look(dock)).welcome === "pending");
  await delay(1500);
  await shot(org, "01-bienvenida-oscuro");
  const m = await manifest(dock);
  const group = await win(`group_${m.profile}_${m.groups[0].id}`);
  await until(() => has(group, 'button[aria-label="Contraer"]'), "contenedor sin cabecera");
  await click(group, `document.querySelector('button[aria-label="Contraer"]')`);
  ok("A2 con la bienvenida abierta un contenedor se usa con normalidad", await has(group, 'button[aria-label="Expandir"]'));
  await click(group, `document.querySelector('button[aria-label="Expandir"]')`);

  const dark = await ink(org);
  await click(org, `document.querySelector('[data-theme-option="light"]')`);
  await delay(400);
  ok("A3 probar «Claro» lo pinta en esta ventana", (await ink(org)) !== dark);
  ok("A3 sin guardarlo ni cambiar las demás", (await ink(group)) === dark && (await look(dock)).welcome === "pending");
  await shot(org, "02-bienvenida-claro");

  await s.stop();
  dock = await s.start();
  org = await win("organize");
  await until(() => has(org, ".nx-welcome"), "sin bienvenida", 15000);
  ok("A4 si la aplicación se cierra sin responder, vuelve a preguntar con el tema de siempre", (await ink(org)) === dark);

  await delay(800);
  await click(org, `document.querySelector('[data-theme-option="light"]')`);
  await click(org, byText("Continuar"));
  await until(() => has(org, "[data-dock-mode]"), "sin paso de NexDock");
  let saved = await look(dock);
  ok("A5 «Continuar» guarda «Claro» y pasa a NexDock", saved.theme === "light" && saved.welcome === "dock", saved);

  await pickMode(org, "companion");
  await s.stop();
  dock = await s.start();
  org = await win("organize");
  await until(() => has(org, "[data-dock-mode]"), "no se retoma", 15000);
  await delay(1200);
  ok("A5 tras cerrar a medias se retoma en NexDock, con el tema guardado y sin activar lo no confirmado", (await look(dock)).theme === "light" && (await choice(org)) === "classic" && agents(s.pid) === 0);
  await shot(org, "02b-nexdock");
  const before = JSON.parse((await manifest(dock)).ui.look).taskbar ?? null;
  await pickMode(org, "companion");
  await click(org, byText("Atrás"));
  ok("A5 «Atrás» muestra el tema elegido", (await org.read(`document.querySelector('[data-theme-option][aria-checked="true"]').dataset.themeOption`)) === "light");
  await click(org, byText("Continuar"));
  await until(() => has(org, "[data-dock-mode]"), "sin paso de NexDock");
  ok("A5 y al volver sigue elegido Taskbar, aún sin activar", (await choice(org)) === "companion" && agents(s.pid) === 0);
  await click(org, byText("Continuar"));
  await until(() => has(org, ".nx-welcome-offer"), "sin oferta de recorrido", 15000);
  saved = await look(dock);
  ok("A5 «Continuar» activa Taskbar: una barra, un servicio y sus módulos", saved.taskbar.mode === "companion" && (await docks()) === 1 && agents(s.pid) === 1 && (await dock.read(`document.querySelectorAll(".nx-taskbar").length === 1 && !document.querySelector(".floating-dock") && document.querySelectorAll("[data-module]").length >= 5`)), { agents: agents(s.pid), docks: await docks(), t: saved.taskbar });
  ok("A5 «Apartarse» y las demás opciones siguen igual", saved.taskbar.overlap === "aside" && saved.taskbar.fullscreen === "hide" && saved.taskbar.reserve === false && (!before || Object.keys(before).every((k) => k === "mode" || JSON.stringify(before[k]) === JSON.stringify(saved.taskbar[k]))), saved.taskbar);
  await shot(dock, "02c-taskbar");
  const groupB = await win(`group_${m.profile}_${m.groups[0].id}`);
  await delay(600);
  ok("A5 los contenedores y NexDock pasan a claro", (await ink(groupB)) !== dark && (await ink(dock)) !== dark);

  const marked = (page) => page.read(`document.documentElement.classList.contains("nx-tour-spot")`);
  await enter(org);
  const seen = [];
  for (let i = 0; i < 10; i++) {
    await delay(500);
    seen.push(await title(org));
    const r = await org.read(`(() => { const a = document.querySelector(".nx-tour-ring")?.getBoundingClientRect(), b = document.querySelector(".nx-tour").getBoundingClientRect(); return { ring: !!a && a.width > 10, over: !!a && a.bottom > b.top + 1, inside: b.bottom <= innerHeight, focus: document.activeElement.textContent.trim() }; })()`);
    ok(`A6 paso «${seen[i]}»`, r.ring && !r.over && r.inside && r.focus === (i < 9 ? "Siguiente" : "Finalizar"), r);
    if (i === 0) ok("A6 los contenedores del escritorio se marcan", (await marked(groupB)) && !(await marked(dock)));
    if (i === 8) { ok("A6 NexDock se marca", (await marked(dock)) && !(await marked(groupB))); await shot(org, "03-recorrido-claro"); await shot(dock, "04-nexdock-marcado"); }
    if (i < 9) await enter(org);
  }
  ok("A6 recorrido completo solo con Intro", seen.join() === "Contenedores,Añadir archivos y carpetas,Abrir y seleccionar,Tamaño y orden,Categorías,Perfiles,Búsqueda,Apariencia,NexDock Taskbar (experimental),Configuración", seen.join());
  await enter(org);
  ok("A6 «Finalizar» lo cierra y no deja marcas", (await title(org)) === null && !(await marked(dock)) && !(await marked(groupB)));

  await s.stop();
  dock = await s.start();
  await delay(6000);
  ok("A7 al reiniciar no vuelve a aparecer", !(await ends("organize")()));
  ok("A7 el recorrido terminado da la bienvenida por hecha", !("welcome" in (await look(dock))));
  ok("A7 Taskbar sigue activo, sin duplicados", (await look(dock)).taskbar.mode === "companion" && (await docks()) === 1 && agents(s.pid) === 1);
  ok("A7 el tema elegido se conserva", (await look(dock)).theme === "light" && (await ink(dock)) !== dark);

  await dock.read(`window.__TAURI_INTERNALS__.invoke("surface", { op: "organize" })`);
  org = await win("organize");
  await until(() => has(org, "#tab-settings"), "sin ventana");
  await delay(1500);
  ok("A8 abrir la ventana no muestra la bienvenida", !(await has(org, ".nx-welcome")));
  await click(org, `document.querySelector("#tab-settings")`);
  await click(org, `document.querySelector("#set-welcome")`);
  await until(() => has(org, "#nx-welcome-again"), "sin opción");
  await shot(org, "05-configuracion");
  await click(org, byText("Volver a ver la bienvenida"));
  ok("A8 «Volver a ver la bienvenida» parte del tema guardado", (await org.read(`document.querySelector('[data-theme-option][aria-checked="true"]').dataset.themeOption`)) === "light");
  await click(org, byText("Omitir por ahora"));
  ok("A8 omitir conserva «Claro»", (await look(dock)).theme === "light");
  ok("A8 el paso de NexDock marca el modo en uso", (await choice(org)) === "companion");
  await pickMode(org, "classic");
  await click(org, byText("Continuar"));
  await until(() => has(org, ".nx-welcome-offer"), "no vuelve a clásico", 15000);
  await delay(2500);
  ok("A8 volver a clásico apaga el servicio y quita los módulos", (await look(dock)).taskbar.mode === "classic" && agents(s.pid) === 0 && (await docks()) === 1 && (await dock.read(`document.querySelectorAll(".floating-dock").length === 1 && !document.querySelector("[data-module]")`)), { agents: agents(s.pid) });
  for (const to of ["companion", "classic", "companion", "classic"]) {
    await click(org, byText("Atrás"));
    await pickMode(org, to);
    await click(org, byText("Continuar"));
    await until(() => has(org, ".nx-welcome-offer"), "cambio a " + to, 15000);
  }
  await delay(3000);
  ok("A8 cambiar varias veces seguidas no deja restos", agents(s.pid) === 0 && (await docks()) === 1 && (await look(dock)).taskbar.overlap === "aside");
  await click(org, byText("Saltar recorrido"));
  ok("A8 saltar el recorrido vuelve a la ventana normal", (await title(org)) === null && (await has(org, "#nx-welcome-again")));
  await click(org, byText("Volver a ver la bienvenida"));
  // Keyboard only: Tab to the theme, arrows to choose, Tab to the button.
  const until2 = async (cond) => { for (let i = 0; i < 25; i++) { if (await org.read(cond)) return true; await key(org, "Tab", 9); } return false; };
  const reached = await until2(`document.activeElement.dataset.themeOption === "light"`);
  await key(org, "ArrowRight", 39);
  await shot(org, "06-teclado");
  const outline = await org.read(`getComputedStyle(document.activeElement).outlineStyle`);
  const next = await until2(`document.activeElement.textContent.trim() === "Continuar"`);
  await enter(org);
  await delay(600);
  ok("A9 se elige «Oscuro» solo con el teclado", reached && next && (await look(dock)).theme === "dark", { reached, next });
  ok("A9 el foco se ve", outline !== "none", outline);
  await until(() => has(org, "[data-dock-mode]"), "sin paso de NexDock");
  const atMode = await until2(`document.activeElement.dataset.dockMode === "classic"`);
  await key(org, "ArrowDown", 40);
  ok("A9 el modo se elige con las flechas", atMode && (await choice(org)) === "companion");
  await key(org, "ArrowUp", 38);
  await until2(`document.activeElement.textContent.trim() === "Continuar"`);
  await enter(org);
  await until(() => has(org, ".nx-welcome-offer"), "sin oferta de recorrido");
  await delay(300);
  await enter(org);
  await enter(org);
  ok("A9 el recorrido se abre con el teclado", (await title(org)) === "Añadir archivos y carpetas", await title(org));
  await click(org, `document.querySelector("#tab-look")`);
  ok("A10 al abrir otro apartado el recorrido lo sigue", (await title(org)) === "Apariencia");
  resize(s.pid, 520, 460);
  await delay(900);
  const fit = await org.read(`(() => { const a = document.querySelector(".nx-tour-ring").getBoundingClientRect(), t = document.querySelector("#tab-look").getBoundingClientRect(), b = document.querySelector(".nx-tour .primary").getBoundingClientRect(); return { w: innerWidth, h: innerHeight, near: Math.abs(a.x + 2 - t.x) < 2 && Math.abs(a.right - 2 - t.right) < 2, in: b.bottom <= innerHeight && b.right <= innerWidth }; })()`);
  ok("A10 al cambiar el tamaño de la ventana se recoloca y sus botones caben", fit.near && fit.in && fit.w < 700, fit);
  await shot(org, "07-recorrido-estrecho-oscuro");
  await esc(org);
  ok("A11 Esc cierra el recorrido y la ventana sigue", (await title(org)) === null && !!(await ends("organize")()));
  await esc(org);
  await delay(600);
  ok("A11 otro Esc cierra la ventana, como siempre", !(await ends("organize")()) && !!(await ends("dock")()));
  await s.stop();
}

async function leaving(how) {
  const s = session();
  const dock = await s.start();
  const org = await win("organize");
  await until(() => has(org, "[data-theme-option]"), "sin bienvenida", 15000);
  await org.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await delay(900);
  ok(`B (${how}) con movimiento reducido no hay animaciones`, (await org.read(`document.getAnimations().filter(a => a.effect.getTiming().duration > 1).length`)) === 0);
  await click(org, `document.querySelector('[data-theme-option="light"]')`);
  if (how === "Esc") await esc(org);
  else if (how === "cerrar") await click(org, `document.querySelector('button[aria-label="Cerrar"]')`);
  else {
    await click(org, byText("Omitir por ahora"));
    await click(org, byText("Omitir por ahora"));
    await click(org, byText("Saltar recorrido"));
  }
  await delay(900);
  const l = await look(dock);
  ok(`B (${how}) conserva el tema y la da por hecha`, l.theme === "dark" && (l.taskbar?.mode ?? "classic") === "classic" && !("welcome" in l) && agents(s.pid) === 0, l);
  ok(`B (${how}) NexSpace sigue en marcha`, !!(await ends("dock")()) && !!(await ends("organize")()) === (how !== "cerrar"));
  await s.stop();
  await s.start();
  await delay(5000);
  ok(`B (${how}) al reiniciar no vuelve a aparecer`, !(await ends("organize")()));
  await s.stop();
}

try {
  await firstStart();
  for (const how of ["omitir", "Esc", "cerrar"]) await leaving(how);
  if (option("--db")) {
    const s = session(option("--db"));
    const dock = await s.start();
    await delay(5000);
    ok("C una biblioteca que ya existía no la muestra", !(await ends("organize")()) && !("welcome" in (await look(dock))));
    await s.stop();
  }
} catch (e) {
  ok("ejecución", false, String(e.stack ?? e));
  await current?.stop().catch(() => {});
}
console.log(`\n${total - bad}/${total}`);
process.exit(bad ? 1 : 0);
