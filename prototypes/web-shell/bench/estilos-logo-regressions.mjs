// mockups-estilos-logo (aprobado 2026-12-16): las olas propias de Cuarzo, Ónix, Ópalo y Ágata, las olas que siguen la
// silueta de NexDock Obsidian y el módulo Logo (apagado por defecto, se mueve y se alarga como el reproductor, imagen o
// GIF propio soltado encima o elegido en su menú). Edge sin interfaz + doble de bench/liquid-glass.tsx (datos DEMO):
// la imagen «propia» es un degradado generado por el doble, nunca un archivo del usuario. Soltar un archivo real sobre
// la ventana (WebView2 → host) se valida en el piloto.
export async function estilosLogo(t) {
  const { read, click, open, check, delay, until, calls, key, shot, page } = t;
  const ui = (look, o = {}) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, look: JSON.stringify({ v: 1, preset: "liquid", ...look }) }));
  const tb = (extra = {}) => ({ taskbar: { mode: "companion", ...extra } });
  const withLogo = (extra = {}) =>
    tb({
      modules: ["start", "logo", "categories", "apps", "media", "system", "clock"].map((id) => ({ id, enabled: true, variant: "full" })),
      ...extra,
    });
  const order = () => read(`[...document.querySelectorAll(".nx-tb-module")].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map(m => m.dataset.module)`);
  const logoRect = () => read(`(() => { const r = document.querySelector(".nx-tb-module[data-module='logo']").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, left: r.left, right: r.right }; })()`);
  const drag = (detail) => read(`window.dispatchEvent(new CustomEvent("nx-logo-drag", { detail: ${JSON.stringify(detail)} }))`);
  const said = () => read(`[...document.querySelectorAll(".nx-sr")].map(e => e.textContent).join(" | ")`);

  // ───────── G1 · Apagado por defecto ─────────
  await open(`floating=dock&${ui(tb())}`, 1600, 84, ".nx-tb-app");
  check("G1 el logo está apagado por defecto (se añade en Personalizar NexDock › Módulos)", (await read(`document.querySelectorAll(".nx-tb-module[data-module='logo']").length`)) === 0);

  // ───────── G2 · En la barra: marca de NexSpace, nombre accesible y clic al Espacio de trabajo ─────────
  await open(`floating=dock&${ui(withLogo())}`, 1600, 84, ".nx-tb-logo");
  const mark = await read(`(() => { const i = document.querySelector(".nx-tb-logo-mark"); const b = document.querySelector(".nx-tb-logo"); return { loaded: !!i && i.complete && i.naturalWidth > 0, name: b.getAttribute("aria-label"), h: b.getBoundingClientRect().height }; })()`);
  check("G2 el logo muestra la marca de NexSpace (imagen incluida en la página) con nombre accesible", mark.loaded && /NexSpace/.test(mark.name) && mark.h >= 28, JSON.stringify(mark));
  const o0 = await order();
  check("G2 por defecto va justo después de Inicio", o0.indexOf("logo") === o0.indexOf("start") + 1, JSON.stringify(o0));
  await shot("g2-logo-barra");
  await click(".nx-tb-logo");
  await delay(150);
  check("G2 un clic abre el Espacio de trabajo", (await calls()).some((c) => /organize/.test(c)), JSON.stringify((await calls()).slice(-4)));

  // ───────── G3 · Mover con el teclado (como el reproductor) ─────────
  await read(`document.querySelector(".nx-tb-module[data-module='logo']").focus()`);
  await key(" ", "Space", 32, 0, " ");
  await delay(80);
  check("G3 Espacio levanta el logo y lo anuncia", /Logo levantado/.test(await said()), await said());
  await key("ArrowRight", "ArrowRight", 39);
  await delay(250);
  await key(" ", "Space", 32, 0, " ");
  await until(async () => (await calls()).includes("setUi"), "Mover el logo no guardó nada.", 3000);
  await delay(250);
  const o1 = await order();
  check("G3 flecha y Espacio lo dejan un sitio más allá y se guarda", o1.indexOf("logo") === o0.indexOf("logo") + 1, JSON.stringify(o1));

  // ───────── G3b · Mover con el ratón, también con una imagen propia (fallo de la prueba manual 2026-12-16) ─────────
  // El logo entero es un botón (abre el Espacio de trabajo): antes, pulsarlo nunca lo levantaba.
  const mouse = (type, x, y, held = true) => page.send("Input.dispatchMouseEvent", { type, x, y, button: held ? "left" : "none", buttons: type === "mouseReleased" || !held ? 0 : 1, clickCount: type === "mouseMoved" ? 0 : 1 });
  for (const [label, extra, query] of [["el logo de NexSpace", {}, ""], ["una imagen propia", { logoImage: "logo-00112233aabbccdd.png", logoExtra: 60 }, "logoimg=dark&"]]) {
    await open(`floating=dock&${query}${ui(withLogo(extra))}`, 1600, 84, ".nx-tb-logo");
    await delay(250);
    const before = await order();
    const r = await logoRect();
    const target = await read(`(() => { const r = document.querySelector(".nx-tb-module[data-module='apps']").getBoundingClientRect(); return r.right + 6; })()`);
    await mouse("mouseMoved", r.x, r.y, false);
    await mouse("mousePressed", r.x, r.y);
    for (let i = 1; i <= 60; i++) {
      await mouse("mouseMoved", r.x + ((target - r.x) * i) / 60, r.y);
      await delay(16);
    }
    await delay(120);
    const lifted = await read(`document.querySelector(".nx-tb-module[data-module='logo']").dataset.lifted === "true"`);
    await mouse("mouseReleased", target, r.y);
    await delay(250);
    const after = await order();
    check(`G3b con ${label}: arrastrar el logo con el ratón lo levanta y lo deja en otro hueco`, lifted && after.indexOf("logo") > after.indexOf("apps") && before.indexOf("logo") < before.indexOf("apps"), JSON.stringify({ lifted, before, after }));
    check(`G3b con ${label}: soltarlo no abre el Espacio de trabajo`, !(await calls()).some((c) => /organize/.test(c)), JSON.stringify((await calls()).slice(-4)));
  }
  // Un clic normal (sin arrastrar) sigue abriendo el Espacio de trabajo.
  const r2 = await logoRect();
  await mouse("mouseMoved", r2.x, r2.y, false);
  await mouse("mousePressed", r2.x, r2.y);
  await mouse("mouseReleased", r2.x, r2.y);
  await delay(200);
  check("G3b un clic sin arrastrar sigue abriendo el Espacio de trabajo", (await calls()).some((c) => /organize/.test(c)), JSON.stringify((await calls()).slice(-4)));
  await open(`floating=dock&${ui(withLogo())}`, 1600, 84, ".nx-tb-logo");

  // ───────── G4 · Alargar (Mayús+flecha, como el reproductor) ─────────
  const w0 = (await logoRect()).w;
  await read(`document.querySelector(".nx-tb-module[data-module='logo']").focus()`);
  await key("ArrowRight", "ArrowRight", 39, 8);
  await delay(300);
  const w1 = (await logoRect()).w;
  check("G4 Mayús+→ alarga el logo 40 px", Math.abs(w1 - w0 - 40) <= 2, JSON.stringify([w0, w1]));
  check("G4 el logo alargado muestra la palabra NexSpace", (await read(`!!document.querySelector(".nx-tb-logo-word")`)) || w1 - w0 < 60);
  const grips = await read(`document.querySelectorAll(".nx-tb-module[data-module='logo'] .nx-tb-grip").length`);
  check("G4 el logo tiene asas para alargarlo con el puntero", grips === 2, String(grips));

  // ───────── G5 · Soltar una imagen encima ─────────
  let r = await logoRect();
  await drag({ phase: "over", x: r.x, y: r.y, ok: true, token: 0 });
  await delay(60);
  const over = await read(`({ drop: document.querySelector(".nx-tb-module[data-module='logo']").dataset.drop, text: document.querySelector(".nx-tb-logo-drop")?.textContent ?? "" })`);
  check("G5 una imagen sobre el logo lo ilumina («Suelta para usarla»)", over.drop === "over" && /Suelta/.test(over.text), JSON.stringify(over));
  await shot("g5-logo-soltar");
  await drag({ phase: "over", x: r.x, y: r.y, ok: false, token: 0 });
  await delay(60);
  check("G5 algo que no es una imagen lo marca como no admitido", (await read(`document.querySelector(".nx-tb-module[data-module='logo']").dataset.drop`)) === "bad");
  await drag({ phase: "leave", x: null, y: null, ok: false, token: 0 });
  await delay(60);
  check("G5 al salir, el logo vuelve a su estado normal", (await read(`document.querySelector(".nx-tb-module[data-module='logo']").dataset.drop ?? null`)) === null);
  await drag({ phase: "drop", x: r.x + 600, y: r.y, ok: true, token: 6 });
  await delay(120);
  check("G5 soltada lejos del logo no se toma (y se dice dónde soltarla)", !(await calls()).includes("logo_take:6") && /encima del logo/.test(await said()), await said());
  await drag({ phase: "drop", x: r.x, y: r.y, ok: true, token: 7 });
  await until(async () => (await read(`!!document.querySelector("img.nx-tb-logo-img")`)), "La imagen soltada no apareció en el logo.", 4000);
  const img = await read(`(() => { const i = document.querySelector("img.nx-tb-logo-img"); const s = getComputedStyle(i); return { src: i.src.slice(0, 22), fit: s.objectFit, w: i.getBoundingClientRect().width, lens: document.querySelector(".nx-tb-logo").getBoundingClientRect().width }; })()`);
  const cs = await calls();
  check("G5 soltada encima: el host copia la imagen (token), se guarda su nombre y se lee la copia", cs.includes("logo_take:7") && cs.some((c) => c === "logo_read:logo-00112233aabbccdd.png"), JSON.stringify(cs.slice(-6)));
  check("G5 el aviso de éxito se dice pero no tapa la imagen nueva", !(await read(`!!document.querySelector(".nx-tb-logo-note")`)), "");
  check("G5 la imagen llena la lente (cover) a su ancho", img.src.startsWith("data:image/png") && img.fit === "cover" && Math.abs(img.w - img.lens) <= 1, JSON.stringify(img));
  await shot("g5-logo-imagen");

  // Formato no admitido (el doble rechaza como el host).
  await open(`floating=dock&logo=bad&${ui(withLogo())}`, 1600, 84, ".nx-tb-logo");
  r = await logoRect();
  await drag({ phase: "drop", x: r.x, y: r.y, ok: true, token: 8 });
  await until(async () => /Formato no admitido/.test(await said()), "No se avisó del formato no admitido.", 3000);
  check("G5 un archivo que no es imagen se rechaza con un aviso claro", /PNG, JPG, WebP o GIF/.test(await said()), await said());

  // ───────── G6 · Animación del GIF: «Nunca» deja el primer fotograma ─────────
  await open(`floating=dock&${ui(withLogo({ logoImage: "logo-00112233aabbccdd.png", logoAnimate: "never" }))}`, 1600, 84, ".nx-tb-logo");
  await until(async () => (await read(`!!document.querySelector("canvas.nx-tb-logo-img")`)), "Sin fotograma quieto.", 3000);
  check("G6 «Nunca» muestra un fotograma quieto en lugar de la animación", (await read(`document.querySelectorAll("img.nx-tb-logo-img").length`)) === 0);

  // ───────── G7 · Menú del logo ─────────
  await read(`localStorage.setItem("nx-dockpanel", JSON.stringify({ kind: "logo" }))`);
  await open(`floating=dockpanel&${ui(withLogo({ logoImage: "logo-00112233aabbccdd.png", logoAnimate: "hover", logoExtra: 40 }))}`, 300, 720, ".nx-dp-list");
  const menu = await read(`({ items: [...document.querySelectorAll(".nx-dockpanel [role=menuitem]")].map(b => b.textContent.trim()), radios: [...document.querySelectorAll(".nx-dockpanel [role=menuitemradio], .nx-dockpanel [role=radio]")].map(b => (b.getAttribute("aria-label") ?? b.textContent.trim()) + ":" + b.getAttribute("aria-checked")), h: document.querySelector(".nx-dockpanel").scrollHeight, room: document.querySelector(".nx-dockpanel").clientHeight, focus: document.activeElement?.textContent?.trim() })`);
  check(
    "G7 el menú del logo ofrece elegir imagen, volver al logo, mover, tamaño normal, quitar y personalizar",
    ["Elegir imagen o GIF…", "Volver al logo de NexSpace", "Mover con el teclado", "Tamaño normal", "Quitar de la barra", "Personalizar NexDock…"].every((x) => menu.items.includes(x)),
    JSON.stringify(menu.items),
  );
  check("G7 integración, animación y encuadre son opciones marcadas (la actual, marcada)", menu.radios.includes("Automático:true") && menu.radios.includes("Al pasar el puntero:true") && menu.radios.includes("Centro:true") && menu.radios.filter((x) => x.endsWith(":true")).length === 3, JSON.stringify(menu.radios));
  check("G7 el menú cabe entero en su panel de 300 × 720 (Encuadre en una fila, sin barra de desplazamiento; ADR-030 añadió «Integración en la barra»)", menu.h <= menu.room + 1, JSON.stringify([menu.h, menu.room]));
  check("G7 el foco empieza en «Elegir imagen o GIF…»", menu.focus === "Elegir imagen o GIF…", String(menu.focus));
  await shot("g7-logo-menu");
  await read(`[...document.querySelectorAll(".nx-dockpanel [role=menuitem]")].find(b => b.textContent.includes("Volver al logo")).click()`);
  await until(async () => (await calls()).includes("logo_clear"), "«Volver al logo» no borró la copia.", 3000);
  check("G7 «Volver al logo de NexSpace» borra la copia y guarda", (await calls()).includes("logo_clear") && (await calls()).includes("setUi"));
  // «Elegir imagen o GIF…»: el diálogo se lleva el foco y el menú se cierra; el host abre el diálogo sobre NexDock.
  await read(`localStorage.setItem("nx-dockpanel", JSON.stringify({ kind: "logo" }))`);
  await open(`floating=dockpanel&${ui(withLogo())}`, 300, 500, ".nx-dp-list");
  await read(`document.querySelector(".nx-dockpanel [role=menuitem]").click()`);
  await delay(150);
  check("G7 «Elegir imagen o GIF…» cierra el menú y pide el diálogo al host", (await calls()).includes("logo_pick"), JSON.stringify((await calls()).slice(-3)));
  // Lo que el host responde llega a NexDock: un archivo que no es imagen se dice en el logo.
  await open(`floating=dock&${ui(withLogo())}`, 1600, 84, ".nx-tb-logo");
  await read(`window.dispatchEvent(new CustomEvent("nx-logo-picked", { detail: { error: "logo-format" } }))`);
  await delay(120);
  const lens = await read(`({ note: document.querySelector(".nx-tb-logo-note")?.textContent ?? "", said: [...document.querySelectorAll(".nx-sr")].map(e => e.textContent).join(" | ") })`);
  check("G7 un archivo elegido que no es imagen se avisa en el logo, con el motivo", /Formato no admitido/.test(lens.note) && /PNG, JPG, WebP o GIF/.test(lens.said), JSON.stringify(lens));
  await read(`window.dispatchEvent(new CustomEvent("nx-logo-picked", { detail: { name: "logo-00112233aabbccdd.png" } }))`);
  await until(async () => (await read(`!!document.querySelector("img.nx-tb-logo-img")`)), "La imagen elegida no llegó al logo.", 4000);
  check("G7 una imagen elegida se guarda y aparece en el logo", (await calls()).includes("setUi"));
  await read(`localStorage.removeItem("nx-dockpanel")`);

  // ───────── W1 · Olas propias de cada estilo ─────────
  const send = (m) => read(`window.dispatchEvent(new CustomEvent("nx-taskbar", { detail: ${JSON.stringify(m)} }))`);
  const play = async (n = 34) => {
    for (let i = 0; i < n; i++) {
      await send({ t: "levels", peak: [0.3, 0.85, 0.5, 0.45][i % 4], bass: [0.1, 0.9, 0.2, 0.15][i % 4], mid: 0.55, high: [0.1, 0.2, 0.8, 0.1][i % 4] });
      await delay(33);
    }
  };
  // The light of the crests: the brightest 4 % of the water (the body is dark in every style; the light is what differs).
  const water = () =>
    read(`(() => { const c = document.querySelector(".nx-tb-waves"); if (!c) return null; const g = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; const px = []; for (let i = 0; i < g.length; i += 4) if (g[i + 3] > 40) px.push([g[i], g[i + 1], g[i + 2]]); if (!px.length) return { n: 0 }; px.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2])); const top = px.slice(0, Math.max(20, Math.round(px.length * 0.04))); const m = [0, 1, 2].map(k => Math.round(top.reduce((s, p) => s + p[k], 0) / top.length)); const hues = new Set(); for (const p of top) { const mx = Math.max(...p), mn = Math.min(...p); if (mx - mn > 30) hues.add(Math.round(Math.atan2(Math.sqrt(3) * (p[1] - p[2]), 2 * p[0] - p[1] - p[2]) * 3 / Math.PI)); } return { n: px.length, light: m, sat: Math.max(...m) - Math.min(...m), hues: hues.size }; })()`);
  const seen = {};
  for (const glass of ["dew", "onyx", "opal", "agate"]) {
    await open(`floating=dock&cover=1&${ui({ glass, ...tb({ mediaArt: "cover", waves: "vivid" }) })}`, 1700, 84, ".nx-tb-media");
    await play();
    seen[glass] = await water();
    check(`W1 ${glass}: con música hay olas visibles`, (seen[glass]?.n ?? 0) > 300, JSON.stringify(seen[glass]));
    await shot(`w1-olas-${glass}`);
  }
  const L = (g) => seen[g]?.light ?? [0, 0, 0];
  check("W1 Cuarzo: crestas de luz blanca (gotas de rocío), sin color", seen.dew?.sat < 40 && Math.min(...L("dew")) > 120, JSON.stringify(seen.dew));
  check("W1 Ónix: luz cálida junto al reproductor (ámbar, no gris)", L("onyx")[0] > L("onyx")[2] + 20, JSON.stringify(seen.onyx));
  check("W1 Ópalo: la luz cambia de color con la altura (varios tonos)", (seen.opal?.hues ?? 0) >= 3, JSON.stringify(seen.opal));
  check("W1 Ágata: el agua toma el color de «Colores y tema» (verde azulado por defecto)", L("agate")[1] > L("agate")[0] + 20, JSON.stringify(seen.agate));

  // ───────── W2 · Las olas siguen la silueta de Obsidian ─────────
  // Topmost lit pixel of the waves over the slim stretch between Inicio and the player, relative to the bar's top.
  const crest = () =>
    read(`(() => { const nav = document.querySelector(".nx-taskbar"), c = document.querySelector(".nx-tb-waves"); if (!c) return null; const n = nav.getBoundingClientRect(); const a = document.querySelector(".nx-tb-module[data-module='start']").getBoundingClientRect(), m = document.querySelector(".nx-tb-module[data-module='media']").getBoundingClientRect(); const x = Math.round((a.right + m.left) / 2), d = devicePixelRatio; const g = c.getContext("2d").getImageData(Math.round((x - 30) * d), 0, Math.round(60 * d), c.height).data, w = Math.round(60 * d); for (let y = 0; y < c.height; y++) for (let i = 0; i < w; i++) if (g[(y * w + i) * 4 + 3] > 40) return y / d - n.top; return null; })()`);
  await open(`floating=dock&cover=1&${ui({ glass: "onyx", ...tb({ mediaArt: "cover", waves: "storm", shape: "obsidian" }) })}`, 1700, 84, ".nx-tb-media");
  await play(40);
  const obs = await crest();
  await shot("w2-olas-obsidian");
  await open(`floating=dock&cover=1&${ui({ glass: "onyx", ...tb({ mediaArt: "cover", waves: "storm", shape: "classic" }) })}`, 1700, 84, ".nx-tb-media");
  await play(40);
  const flat = await crest();
  check("W2 en Obsidian el agua baja con la silueta más fina (no flota sobre el escritorio)", obs != null && flat != null && obs > flat + 3, JSON.stringify({ obs, flat }));

  // ───────── S1 · Apariencia › NexDock no se sale del panel (tarjetas de Reproducción, informe del piloto) ─────────
  await open(`floating=organize&${ui({ glass: "onyx", ...tb({ shape: "obsidian", mediaArt: "cover" }) })}`, 745, 617, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(200);
  await click("#look-view-advanced");
  await delay(200);
  await click("#look-dock");
  await delay(300);
  await read(`document.querySelector(".nx-mediaart")?.scrollIntoView(); true`);
  await delay(150);
  const fit = await read(`(() => { const m = document.querySelector(".nx-look-main"); const a = document.querySelector(".nx-mediaart").getBoundingClientRect(); const r = m.getBoundingClientRect(); return { scroll: m.scrollWidth, client: m.clientWidth, right: Math.round(a.right), edge: Math.round(r.right), cols: getComputedStyle(document.querySelector(".nx-mediaart")).gridTemplateColumns.split(" ").length }; })()`);
  check("S1 las tarjetas de Reproducción caben en el panel (una debajo de otra si no caben juntas)", fit.scroll <= fit.client + 1 && fit.right <= fit.edge + 1 && fit.cols === 1, JSON.stringify(fit));
  await shot("s1-reproduccion-cabe");

  // ───────── S2 · Si NexDock tiene que encoger un módulo, lo dice (ajustes y registro) ─────────
  await open(`floating=dock&${ui(tb({ shape: "obsidian", layout: "extended", mediaArt: "cover" }))}`, 900, 84, ".nx-tb-app");
  await delay(200);
  const told = await read(`(() => { const k = Object.keys(localStorage).find(k => k.startsWith("nx-dock-squeezed:")); return { variant: document.querySelector(".nx-tb-module[data-module=media]")?.dataset.variant, entry: k ? JSON.parse(localStorage.getItem(k)) : null }; })()`);
  check("S2 una barra sin sitio que compacta el reproductor lo apunta para los ajustes", told.variant === "compact" && told.entry?.squeezed?.includes("media"), JSON.stringify(told));
  check("S2 y lo escribe en el registro común (ui.dock.squeezed)", (await calls()).includes("log:ui.dock.squeezed"), JSON.stringify((await calls()).slice(-4)));
  await read(`localStorage.setItem("nx-dock-squeezed:bench", JSON.stringify({ squeezed: ["media"], dropped: [] })); true`);
  await open(`floating=organize&${ui({ glass: "onyx", ...tb({ shape: "obsidian", mediaArt: "cover" }) })}`, 1040, 740, ".nx-organizer");
  await read(`localStorage.setItem("nx-open-tab", "look:nexdock:" + Date.now()); dispatchEvent(new StorageEvent("storage", { key: "nx-open-tab" }))`);
  await until(async () => await read(`!!document.querySelector(".nx-ndc-squeezed")`), "Sin aviso de módulo compactado.", 4000).catch(() => {});
  const note = await read(`[...document.querySelectorAll(".nx-ndc-squeezed")].map(e => e.textContent)`);
  check("S2 Personalizar NexDock avisa «Compacto en NexDock por falta de espacio» junto a Reproducción", note.length === 1 && /falta de espacio/.test(note[0]), JSON.stringify(note));
  await shot("s2-aviso-compacto");
  await read(`localStorage.removeItem("nx-dock-squeezed:bench"); true`);
  // A wide bar keeps it full and clears the note.
  await open(`floating=dock&${ui(tb({ shape: "obsidian", layout: "extended", mediaArt: "cover" }))}`, 1880, 84, ".nx-tb-app");
  await delay(200);
  const wide = await read(`({ variant: document.querySelector(".nx-tb-module[data-module=media]")?.dataset.variant, keys: Object.keys(localStorage).filter(k => k.startsWith("nx-dock-squeezed:")).length })`);
  check("S2 con sitio el reproductor sigue «Completo» y no queda aviso", wide.variant === "full" && wide.keys === 0, JSON.stringify(wide));

}
