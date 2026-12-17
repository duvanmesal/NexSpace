// Configuración de NexDock Taskbar en la aplicación REAL (piloto aislado): pulsa los controles de Apariencia, pulsa
// «Aplicar» y mide el NexDock que está en pantalla, sin reiniciar entre cambios. Cada opción va de A a B y vuelve a A.
// No basta con lo que muestra el formulario: se compara con la página del dock y con su ventana de Windows.
//   node bench/Test-TaskbarConfig.mjs <puerto DevTools del piloto> <hostPid>
import { execFileSync } from "node:child_process";
import { connect, delay, until } from "./devtools.mjs";
const [port, host] = process.argv.slice(2);
const pages = async () => (await (await fetch(`http://localhost:${port}/json`)).json()).filter((p) => p.type === "page");
const open = async (end) => { const p = (await pages()).find((p) => p.url.endsWith(end)); return p && connect(p.webSocketDebuggerUrl); };
const dock = await open("floating=dock");
if (!(await open("floating=organize"))) {
  await dock.read(`window.__TAURI_INTERNALS__.invoke("surface",{op:"organize"}).catch(String)`);
  await until(async () => (await pages()).some((p) => p.url.endsWith("floating=organize")), "No se abrió Organizar.", 8000);
  await delay(900);
}
const org = await open("floating=organize");
await org.read(`document.getElementById("tab-look").click()`); await delay(200);
await org.read(`document.getElementById("look-view-advanced").click()`); await delay(200); // 0.3.0-beta.3: Apariencia abre en Simple
await org.read(`document.getElementById("look-dock").click()`); await delay(200);
await org.read(`document.querySelectorAll("details.nx-more").forEach(d=>(d.open=true))`); // medidas y segundos: Opciones avanzadas
const press = async (expr) => {
  const r = await org.read(`(()=>{const e=${expr}; if(!e) return null; e.scrollIntoView({block:"center"}); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  if (!r) throw new Error("No existe el control " + expr);
  for (const type of ["mousePressed", "mouseReleased"]) await org.send("Input.dispatchMouseEvent", { type, ...r, button: "left", clickCount: 1 });
  await delay(80);
};
const radio = (g, text) => () => press(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-${g}"] button')].find(b=>b.textContent.startsWith(${JSON.stringify(text)}))`);
const li = (name) => `[...document.querySelectorAll('[aria-labelledby="nx-h-tb-modules"] li')].find(l=>l.textContent.includes(${JSON.stringify(name)}))`;
const toggle = (name) => () => press(li(name) + `.querySelector("input")`);
const variant = (name, i) => () => press(li(name) + `.querySelectorAll("[role=radio]")[${i}]`);
const slide = (label, v) => async () => { await org.read(`(()=>{const e=document.querySelector('input[type=range][aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,${v}); e.dispatchEvent(new Event("input",{bubbles:true}))})()`); await delay(80); };
const status = () => org.read(`document.querySelector(".nx-look-bar [role=status]").textContent`);
const apply = async () => {
  await press(`[...document.querySelectorAll(".nx-look-bar button")].find(b=>b.textContent==="Aplicar")`);
  await until(async () => /aplicada/.test(await status()), "«Aplicar» no confirmó el cambio.", 9000);
  await delay(700);
};
const WIN = `
import ctypes,ctypes.wintypes as w,json,sys
u=ctypes.windll.user32;u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4));o=[]
@ctypes.WINFUNCTYPE(ctypes.c_bool,w.HWND,w.LPARAM)
def cb(h,l):
    p=w.DWORD();u.GetWindowThreadProcessId(h,ctypes.byref(p));b=ctypes.create_unicode_buffer(99);u.GetWindowTextW(h,b,99)
    r=w.RECT();u.GetWindowRect(h,ctypes.byref(r))
    if p.value==int(sys.argv[1]) and b.value=="NexDock" and u.IsWindowVisible(h): o.append({"top":bool(u.GetWindowLongW(h,-20)&8),"rect":[r.left,r.top,r.right-r.left,r.bottom-r.top]})
    return True
u.EnumWindows(cb,0);o.sort(key=lambda x:x["rect"][3]);print(json.dumps(o[0] if o else None))`;
const state = async () => {
  const d = await dock.read(`(()=>{const n=document.querySelector("nav.nx-dock"),g=v=>n.style.getPropertyValue(v);return {mode:n.classList.contains("nx-taskbar")?"companion":"classic",layout:n.dataset.layout,position:n.dataset.position,h:g("--tb-h"),gap:g("--tb-gap"),icon:g("--tb-icon"),radius:getComputedStyle(n).borderTopLeftRadius,seps:n.querySelectorAll(".nx-tb-sep").length,mods:[...n.querySelectorAll(".nx-tb-module")].map(m=>m.dataset.module+":"+m.dataset.variant).join(" "),start:n.querySelector(".nx-tb-start")?.getAttribute("aria-label"),time:n.querySelector(".nx-tb-time")?.textContent.replace(/\\d/g,"0"),date:!!n.querySelector(".nx-tb-date"),apps:n.querySelectorAll(".nx-tb-app").length,names:n.querySelectorAll(".nx-tb-applabel").length,glass:document.documentElement.dataset.glass}})()`);
  d.saved = JSON.parse(await dock.read(`window.__TAURI_INTERNALS__.invoke("library",{request:{op:"manifest"}}).then(m=>m.ui.look)`)).taskbar;
  d.win = JSON.parse(execFileSync("python", ["-c", WIN, host], { encoding: "utf8" }));
  d.work = execFileSync("python", ["-c", WORK], { encoding: "utf8" }).trim(); // Windows' own work area
  return d;
};
const WORK = `import ctypes,ctypes.wintypes as w;u=ctypes.windll.user32;u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4));r=w.RECT();u.SystemParametersInfoW(0x30,0,ctypes.byref(r),0);print(r.top,r.bottom)`;
const R = (name, g, a, b, f) => [name, radio(g, b), radio(g, a), f];
const cases = [
  R("Distribución extendida", "layout", "Ajustada", "Extendida", (d) => [d.layout, d.win.rect[2] > 1800]),
  R("Distribución compacta", "layout", "Ajustada", "Compacta", (d) => [d.layout, d.mods]),
  R("Posición", "pos", "Abajo", "Arriba", (d) => [d.position, d.win.rect[1]]),
  ["Altura", slide("Altura", 80), slide("Altura", 64), (d) => [d.h, d.win.rect[3]]],
  ["Ancho máximo", slide("Ancho máximo", 45), slide("Ancho máximo", 80), (d) => [d.win.rect[2] < 900]],
  ["Separación", slide("Separación entre módulos", 20), slide("Separación entre módulos", 10), (d) => d.gap],
  ["Tamaño de iconos", slide("Tamaño de iconos", 38), slide("Tamaño de iconos", 30), (d) => d.icon],
  ["Radio", slide("Radio de las esquinas", 12), slide("Radio de las esquinas", 32), (d) => d.radius],
  R("Separadores", "sep", "Sí", "No", (d) => d.seps > 0),
  R("Agrupación", "group", "Agrupar", "Una por", (d) => d.saved.grouping),
  R("Pulsar la activa", "active", "La minimiza", "No hace", (d) => d.saved.minimizeActive),
  R("Nombres bajo los iconos", "labels", "No", "Sí", (d) => d.names > 0),
  R("Botón Inicio: Windows", "start", "Organizador", "Inicio de", (d) => d.start),
  R("Botón Inicio: búsqueda", "start", "Organizador", "Búsqueda", (d) => d.start),
  R("Hora 24 h", "12", "Regional", "24", (d) => d.time),
  R("Segundos", "sec", "No", "Sí", (d) => d.time),
  R("Fecha", "date", "Sí", "No", (d) => d.date),
  R("Reservar espacio", "reserve", "No", "Sí", (d) => d.work),
  R("Pantalla completa", "full", "Ocultar", "Mantenerla", (d) => d.saved.fullscreen),
  R("Apartarse", "overlap", "Apartarse", "Mantener", (d) => d.saved.overlap),
  ...["Categorías", "Reproducción", "Sistema"].map((m) => ["Módulo " + m, toggle(m), toggle(m), (d) => d.mods]),
  ...["Inicio", "Reproducción", "Sistema", "Fecha"].map((m) => ["Variante " + m, variant(m, 1), variant(m, 0), (d) => d.mods]),
  R("Modo", "mode", "Barra", "Clásico", (d) => [d.mode, d.win.top]),
];
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + name + " | " + detail); };
const key = (v) => JSON.stringify(v);
for (const [name, go, back, see] of cases) {
  try {
    const before = see(await state()); await go(); await apply();
    const after = see(await state()); await back(); await apply();
    const again = see(await state());
    check(name, key(before) !== key(after) && key(before) === key(again), `${key(before)} → ${key(after)} → ${key(again)}`);
  } catch (e) { check(name, false, e.message); }
}
// Desde «Compacta»: cada módulo y la fecha vuelven a obedecer.
await radio("layout", "Compacta")(); await apply();
await variant("Reproducción", 0)(); await apply();
let d = await state();
check("Compacta → Reproducción completa", /media:full/.test(d.mods) && /system:compact/.test(d.mods), d.mods);
await radio("date", "Sí")(); await apply(); d = await state();
check("Compacta → Fecha visible, sin perder el cambio anterior", d.date && /media:full/.test(d.mods), d.mods);
await variant("Sistema", 0)(); await apply(); await variant("Inicio", 0)(); await apply();
d = await state();
const shown = await org.read(`document.querySelector('[aria-labelledby="nx-h-tb-layout"] [aria-checked="true"]').textContent`);
check("La pantalla, lo guardado y NexDock coinciden", shown === "Ajustada al contenido" && d.saved.layout === "centered" && d.layout === "centered", key([shown, d.saved.layout, d.layout]));
// Los tres diseños Liquid Glass no tocan NexDock Taskbar ni al revés.
await radio("overlap", "Mantener")(); await apply();
const tb = key((await state()).saved);
for (const glass of ["frost", "reflect", "clear"]) {
  const was = (await state()).glass;
  await org.read(`document.getElementById("look-styles").click()`); await delay(150);
  if (was === glass) continue;
  await press(`document.querySelector('[data-glass-option="${glass}"]')`); await apply();
  d = await state();
  check("Diseño " + glass + " conserva NexDock Taskbar", d.glass === glass && key(d.saved) === tb, d.glass);
}
await org.read(`document.getElementById("look-dock").click()`); await delay(150);
await radio("overlap", "Apartarse")(); await apply(); d = await state();
check("Tras cambiar el diseño se puede volver a configurar", d.saved.overlap === "aside" && d.glass === "clear", d.saved.overlap);
console.log(failed ? failed + " FAIL" : "Todo PASS");
process.exit(failed ? 1 : 0);
