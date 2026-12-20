// Drives the real React UI (Floating) in a disposable headless Edge against an in-memory NexCore double.
// Verifies pagination, search, organization with undo, drag-and-drop between pages, accessibility of the
// controls, reduced motion/transparency, large libraries, and optionally writes screenshots.
//   node bench/Test-LiquidGlass.mjs [--shots <dir>]
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { connect, delay, until } from "./devtools.mjs";
import { glass3 } from "./liquid-glass-3-regressions.mjs";
import { glass32 } from "./liquid-glass-32-regressions.mjs";
import { regressions } from "./liquid-glass-regressions.mjs";
import { glass2 } from "./liquid-glass-2-regressions.mjs";
import { taskbar } from "./nexdock-taskbar-regressions.mjs";
import { beta2 } from "./beta2-regressions.mjs";
import { beta2Uso } from "./beta2-uso-regressions.mjs";
import { menusBuscador } from "./menus-buscador-regressions.mjs";
import { seleccionFilas } from "./seleccion-filas-regressions.mjs";
import { bienvenida } from "./bienvenida-regressions.mjs";
import { registros } from "./registros-regressions.mjs";
import { estilosLogo } from "./estilos-logo-regressions.mjs";
import { gifAdaptativo } from "./gif-adaptativo-regressions.mjs";
import { widgetsV2 } from "./widgets-v2-regressions.mjs";
import { cuadricula } from "./cuadricula-regressions.mjs";
import { neon } from "./neon-regressions.mjs";
import { liquido } from "./liquido-regressions.mjs";
import { apariencia } from "./apariencia-regressions.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const shotsDir = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
// --only <suite> runs a single suite (e.g. --only taskbar) while debugging; the full run is the evidence.
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
const want = (name) => !only || only === name;
const G = (n) => `group_00000000-0000-0000-0000-000000000001_10000000-0000-0000-0000-00000000000${n}`;

