// Regresiones de la iteración P0/P1 del rediseño Liquid Glass. Cada bloque reproduce un defecto observado
// en la revisión visual (docs/liquid-glass/revision-visual/DIAGNOSTICO.md).
// Limitación declarada: este arnés usa Edge headless y un doble de NexCore. El arrastre nativo real de WebView2
// se verifica aparte con bench/Test-RealWebView.mjs (entrada física sobre la aplicación).
import { inflateSync } from "node:zlib";

/** Decodifica un PNG 8 bits sin entrelazado (RGB o RGBA) → { w, h, px: Uint8Array RGBA }. */
export function decodePng(buffer) {
  let pos = 8;
  let w = 0, h = 0, depth = 0, type = 0;
  const idat = [];
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const name = buffer.toString("ascii", pos + 4, pos + 8);
    const body = buffer.subarray(pos + 8, pos + 8 + length);
    if (name === "IHDR") { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; type = body[9]; if (body[12] !== 0) throw new Error("PNG entrelazado"); }
    else if (name === "IDAT") idat.push(body);
    pos += 12 + length;
  }
  if (depth !== 8 || (type !== 2 && type !== 6)) throw new Error(`PNG no admitido (${depth} bits, tipo ${type})`);
  const bpp = type === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      line[i] = (line[i] + (filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      out[o] = line[x * bpp]; out[o + 1] = line[x * bpp + 1]; out[o + 2] = line[x * bpp + 2]; out[o + 3] = bpp === 4 ? line[x * bpp + 3] : 255;
    }
    prev = line;
  }
  return { w, h, px: out };
}

const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [hi, lo] = a > b ? [a, b] : [b, a]; return (hi + 0.05) / (lo + 0.05); };

