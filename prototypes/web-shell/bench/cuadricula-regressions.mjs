// ADR-032 (aprobado 2026-12-17): el escritorio por celdas y los organizadores. Edge sin interfaz + doble de
// bench/liquid-glass.tsx (datos DEMO: un escritorio de 1920 × 1040 con tres contenedores, uno bloqueado). Las ventanas
// reales, el arrastre físico, varias pantallas y las escalas distintas de 100 % se validan en el piloto y en el equipo.
export async function cuadricula(t) {
  const { read, click, count, open, check, delay, until, calls, shot, G } = t;
  const reset = () => read(`window.__lg.calls.length = 0`);
  const saved = async () => JSON.parse((await read(`window.__lg.ui().look || "{}"`)) || "{}");

  // ───────── C1 · Mi espacio › Escritorio: el mapa, la zona libre y los cuatro ajustes ─────────
  await open("floating=organize&desk=clock&wall=halo", 760, 720, ".nx-organizer");
  await click("#tab-space"); await click("#tab-desk");
  await until(async () => (await count(".nx-desk-map")) === 1, "Sin mapa del escritorio.", 3000);
  const c1 = await read(`(() => ({
    cells: document.querySelectorAll(".nx-desk-map .cell").length,
    free: document.querySelectorAll(".nx-desk-map .cell.free").length,
    reserved: document.querySelectorAll(".nx-desk-map .cell.reserved").length,
    pieces: [...document.querySelectorAll(".nx-desk-map .piece")].map((g) => g.getAttribute("class")),
    buttons: [...document.querySelectorAll(".nx-desk .nx-btn")].map((b) => b.textContent.trim()),
    settings: [...document.querySelectorAll('.nx-immediate .nx-line.setting .grow b')].map((b) => b.textContent),
  }))()`);
  check("C1 la pantalla de 1920 × 1040 con NexDock abajo es una cuadrícula de 18 × 9", c1.cells === 162, JSON.stringify(c1.cells));
  check("C1 se ven la zona libre del fondo y la columna de los iconos de Windows", c1.free > 0 && c1.reserved === 9, JSON.stringify(c1));
  check("C1 el mapa muestra los tres contenedores y el reloj", c1.pieces.filter((p) => p.includes("container")).length === 3 && c1.pieces.some((p) => p.includes("widget")), JSON.stringify(c1.pieces));
  check("C1 «Organizar el escritorio», «Acomodar por mí» y «Deshacer»", JSON.stringify(c1.buttons) === JSON.stringify(["Organizar el escritorio", "Acomodar por mí", "Deshacer"]), JSON.stringify(c1.buttons));
  check("C1 cuatro ajustes: encajar, zona libre, iconos y tamaño de celda", JSON.stringify(c1.settings) === JSON.stringify(["Encajar en la cuadrícula", "Zona libre", "Celdas para los iconos de Windows", "Tamaño de celda"]), JSON.stringify(c1.settings));
  await shot("c1-escritorio", "dark");
  await reset();
  await click('[role="switch"][aria-label="Encajar en la cuadrícula"]');
  await until(async () => (await calls()).includes("setUi"), "No se guardó «Encajar».", 3000);
  const g1 = (await saved()).grid;
  check("C1 el primer ajuste crea la cuadrícula en el documento de apariencia (y deja «Personalizado»)", g1?.snap === false && (await saved()).sizing === "custom", JSON.stringify(g1));
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-cell"] [role="radio"]')].find((b) => b.textContent === "Compactas").click()`);
  await until(async () => (await saved()).grid?.cell === "compact", "No se guardó el tamaño de celda.", 3000);
  await until(async () => (await count(".nx-desk-map .cell")) > 162, "El mapa no cambió con celdas compactas.", 3000);
  check("C1 con celdas compactas caben más (el mapa se recalcula)", (await count(".nx-desk-map .cell")) > 162, String(await count(".nx-desk-map .cell")));
  await reset();
  await click(".nx-desk .nx-btn.primary");
  await delay(150);
  check("C1 «Organizar el escritorio» abre el modo organizar en esta pantalla", (await calls()).some((c) => /^native:arrange/.test(c) || c === "surface:arrange"), JSON.stringify(await calls()));

  // ───────── C2 · Mi espacio › Piezas y «Crear…» ─────────
  await click("#tab-containers");
  await until(async () => (await count(".nx-piece-row")) >= 8, "Piezas incompleta.", 3000);
  const c2 = await read(`[...document.querySelectorAll(".nx-piece-row small")].map((s) => s.textContent)`);
  check("C2 cada pieza dice qué es, su tamaño en celdas y dónde está", c2.some((s) => /^Contenedor · \d+ × \d+ celdas · /.test(s)) && c2.some((s) => /^Widget · 4 × 1 celdas/.test(s)), JSON.stringify(c2.slice(0, 6)));
  await read(`[...document.querySelectorAll('.nx-pieces [role="radio"]')].find((b) => b.textContent === "Widgets").click()`);
  await delay(120);
  check("C2 el filtro «Widgets» deja solo los cinco widgets", (await count(".nx-piece-row")) === 5);
  await read(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Crear…")).click()`);
  await until(async () => (await count(".nx-create .nx-desk-map")) === 1, "Sin «Crear…».", 3000);
  check("C2 «Crear…» ofrece contenedor u organizador, tamaño en celdas y el hueco marcado", (await count('.nx-create [role="radio"]')) === 6 && (await read(`document.querySelector(".nx-create [aria-live]").textContent`)).startsWith("Irá "));
  await shot("c2-crear", "dark");

  // ───────── C3 · Menú del contenedor: «Tamaño en la cuadrícula» y organizador ─────────
  await open(`floating=${G(1)}&n=12`, 504, 504);
  await click('button[aria-label="Opciones"]');
  const main = await read(`[...document.querySelectorAll("aside.choices button")].map((b) => b.textContent.trim())`);
  check("C3 el menú dice «Ordenar elementos» y «Tamaño en la cuadrícula», y añade «Organizar el escritorio…»",
    ["Ordenar elementos", "Tamaño en la cuadrícula", "Organizar el escritorio…"].every((x) => main.includes(x)) && !main.includes("Organizar y ordenar") && !main.includes("Vista y tamaño"), JSON.stringify(main));
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.includes("Tamaño en la cuadrícula")).click()`);
  await until(async () => (await count(".nx-cellpick button")) === 48, "Sin selector de celdas.", 3000);
  const c3 = await read(`(() => ({ now: document.querySelector(".nx-cellpick-now").textContent, off: document.querySelectorAll(".nx-cellpick button:disabled").length, items: [...document.querySelectorAll("aside.choices button")].map((b) => b.textContent.trim()) }))()`);
  check("C3 el selector va de 1 × 1 a 8 × 6 con el mínimo 3 × 2 y marca el tamaño actual (504 × 504 = 5 × 5)", c3.now.startsWith("Ahora 5 × 5") && c3.off >= 18, JSON.stringify(c3));
  check("C3 sin «Igualar», «Restablecer» ni «Tamaño uniforme»", !c3.items.some((x) => /Igualar|Restablecer|uniforme/i.test(x)), JSON.stringify(c3.items));
  await shot("c3-tamano-celdas", "dark");
  await reset();
  await click('.nx-cellpick button[aria-label="5 × 4 celdas"]');
  await delay(150);
  const sent = await read(`window.__lg.last`);
  check("C3 elegir 5 × 4 pide al host esas celdas", sent?.op === "cells" && sent.moves?.[0]?.cols === 5 && sent.moves?.[0]?.rows === 4, JSON.stringify(sent));
  await click('button[aria-label="Opciones"]');
  // «Convertir en organizador» vive en el submenú «Contenedor» (junto a Renombrar y Bloquear), para que el menú quepa.
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.trim().startsWith("Contenedor")).click()`);
  await delay(150);
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.startsWith("Convertir en organizador")).click()`);
  await until(async () => (await count(".nx-org")) === 1, "No se convirtió en organizador.", 3000);
  check("C3 «Convertir en organizador» lo pide al host y el panel pasa a las secciones", (await calls()).includes("organizer:set"));

  // En un contenedor pequeño el menú se estrecha: el selector pasa a una fila «Ancho − n + · Alto − n +».
  await open(`floating=${G(1)}&n=12`, 320, 220);
  await click('button[aria-label="Opciones"]');
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.includes("Tamaño en la cuadrícula")).click()`);
  await delay(150);
  const tight = await read(`(() => { const m = document.querySelector("aside.choices"); return { tight: m.dataset.tight !== undefined, step: getComputedStyle(m.querySelector(".nx-cellstep")).display, scroll: m.scrollHeight - m.clientHeight }; })()`);
  check("C3 en un contenedor pequeño el tamaño se elige con «Ancho» y «Alto» y el menú cabe sin barra", tight.tight && tight.step === "flex" && tight.scroll <= 1, JSON.stringify(tight));
  await shot("c3-tamano-estrecho", "dark");
  await reset();
  await read(`document.querySelector('.nx-cellstep button[aria-label="Ancho: una celda más"]').click()`);
  await delay(150);
  const step = await read(`window.__lg.last`);
  check("C3 «Ancho +» pide una columna más", step?.op === "cells" && step.moves?.[0]?.cols === 4, JSON.stringify(step));

  // ───────── C4 · Organizador por secciones (ADR-033) ─────────
  // Con espacio (608 × 608) dos columnas: las medias van juntas. Títulos, sin cajas dentro de cajas.
  const org = () => read(`window.__lg.org`);
  const press = (text) => read(`(() => { const b = [...document.querySelectorAll(".nx-org button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent).trim().startsWith(${JSON.stringify(text)})); b?.click(); return !!b; })()`);
  await open(`floating=${G(1)}&n=12&org=demo`, 608, 608, ".nx-org");
  await until(async () => (await count(".nx-os-file")) === 5, "La carpeta en vivo no salió.", 4000);
  const c4 = await read(`(() => ({
    types: [...document.querySelectorAll(".nx-os-sec")].map((e) => e.dataset.type),
    two: [...document.querySelectorAll(".nx-os-line[data-two] .nx-os-sec")].map((e) => e.dataset.type),
    tabs: [...document.querySelectorAll(".nx-head .nx-os-tabs button")].map((b) => b.textContent.trim() + (b.getAttribute("aria-selected") === "true" ? "*" : "")),
    text: document.querySelector(".nx-os-open p").textContent,
    left: document.querySelector('[data-type="todo"] header small').textContent,
    fresh: document.querySelectorAll(".nx-os-new").length,
    files: [...document.querySelectorAll(".nx-os-file .nx-os-name")].map((n) => n.textContent),
    over: document.documentElement.scrollWidth - innerWidth,
  }))()`);
  check("C4 el organizador muestra Abrir todo, Accesos, Pendientes, Carpeta en vivo y Enlaces", JSON.stringify(c4.types) === JSON.stringify(["open", "apps", "todo", "folder", "links"]), JSON.stringify(c4.types));
  check("C4 con espacio, Accesos y Pendientes van en dos columnas y nada se sale a lo ancho", JSON.stringify(c4.two) === JSON.stringify(["apps", "todo"]) && c4.over <= 0, JSON.stringify(c4));
  check("C4 las pestañas ocupan el sitio del nombre y marcan la abierta", JSON.stringify(c4.tabs) === JSON.stringify(["Trabajo*", "Estudio"]), JSON.stringify(c4.tabs));
  check("C4 «Abrir todo» dice lo que abre, y Pendientes cuántos quedan", c4.text.startsWith("Abre ") && c4.left === "2 por hacer", `${c4.text} · ${c4.left}`);
  check("C4 la carpeta en vivo ordena por lo último y marca los 2 nuevos", c4.files[0] === "Propuesta cliente v3.docx" && c4.fresh === 2, JSON.stringify(c4));
  check("C4 nada se abre al mostrarse", !(await calls()).some((c) => /^open:|^liveOpen/.test(c)), JSON.stringify((await calls()).filter((c) => /open/i.test(c))));
  await shot("c4-organizador", "dark");
  await shot("c4-organizador-claro", "light");

  await reset();
  await read(`document.querySelector(".nx-os-go").click()`);
  await until(async () => (await calls()).filter((c) => c.startsWith("open:")).length === 3, "«Abrir todo» no abrió los tres.", 4000);
  check("C4 «Empezar a trabajar» abre sus tres elementos, en orden y sin preguntar", (await calls()).filter((c) => c === "organizer:used").length === 3, JSON.stringify(await calls()));
  await reset();
  await read(`document.querySelector(".nx-os-file .nx-os-row").click()`);
  await read(`document.querySelectorAll(".nx-os-file")[1].querySelectorAll(".nx-os-acts button")[0].click()`);
  await read(`document.querySelectorAll(".nx-os-file")[2].querySelectorAll(".nx-os-acts button")[1].click()`);
  await until(async () => (await calls()).some((c) => c.startsWith("livePin")), "No se fijó.", 3000);
  check("C4 un archivo se abre, se ve en su carpeta y se fija", (await calls()).includes("liveOpen:Propuesta cliente v3.docx") && (await calls()).includes("liveReveal:Logo final.png") && (await calls()).includes("livePin:Presupuesto 2027.xlsx"), JSON.stringify(await calls()));
  await read(`document.querySelectorAll('.nx-os-todo [role="checkbox"]')[1].click()`);
  await delay(120);
  check("C4 marcar un pendiente lo guarda", (await org()).tabs[0].sections.find((x) => x.id === "td").todos[1].done === true);
  await click(".nx-os-newtodo input");
  await t.type("Comprar café");
  await t.key("Enter");
  await delay(150);
  const todos = (await org()).tabs[0].sections.find((x) => x.id === "td").todos;
  check("C4 un pendiente nuevo entra antes de los hechos", todos.some((x) => x.text === "Comprar café" && !x.done) && todos.at(-1).done, JSON.stringify(todos));
  await reset();
  await read(`document.querySelector(".nx-os-link button").click()`);
  await delay(80);
  check("C4 un enlace lo abre el host por su identificador, no por su dirección", (await calls()).includes("organizer:link:l1"));
  await read(`document.querySelector(".nx-os-addlink").click()`);
  await delay(80);
  await t.type("javascript:alert(1)");
  await t.key("Enter", "Enter", 13, 0, "\r");
  await delay(80);
  check("C4 solo se aceptan páginas web", (await count('.nx-os-linkform [role="alert"]')) === 1 && (await org()).tabs[0].sections.find((x) => x.id === "ln").links.length === 2);
  await read(`document.querySelectorAll(".nx-head .nx-os-tabs button")[1].click()`);
  await delay(150);
  check("C4 la otra pestaña muestra lo suyo", JSON.stringify(await read(`[...document.querySelectorAll(".nx-os-sec h3")].map((h) => h.textContent)`)) === '["Materias"]' && (await org()).tab === "t2");

  // Estrecho: una columna. Bajo: una sección a la vez, y «Empezar» sigue a un clic.
  await open(`floating=${G(1)}&n=12&org=demo`, 400, 608, ".nx-org");
  await until(async () => (await count(".nx-os-file")) === 5, "", 4000);
  const slim = await read(`({ two: document.querySelectorAll(".nx-os-line[data-two]").length, over: document.documentElement.scrollWidth - innerWidth, btn: document.querySelector(".nx-os-go").getBoundingClientRect().right <= innerWidth })`);
  check("C4 estrecho (4 × 6): una columna, sin cortes", slim.two === 0 && slim.over <= 0 && slim.btn, JSON.stringify(slim));
  await shot("c4-organizador-estrecho", "dark");
  await open(`floating=${G(1)}&n=12&org=demo`, 400, 296, ".nx-org");
  await delay(200);
  const low = await read(`({ secs: document.querySelectorAll(".nx-os-sec").length, tabs: [...document.querySelectorAll(".nx-os-one [role=tab]")].map((b) => b.textContent), play: document.querySelectorAll(".nx-os-one .nx-os-play").length })`);
  check("C4 bajo (4 × 3): una sección a la vez, con las demás en pestañas y el botón de empezar", low.secs === 1 && low.tabs.length === 4 && low.play === 1, JSON.stringify(low));
  await shot("c4-organizador-bajo", "dark");

  // Editar: secciones, biblioteca, quitar con deshacer.
  await open(`floating=${G(1)}&n=12&org=demo`, 608, 608, ".nx-org");
  await until(async () => (await count(".nx-os-file")) === 5, "", 4000);
  await press("Editar");
  await delay(150);
  check("C4 «Editar» pone tirador y «Quitar» en cada sección", (await count(".nx-os-grip")) === 5 && (await count('.nx-os-tools button[aria-label^="Quitar la sección"]')) === 5);
  await shot("c4-organizador-editar", "dark");
  const grip = await read(`(() => { const a = document.querySelector('[data-sec="s1"] .nx-os-grip').getBoundingClientRect(), b = document.querySelector('[data-sec="go"]').getBoundingClientRect(); return { x: a.x + 8, y: a.y + 12, tx: b.x + 60, ty: b.y + 6 }; })()`);
  await t.page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: grip.x, y: grip.y, button: "left", buttons: 1, clickCount: 1 });
  for (const [x, y] of [[grip.x, grip.y - 30], [grip.tx, grip.ty + 40], [grip.tx, grip.ty]]) await t.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
  await t.page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: grip.tx, y: grip.ty, button: "left", buttons: 0, clickCount: 1 });
  await delay(200);
  check("C4 una sección se arrastra por su tirador al primer sitio", (await org()).tabs[0].sections[0].id === "s1", JSON.stringify((await org()).tabs[0].sections.map((x) => x.id)));
  await read(`document.querySelector('[data-sec="ln"] .nx-os-grip').dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))`);
  await delay(120);
  check("C4 con el teclado, las flechas suben o bajan la sección", (await org()).tabs[0].sections.at(-1).id !== "ln", JSON.stringify((await org()).tabs[0].sections.map((x) => x.id)));
  await press("Quitar la sección Pendientes");
  await delay(150);
  const gone = (await org()).tabs[0].sections.length;
  await read(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Deshacer").click()`);
  await delay(150);
  check("C4 quitar una sección se puede deshacer", gone === 4 && (await org()).tabs[0].sections.length === 5);
  await press("Añadir una sección");
  await delay(150);
  const offer = await read(`({ kinds: [...document.querySelectorAll(".nx-os-lib b")].map((b) => b.textContent), widgets: [...document.querySelectorAll(".nx-os-libw button")].length })`);
  check("C4 la biblioteca ofrece las cinco secciones y los cuatro widgets", JSON.stringify(offer) === JSON.stringify({ kinds: ["Abrir todo", "Accesos", "Carpeta en vivo", "Pendientes", "Enlaces"], widgets: 4 }), JSON.stringify(offer));
  await shot("c4-organizador-biblioteca", "dark");
  await read(`document.querySelectorAll(".nx-os-libw button")[0].click()`);
  await delay(200);
  check("C4 un widget es una sección más", (await org()).tabs[0].sections.at(-1).kind === "clock" && (await count(".nx-org-w .nx-dw")) === 1);

  // «Ordenar por mí»: propuesta, y nada cambia hasta «Aplicar».
  await open(`floating=${G(1)}&n=12&org=`, 608, 608, ".nx-org");
  await until(async () => (await count(".nx-os-app")) === 13, "Faltan accesos.", 4000);
  const before = JSON.stringify((await org()).tabs);
  await click('button[aria-label="Opciones"]');
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.trim() === "Ordenar por mí").click()`);
  await delay(200);
  const sorted = await read(`[...document.querySelectorAll(".nx-os-sec h3")].map((h) => h.textContent)`);
  check("C4 «Ordenar por mí» enseña una sección por tipo sin guardar nada", sorted.length > 1 && JSON.stringify((await org()).tabs) === before, JSON.stringify(sorted));
  await shot("c4-organizador-ordenar", "dark");
  await press("Aplicar");
  await delay(200);
  const kept = (await org()).tabs[0].sections.flatMap((x) => x.items ?? []);
  check("C4 «Aplicar» guarda la propuesta con los mismos 12 accesos", kept.length === 12 && new Set(kept).size === 12, String(kept.length));

  // Llevar un acceso a otra sección, y pestaña nueva.
  await read(`document.querySelector("[data-item]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 80, clientY: 120 }))`);
  await delay(150);
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.trim() === "Llevar a…").click()`);
  await delay(120);
  const first = (await org()).tabs[0].sections[0].items[0];
  await read(`[...document.querySelectorAll("aside.choices button")].at(-1).click()`);
  await delay(150);
  check("C4 «Llevar a…» cambia el acceso de sección", (await org()).tabs[0].sections.filter((x) => x.type === "apps").at(-1).items.includes(first));
  await click('button[aria-label="Opciones"]');
  await read(`[...document.querySelectorAll("aside.choices button")].find((b) => b.textContent.trim() === "Nueva pestaña…").click()`);
  await delay(150);
  check("C4 la pestaña nueva parte de una plantilla", (await count('.nx-os-tpl [role="radio"]')) === 5);
  await shot("c4-organizador-pestana", "dark");
  await press("Crear");
  await delay(200);
  const tabs = (await org()).tabs;
  check("C4 la nueva queda abierta y la primera conserva el nombre del contenedor", tabs.length === 2 && tabs[0].name === "Archivos" && tabs[1].name === "Estudio" && (await org()).tab === tabs[1].id, JSON.stringify(tabs.map((x) => x.name)));
  await shot("c4-organizador-vacio", "dark");

  // Carpeta que ya no está: se explica y se puede elegir otra.
  await open(`floating=${G(1)}&n=12&org=demo&live=gone`, 608, 608, ".nx-org");
  await until(async () => (await count('[data-type="folder"] .nx-os-ask')) === 1, "Sin aviso de carpeta.", 4000);
  check("C4 una carpeta que ya no está se explica en su sitio", (await read(`document.querySelector('[data-type="folder"] .nx-os-ask').textContent`)).includes("ya no está"));

  // Contraído: sigue sirviendo, y se vuelve a abrir (prueba física 2026-12-18).
  const chevron = (name) => `(() => { const b = [...document.querySelectorAll("header button")].find((b) => b.getAttribute("aria-label") === "${name}"); b?.click(); return !!b; })()`;
  await open(`floating=${G(1)}&n=8&org=demo`, 608, 504, ".nx-org");
  await until(async () => (await count("[data-item]")) > 0, "Faltan accesos en el organizador.", 3000);
  await read(chevron("Contraer"));
  await delay(400);
  const shut = await read(`({ collapsed: !!document.querySelector(".nx-card.collapsed"), grip: document.querySelectorAll(".nx-grip").length, board: document.querySelectorAll(".nx-org").length, strip: document.querySelectorAll(".nx-os-strip button").length })`);
  check("C4 contraído quedan el nombre, sus apps y «Empezar»", shut.collapsed && shut.grip === 0 && shut.board === 0 && shut.strip === 4, JSON.stringify(shut));
  await shot("c4-organizador-contraido", "dark");
  const reopened = await read(chevron("Expandir"));
  await delay(500);
  check("C4 un organizador contraído se vuelve a expandir con sus secciones", reopened && (await count(".nx-os-sec")) === 5 && (await count(".nx-card.collapsed")) === 0, `${reopened} · ${await count(".nx-os-sec")}`);
  await read(`(window.__lg.org = null, window.dispatchEvent(new Event("nx-organizers")), true)`);
  await until(async () => (await count("[data-tile]")) > 0, "", 3000).catch(() => {});
  const plain = [await count(".nx-org"), await count("[data-tile]")];
  check("C4 «Volver a contenedor» muestra otra vez la lista normal", plain[0] === 0 && plain[1] > 0, plain.join(" · "));

  // «Crear… › Organizador» parte de una plantilla.
  await open("floating=organize", 760, 720, ".nx-organizer");
  await click("#tab-space"); await click("#tab-pieces").catch(() => {});
  await read(`[...document.querySelectorAll(".nx-btn")].find((b) => b.textContent.includes("Crear…")).click()`);
  await delay(150);
  await read(`[...document.querySelectorAll('.nx-create [role="radio"]')].find((b) => b.textContent === "Organizador").click()`);
  await delay(150);
  check("C2 «Crear… › Organizador» ofrece cinco puntos de partida y tamaños para ellos", (await count('.nx-create .nx-os-tpl [role="radio"]')) === 5 && (await read(`[...document.querySelectorAll('.nx-create [role="radio"]')].some((b) => b.textContent.trim() === "6 × 6")`)));
  await shot("c2-crear-organizador", "dark");
  // Cada apartado crea solo lo suyo; «Todo» conserva la elección.
  const only = async (tab) => {
    await read(`[...document.querySelectorAll('.nx-pieces [aria-label="Mostrar"] [role="radio"]')].find((b) => b.textContent === ${JSON.stringify(tab)}).click()`);
    await delay(150);
    return read(`({ button: [...document.querySelectorAll(".nx-pieces .nx-btn")].find((b) => b.textContent.includes("＋")).textContent.trim(), title: document.querySelector("#nx-h-create").textContent, choice: document.querySelectorAll('[aria-label="Qué crear"]').length, tpl: document.querySelectorAll('.nx-create .nx-os-tpl [role="radio"]').length, size: document.querySelector('.nx-create [aria-label="Tamaño en celdas"] [aria-checked="true"]')?.textContent })`);
  };
  const orgOnly = await only("Organizadores");
  check("C2 en «Organizadores» solo se crea un organizador", orgOnly.button === "＋ Crear organizador…" && orgOnly.title === "Crear organizador" && orgOnly.choice === 0 && orgOnly.tpl === 5 && orgOnly.size === "6 × 6", JSON.stringify(orgOnly));
  await shot("c2-solo-organizador", "dark");
  const boxOnly = await only("Contenedores");
  check("C2 en «Contenedores» solo se crea un contenedor", boxOnly.button === "＋ Crear contenedor…" && boxOnly.title === "Crear contenedor" && boxOnly.choice === 0 && boxOnly.tpl === 0 && !!boxOnly.size, JSON.stringify(boxOnly));

  // ───────── C6 · Inicio con Windows: apagado de fábrica, con confirmación y estado real ─────────
  const startup = async (query = "") => {
    await open("floating=organize" + query, 900, 680, ".nx-organizer");
    await click("#tab-settings"); await click("#set-startup");
    await until(async () => (await count("#nx-startup")) === 1, "Sin el interruptor de inicio.", 3000);
  };
  const state = () => read(`(() => { const b = document.querySelector("#nx-startup"); return { on: b.getAttribute("aria-checked"), off: b.disabled, says: b.parentElement.querySelector("small").textContent }; })()`);
  await startup();
  check("C6 el inicio con Windows viene apagado", (await state()).on === "false" && !(await calls()).some((c) => c.startsWith("autostart:set")), JSON.stringify(await state()));
  await shot("c6-inicio", "dark");
  await click("#nx-startup");
  await delay(150);
  check("C6 encenderlo pide confirmación antes de cambiar nada", !(await calls()).some((c) => c.startsWith("autostart:set")) && (await state()).on === "false");
  await read(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Activar").click()`);
  await until(async () => (await state()).on === "true", "No se encendió.", 3000);
  check("C6 al confirmar queda encendido", (await calls()).includes("autostart:set:true"));
  await click("#nx-startup");
  await until(async () => (await state()).on === "false", "No se apagó.", 3000);
  check("C6 se apaga con un clic", (await calls()).includes("autostart:set:false"));
  await startup("&boot=blocked");
  check("C6 si Windows lo desactivó, se dice y se ofrece abrir esa pantalla", (await state()).says.startsWith("Desactivado en Windows") && (await read(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Aplicaciones de arranque"))`)));
  await startup("&boot=foreign");
  check("C6 un registro de otro programa no se toca", (await state()).off);

  // ───────── C5 · Modo organizar: tarjeta de primera vez y «Acomodar por mí» ─────────
  await open("floating=arrange&desk=clock&wall=halo", 1280, 720, ".nx-arr");
  await until(async () => (await count(".nx-arr-piece")) >= 4, "El modo organizar no muestra las piezas.", 4000);
  check("C5 el modo organizar dibuja la cuadrícula y una tarjeta por pieza", (await count(".nx-arr-cell")) === 162 && (await count(".nx-arr-piece")) === 4, `${await count(".nx-arr-cell")} · ${await count(".nx-arr-piece")}`);
  // Piloto real (2026-12-18): la regla general `.nx-app button` dejaba las tarjetas transparentes y se veía la
  // ventana real debajo. La tarjeta tiene que tapar.
  const cardBg = await read(`(() => { document.documentElement.classList.add("nx-app"); return getComputedStyle(document.querySelector(".nx-arr-piece")).backgroundColor; })()`);
  const alpha = /rgba?\(([^)]+)\)/.exec(cardBg)?.[1].split(",").map(Number)[3] ?? 1;
  check("C5 cada tarjeta es opaca y tapa la ventana real de debajo (también con las reglas generales de la app)", alpha >= 0.9 && !/^rgba\(0, 0, 0, 0\)$/.test(cardBg), cardBg);
  await read(`window.dispatchEvent(new CustomEvent("nx-arrange", { detail: { intro: true, screen: "A" } }))`);
  await until(async () => (await count(".nx-arr-intro")) === 1, "Sin tarjeta de primera vez.", 3000);
  check("C5 la tarjeta de primera vez ofrece alinear, ver otras formas o ahora no", await read(`[...document.querySelectorAll(".nx-arr-intro button")].map((b) => b.textContent.trim()).join("|") === "Alinear mis piezas|Ver otras formas|Ahora no"`));
  await shot("c5-primera-vez", "dark");
  await read(`window.dispatchEvent(new CustomEvent("nx-arrange", { detail: { suggest: true, screen: "A" } }))`);
  await until(async () => (await count(".nx-arr-sheet")) === 1, "Sin «Acomodar por mí».", 3000);
  check("C5 «Acomodar por mí» propone tres formas con vista previa y no mueve nada todavía", (await count(".nx-arr-plan")) === 3 && (await count(".nx-arr-mini")) === 3 && !(await calls()).includes("layout:arrange"));
  await shot("c5-acomodar", "dark");
}