async function findEdge() {
  const folders = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA];
  const paths = [process.env.NEXSPACE_EDGE, ...folders.filter(Boolean).map((f) => join(f, "Microsoft", "Edge", "Application", "msedge.exe"))];
  for (const path of paths.filter(Boolean)) {
    try { await access(path); return path; } catch (e) { if (e.code !== "ENOENT") throw e; }
  }
}

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, ok: !!condition, detail });
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${condition || !detail ? "" : " — " + detail}`);
}

async function run(edge) {
  const server = await createServer({ root, configFile: false, server: { host: "127.0.0.1", port: 0 }, optimizeDeps: { entries: ["bench/liquid-glass.html"], include: ["react-dom"] } });
  await server.listen();
  const { port } = server.httpServer.address();
  const profile = await mkdtemp(join(tmpdir(), "NexSpace-liquid-glass-"));
  const browser = spawn(edge, ["--headless=new", "--no-first-run", "--disable-extensions", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=900,700", "about:blank"], { windowsHide: true, stdio: "ignore" });
  const exited = once(browser, "exit");
  let page;
  try {
    const debugPort = await until(async () => { try { return parseInt(await readFile(join(profile, "DevToolsActivePort"), "utf-8"), 10); } catch (e) { if (e.code !== "ENOENT") throw e; } }, "Edge no abrió DevTools.");
    const target = await until(async () => (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find((t) => t.type === "page"), "Sin pestaña.");
    page = await connect(target.webSocketDebuggerUrl);
    await page.send("Page.enable");

    const read = (js) => page.read(js);
    async function viewport(width, height) {
      await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: 1920, screenHeight: 1080 });
    }
    async function open(query, width = 386, height = 272, wait = "[data-tile], .nx-empty") {
      await viewport(width, height);
      await page.send("Page.navigate", { url: `http://127.0.0.1:${port}/bench/liquid-glass.html?${query}` });
      await until(async () => (await read(`document.readyState`).catch(() => "")) === "complete", "No cargó la página.", 90000); // la primera carga compila todo
      await until(() => read(`!!document.querySelector(${JSON.stringify(wait)})`).catch(() => false), `Sin ${wait} en ?${query}`);
      await delay(260);
    }
    const rect = (selector, index = 0) => read(`(() => { const e = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; })()`);
    const click = async (selector, index = 0) => { const r = await rect(selector, index); if (!r) throw new Error("No existe " + selector); await page.click(r); await delay(120); };
    const text = (selector) => read(`document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() ?? null`);
    const count = (selector) => read(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
    const key = async (k, code, vk, modifiers = 0, textValue) => {
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, text: textValue });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers });
      await delay(80);
    };
    const type = async (value) => { await page.send("Input.insertText", { text: value }); await delay(320); };
    const names = () => read(`window.__lg.names()`);
    const calls = () => read(`window.__lg.calls.slice()`);
    const pageLabel = () => text(".nx-pagelabel");
    const tilesOnPage = () => read(`[...document.querySelectorAll("[data-tile]")].map(t => t.title)`);
    const shot = async (name, backdrop = "dark") => {
      if (!shotsDir) return;
      await mkdir(shotsDir, { recursive: true });
      const backdrops = {
        dark: "radial-gradient(circle at 20% 15%, #3b4f6b 0%, #1a2230 45%, #0b0f16 100%)",
        light: "radial-gradient(circle at 70% 20%, #fff7e0 0%, #dfe9f5 45%, #bcd0e8 100%)",
        busy: "repeating-conic-gradient(from 0deg at 50% 50%, #c9d3a3 0 12deg, #5b7f4a 12deg 24deg, #e8d9a8 24deg 36deg, #3d5c7a 36deg 48deg)",
        photo: "radial-gradient(55% 60% at 18% 25%, #7b5cff, transparent 62%), radial-gradient(50% 55% at 85% 20%, #ff7a59, transparent 62%), radial-gradient(60% 60% at 70% 90%, #1fc8b0, transparent 62%), radial-gradient(45% 45% at 25% 95%, #ffb347, transparent 62%), linear-gradient(135deg, #1b1f3a, #0d2a3a)",
        contrast: "repeating-linear-gradient(45deg, #ffffff 0 14px, #000000 14px 28px)",
      };
      await read(`document.documentElement.style.background = ${JSON.stringify(backdrops[backdrop])}`);
      const { data } = await page.send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(shotsDir, name + ".png"), Buffer.from(data, "base64"));
    };

    // ───────── 1. Capacidad real y páginas virtuales ─────────
    await open(`floating=${G(1)}&n=40`);
    const per = (await tilesOnPage()).length;
    const label = await pageLabel();
    const pagesAt386 = Number(label?.split("/")[1]);
    check("capacidad: la página estándar muestra una cantidad calculada, no fija", per > 0 && per !== 12, `perPage=${per}`);
    check("indicador de páginas con formato «1 / N»", /^1 \/ \d+$/.test(label ?? ""), String(label));
    check("páginas suficientes para los 40 elementos", pagesAt386 === Math.ceil(40 / per), `${pagesAt386} páginas, ${per} por página`);
    const overflow = await read(`(() => { const box = document.querySelector(".nx-items").getBoundingClientRect(); return [...document.querySelectorAll("[data-tile]")].filter(t => { const r = t.getBoundingClientRect(); return r.bottom > box.bottom + 1 || r.right > box.right + 1; }).length; })()`);
    check("ningún elemento se desborda del área útil", overflow === 0, `${overflow} desbordados`);
    const requested = (await calls()).filter((c) => c.startsWith("page:")).pop();
    check("el servidor recibe solo una página, no la biblioteca completa", requested === `page:0:${per}`, requested);
    await shot("01-contenedor-vidrio-oscuro", "dark");
    await shot("02-contenedor-vidrio-claro", "light");
    await shot("03-contenedor-vidrio-fotografia", "busy");

    await click('[data-pager-go="next"]');
    check("flecha siguiente avanza a la página 2", (await pageLabel()) === `2 / ${pagesAt386}`);
    const second = await tilesOnPage();
    check("la página 2 continúa en orden estable", second[0] === (await names())[per]);
    await key("PageUp", "PageUp", 33);
    check("Re Pág vuelve a la página 1", (await pageLabel()) === `1 / ${pagesAt386}`);
    await read(`document.querySelector(".nx-body").dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true }))`);
    await delay(200);
    check("la rueda del ratón cambia de página", (await pageLabel()) === `2 / ${pagesAt386}`);
    await click('.nx-dot[aria-label="Ir a la página 1"]');
    check("los puntos navegan directamente", (await pageLabel()) === `1 / ${pagesAt386}`);

    // ───────── 2. Redimensionar recalcula las páginas ─────────
    await viewport(700, 560);
    await delay(300);
    const bigPer = (await tilesOnPage()).length;
    check("al agrandar el contenedor caben más elementos", bigPer > per, `${per} → ${bigPer}`);
    check("las páginas se recalculan sin páginas vacías", (await count(".nx-pagelabel")) === 0 || Number((await pageLabel()).split("/")[1]) === Math.ceil(40 / bigPer));
    await shot("04-contenedor-grande", "dark");
    await viewport(386, 272);
    await delay(300);
    check("al reducirlo vuelve a la capacidad original", (await tilesOnPage()).length === per);

    // ───────── 3. Contenedor pequeño y estados vacíos ─────────
    await open(`floating=${G(2)}&n=40`);
    check("un contenedor con pocos elementos no muestra paginador", (await count(".nx-pager")) === 0);
    await open(`floating=${G(1)}&n=0`, 386, 272, ".nx-empty");
    check("estado vacío con acción para añadir", /vacío/i.test(await text(".nx-empty strong")) && (await read(`[...document.querySelectorAll("button")].some(b => b.textContent.includes("Añadir primera referencia"))`)));
    await shot("05-estado-vacio", "dark");

    // ───────── 4. Búsqueda en todas las páginas ─────────
    await open(`floating=${G(1)}&n=40`);
    await key("f", "KeyF", 70, 2);
    check("Ctrl+F abre la búsqueda y enfoca el campo", await read(`document.activeElement?.tagName === "INPUT" && !!document.querySelector(".nx-search")`));
    const orderBeforeSearch = await names();
    const wanted = orderBeforeSearch[34];
    await type(wanted.split(".")[0].toLowerCase());
    const resultNames = await read(`[...document.querySelectorAll(".nx-result [data-tile]")].map(t => t.title)`);
    check("encuentra un elemento de la página 3 sin cambiar de página", resultNames.includes(wanted), JSON.stringify(resultNames));
    check("indica de qué página procede cada resultado", (await read(`!!document.querySelector(".nx-result .nx-meta")`)));
    check("anuncia el número de resultados", /resultado/.test((await text(".nx-status")) ?? ""));
    await shot("06-busqueda-resultados", "dark");
    await click(`.nx-locate[aria-label="Mostrar ${wanted} en su posición"]`);
    const located = await read(`document.querySelector("[data-tile].located")?.title ?? null`);
    check("«Mostrar en su posición» salta a su página y lo resalta", located === wanted && (await count(".nx-search")) === 0, `${located}`);
    check("limpiar la búsqueda no altera el orden", JSON.stringify(await names()) === JSON.stringify(orderBeforeSearch), "");
    await key("f", "KeyF", 70, 2);
    await type("zzzz-nada");
    check("sin coincidencias muestra un mensaje útil", /Sin coincidencias/.test((await text(".nx-empty strong")) ?? ""));
    await shot("07-busqueda-sin-coincidencias", "dark");
    await key("Escape", "Escape", 27);
    check("Escape limpia el texto y conserva el campo", (await read(`document.querySelector(".nx-search input")?.value`)) === "");
    await key("Escape", "Escape", 27);
    check("un segundo Escape cierra la búsqueda", (await count(".nx-search")) === 0);
    await key("f", "KeyF", 70, 2);
    await type("PDF");
    check("busca por extensión", (await count(".nx-result [data-tile]")) > 0);
    await key("Escape", "Escape", 27); await key("Escape", "Escape", 27);
    await key("f", "KeyF", 70, 2);
    await type("carpeta");
    check("busca por categoría", (await count(".nx-result [data-tile]")) > 0);
    await key("Escape", "Escape", 27); await key("Escape", "Escape", 27);
    await key("f", "KeyF", 70, 2);
    await type("presentacion");
    check("la búsqueda ignora acentos", (await count(".nx-result [data-tile]")) > 0);
    await read(`document.querySelector(".nx-result [data-tile]").focus()`);
    await key("Enter", "Enter", 13);
    check("abrir un resultado lo abre directamente", (await calls()).some((c) => c.startsWith("open:Presentación")));

    // ───────── 5. Organizar con vista previa, cancelar y deshacer ─────────
    await open(`floating=${G(1)}&n=40`);
    const before = await names();
    await click('button[aria-label="Opciones"]');
    await click('aside.choices [role="menuitem"]:nth-of-type(3)');
    const subMenu = await read(`document.querySelector("aside.choices")?.getAttribute("aria-label")`);
    check("el menú ofrece Ordenar elementos", subMenu === "Opciones del panel" || subMenu === "Ordenar elementos", String(subMenu));
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Ordenar elementos"))?.click()`);
    await delay(150);
    await shot("08-menu-organizar", "dark");
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Nombre (A–Z)"))?.click()`);
    await until(() => read(`!!document.querySelector(".nx-sheet")`), "No apareció la vista previa.");
    check("la vista previa explica las reglas y no guarda nada", (await names()).join() === before.join() && /Regla|reglas/i.test(await text(".nx-sheet")));
    await delay(500); // dejar terminar la animación de entrada antes de capturar
    await shot("09-vista-previa-organizacion", "dark");
    await click('.nx-sheet .nx-btn:not(.primary)');
    check("cancelar deja el orden intacto", (await names()).join() === before.join() && (await count(".nx-sheet")) === 0);
    await click('button[aria-label="Opciones"]');
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Ordenar elementos"))?.click()`);
    await delay(100);
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Nombre (A–Z)"))?.click()`);
    await until(() => read(`!!document.querySelector(".nx-sheet")`), "No apareció la vista previa.");
    await click(".nx-sheet .nx-btn.primary");
    await until(() => read(`!!document.querySelector(".nx-toast")`), "Sin aviso de confirmación.");
    const sorted = await names();
    check("aplicar ordena de forma natural y estable", sorted.join() !== before.join() && sorted.join() === [...before].sort((a, b) => a.localeCompare(b, "es", { numeric: true })).join());
    check("aparece un aviso con la acción Deshacer", /Deshacer/.test((await text(".nx-toast")) ?? ""));
    await shot("10-aviso-deshacer", "dark");
    await click(".nx-toast .nx-btn");
    await delay(300);
    check("deshacer restaura exactamente el orden anterior", (await names()).join() === before.join());
    check("la capacidad se envía al organizar", (await calls()).some((c) => /^organizeApply:name-asc:\d+$/.test(c)));

    // ───────── 6. Arrastrar y soltar entre páginas ─────────
    await open(`floating=${G(1)}&n=40`);
    const initial = await names();
    const first = await rect("[data-tile]", 0);
    const pagerNext = await rect('[data-pager-go="next"]');
    const drag = (type, x, y) => page.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: type === "mousePressed" ? 1 : 0 });
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: first.x, y: first.y });
    await drag("mousePressed", first.x, first.y);
    await drag("mouseMoved", first.x + 20, first.y + 20);
    await drag("mouseMoved", pagerNext.x, pagerNext.y);
    check("al arrastrar aparece el fantasma del elemento", (await count(".nx-ghost")) === 1, `fantasmas: ${await count(".nx-ghost")}, sobre: ${await read(`document.elementFromPoint(${pagerNext.x}, ${pagerNext.y})?.outerHTML?.slice(0, 120)`)}`);
    await shot("11-arrastre-hacia-pagina", "dark");
    await until(() => pageLabel().then((l) => l?.startsWith("2")), "El arrastre sobre la flecha no cambió de página.", 4000);
    check("mantener el elemento sobre la flecha cambia de página", true);
    const dropTile = await rect("[data-tile]", 1);
    await drag("mouseMoved", dropTile.x - 10, dropTile.y);
    await drag("mouseMoved", dropTile.x - 8, dropTile.y);
    check("durante el arrastre se marca el punto de inserción", (await count(".drop-before, .drop-after")) === 1);
    await drag("mouseReleased", dropTile.x - 8, dropTile.y);
    await delay(300);
    const moved = await names();
    const moveCall = (await calls()).find((c) => c.startsWith("moveTo:"));
    check("soltar en otra página reordena sin perder elementos", moveCall && moved.length === initial.length && new Set(moved).size === initial.length && moved[0] !== initial[0], `${moveCall}`);
    check("el elemento llegó a la posición de la página 2", moved.indexOf(initial[0]) >= per - 1, `índice ${moved.indexOf(initial[0])}`);
    check("el orden relativo del resto se conserva", moved.filter((n) => n !== initial[0]).join() === initial.filter((n) => n !== initial[0]).join());
    check("el arrastre no abrió el elemento", !(await calls()).some((c) => c.startsWith("open:")));

    // ───────── 7. Accesibilidad de controles ─────────
    await open(`floating=${G(1)}&n=40`);
    const unnamed = await read(`[...document.querySelectorAll("button, [role=button], input, select")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)).length`);
    check("todos los controles del contenedor tienen nombre accesible", unnamed === 0, `${unnamed} sin nombre`);
    const small = await read(`[...document.querySelectorAll(".nx-head button, .nx-pager button")].filter(b => { const r = b.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).length`);
    const smallList = await read(`[...document.querySelectorAll(".nx-head button, .nx-pager button")].map(b => { const r = b.getBoundingClientRect(); return (b.getAttribute("aria-label") || b.className) + ":" + Math.round(r.width) + "x" + Math.round(r.height); }).join(" ")`);
    check("los botones de cabecera y paginador miden al menos 24 × 24 px", small === 0, `${small} pequeños · ${smallList}`);
    await read(`document.querySelector("[data-tile]").focus()`);
    await key("ArrowRight", "ArrowRight", 39);
    check("el foco avanza al siguiente elemento con ArrowRight", (await read(`document.activeElement === document.querySelectorAll("[data-tile]")[1]`)));
    await key("Tab", "Tab", 9);
    const outline = await read(`(() => { const s = getComputedStyle(document.activeElement); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), tag: document.activeElement.tagName }; })()`);
    check("el foco por teclado dibuja un contorno visible", outline.style !== "none" && outline.width >= 2, JSON.stringify(outline));
    check("el paginador es un grupo con nombre", (await read(`document.querySelector(".nx-pager")?.getAttribute("aria-label")`)) === "Páginas");
    check("la página actual es anunciada a lectores de pantalla", (await read(`document.querySelector(".nx-pagelabel")?.getAttribute("aria-label")`)) === "Página 1 de " + pagesAt386);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await open(`floating=${G(1)}&n=40`);
    check("movimiento reducido: las duraciones del sistema pasan a 0", (await read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-dur").trim()`)) === "0ms");
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await open(`floating=${G(1)}&n=40&ui=${encodeURIComponent(JSON.stringify({ motion: "reduced" }))}`);
    check("movimiento reducido elegido en preferencias", (await read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-dur").trim()`)) === "0ms");

    // ───────── 8. Materiales y acento ─────────
    await open(`floating=${G(1)}&n=40&ui=${encodeURIComponent(JSON.stringify({ material: "system" }))}`);
    const reduced = await read(`matchMedia("(prefers-reduced-transparency: reduce)").matches`);
    check("«Seguir a Windows» resuelve según la preferencia del sistema", (await read(`document.documentElement.dataset.material`)) === (reduced ? "solid" : "glass"), `reducida=${reduced}`);
    for (const material of ["glass", "reinforced", "solid"]) {
      await open(`floating=${G(1)}&n=40&ui=${encodeURIComponent(JSON.stringify({ material }))}`);
      const wash = await read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-wash").trim()`);
      check(`material ${material} aplicado`, wash.length > 0 && (await read(`document.documentElement.dataset.material`)) === material, wash);
      await shot(`12-material-${material}`, material === "glass" ? "busy" : "light");
    }
    await open(`floating=${G(1)}&n=40&ui=${encodeURIComponent(JSON.stringify({ accent: "#101040" }))}`);
    const accent = await read(`getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()`);
    check("un acento oscuro se aclara hasta ser legible", accent !== "#101040", accent);
    await open(`floating=${G(1)}&n=40&list=1&ui=${encodeURIComponent(JSON.stringify({ tileSize: "compact" }))}`, 386, 272);
    check("vista de lista: una columna con filas", (await count(".nx-row[data-tile]")) > 0 && (await count(".nx-tile")) === 0);
    await shot("13-vista-lista", "dark");

    // ───────── 9. Biblioteca grande ─────────
    const t0 = Date.now();
    await open(`floating=${G(1)}&n=20000`);
    const bigMs = Date.now() - t0;
    check("20 000 referencias: solo se dibuja una página", (await count("[data-tile]")) <= 30, `${await count("[data-tile]")} elementos en el DOM`);
    check("20 000 referencias: abre en menos de 6 s", bigMs < 6000, `${bigMs} ms`);
    const stamp = Date.now();
    await key("f", "KeyF", 70, 2);
    await type("informe 19999");
    check("20 000 referencias: la búsqueda responde", (await count(".nx-result [data-tile]")) >= 0 && Date.now() - stamp < 4000, `${Date.now() - stamp} ms`);

    // ───────── 10. Menú contextual y diálogo ─────────
    await open(`floating=${G(1)}&n=40`);
    await click('button[aria-label="Opciones"]');
    await shot("14-menu-opciones", "dark");
    await key("Escape", "Escape", 27);
    await read(`document.querySelector("[data-tile]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 30, clientY: 80 }))`);
    await delay(150);
    check("clic derecho abre las acciones del elemento", /^Acciones de /.test((await read(`document.querySelector("aside.choices")?.getAttribute("aria-label")`)) ?? ""));
    await key("Escape", "Escape", 27);

    // ───────── 11. Dock ─────────
    await open("floating=dock&selected=c1", 420, 70, ".nx-dock");
    check("el dock distingue activo, abierto e inactivo", (await count(".nx-dock-btn.selected")) === 1 && (await count(".nx-dock-btn.is-open")) >= 1 && (await count(".nx-dock-btn:not(.selected):not(.is-open)")) >= 2);
    check("el dock ofrece búsqueda global", (await count('button[aria-label="Buscar en NexSpace"]')) === 1);
    await shot("15-dock", "busy");
    await open("floating=dock", 420, 70, ".nx-dock");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 420, height: 90, deviceScaleFactor: 1, mobile: false });
    await shot("16-dock-oscuro", "dark");

    // ───────── 12. Organizador y búsqueda global ─────────
    await open("floating=organize", 520, 540, ".nx-organizer");
    await click("#tab-search");
    await click('input[aria-label="Buscar elementos, contenedores y ajustes"]');
    await type("juego");
    await until(() => read(`document.querySelectorAll(".nx-hit").length > 0`), "Sin resultados globales.");
    const owners = await read(`[...document.querySelectorAll(".nx-hit .nx-result-owner")].map(e => e.textContent)`);
    check("la búsqueda global indica el contenedor de cada resultado", owners.every((o) => /Contenedor|Categoría/.test(o)) && owners.some((o) => o.includes("Juegos")), JSON.stringify(owners.slice(0, 2)));
    check("los contenedores ocultos no aparecen salvo que se pidan", !owners.some((o) => o.includes("Aplicaciones")));
    await shot("17-busqueda-global", "dark");
    await click('input[type="checkbox"]');
    await click('.nx-search .nx-tool');
    await click('input[aria-label="Buscar elementos, contenedores y ajustes"]');
    await type("app");
    await delay(300);
    check("incluir ocultos añade sus referencias", (await read(`[...document.querySelectorAll(".nx-hit .nx-result-owner")].some(e => e.textContent.includes("Aplicaciones"))`)));
    await click("#tab-space"); await click("#tab-containers");
    await delay(200);
    await shot("18-piezas", "dark");
    check("Mi espacio › Piezas lista contenedores y widgets con su tamaño", (await read(`document.querySelectorAll(".nx-piece-row").length`)) >= 8);
    await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
    await shot("19-apariencia", "dark");
    // Apariencia 3.1: los cambios van a un borrador y se guardan con «Aplicar».
    await read(`document.getElementById("look-colors").click()`); await delay(150);
    await read(`document.querySelector('[role="radio"][aria-label="Cobre"]').scrollIntoView({ block: "center" })`);
    await click('[role="radio"][aria-label="Cobre"]');
    await delay(250);
    check("elegir un acento no lo guarda hasta «Aplicar»", (await read(`window.__lg.ui().accent`)) !== "#e0a07e");
    await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(150);
    await delay(250);
    check("«Aplicar» guarda el acento como preferencia", (await read(`window.__lg.ui().accent`)) === "#e0a07e");
    await read(`document.getElementById("look-styles").click()`); await delay(150);
    await read(`document.querySelector('[aria-labelledby="nx-h-material"] [role="radio"]:nth-child(4)').scrollIntoView({ block: "center" })`);
    await click('[aria-labelledby="nx-h-material"] [role="radio"]:nth-child(4)');
    await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(150);
    await delay(250);
    check("elegir un material lo guarda como preferencia", (await read(`window.__lg.ui().material`)) !== "glass");
    const tabsNamed = await read(`[...document.querySelectorAll('[role="tab"]')].every(t => t.getAttribute("aria-selected") !== null && t.title)`);
    check("las pestañas exponen su estado seleccionado", tabsNamed);
    const unnamedOrganizer = await read(`[...document.querySelectorAll("button, input, select")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)).length`);
    check("todos los controles del organizador tienen nombre accesible", unnamedOrganizer === 0, `${unnamedOrganizer}`);
    // ───────── Regresiones de la iteración P0/P1 ─────────
    if (want("regressions")) await regressions({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
    // ───────── Liquid Glass 2.0 (Fase 3) ─────────
    if (want("glass2")) await glass2({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
    // ───────── Liquid Glass 3.1 ─────────
    if (want("glass3")) await glass3({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
    if (want("glass32")) await glass32({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
    // ───────── NexDock Taskbar 1.0 ─────────
    if (want("taskbar")) await taskbar({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
    // ───────── 0.3.0-beta.2 ─────────
    if (want("beta2Uso")) await beta2Uso({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
    if (want("menusBuscador")) await menusBuscador({ page, read, rect, click, count, open, check, delay, until, calls, key, shot, G, names, type });
    if (want("seleccionFilas")) await seleccionFilas({ page, read, rect, click, count, open, check, delay, until, calls, key, shot, G, names });
    if (want("registros")) await registros({ page, read, rect, click, count, open, check, delay, until, calls, key, type, shot, G });
    if (want("estilosLogo")) await estilosLogo({ page, read, rect, click, count, open, check, delay, until, calls, key, shot, G });
    if (want("gifAdaptativo")) await gifAdaptativo({ page, read, rect, click, count, open, check, delay, until, calls, key, shot, G });
    if (want("widgetsV2")) await widgetsV2({ page, read, rect, click, count, open, check, delay, until, calls, key, type, shot, G });
    if (want("cuadricula")) await cuadricula({ page, read, rect, click, count, open, check, delay, until, calls, key, type, shot, G });
    if (want("bienvenida")) await bienvenida({ page, read, rect, click, count, open, check, delay, until, calls, key, shot, G });
    if (want("neon")) await neon({ page, read, rect, click, count, open, check, delay, until, calls, shot, G, text });
    if (want("liquido")) await liquido({ page, read, rect, click, count, open, check, delay, until, calls, shot, G, text });
    // ───────── 0.3.0-beta.3 · Apariencia simple, Personalizar NexDock, pie de página y barra vertical ─────────
    if (want("apariencia")) await apariencia({ page, read, rect, click, count, open, check, delay, until, calls, shot, G, text });
    if (want("beta2")) await beta2({ page, read, rect, click, text, count, key, type, open, check, delay, until, calls, names, viewport, shot, G });
  } finally {
    if (page) { await page.send("Browser.close").catch(() => undefined); page.close(); } else browser.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await server.close();
  }
}

const edge = await findEdge();
if (!edge) { console.error("Se requiere Microsoft Edge o NEXSPACE_EDGE."); process.exit(2); }
try { await run(edge); } catch (error) { console.error("ERROR", error.message); results.push({ name: "ejecución", ok: false, detail: error.message }); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
if (failed.length) { for (const f of failed) console.log(`  FAIL ${f.name} ${f.detail}`); process.exitCode = 1; }
