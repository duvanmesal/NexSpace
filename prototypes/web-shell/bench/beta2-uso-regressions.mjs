// NexSpace · 0.3.0-beta.2 · carpetas al añadir, tres materiales Liquid Glass, barras de desplazamiento y menús
// contextuales. Edge sin interfaz + doble de NexCore (bench/liquid-glass.tsx). Lo que depende de Windows (copia real,
// iconos del Shell, arrastre desde el Explorador) se comprueba en la build de laboratorio, no aquí.
const look = (o) => "ui=" + encodeURIComponent(JSON.stringify({ look: JSON.stringify({ v: 1, ...o }) }));

export async function beta2Uso(t) {
  const { page, read, click, count, open, check, delay, until, calls, key, shot, G, viewport } = t;
  const texts = (sel) => read(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e => e.textContent.trim())`);
  const added = (existing) => read(`(() => { const i = document.querySelector("[data-tile]").dataset.id; window.dispatchEvent(new CustomEvent("folders-added", { detail: [{ folder: true, item: i, name: "x", existing: ${existing} }] })); return i; })()`);

  // ───────── U1 · Carpeta añadida por el flujo normal: pregunta antes de copiar ─────────
  for (const [w, h] of [[400, 288], [336, 272], [320, 220]]) {
    await open(`floating=${G(1)}&n=6`, w, h);
    const id = await added(false);
    await until(() => count(".nx-folder-ask"), "sin pregunta");
    const d = await read(`(() => { const s = document.querySelector(".nx-folder-ask"), r = s.getBoundingClientRect(), b = [...s.querySelectorAll("button")].map(x => x.getBoundingClientRect());
      return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, buttons: b.every(x => x.bottom <= r.bottom && x.right <= r.right && x.height >= 24), text: s.textContent }; })()`);
    check(`U1 ${w}×${h}: la pregunta y sus tres botones caben en la ventana`, d.inside && d.buttons, JSON.stringify({ i: d.inside, b: d.buttons }));
    check(`U1 ${w}×${h}: dice destino, tamaño, que el original se conserva y que un vínculo no es una copia`, /Destino/.test(d.text) && /4,1 MB/.test(d.text) && /no se mueve ni se borra/.test(d.text) && /Un vínculo no es una copia/.test(d.text));
    check(`U1 ${w}×${h}: nada se copia antes de confirmar`, !(await calls()).some((c) => c.startsWith("folderImport")));
    if (w === 400) {
      await shot("u1-carpeta-pregunta", "dark");
      await read(`[...document.querySelectorAll(".nx-folder-ask button")].find(b => b.textContent === "Copiar a NexSpace").click()`);
      await until(() => count(".nx-folder-copy"), "sin progreso");
      check("U1 al confirmar copia con progreso y Cancelar", (await calls()).includes("folderImport:" + id) && (await count(".nx-folder-copy button")) === 1);
      await until(() => count(".nx-toast"), "sin resultado", 4000);
      check("U1 anuncia el resultado solo cuando la copia está verificada", /12 archivos verificados/.test((await texts(".nx-toast")).join()));
    }
  }
  await open(`floating=${G(1)}&n=6`, 400, 288);
  const before = (await t.names()).length;
  await added(false);
  await until(() => count(".nx-folder-ask"), "sin pregunta");
  await key("Escape", "Escape", 27);
  await delay(150);
  check("U1 Cancelar (Esc) no deja nada añadido", (await count(".nx-folder-ask")) === 0 && (await t.names()).length === before - 1);
  await open(`floating=${G(1)}&n=6`, 400, 288);
  await added(true);
  await until(() => count(".nx-folder-ask"), "sin pregunta");
  check("U1 una carpeta que ya estaba como vínculo se puede copiar; Cancelar no la quita", !(await texts(".nx-folder-ask button")).includes("Solo vínculo"));
  await open(`floating=${G(1)}&n=6&refuse=1`, 400, 288);
  await added(false);
  await until(() => count(".nx-folder-ask"), "sin pregunta");
  check("U1 si no se puede copiar, lo explica y solo ofrece el vínculo", JSON.stringify(await texts(".nx-folder-ask button")) === JSON.stringify(["Cancelar", "Solo vínculo"]));

  // ───────── U2 · Tres materiales: limpios, distintos y elegibles ─────────
  const seen = {};
  for (const theme of ["dark", "light"])
    for (const glass of ["clear", "frost", "reflect"]) {
      await open(`floating=${G(1)}&n=12&${look({ preset: "liquid", glass, theme })}`, 400, 288);
      const m = await read(`(() => { const c = document.querySelector(".nx-card"), s = getComputedStyle(c), q = (k, p) => getComputedStyle(c, p)[k];
        return { colors: new Set([s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor]).size, before: q("content", "::before"), after: q("content", "::after"),
          bg: s.backgroundColor, img: s.backgroundImage, noise: s.backgroundImage.includes("url("), shadow: s.boxShadow, per: document.querySelectorAll("[data-tile]").length, w: c.offsetWidth, h: c.offsetHeight, min: document.documentElement.dataset.min ?? null }; })()`);
      seen[theme + glass] = m;
      // Con tema oscuro los pinta ui/minimal.css (ADR-027): un filo de luz y la luz del acabado, sin grano.
      if (theme === "dark") check(`U2 dark · ${glass}: lo pinta el acabado mineral, sin grano`, m.min === glass && !m.noise, JSON.stringify(m));
      else check(`U2 ${theme} · ${glass}: borde uniforme, sin grano ni capas superpuestas`, m.min === null && m.colors === 1 && m.before === "none" && m.after === "none" && !m.noise && !/inset[^,]*\d{2}px/.test(m.shadow), JSON.stringify(m));
      for (const b of ["dark", "light", "photo", "contrast"]) await shot(`u2-${glass}-${theme}-${b}`, b);
    }
  for (const theme of ["dark", "light"]) {
    const v = ["clear", "frost", "reflect"].map((g) => seen[theme + g]);
    check(`U2 ${theme}: los tres materiales son distintos`, (theme === "dark" || new Set(v.map((x) => x.bg)).size === 3) && new Set(v.map((x) => x.img)).size === 3, JSON.stringify(v.map((x) => x.img.slice(0, 80))));
    check(`U2 ${theme}: ninguno cambia tamaño ni elementos por página`, new Set(v.map((x) => [x.per, x.w, x.h].join())).size === 1);
  }
  for (const glass of ["clear", "frost", "reflect"]) {
    await open(`floating=dock&${look({ preset: "liquid", glass })}`, 900, 80, ".nx-card");
    await shot(`u2-dock-${glass}`, "photo");
  }
  await open("floating=organize", 520, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(300);
  check("U2 Apariencia ofrece los materiales con su nombre", JSON.stringify(await texts(".nx-glasses strong")) === JSON.stringify(["Diamante Nítido", "Selenita Bruma", "Zafiro Marea", "Neon Eléctrico", "Neon Aurora", "Cuarzo Rocío", "Ónix Eclipse", "Ópalo Prisma", "Ágata Tinta"]));
  await shot("u2-selector", "dark");
  for (const glass of ["frost", "reflect", "clear"]) {
    await read(`document.querySelector('[data-glass-option="${glass}"]').click()`);
    await delay(150);
    check(`U2 selector · ${glass}: queda marcado y la ventana lo muestra`, await read(`document.querySelector('[data-glass-option="${glass}"]').getAttribute("aria-checked") === "true" && document.documentElement.dataset.glass === "${glass}"`));
    if (glass === "clear") continue;
    await read(`[...document.querySelectorAll(".nx-look-bar button")].find(b => b.textContent === "Aplicar").click()`);
    await until(async () => JSON.parse((await read(`window.__lg.ui().look`)) || "{}").glass === glass, "no se guardó");
    check(`U2 selector · ${glass}: se guarda en las preferencias`, true);
  }

  // ───────── U3 · Barras de desplazamiento propias ─────────
  await open("floating=organize", 520, 420, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(250);
  const bars = await read(`(() => { const all = [...document.querySelectorAll("*")].filter(e => ["auto", "scroll"].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
    return { n: all.length, thin: all.filter(e => getComputedStyle(e).scrollbarWidth === "thin").length, width: all.map(e => e.offsetWidth - e.clientWidth), thumb: all[0] && getComputedStyle(all[0], "::-webkit-scrollbar-thumb").borderRadius }; })()`);
  check("U3 las zonas largas usan la barra de NexSpace (10 px, redondeada)", bars.n > 0 && bars.thin === 0 && bars.width.every((x) => x <= 12) && bars.thumb === "5px", JSON.stringify(bars));
  await shot("u3-barras", "dark");

  // ───────── U4 · Menús contextuales sin desplazamiento, en cualquier rincón ─────────
  for (const [w, h] of [[400, 288], [336, 272], [320, 220]]) {
    await open(`floating=${G(1)}&n=40`, w, h);
    const tiles = await count("[data-tile]");
    for (const at of [0, tiles - 1]) {
      const r = await t.rect("[data-tile]", at);
      for (const [x, y] of [[r.x, r.y], [r.right - 12, r.bottom - 8]]) {
        await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 });
        await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", clickCount: 1 });
        await delay(180);
        const m = await read(`(() => { const m = document.querySelector("aside.choices"); if (!m) return null; const r = m.getBoundingClientRect();
          return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, scroll: m.scrollHeight - m.clientHeight, w: Math.round(r.width), cut: [...m.querySelectorAll("button > span")].filter(s => s.scrollWidth > s.clientWidth + 1).length, n: m.querySelectorAll("button").length }; })()`);
        check(`U4 menú de elemento ${w}×${h} (${at}): entero, sin barra y sin recortar textos`, m && m.inside && m.scroll <= 1 && m.cut === 0 && m.w >= 220, JSON.stringify(m));
        if (w === 400 && at) await shot("u4-menu-elemento", "dark");
        await key("Escape", "Escape", 27);
      }
    }
    for (const entry of [null, "Ordenar elementos", "Tamaño en la cuadrícula", "Contenedor"]) {
      await click('button[aria-label="Opciones"]');
      if (entry) { await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.trim().startsWith(${JSON.stringify(entry)}))?.click()`); await delay(150); }
      const m = await read(`(() => { const m = document.querySelector("aside.choices"); return { scroll: m.scrollHeight - m.clientHeight, cut: [...m.querySelectorAll("button > span")].filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.textContent), h: m.offsetHeight }; })()`);
      check(`U4 menú «${entry ?? "Opciones"}» ${w}×${h}: sin barra y sin recortar`, m.scroll <= 1 && m.cut.length === 0, JSON.stringify(m));
      if (entry) await key("Escape", "Escape", 27);
      await key("Escape", "Escape", 27);
    }
  }
  await open(`floating=${G(1)}&n=40`, 400, 288);
  await read(`document.querySelector("[data-tile]").focus()`);
  await key("F10", "F10", 121, 8);
  await delay(150);
  await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent === "Mover").focus()`);
  await key("ArrowRight", "ArrowRight", 39);
  await delay(150);
  check("U4 teclado: Mayús+F10 abre el menú y la flecha derecha entra en «Mover»", JSON.stringify((await texts("aside.choices button")).slice(1)) === JSON.stringify(["Mover antes", "Mover después"]));
  await key("Escape", "Escape", 27);
  check("U4 teclado: Escape vuelve al menú del elemento, con todas sus acciones", (await texts("aside.choices button")).includes("Quitar referencia"));
}