export async function regressions(t) {
  const { page, read, rect, click, text, count, key, open, check, delay, until, calls, names, viewport } = t;
  const mouse = (type, x, y, buttons = 0) =>
    page.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
  const label = () => text(".nx-pagelabel");
  const pageNumber = async () => Number((await label())?.split("/")[0]);

  // ───────── R1 · Arrastre nativo del navegador ─────────
  await open(`floating=${t.G(1)}&n=40`);
  const native = await read(`(() => {
    const tile = document.querySelector("[data-tile]");
    const e = new Event("dragstart", { bubbles: true, cancelable: true });
    tile.dispatchEvent(e);
    return { prevented: e.defaultPrevented, draggable: tile.draggable, imgs: [...document.querySelectorAll("img")].every(i => i.draggable === false) };
  })()`);
  check("R1 el navegador no puede iniciar un arrastre nativo sobre un elemento", native.prevented && native.draggable === false && native.imgs, JSON.stringify(native));
  const inField = await read(`(() => { const i = document.createElement("input"); document.body.append(i); const e = new Event("dragstart", { bubbles: true, cancelable: true }); i.dispatchEvent(e); i.remove(); return e.defaultPrevented; })()`);
  check("R1 los campos de texto conservan su arrastre de selección", inField === false);

  // ───────── R2 · Una espera sobre la flecha cambia una sola página ─────────
  const tile0 = await rect("[data-tile]", 0);
  const next = await rect('[data-pager-go="next"]');
  await mouse("mouseMoved", tile0.x, tile0.y);
  await mouse("mousePressed", tile0.x, tile0.y, 1);
  for (let i = 1; i <= 12; i++) await mouse("mouseMoved", tile0.x + (next.x - tile0.x) * (i / 12), tile0.y + (next.y - tile0.y) * (i / 12), 1);
  await delay(200);
  check("R2 durante el arrastre aparece el fantasma", await read(`!!document.querySelector(".nx-ghost")`));
  const before = await pageNumber();
  await delay(2600);
  const afterHold = await pageNumber();
  check("R2 mantener 2,8 s sobre «siguiente» avanza exactamente una página", afterHold === before + 1, `${before} → ${afterHold}`);
  // Salir y volver a entrar permite un segundo avance.
  await mouse("mouseMoved", next.x, next.y - 60, 1);
  await delay(60);
  await mouse("mouseMoved", next.x, next.y, 1);
  await delay(1300);
  check("R2 volver a entrar en la flecha avanza otra página", (await pageNumber()) === afterHold + 1, `${await label()}`);
  await mouse("mouseReleased", next.x, next.y);
  await delay(200);
  check("R2 soltar sobre el paginador no reordena nada", !(await calls()).some((c) => c.startsWith("moveTo")), JSON.stringify(await calls()));

  // Cruzar rápido sobre las flechas no activa nada.
  await open(`floating=${t.G(1)}&n=40`);
  const a = await rect("[data-tile]", 0);
  const arrow = await rect('[data-pager-go="next"]');
  await mouse("mouseMoved", a.x, a.y);
  await mouse("mousePressed", a.x, a.y, 1);
  for (let i = 1; i <= 8; i++) await mouse("mouseMoved", a.x + (arrow.x - a.x) * (i / 8), a.y + (arrow.y - a.y) * (i / 8), 1);
  await mouse("mouseMoved", a.x, a.y + 30, 1);
  await delay(900);
  await mouse("mouseReleased", a.x, a.y + 30);
  check("R2 pasar por la flecha sin detenerse no cambia de página", (await pageNumber()) === 1, `${await label()}`);

  // ───────── R3 · Mover un elemento a otra página y persistir el orden ─────────
  await open(`floating=${t.G(1)}&n=40`);
  const original = await names();
  const moving = original[0];
  const from = await rect("[data-tile]", 0);
  const arrow2 = await rect('[data-pager-go="next"]');
  await mouse("mouseMoved", from.x, from.y);
  await mouse("mousePressed", from.x, from.y, 1);
  for (let i = 1; i <= 10; i++) await mouse("mouseMoved", from.x + (arrow2.x - from.x) * (i / 10), from.y + (arrow2.y - from.y) * (i / 10), 1);
  await until(async () => (await pageNumber()) === 2, "No cambió a la página 2 durante el arrastre.", 4000);
  const target = await rect("[data-tile]", 1);
  for (let i = 1; i <= 8; i++) await mouse("mouseMoved", arrow2.x + (target.x + 10 - arrow2.x) * (i / 8), arrow2.y + (target.y - arrow2.y) * (i / 8), 1);
  await delay(120);
  const targetIndex = await read(`Number(document.querySelectorAll("[data-tile]")[1].dataset.index)`);
  await mouse("mouseReleased", target.x + 10, target.y);
  await delay(450);
  const reordered = await names();
  const unique = new Set(reordered);
  check("R3 el elemento llega a la página 2 en la posición soltada", reordered.indexOf(moving) === targetIndex, `${reordered.indexOf(moving)} vs ${targetIndex}`);
  check("R3 no se pierde ni se duplica ninguna referencia", reordered.length === original.length && unique.size === original.length && original.every((n) => unique.has(n)));
  check("R3 solo se envía una orden de mover", (await calls()).filter((c) => c.startsWith("moveTo")).length === 1, JSON.stringify(await calls()));
  // Recarga: el orden persiste (el doble conserva su biblioteca solo mientras vive la página; se comprueba la proyección).
  await delay(100);
  check("R3 la vista refleja el nuevo orden tras actualizar", (await read(`[...document.querySelectorAll("[data-tile]")].map(t => t.title).includes(${JSON.stringify(moving)})`)));

  // Un clic selecciona; se abre con doble clic (seleccion-filas-regressions.mjs).
  await open(`floating=${t.G(1)}&n=12`);
  await click("[data-tile]", 2);
  check("R3 un clic sin arrastrar selecciona y no abre", (await count("[data-tile].selected")) === 1 && !(await calls()).some((c) => c.startsWith("open:")), JSON.stringify(await calls()));

  // ───────── R4 · Vista previa con altura útil ─────────
  for (const [w, h, minList] of [[386, 272, 80], [320, 220, 48]]) {
    await open(`floating=${t.G(1)}&n=40`, w, h);
    await click('button[aria-label="Opciones"]');
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Ordenar elementos"))?.click()`);
    await delay(150);
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Nombre (Z–A)"))?.click()`);
    await until(() => read(`!!document.querySelector(".nx-sheet")`), "Sin vista previa.");
    await delay(300);
    const sheet = await read(`(() => {
      const list = document.querySelector(".nx-changes"), sheet = document.querySelector(".nx-sheet");
      const buttons = [...sheet.querySelectorAll(".nx-actions button")].map(b => b.getBoundingClientRect());
      return { list: list.getBoundingClientRect().height, scroll: list.scrollHeight > list.clientHeight, rows: list.children.length,
        buttonsInside: buttons.length === 2 && buttons.every(r => r.bottom <= sheet.getBoundingClientRect().bottom + 0.5 && r.top >= sheet.getBoundingClientRect().top && r.right <= innerWidth && r.left >= 0),
        sheetInside: sheet.getBoundingClientRect().bottom <= innerHeight && sheet.getBoundingClientRect().right <= innerWidth, noOverflowX: sheet.scrollWidth <= sheet.clientWidth };
    })()`);
    check(`R4 vista previa ${w}×${h}: la lista mide ≥ ${minList} px`, sheet.list >= minList, `${sheet.list}`);
    check(`R4 vista previa ${w}×${h}: la lista se desplaza cuando hay muchos cambios`, sheet.scroll && sheet.rows > 10);
    check(`R4 vista previa ${w}×${h}: Cancelar y Aplicar quedan visibles dentro de la hoja`, sheet.buttonsInside && sheet.sheetInside, JSON.stringify(sheet));
    check(`R4 vista previa ${w}×${h}: sin desbordamiento horizontal`, sheet.noOverflowX);
    if (w === 386) await t.shot("20-vista-previa-corregida", "dark");
    await key("Escape", "Escape", 27);
    await delay(150);
    check(`R4 vista previa ${w}×${h}: Escape la cierra sin aplicar`, (await count(".nx-sheet")) === 0 && !(await calls()).some((c) => c.startsWith("organizeApply")));
  }

  // ───────── R5 · Menús dentro de la ventana, con teclado ─────────
  for (const [w, h] of [[386, 272], [320, 220]]) {
    await open(`floating=${t.G(1)}&n=40`, w, h);
    const views = [["main", null], ["organize", "Ordenar elementos"], ["view", "Tamaño en la cuadrícula"], ["manage", "Contenedor"]];
    for (const [view, entry] of views) {
      await open(`floating=${t.G(1)}&n=40`, w, h);
      await click('button[aria-label="Opciones"]');
      if (entry) {
        await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.trim().startsWith(${JSON.stringify(entry)}))?.click()`);
        await delay(180);
      }
      const m = await read(`(() => {
        const menu = document.querySelector("aside.choices"); if (!menu) return null;
        const r = menu.getBoundingClientRect(), items = [...menu.querySelectorAll("button")];
        const last = items[items.length - 1];
        last.focus(); const lr = last.getBoundingClientRect();
        return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, scrolls: menu.scrollHeight > menu.clientHeight + 1,
                 lastReachable: lr.top >= r.top - 0.5 && lr.bottom <= r.bottom + 0.5, count: items.length, h: r.height };
      })()`);
      check(`R5 menú «${view}» ${w}×${h}: queda dentro de la ventana`, m?.inside, JSON.stringify(m));
      check(`R5 menú «${view}» ${w}×${h}: todas las opciones son alcanzables (${m?.count})`, m && (m.lastReachable || m.scrolls) && m.lastReachable, JSON.stringify(m));
      if (w === 386 && view === "main") await t.shot("21-menu-opciones-corregido", "dark");
    }
    // Teclado: abrir, navegar, entrar y salir de un submenú, Escape devuelve el foco.
    await open(`floating=${t.G(1)}&n=40`, w, h);
    await read(`document.querySelector('button[aria-label="Opciones"]').focus()`);
    await key("Enter", "Enter", 13, 0, String.fromCharCode(13));
    await delay(150);
    check(`R5 teclado ${w}×${h}: Enter abre el menú y enfoca la primera opción`, await read(`document.activeElement?.closest("aside.choices") !== null`));
    await key("ArrowDown", "ArrowDown", 40);
    await key("End", "End", 35);
    const endLabel = await read(`document.activeElement?.textContent?.trim()`);
    await key("Home", "Home", 36);
    const homeLabel = await read(`document.activeElement?.textContent?.trim()`);
    check(`R5 teclado ${w}×${h}: Inicio/Fin recorren las opciones`, endLabel && homeLabel && endLabel !== homeLabel, `${homeLabel} / ${endLabel}`);
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.dataset.submenu !== undefined)?.focus()`);
    await key("ArrowRight", "ArrowRight", 39);
    await delay(180);
    check(`R5 teclado ${w}×${h}: Flecha derecha entra en el submenú`, (await read(`document.querySelector("aside.choices")?.getAttribute("aria-label")`)) !== "Opciones del panel");
    await key("ArrowLeft", "ArrowLeft", 37);
    await delay(150);
    check(`R5 teclado ${w}×${h}: Flecha izquierda vuelve al menú principal`, (await read(`document.querySelector("aside.choices")?.getAttribute("aria-label")`)) === "Opciones del panel");
    await key("Escape", "Escape", 27);
    await delay(150);
    check(`R5 teclado ${w}×${h}: Escape cierra y devuelve el foco al botón`, (await count("aside.choices")) === 0 && (await read(`document.activeElement?.getAttribute("aria-label")`)) === "Opciones");
  }
  // Menú contextual de un elemento junto al borde inferior derecho.
  await open(`floating=${t.G(1)}&n=40`);
  const last = await rect("[data-tile]", 7);
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: last.x, y: last.y, button: "right", buttons: 2, clickCount: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: last.x, y: last.y, button: "right", clickCount: 1 });
  await delay(200);
  const ctx = await read(`(() => { const m = document.querySelector("aside.choices"); if (!m) return null; const r = m.getBoundingClientRect(); return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, label: m.getAttribute("aria-label") }; })()`);
  check("R5 el menú contextual de un elemento del borde inferior queda dentro de la ventana", ctx?.inside && /^Acciones de/.test(ctx.label), JSON.stringify(ctx));
  await key("Escape", "Escape", 27);

  // ───────── R6 · Organizador: campo, pestañas y desbordes ─────────
  for (const [w, h] of [[520, 540], [400, 420]]) {
    await open("floating=organize", w, h, ".nx-organizer");
    await click("#tab-search");
    const o = await read(`(() => {
      const input = document.querySelector(".nx-panelbody .nx-search"), tabs = document.querySelector(".nx-tabs");
      return { searchH: input.getBoundingClientRect().height, tabsFit: tabs.scrollWidth <= tabs.clientWidth + 1,
        tabsInside: [...document.querySelectorAll('[role="tab"]')].every(t => { const r = t.getBoundingClientRect(); return r.left >= -0.5 && r.right <= innerWidth + 0.5; }),
        namesVisible: [...document.querySelectorAll(".nx-tab-name")].every(n => n.getBoundingClientRect().width > 4) };
    })()`);
    check(`R6 organizador ${w}×${h}: el campo de búsqueda mide ≤ 40 px`, o.searchH <= 40, `${o.searchH}`);
    check(`R6 organizador ${w}×${h}: las tres secciones caben sin recorte`, o.tabsFit && o.tabsInside, JSON.stringify(o));
    if (w === 400) check("R6 ventana compacta: las pestañas pasan a solo icono con nombre accesible", !o.namesVisible && (await read(`[...document.querySelectorAll('[role="tab"]')].every(t => t.getAttribute("aria-label"))`)));
    for (const tab of ["search", "containers", "categories", "profiles", "look"]) {
      // widgets-v2: las pestañas de antes viven ahora dentro de sus secciones.
      if (tab === "containers" || tab === "categories") await click("#tab-space");
      if (tab === "profiles") await click("#tab-settings");
      await click(tab === "search" ? "#tab-search" : `#tab-${tab}`);
      await delay(120);
      const fit = await read(`(() => { const b = document.querySelector(".nx-panelbody"); return { x: b.scrollWidth <= b.clientWidth + 1, controls: [...b.querySelectorAll("button, select, input")].every(e => { const r = e.getBoundingClientRect(); return r.width === 0 || (r.left >= 0 && r.right <= innerWidth + 0.5); }) }; })()`);
      check(`R6 organizador ${w}×${h} · ${tab}: sin desbordamiento horizontal`, fit.x && fit.controls, JSON.stringify(fit));
    }
    await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
    check(`R6 organizador ${w}×${h}: «Apariencia» queda seleccionada y visible`, await read(`(() => { const t = document.getElementById("tab-look"); const r = t.getBoundingClientRect(); return t.getAttribute("aria-selected") === "true" && r.left >= -0.5 && r.right <= innerWidth + 0.5; })()`));
    if (w === 520) {
      await click("#tab-search");
      await t.shot("22-organizador-buscar-corregido", "dark");
    }
  }

  // ───────── R7 · Usabilidad ─────────
  await open(`floating=${t.G(1)}&n=40`);
  await mouse("mouseMoved", 5, 5); // el puntero fuera de la cabecera
  await delay(220);
  const opacity = await read(`Number(getComputedStyle(document.querySelector('button[aria-label="Opciones"]')).opacity)`);
  check("R7 el botón «Opciones» es visible sin pasar el ratón", opacity >= 0.9, `${opacity}`);
  // Aviso de deshacer: no tapa el paginador y es pulsable.
  await click('button[aria-label="Opciones"]');
  await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Ordenar elementos"))?.click()`);
  await delay(150);
  await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.includes("Nombre (A–Z)"))?.click()`);
  await until(() => read(`!!document.querySelector(".nx-sheet")`), "Sin hoja.");
  await click(".nx-sheet .nx-btn.primary");
  await until(() => read(`!!document.querySelector(".nx-toast")`), "Sin aviso.");
  await delay(400);
  const toast = await read(`(() => { const a = document.querySelector(".nx-toast").getBoundingClientRect(), p = document.querySelector(".nx-pager").getBoundingClientRect();
    const overlaps = !(a.bottom <= p.top || a.top >= p.bottom || a.right <= p.left || a.left >= p.right);
    const nx = document.querySelector('[data-pager-go="next"]').getBoundingClientRect();
    const hit = document.elementFromPoint(nx.left + nx.width / 2, nx.top + nx.height / 2);
    return { overlaps, nextReachable: !!hit?.closest('[data-pager-go="next"]'), undoReachable: (() => { const b = document.querySelector(".nx-toast .nx-btn").getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest(".nx-btn")?.textContent === "Deshacer"; })() }; })()`);
  check("R7 el aviso «Deshacer» no tapa el paginador", !toast.overlaps && toast.nextReachable, JSON.stringify(toast));
  check("R7 el botón «Deshacer» del aviso recibe el clic", toast.undoReachable);
  await t.shot("23-aviso-deshacer-corregido", "dark");

  // Etiquetas: sin cortes a mitad de palabra.
  await open(`floating=${t.G(1)}&n=20&labels=1`);
  const lines = await read(`(() => {
    const out = {};
    for (const tile of document.querySelectorAll("[data-tile]")) {
      const el = tile.querySelector(".nx-name"), node = [...el.childNodes].length ? el : null;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const rows = []; let n;
      while ((n = walker.nextNode())) for (let i = 0; i < n.length; i++) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); if (!b.width) continue; const key = Math.round(b.top); (rows.find(x => x.key === key) ?? rows[rows.push({ key, text: "" }) - 1]).text += n.data[i]; }
      const tr = tile.getBoundingClientRect(); const probe = document.createElement('span'); probe.style.cssText='position:absolute;visibility:hidden;white-space:nowrap;font:inherit'; probe.textContent = tile.title; el.append(probe); const word = probe.getBoundingClientRect().width; probe.remove(); out[tile.title] = { lines: rows.map(r => r.text), overflowX: el.scrollWidth > el.clientWidth + 1, boxW: Math.round(el.clientWidth), textW: Math.round(word), tileW: Math.round(tr.width), font: getComputedStyle(el).fontFamily.slice(0,30) };
    }
    return out;
  })()`);
  const herr = lines["Herramientas"], bib = lines["Bibliografía.docx"], pres = lines["Presupuesto_2027-final.xlsx"];
  check("R7 «Herramientas» cabe en una línea sin partirse", herr?.lines.length === 1 && herr.lines[0] === "Herramientas", JSON.stringify(herr));
  check("R7 «Bibliografía.docx» se parte en el punto, no dentro de una palabra", bib && (bib.lines.length === 1 || (bib.lines[0] === "Bibliografía." && bib.lines[1] === "docx")), JSON.stringify(bib));
  check("R7 un nombre largo solo se parte en puntos, guiones y guiones bajos y no desborda", pres && !pres.overflowX && pres.lines.slice(0, -1).every((l) => /[._\-/]$/.test(l)), JSON.stringify(pres));
  const iconRows = await read(`(() => { const tops = [...document.querySelectorAll("[data-tile]")].slice(0, 4).map(t => Math.round((t.querySelector(".nx-art") ?? t).getBoundingClientRect().top)); return new Set(tops).size === 1; })()`);
  check("R7 los iconos de una fila quedan alineados aunque las etiquetas tengan distinto número de líneas", iconRows);
  await t.shot("24-etiquetas-corregidas", "dark");

  // ───────── R8 · Búsqueda global por nombre de contenedor ─────────
  await open("floating=organize", 520, 540, ".nx-organizer");
  await click("#tab-search");
  await click('input[aria-label="Buscar elementos, contenedores y ajustes"]');
  await t.type("juegos");
  await until(() => read(`!!document.querySelector('[aria-label="Contenedores y categorías"]')`), "La búsqueda global no devolvió contenedores por nombre.");
  const owners = await read(`[...document.querySelectorAll('[aria-label="Contenedores y categorías"] .nx-hit')].map(e => e.textContent)`);
  check("R8 buscar «juegos» devuelve el contenedor Juegos", owners.some((o) => o.includes("Juegos") && o.includes("Contenedor")), JSON.stringify(owners));
  check("R8 un contenedor oculto no aparece salvo que se pidan los ocultos", !owners.some((o) => o.includes("Aplicaciones")));
  await click('[aria-label="Mostrar el contenedor Juegos"]');
  check("R8 «Mostrar» lleva a la ventana del contenedor", (await calls()).some((c) => c === "surface:focus"), JSON.stringify(await calls()));
  await click('input[aria-label="Buscar elementos, contenedores y ajustes"]');
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
  await t.type("APLIC");
  await click('input[type="checkbox"]');
  await delay(350);
  check("R8 con «incluir ocultos» aparece Aplicaciones (sin acentos ni mayúsculas)", await read(`[...document.querySelectorAll('[aria-label="Contenedores y categorías"] .nx-hit')].some(e => e.textContent.includes("Aplicaciones"))`));

  // ───────── R9 · Legibilidad sobre píxeles reales ─────────
  await open(`floating=${t.G(1)}&n=20&labels=1`);
  const backdrops = {
    blanco: "#ffffff",
    negro: "#000000",
    ajedrez: "repeating-conic-gradient(#fff 0% 25%, #000 0% 50%) 0 0 / 24px 24px",
    foto: "linear-gradient(135deg, #f7e7b4 0%, #87b6e8 45%, #274a78 100%)",
  };
  const targets = await read(`(() => {
    const picks = [[".nx-name", 4.5], [".nx-pagelabel", 4.5], [".nx-title", 4.5], [".nx-pager .nx-tool svg", 3]];
    const out = [];
    for (const [sel, need] of picks) for (const el of [...document.querySelectorAll(sel)].slice(0, 8)) {
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      const cs = getComputedStyle(el);
      const color = sel.includes("svg") ? cs.stroke : cs.color;
      out.push({ sel, need, x: r.left, y: r.top, w: r.width, h: r.height, color });
    }
    return out;
  })()`);
  const hide = await read(`(() => { const s = document.createElement("style"); s.id = "__hide"; s.textContent = "*{color:transparent!important;text-shadow:none!important} svg *,svg{stroke:transparent!important;fill:transparent!important} img{visibility:hidden!important}"; document.head.append(s); return true; })()`);
  void hide;
  const worst = {};
  for (const [name, css] of Object.entries(backdrops)) {
    await read(`document.documentElement.style.background = ${JSON.stringify(css)}; true`);
    await delay(150);
    const { data } = await page.send("Page.captureScreenshot", { format: "png" });
    const png = decodePng(Buffer.from(data, "base64"));
    let min = Infinity, where = "";
    for (const tg of targets) {
      const m = /rgba?\(([^)]+)\)/.exec(tg.color);
      if (!m) continue;
      const [r, g, b, a = 1] = m[1].split(",").map(Number);
      for (let y = Math.max(0, Math.floor(tg.y)); y < Math.min(png.h, Math.ceil(tg.y + tg.h)); y += 2)
        for (let x = Math.max(0, Math.floor(tg.x)); x < Math.min(png.w, Math.ceil(tg.x + tg.w)); x += 2) {
          const o = (y * png.w + x) * 4;
          const bg = [png.px[o], png.px[o + 1], png.px[o + 2]];
          const fg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
          const c = ratio(lum(...fg), lum(...bg)) / (tg.need / 4.5);
          if (c < min) { min = c; where = `${tg.sel} sobre ${bg.map(Math.round)}`; }
        }
    }
    worst[name] = { min, where };
  }
  await read(`document.getElementById("__hide")?.remove(); document.documentElement.style.background = ""; true`);
  for (const [name, v] of Object.entries(worst)) check(`R9 legibilidad (≥ 4,5:1 texto, ≥ 3:1 iconos) sobre fondo ${name}`, v.min >= 4.5, `${v.min.toFixed(2)} · ${v.where}`);
}
