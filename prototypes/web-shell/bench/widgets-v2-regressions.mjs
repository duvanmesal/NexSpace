// widgets-v2 (aprobado 2026-12-17): el reproductor sereno, los cinco widgets del escritorio y el Espacio de trabajo
// en tres secciones con la búsqueda arriba. Edge sin interfaz + doble de bench/liquid-glass.tsx (datos DEMO): el host
// de widgets es una simulación en memoria; las ventanas reales, su posición y su memoria se validan en el piloto.
export async function widgetsV2(t) {
  const { read, click, open, check, delay, until, calls, key, shot, type } = t;
  const ui = (look = {}) => "ui=" + encodeURIComponent(JSON.stringify({ look: JSON.stringify({ v: 1, preset: "liquid", glass: "neon", ...look }) }));
  const reset = () => read(`window.__lg.calls.length = 0`);

  // ───────── W1 · Tres secciones, búsqueda arriba y sin pie ─────────
  await open(`floating=organize&${ui()}`, 760, 600, ".nx-organizer");
  const w1 = await read(`(() => ({
    tabs: [...document.querySelectorAll('.nx-tabs > [role="tab"]')].map((b) => b.id),
    foot: document.querySelectorAll(".nx-foot, footer").length,
    find: !!document.querySelector("#tab-search"),
    views: [...document.querySelectorAll('.nx-ws-views [role="tab"]')].map((b) => b.textContent.trim()),
    nav: getComputedStyle(document.querySelector(".nx-tabs")).flexDirection,
  }))()`);
  check("W1 el Espacio de trabajo tiene tres secciones: Mi espacio, Apariencia y Ajustes", JSON.stringify(w1.tabs) === JSON.stringify(["tab-space", "tab-look", "tab-settings"]), JSON.stringify(w1));
  check("W1 sin pie: «Recuperar ventanas» y «Cerrar NexSpace» ya no están fijos abajo", w1.foot === 0, JSON.stringify(w1));
  check("W1 la búsqueda está arriba y las secciones en columna", w1.find && w1.nav === "column", JSON.stringify(w1));
  check("W1 Mi espacio reúne Contenedores, Categorías y Widgets", JSON.stringify(w1.views) === JSON.stringify(["Contenedores", "Categorías", "Widgets"]), JSON.stringify(w1));
  await shot("w1-espacio-mi-espacio");

  // ───────── W2 · Ctrl+K busca elementos, contenedores y ajustes ─────────
  await key("k", "KeyK", 75, 2);
  await until(() => read(`document.activeElement?.closest?.(".nx-search") != null`), "Ctrl+K no llevó a la búsqueda.", 3000);
  await type("cerrar");
  await until(() => read(`!!document.querySelector(".nx-ws-setting-hits")`), "La búsqueda no encontró ajustes.", 3000);
  const w2 = await read(`[...document.querySelectorAll(".nx-ws-setting-hits .nx-open")].map((b) => b.textContent.trim())`);
  check("W2 Ctrl+K abre la búsqueda, que también encuentra ajustes («cerrar» → Cerrar NexSpace)", w2.some((s) => s.startsWith("Cerrar NexSpace")), JSON.stringify(w2));
  await shot("w2-busqueda-ajustes");
  await click(".nx-ws-setting-hits .nx-open");
  check("W2 elegir un ajuste encontrado lleva a su sección", await read(`document.querySelector("#tab-settings")?.getAttribute("aria-selected") === "true" && !!document.querySelector("#nx-quit")`));
  await key("Escape", "Escape", 27);

  // ───────── W3 · Ajustes: cuatro apartados y «Cerrar NexSpace» con su explicación ─────────
  await click("#tab-settings");
  const w3 = await read(`(() => ({ rows: [...document.querySelectorAll(".nx-ws-rows button.nx-ws-row b")].map((b) => b.textContent), quit: document.querySelector("#nx-quit")?.closest(".nx-ws-row")?.textContent ?? "" }))()`);
  check("W3 Ajustes: Perfiles, Bienvenida, Actualizaciones y Ayuda y diagnóstico", JSON.stringify(w3.rows) === JSON.stringify(["Perfiles", "Bienvenida y recorrido", "Actualizaciones", "Ayuda y diagnóstico"]), JSON.stringify(w3));
  check("W3 «Cerrar NexSpace» explica que no se borra nada", /No se borra nada/.test(w3.quit), w3.quit);
  await shot("w3-ajustes");
  await click("#tab-logs");
  await until(() => read(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Recuperar ventanas")`), "Ayuda y diagnóstico no muestra «Recuperar ventanas».", 3000);
  await reset();
  await read(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Recuperar ventanas").click()`);
  await delay(200);
  check("W3 «Recuperar ventanas» vive en Ayuda y diagnóstico y sigue funcionando", (await calls()).some((c) => /recover/.test(c)), JSON.stringify(await calls()));
  await shot("w3-ayuda");

  // ───────── W4 · Mi espacio › Widgets: poner y quitar del escritorio ─────────
  await open(`floating=organize&desk=clock&${ui()}`, 760, 600, ".nx-organizer");
  await click("#tab-widgets");
  await until(() => read(`document.querySelectorAll('.nx-ws-row [role="switch"]:not(:disabled)').length === 5`), "No aparecen los cinco widgets.", 3000);
  const w4 = await read(`[...document.querySelectorAll(".nx-ws-row")].map((r) => [r.querySelector("b").textContent, r.querySelector("[role=switch]").getAttribute("aria-checked") === "true"])`);
  check("W4 los cinco widgets, con el Reloj ya puesto", JSON.stringify(w4) === JSON.stringify([["Reloj", true], ["Temporizador de enfoque", false], ["Equipo", false], ["Accesos", false], ["Nota rápida", false]]), JSON.stringify(w4));
  await reset();
  await click("#widget-row-note [role=switch]");
  await delay(200);
  check("W4 activar «Nota rápida» la pone en el escritorio", (await calls()).includes("desk_widget:set:note:true") && (await read(`document.querySelector("#widget-row-note [role=switch]").getAttribute("aria-checked") === "true"`)), JSON.stringify(await calls()));
  await shot("w4-widgets");

  // ───────── W5 · Los cinco widgets ─────────
  for (const [kind, w, h, wait] of [["clock", 292, 142, ".nx-dw-time"], ["timer", 292, 126, ".nx-dw-ring"], ["stats", 292, 170, ".nx-dw-row"], ["links", 344, 196, ".nx-dw-link, .nx-dw-empty"], ["note", 292, 216, ".nx-dw-text"]]) {
    await open(`floating=widget-${kind}&${ui()}`, w, h, wait);
    const box = await read(`(() => { const s = document.querySelector(".nx-dw"); const r = s.getBoundingClientRect(); return { kind: s.dataset.kind, w: Math.round(r.width), h: Math.round(r.height), over: [...s.querySelectorAll("*")].filter((e) => { const q = e.getBoundingClientRect(); return q.width && (q.right > r.right + 1 || q.bottom > r.bottom + 1); }).length }; })()`);
    check(`W5 ${kind}: el widget cabe en su vidrio sin desbordar`, box.kind === kind && box.over === 0, JSON.stringify(box));
    await shot(`w5-widget-${kind}`);
    await shot(`w5-widget-${kind}-claro`, "light");
  }
  await open(`floating=widget-clock&${ui()}`, 292, 142, ".nx-dw-time");
  check("W5 el reloj muestra la hora y la fecha", /^\d{1,2}:\d{2}/.test(await read(`document.querySelector(".nx-dw-time").textContent`)) && /\w+, \d+ de \w+/.test(await read(`document.querySelector(".nx-dw-date").textContent`)));
  await open(`floating=widget-timer&${ui()}`, 292, 126, ".nx-dw-ring");
  await click(".nx-dw-ring");
  check("W5 un clic en el anillo inicia el temporizador", (await read(`document.querySelector(".nx-dw-ring").getAttribute("aria-label")`)) === "Pausar el temporizador");
  await open(`floating=widget-stats&${ui()}`, 292, 170, ".nx-dw-row");
  await delay(400);
  const st = await read(`[...document.querySelectorAll(".nx-dw-row .nx-dw-v")].map((v) => v.textContent)`);
  check("W5 Equipo: procesador, memoria y disco con valores (los lee el host, sin el agente de la barra)", st.length === 3 && /^\d+ %$/.test(st[0]) && / de /.test(st[1]) && /GB libres/.test(st[2]) && (await calls()).includes("desk_widget:load"), JSON.stringify(st));
  await open(`floating=widget-links&${ui()}`, 344, 196, ".nx-dw-link, .nx-dw-empty");
  const links = await read(`document.querySelectorAll(".nx-dw-link").length`);
  check("W5 Accesos muestra hasta ocho referencias del contenedor", links > 0 && links <= 8, String(links));
  await reset();
  await click(".nx-dw-link");
  await delay(200);
  check("W5 un clic en un acceso lo abre (acción explícita, delegada a Windows)", (await calls()).some((c) => c.startsWith("open:")), JSON.stringify(await calls()));
  await open(`floating=widget-note&${ui()}`, 292, 216, ".nx-dw-text");
  await click(".nx-dw-text");
  await reset();
  await type("Comprar café");
  await delay(900);
  check("W5 la nota se guarda sola", (await calls()).includes("desk_widget:save") && (await read(`JSON.stringify(window.__lg.desk.data.note ?? {})`)).includes("Comprar café"), JSON.stringify(await calls()));

  // ───────── W6 · El reproductor sereno ─────────
  const tb = (kind) => ({ taskbar: { mode: "companion", widgetKind: kind, waves: "off" } });
  for (const [kind, w, h] of [["actual", 392, 124], ["pill", 392, 84], ["card", 308, 392], ["lyrics", 420, 220], ["disc", 300, 330], ["column", 260, 420]]) {
    await open(`floating=player&cover=1&at=13.2&paused=1&${ui(tb(kind))}`, w, h, ".nx-pw");
    const p = await read(`(() => { const n = document.querySelector(".nx-pw"), c = document.querySelector(".nx-cw-ctl"); return { kind: n.dataset.kind, dock: !!document.querySelector(".nx-pw-dock"), calm: n.classList.contains("nx-calm"), ctl: c ? getComputedStyle(c).opacity : "none" }; })()`);
    check(`W6 ${kind}: vidrio sereno, sin botón de devolver y con los controles ocultos en reposo`, p.kind === kind && !p.dock && p.calm && (p.ctl === "0" || p.ctl === "none"), JSON.stringify(p));
    await shot(`w6-reproductor-${kind}`);
  }
  // ───────── W7 · Los widgets toman el estilo, como los contenedores (informe 2026-12-17) ─────────
  const skin = (sel) => read(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const c = getComputedStyle(e), b = getComputedStyle(e, "::before"); return { bg: c.backgroundColor, img: c.backgroundImage.slice(0, 120), rim: b.content !== "none" ? b.backgroundImage.slice(0, 120) : "", ink: c.color }; })()`);
  // La opacidad sigue el ajuste global (el contenedor puede tener la suya): se compara el color, no el alfa.
  const rgb = (c) => c.replace(/rgba?\((\d+), (\d+), (\d+).*/, "$1,$2,$3");
  for (const glass of ["onyx", "neon", "dew", "opal", "agate"]) {
    await open(`floating=${t.G(1)}&${ui({ glass })}`, 386, 272);
    const box = await skin(".nx-card.glass");
    await open(`floating=widget-clock&${ui({ glass })}`, 292, 142, ".nx-dw-time");
    const w = await skin(".nx-dw");
    check(`W7 ${glass}: el widget lleva el cuerpo, el filo y la tinta del estilo, como un contenedor`, rgb(w.bg) === rgb(box.bg) && w.img === box.img && w.rim === box.rim && w.ink === box.ink, JSON.stringify({ w, box }));
    await shot(`w7-reloj-${glass}`, "photo");
    await open(`floating=player&cover=1&at=13.2&paused=1&${ui({ glass, taskbar: { mode: "companion", widgetKind: "pill", waves: "off" } })}`, 352, 80, ".nx-pw");
    const pr = await read(`getComputedStyle(document.querySelector(".nx-pw")).borderTopLeftRadius`);
    check(`W7 ${glass}: la píldora del reproductor sigue redonda (30 px) con el estilo`, pr === "30px", pr);
    await shot(`w7-pildora-${glass}`, "photo");
  }
}
