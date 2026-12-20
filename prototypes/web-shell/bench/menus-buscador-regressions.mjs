// Regresiones: el buscador se cierra con el contenedor, y los menús se dibujan en su propia ventana.
// Edge sin interfaz + doble del host. La posición real en la pantalla se valida en el piloto (Test-MenusContenedores.mjs).
export async function menusBuscador(t) {
  const { read, click, count, open, check, delay, calls, key, shot, G, type } = t;
  const ask = async (text) => {
    await click('button[aria-label="Buscar"]');
    await delay(150);
    if (text) await type(text);
    await delay(350);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ───────── B1 · Buscador ─────────
  for (const text of ["", "e"]) {
    const how = text ? "con texto" : "vacío";
    await open(`floating=${G(1)}&n=12`, 420, 420);
    await ask(text);
    check(`B1 (${how}) el buscador está abierto`, (await count(".nx-search")) === 1);
    if (text) check("B1 los resultados siguen como siempre con el contenedor abierto", (await count(".nx-result")) > 0);
    await click('button[aria-label="Contraer"]');
    await delay(400);
    check(`B1 (${how}) contraer cierra el buscador y muestra el nombre`, (await count(".nx-search")) === 0 && (await count("h1.nx-title")) === 1);
    await click('button[aria-label="Expandir"]');
    await delay(400);
    check(`B1 (${how}) al expandir sigue cerrado y están todos los elementos`, (await count(".nx-search")) === 0 && (await count("[data-tile]")) === 12);
    await ask("");
    check(`B1 (${how}) se vuelve a abrir vacío`, (await read(`document.querySelector(".nx-search input").value`)) === "");
  }

  // ───────── B2 · Menú en su ventana: lado del contenedor ─────────
  await open(`floating=${G(1)}&n=6&menuhost=1`, 400, 146);
  const sent = () => read(`(() => { const m = window.__lg.menu; return m && m.op === "show" ? m : null; })()`);
  const tell = (detail) => read(`(() => { const m = window.__lg.menu; window.dispatchEvent(new CustomEvent("menu-event", { detail: { serial: m.serial, ...${JSON.stringify(detail)} } })); })()`).then(() => delay(200));
  const mirror = () => read(`[...document.querySelectorAll("aside.choices button")].map(b => b.textContent)`);
  const at = async (text) => read(`[...document.querySelectorAll("aside.choices button, aside.choices select")].findIndex(b => b.textContent.startsWith(${JSON.stringify(text)}))`);
  await click('button[aria-label="Opciones"]');
  await delay(200);
  const options = await sent();
  const flat = (nodes) => nodes.map((n) => (typeof n === "string" ? n : flat(n.children))).join("");
  check("B2 «…» pide la ventana de menú con todas las opciones", !!options && ["Añadir archivos o accesos", "Añadir carpeta", "Ordenar elementos", "Tamaño en la cuadrícula", "Contenedor"].every((x) => flat(options.payload.nodes).includes(x)));
  check("B2 el panel no dibuja el menú dentro", (await read(`getComputedStyle(document.querySelector("aside.choices")).visibility`)) === "hidden");
  const button = await read(`(() => { const r = document.querySelector('button[aria-label="Opciones"]').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
  const a = options.payload.anchor;
  check("B2 va anclado a su botón", same([a.x, a.y, a.width, a.height], button));
  await tell({ type: "click", n: await at("Tamaño en la cuadrícula"), keep: true });
  const view = await sent();
  check("B2 un submenú es el mismo menú con otro contenido", view.serial === options.serial && flat(view.payload.nodes).includes("Filas antes de paginar"));
  await tell({ type: "back" });
  check("B2 volver regresa a las opciones", (await mirror()).some((x) => x.startsWith("Añadir carpeta")));
  await tell({ type: "click", n: await at("Tamaño en la cuadrícula"), keep: true });
  await tell({ type: "escape" });
  check("B2 Escape en un submenú vuelve al principal", (await mirror()).some((x) => x.startsWith("Añadir carpeta")));
  await tell({ type: "escape" });
  check("B2 Escape cierra y devuelve el foco al botón", (await count("aside.choices")) === 0 && (await read(`document.activeElement.getAttribute("aria-label")`)) === "Opciones" && (await calls()).includes("menu:hide"));
  await click('button[aria-label="Opciones"]');
  await delay(200);
  await tell({ type: "closed" });
  check("B2 el clic fuera lo cierra", (await count("aside.choices")) === 0);
  await delay(400);
  await read(`document.querySelector("[data-tile]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 90 }))`);
  await delay(200);
  const entry = await sent();
  check("B2 clic derecho: se abre donde está el puntero", same([entry.payload.anchor.x, entry.payload.anchor.y, entry.payload.anchor.width], [60, 90, 0]));
  await tell({ type: "click", n: await at("Abrir") });
  check("B2 elegir una opción la ejecuta una vez y cierra", (await calls()).filter((c) => c.startsWith("open:")).length === 1 && (await count("aside.choices")) === 0);
  await click('button[aria-label="Opciones"]');
  await delay(200);
  await click('button[aria-label="Contraer"]');
  await delay(400);
  check("B2 contraer cierra también el menú", (await count("aside.choices")) === 0);

  // ───────── B3 · Menú en su ventana: lado de la ventana ─────────
  const show = async (payload, serial) => { await read(`window.__nxMenu(${JSON.stringify({ ...payload, serial })})`); await delay(150); };
  const last = () => read(`window.__lg.menu`);
  await open(`floating=menu`, 600, 600, "aside.choices");
  await show(options.payload, 7);
  const size = await last();
  check("B3 pide su tamaño natural, sin barra", size.op === "size" && size.payload.width >= 252 && (await read(`(() => { const m = document.querySelector("aside.choices"); return m.scrollHeight - m.clientHeight; })()`)) <= 1);
  check("B3 ningún texto queda cortado", (await read(`[...document.querySelectorAll("button > span")].filter(s => s.scrollWidth > s.clientWidth + 1).length`)) === 0);
  check("B3 el foco empieza en la primera opción", (await read(`document.activeElement.textContent`)) === "Añadir archivos o accesos");
  await key("ArrowDown", "ArrowDown", 40);
  await key("ArrowDown", "ArrowDown", 40);
  check("B3 las flechas recorren las opciones", (await read(`document.activeElement.textContent`)) === "Ordenar elementos");
  await key("ArrowRight", "ArrowRight", 39);
  let e = await last();
  check("B3 flecha derecha entra en el submenú sin cerrarlo", e.op === "pick" && e.payload.type === "click" && e.payload.n === 2 && e.payload.keep === true);
  await show(view.payload, 7);
  await shot("b3-vista-y-tamano");
  const select = await read(`(() => { const s = document.querySelector("select"); s.disabled = false; s.value = "6"; s.dispatchEvent(new Event("change", { bubbles: true })); return [...document.querySelectorAll("button, select")].indexOf(s); })()`);
  e = await last();
  check("B3 las filas se eligen también en la ventana", e.payload.type === "change" && e.payload.value === "6" && e.payload.n === select);
  await key("Escape", "Escape", 27);
  check("B3 Escape avisa al contenedor", (await last()).payload.type === "escape");
  await show(entry.payload, 8);
  await shot("b3-menu-elemento");
  check("B3 menú de elemento completo", (await read(`document.body.innerText`)).includes("Quitar referencia") && (await read(`(() => { const m = document.querySelector("aside.choices"); return m.scrollHeight - m.clientHeight; })()`)) <= 1);
  await open(`floating=menu`, 600, 120, "aside.choices");
  await show(entry.payload, 9);
  check("B3 solo se desplaza si la ventana no da para más, y su tamaño pedido no cambia", (await last()).payload.height > 200 && (await read(`document.querySelector("aside.choices").dataset.scrolls`)) === "true");
  await read(`window.__nxMenu({ serial: 10, label: "x", look: { style: "", data: {} }, nodes: [{ tag: "img", attrs: { src: "x", onerror: "window.__bad=1" }, children: [] }, { tag: "button", attrs: { onclick: "window.__bad=1", "data-a": "1" }, children: ["<b>nombre</b>"] }] })`);
  check("B3 los nombres son texto: ni etiquetas ni código", await read(`!document.querySelector("img, b") && !document.querySelector("aside.choices button").hasAttribute("onclick") && document.querySelector("aside.choices button").textContent === "<b>nombre</b>" && !window.__bad`));
}
