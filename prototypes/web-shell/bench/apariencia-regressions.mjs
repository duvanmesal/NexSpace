// 0.3.0-beta.3 · Apariencia en dos niveles, «Personalizar NexDock», el menú de la barra, el pie de los contenedores
// con muchas páginas y la barra vertical que respeta los ajustes (mockups aprobados el 2026-12-12).
// Edge sin interfaz + doble de bench/liquid-glass.tsx (datos DEMO). Las ventanas reales se prueban en el piloto.
export async function apariencia(t) {
  const { read, click, open, check, delay, shot, G } = t;
  const ui = (look, o = {}) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, look: JSON.stringify({ v: 1, preset: "liquid", theme: "dark", ...look }) }));
  const view = () => read(`document.querySelector(".nx-look")?.dataset.view ?? null`);
  const draft = () => read(`(() => { const s = document.querySelector(".nx-look-status")?.textContent ?? ""; return s; })()`);
  const byText = (text) => `[...document.querySelectorAll(".nx-look button")].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
  const press = async (text) => { await read(`${byText(text)}.click()`); await delay(250); };
  const NAMES = ["Diamante Nítido", "Selenita Bruma", "Zafiro Marea", "Neon Eléctrico", "Neon Aurora", "Cuarzo Rocío", "Ónix Eclipse", "Ópalo Prisma", "Ágata Tinta"];

  // ───────── A1 · Apariencia abre en Simple ─────────
  await open(`floating=organize&${ui({ glass: "neon", taskbar: { mode: "companion", shape: "obsidian" } })}`, 1040, 740, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(300);
  check("A1 Apariencia abre en la vista Simple", (await view()) === "simple");
  check("A1 Simple ofrece los nueve acabados con su nombre y en su orden", JSON.stringify(await read(`[...document.querySelectorAll(".nx-glasses strong")].map(e => e.textContent)`)) === JSON.stringify(NAMES));
  check("A1 «Otros estilos» son los demás estilos visuales", JSON.stringify(await read(`[...document.querySelectorAll(".nx-simple-chips button")].map(e => e.textContent)`)) === JSON.stringify(["Frosted Glass", "Fluent", "Minimal", "Solid"]));
  const blocks = await read(`[...document.querySelectorAll(".nx-simple-block h3")].map(e => e.textContent)`);
  check("A1 Simple tiene Estilo, Tema, Color de acento, Forma de NexDock y Tamaño de iconos", JSON.stringify(blocks) === JSON.stringify(["Estilo", "Tema", "Color de acento", "Forma de NexDock", "Tamaño de iconos"]), JSON.stringify(blocks));
  check("A1 Simple marca el acabado y el estilo actuales", await read(`document.querySelector('[data-glass-option="neon"]').getAttribute("aria-checked") === "true" && document.querySelector(".nx-look-sum").textContent.includes("Neon Eléctrico")`));
  const tight = await read(`[...document.querySelectorAll(".nx-look button, .nx-look input")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).map(e => e.textContent.trim() || e.getAttribute("aria-label"))`);
  check("A1 objetivos de clic de al menos 24 px en Simple", tight.length === 0, JSON.stringify(tight));
  const unnamed = await read(`[...document.querySelectorAll(".nx-look button, .nx-look input")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)).length`);
  check("A1 todos los controles de Simple tienen nombre accesible", unnamed === 0, String(unnamed));
  await shot("a1-simple", "photo");

  // ───────── A2 · Elegir en Simple es el mismo ajuste, en el borrador ─────────
  await read(`document.querySelector('[data-glass-option="onyx"]').click()`);
  await delay(250);
  check("A2 elegir Ónix Eclipse no lo guarda hasta «Aplicar»", !(await read(`window.__lg.ui().look`)).includes('"onyx"') && (await draft()).includes("Cambios sin aplicar"));
  check("A2 la línea superior cuenta los cambios", /cambios? sin aplicar/.test(await read(`document.querySelector(".nx-look-sum").textContent`)));
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await delay(400);
  check("A2 «Aplicar» guarda Ónix Eclipse con tema oscuro", await read(`(() => { const l = JSON.parse(window.__lg.ui().look); return l.glass === "onyx" && l.preset === "liquid" && l.theme === "dark"; })()`));
  await press("Compacta");
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await delay(400);
  check("A2 «Tamaño de iconos» es la densidad", await read(`JSON.parse(window.__lg.ui().look).density === "compact"`));

  // ───────── A3 · Opciones avanzadas: las nueve secciones, buscador y puntos ─────────
  await open(`floating=organize&${ui({ glass: "neon", opacity: 72 })}`, 1040, 740, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(200);
  await click("#look-view-advanced");
  check("A3 «Opciones avanzadas» muestra sus ocho secciones (NexDock en una sola desde 0.3.0-beta.3)", (await read(`document.querySelectorAll(".nx-look-nav button").length`)) === 8 && (await view()) === "advanced");
  check("A3 un punto marca la sección con cambios", await read(`!!document.querySelector("#look-surface .nx-changed") && !document.querySelector("#look-motion .nx-changed")`));
  await read(`(() => { const i = document.querySelector(".nx-look-search input"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "reflejos"); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await delay(200);
  const found = await read(`[...document.querySelectorAll(".nx-look-nav button")].map(b => b.id)`);
  check("A3 buscar «reflejos» deja Superficie, Contenedores y NexDock", JSON.stringify(found) === JSON.stringify(["look-surface", "look-containers", "look-dock"]), JSON.stringify(found));
  await click("#look-surface");
  check("A3 el ajuste cambiado lleva su punto y su botón de restablecer", await read(`(() => { const r = [...document.querySelectorAll(".nx-field-row")].find(x => x.textContent.startsWith("Opacidad")); return !!r?.querySelector(".nx-changed") && !!r.querySelector("button[aria-label='Restablecer opacidad']:not(:disabled)"); })()`));
  await shot("a3-avanzadas", "photo");
  await read(`[...document.querySelectorAll(".nx-look-bar button")].find(b => b.textContent.includes("Volver a Apariencia simple")).click()`);
  await delay(250);
  check("A3 «Volver a Apariencia simple» vuelve a Simple", (await view()) === "simple");
  await click("#look-view-advanced");
  check("A3 «Opciones avanzadas» vuelve a la última sección abierta", await read(`document.querySelector("#look-surface").getAttribute("aria-current") === "page"`));

  // ───────── A4 · Personalizar NexDock ─────────
  const bar = { mode: "companion", shape: "obsidian" };
  await open(`floating=organize&${ui({ glass: "neon", taskbar: bar })}`, 1040, 740, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(200);
  await press("Personalizar NexDock");
  check("A4 «Personalizar NexDock…» abre su pantalla", (await view()) === "nexdock");
  check("A4 la vista previa es la barra real con módulos", await read(`!!document.querySelector(".nx-ndc .nx-dockshot .nx-taskbar")`));
  const rows = await read(`[...document.querySelectorAll(".nx-ndc-modules li strong")].map(e => e.textContent)`);
  check("A4 están todos los módulos, en su orden", JSON.stringify(rows) === JSON.stringify(["Inicio y búsqueda", "Logo", "Categorías de NexSpace", "Aplicaciones abiertas", "Reproducción", "Equipo", "Sistema", "Fecha y hora"]), JSON.stringify(rows));
  check("A4 los esenciales no se pueden apagar", await read(`["Mostrar Inicio y búsqueda", "Mostrar Aplicaciones abiertas", "Mostrar Fecha y hora"].every(n => document.querySelector('[aria-label="' + n + '"]').disabled)`));
  await read(`document.querySelector('[aria-label="Mostrar Reproducción"]').click()`);
  await delay(200);
  await press("Grande");
  check("A4 los cambios van al borrador", (await draft()).includes("Cambios sin aplicar") && JSON.parse(await read(`window.__lg.ui().look`)).taskbar.height !== 76);
  check("A4 la vista previa refleja el borrador", await read(`!document.querySelector('.nx-ndc .nx-dockshot [data-module="media"]') && document.querySelector('.nx-ndc .nx-dockshot .nx-taskbar').style.getPropertyValue("--tb-h") === "76px"`));
  await read(`[...document.querySelectorAll(".nx-ndc .nx-seg button")].find(b => b.textContent === "Vertical").click()`);
  await delay(300);
  check("A4 la vista previa vertical usa los mismos módulos y tamaños", await read(`(() => { const b = document.querySelector('.nx-ndc .nx-dockshot .nx-taskbar'); return b.dataset.orientation === "vertical" && !b.querySelector('[data-module="media"]') && b.style.getPropertyValue("--tb-icon") === "36px"; })()`));
  await shot("a4-personalizar-nexdock", "photo");
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await delay(400);
  check("A4 «Aplicar» guarda tamaño y módulos", await read(`(() => { const t = JSON.parse(window.__lg.ui().look).taskbar; return t.height === 76 && t.icon === 36 && t.modules.find(m => m.id === "media").enabled === false; })()`));
  await press("Más opciones");
  check("A4 «Más opciones» abre NexDock", await read(`document.querySelector("#look-dock")?.getAttribute("aria-current") === "page"`));

  // ───────── A5 · El menú de la barra abre esta pantalla ─────────
  await open(`floating=organize&${ui({ glass: "neon", taskbar: bar })}`, 1040, 740, ".nx-organizer");
  await read(`localStorage.setItem("nx-open-tab", "look:nexdock:" + Date.now()); dispatchEvent(new StorageEvent("storage", { key: "nx-open-tab" }))`);
  await delay(300);
  check("A5 «look:nexdock» abre Apariencia en Personalizar NexDock", (await view()) === "nexdock" && (await read(`document.getElementById("tab-look").getAttribute("aria-selected")`)) === "true");
  await open(`floating=dockpanel&${ui({ glass: "neon", taskbar: bar })}`, 280, 260, "body");
  await read(`localStorage.setItem("nx-dockpanel", JSON.stringify({ kind: "menu", app: "", at: Date.now() })); dispatchEvent(new StorageEvent("storage", { key: "nx-dockpanel" }))`);
  await delay(300);
  const items = await read(`[...document.querySelectorAll('.nx-dockpanel [role="menuitem"]')].map(e => e.textContent)`);
  check("A5 el menú de la barra ofrece Personalizar NexDock, Apariencia y Configuración", JSON.stringify(items) === JSON.stringify(["Personalizar NexDock…", "Organizar el escritorio…", "Apariencia…", "Configuración de NexSpace"]), JSON.stringify(items));

  // ───────── A6 · Pie de un contenedor con seis páginas ─────────
  await open(`floating=${G(1)}&n=23&list=1&${ui({ glass: "clear" })}`, 310, 272, ".nx-pager");
  const pager = () => read(`(() => { const p = document.querySelector(".nx-pager"), b = p.getBoundingClientRect(), card = document.querySelector(".nx-card").getBoundingClientRect(), grip = document.querySelector(".nx-grip")?.getBoundingClientRect();
    const inside = [...p.querySelectorAll("button, .nx-pagelabel")].every(e => { const r = e.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1; });
    const next = p.querySelector('[data-pager-go="next"]').getBoundingClientRect(), label = p.querySelector(".nx-pagelabel");
    return { h: Math.round(b.height), dots: p.querySelectorAll(".nx-dot").length, edges: p.querySelectorAll(".nx-dot.edge").length, label: label.textContent, oneLine: label.getBoundingClientRect().height < 24, inside, bottom: b.bottom <= card.bottom + 1,
      clearOfGrip: !grip || next.right <= grip.left + 1 || next.bottom <= grip.top + 1, nextOff: p.querySelector('[data-pager-go="next"]').disabled, prevOff: p.querySelector('[data-pager-go="prev"]').disabled }; })()`);
  const first = await pager();
  check("A6 seis páginas: cinco puntos, el último más pequeño", first.dots === 5 && first.edges === 1, JSON.stringify(first));
  check("A6 el contador «1 / 6» cabe en una línea", first.label === "1 / 6" && first.oneLine, JSON.stringify(first));
  check("A6 flechas y puntos dentro del pie y sin tocar el tirador de tamaño", first.inside && first.bottom && first.clearOfGrip, JSON.stringify(first));
  for (let i = 0; i < 5; i++) { await read(`document.querySelector('[data-pager-go="next"]').click()`); await delay(150); }
  const last = await pager();
  check("A6 última página: «6 / 6», la flecha siguiente atenuada y el pie igual de alto", last.label === "6 / 6" && last.nextOff && !last.prevOff && last.h === first.h, JSON.stringify(last));
  await shot("a6-pie-6-paginas", "photo");

  // ───────── A7 · La barra vertical respeta los ajustes ─────────
  const column = () => read(`(() => { const nav = document.querySelector(".nx-taskbar"), b = nav.getBoundingClientRect(), mods = [...nav.querySelectorAll(".nx-tb-module")];
    const f = mods[0].getBoundingClientRect(), l = mods[mods.length - 1].getBoundingClientRect(), plate = nav.querySelector(".nx-tb-plate")?.getBoundingClientRect();
    return { top: Math.round(f.top - b.top), bottom: Math.round(b.bottom - l.bottom), icon: plate ? Math.round(plate.width) : 0, gap: nav.style.getPropertyValue("--tb-gap"),
      modules: mods.map(m => m.dataset.module + ":" + m.dataset.variant), date: !!nav.querySelector(".nx-tb-date") }; })()`);
  await open(`floating=dock&vertical=1&${ui({ glass: "aurora", taskbar: { mode: "companion", shape: "obsidian" } })}`, 70, 900, ".nx-taskbar");
  const plain = await column();
  check("A7 vertical con los ajustes por defecto: todos los módulos, en su forma elegida, y la fecha", plain.top >= 12 && plain.bottom >= 12 && plain.date && ["start", "categories", "apps", "media", "system", "clock"].every(id => plain.modules.some(m => m.startsWith(id + ":"))) && plain.modules.includes("clock:full"), JSON.stringify(plain));
  const tall = { mode: "companion", shape: "obsidian", icon: 38, gap: 16, height: 80 };
  await open(`floating=dock&vertical=1&${ui({ glass: "aurora", taskbar: tall })}`, 104, 900, ".nx-taskbar");
  const col = await column();
  check("A7 vertical con iconos grandes: nada se sale por los extremos de la barra", col.top >= 12 && col.bottom >= 12, JSON.stringify(col));
  check("A7 vertical: conserva el tamaño de iconos y la separación elegidos", col.icon >= 38 && col.gap === "16px", JSON.stringify(col));
  check("A7 vertical: la fecha se ve siempre que el reloj está completo (ya no se cambia por un icono)", col.date === col.modules.includes("clock:full"), JSON.stringify(col));
  await shot("a7-vertical", "photo");
}
