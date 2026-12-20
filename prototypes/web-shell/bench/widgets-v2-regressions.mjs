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
  // ADR-032 · Contenedores y Widgets pasan a ser «Piezas»; «Escritorio» es la cuadrícula vista desde arriba.
  check("W1 Mi espacio reúne Escritorio, Piezas y Categorías", JSON.stringify(w1.views) === JSON.stringify(["Escritorio", "Piezas", "Categorías"]), JSON.stringify(w1));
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
  check("W3 Ajustes: Perfiles, Bienvenida, Inicio con Windows, Actualizaciones y Ayuda y diagnóstico", JSON.stringify(w3.rows) === JSON.stringify(["Perfiles", "Bienvenida y recorrido", "Inicio con Windows", "Actualizaciones", "Ayuda y diagnóstico"]), JSON.stringify(w3));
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
  await click("#tab-containers");
  await until(() => read(`document.querySelectorAll('[id^="widget-row-"] [role="switch"]:not(:disabled)').length === 5`), "No aparecen los cinco widgets.", 3000);
  const w4 = await read(`[...document.querySelectorAll('[id^="widget-row-"]')].map((r) => [r.querySelector("b").textContent, r.querySelector("[role=switch]").getAttribute("aria-checked") === "true"])`);
  check("W4 los cinco widgets, con el Reloj ya puesto", JSON.stringify(w4) === JSON.stringify([["Reloj", true], ["Temporizador de enfoque", false], ["Equipo", false], ["Accesos", false], ["Nota rápida", false]]), JSON.stringify(w4));
  await reset();
  await click("#widget-row-note [role=switch]");
  await delay(200);
  check("W4 activar «Nota rápida» la pone en el escritorio", (await calls()).includes("desk_widget:set:note:true") && (await read(`document.querySelector("#widget-row-note [role=switch]").getAttribute("aria-checked") === "true"`)), JSON.stringify(await calls()));
  await shot("w4-widgets");

  // ───────── W5 · Los cinco widgets en todos sus tamaños (ADR-034: «la luz es el dato») ─────────
  const SIZES = { clock: ["4x1", "2x1", "4x2", "2x2", "4x3"], timer: ["4x1", "2x1", "2x2"], stats: ["4x2", "2x2", "4x1"], links: ["4x2", "4x3", "4x1", "1x4"], note: ["4x2", "2x2", "4x3"] };
  const READY = { clock: ".nx-dw-time, .nx-dw-dial", timer: ".nx-dw-go", stats: ".nx-dw dd", links: ".nx-dw-link", note: ".nx-dw-read, .nx-dw-text" };
  const NOTES = { notes: [{ text: "Viaje a Cartagena\n- Reservar el hotel antes del lunes\n- Pedir libre el viernes\n- [x] Comprar los pasajes", at: Date.now() - 120000 }, { text: "Recoger el paquete antes de las 6", at: Date.now() }], page: 0 };
  const own = (v) => "own=" + encodeURIComponent(JSON.stringify(v));
  const widget = (kind, size = SIZES[kind][0], extra = "", cell = 88, look = {}) => {
    const px = (n) => n * cell + (n - 1) * 16 + 20, [w, h] = size.split("x").map(Number);
    return open(`floating=widget-${kind}&size=${size}&${extra}&${ui(look)}`, px(w), px(h), READY[kind]);
  };
  // Nada se sale del vidrio, se corta sin puntos suspensivos ni se monta con otro texto.
  const tidy = () => read(`(() => {
    const s = document.querySelector(".nx-dw"), r = s.getBoundingClientRect(), bad = [];
    const seen = [...s.querySelectorAll("*")].filter((e) => !e.closest("aside, .nx-sr, .nx-dw-tide, .nx-dw-fx, .nx-dw-edit, defs") && e.getBoundingClientRect().width && getComputedStyle(e).opacity !== "0" && getComputedStyle(e.parentElement).opacity !== "0");
    const name = (e) => (e.className?.baseVal ?? e.className ?? "") + " " + (e.value ?? e.textContent).slice(0, 20);
    for (const e of seen.filter((x) => !x.closest(".nx-dw-read > *"))) { const q = e.getBoundingClientRect(); if (q.right > r.right + 1 || q.bottom > r.bottom + 1 || q.left < r.left - 1 || q.top < r.top - 1) bad.push("fuera: " + name(e)); }
    const texts = seen.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !e.matches("textarea, text"));
    for (const e of texts) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline" && !e.matches(".nx-cw-ell, small")) bad.push("cortado: " + name(e));
    const box = (e) => { const g = document.createRange(); g.selectNodeContents(e); const q = g.getBoundingClientRect(), c = e.getBoundingClientRect(); return { left: Math.max(q.left, c.left), right: Math.min(q.right, c.right), top: q.top, bottom: q.bottom }; };
    texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => { if (a.contains(b) || b.contains(a)) return; const x = box(a), y = box(b); if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 4) bad.push("se montan: " + name(a) + " / " + name(b)); }));
    return { kind: s.dataset.kind + " " + s.dataset.size, bad };
  })()`);
  const EXTRA = { clock: "", timer: own({ minutes: 25, task: "Propuesta para Marta" }), stats: "", links: "recent=2,20,0,300", note: own(NOTES) };
  for (const [kind, sizes] of Object.entries(SIZES))
    for (const size of sizes) {
      for (const cell of [72, 104, 88]) {
        await widget(kind, size, EXTRA[kind], cell);
        await delay(120);
        const box = await tidy();
        check(`W5 ${kind} ${size} con celdas de ${cell} px: todo cabe, sin cortes ni textos montados`, box.kind === `${kind} ${size}` && !box.bad.length, JSON.stringify(box));
      }
      await shot(`w5-${kind}-${size}`, "photo");
    }
  // Reloj
  await widget("clock");
  const clk = await read(`(() => ({ time: document.querySelector(".nx-dw-time").textContent, date: document.querySelector(".nx-dw-date").textContent, dot: +document.querySelector(".nx-dw-dot").getAttribute("cx"), now: new Date().getHours() + new Date().getMinutes() / 60, w: document.querySelector(".nx-dw").clientWidth }))()`);
  check("W5 el reloj muestra la hora y la fecha", /^\d{1,2}:\d{2}/.test(clk.time) && /\p{L}+, \d+ de \p{L}+/u.test(clk.date), JSON.stringify(clk));
  check("W5 el punto de la curva está en la hora que es", Math.abs(clk.dot - (200 + (clk.now / 24) * (clk.w - 218))) < 4, JSON.stringify(clk));
  await widget("clock", "4x3");
  check("W5 el mes marca hoy una sola vez", await read(`(() => { const t = [...document.querySelectorAll('.nx-dw-month [aria-current="date"]')]; return t.length === 1 && t[0].textContent === String(new Date().getDate()); })()`));
  // Temporizador
  await widget("timer", "2x2");
  const level = () => read(`+document.querySelector(".nx-dw-tide").dataset.level`);
  check("W5 listo: el depósito está lleno y se elige 15, 25 o 50 ahí mismo", (await level()) === 1 && (await read(`[...document.querySelectorAll(".nx-dw-choose button")].map((b) => b.textContent).join()`)) === "15,25,50");
  await read(`[...document.querySelectorAll(".nx-dw-choose button")][0].click()`);
  await delay(80);
  check("W5 elegir 15 cambia la cuenta y se recuerda", (await read(`document.querySelector(".nx-dw-count").textContent`)) === "15:00" && (await read(`window.__lg.desk.data.timer.minutes`)) === 15);
  await click(".nx-dw-go");
  check("W5 un clic inicia el temporizador y el agua se mueve", (await read(`document.querySelector(".nx-dw-go").getAttribute("aria-label")`)) === "Pausar el temporizador" && (await read(`document.querySelector(".nx-dw-tide").dataset.flowing`)) === "true");
  await read(`document.querySelector('[aria-label="Pasar al descanso"]').click()`);
  await delay(120);
  check("W5 saltar pasa al descanso: el depósito empieza vacío para llenarse y la ronda cuenta como hecha", (await level()) < 0.02 && (await read(`document.querySelector(".nx-dw-task").textContent`)) === "Descanso" && (await read(`document.querySelector(".nx-dw-rounds").getAttribute("aria-label")`)) === "1 de 4 rondas hechas");
  await shot("w5-timer-descanso", "photo");
  await widget("timer", "4x1");
  await click(".nx-dw-task");
  await type("Informe de ventas");
  await key("Enter", "Enter", 13);
  await delay(120);
  check("W5 el nombre de la tarea va en segundo plano (12 px)", (await read(`getComputedStyle(document.querySelector(".nx-dw-task")).fontSize`)) === "12px");
  {
    const wave = `[...document.querySelectorAll(".nx-dw-wave")].map((w) => w.style.transform).join("|")`;
    const a = await read(wave); await delay(700); const b = await read(wave);
    await read(`(document.documentElement.dataset.motion = "reduced", 1)`); await delay(200);
    const c = await read(wave); await delay(700); const d = await read(wave);
    await read(`(document.documentElement.dataset.motion = "system", 1)`);
    check("W5 el agua corre a pasos, sin animación que siga a la pantalla, y con menos movimiento se queda quieta", a !== b && c === d && (await read(`document.getAnimations().length`)) === 0, { a, b, c, d });
  }
  check("W5 Intro en la tarea la guarda y empieza", (await read(`window.__lg.desk.data.timer.task`)) === "Informe de ventas" && (await read(`document.querySelector(".nx-dw-tide").dataset.flowing`)) === "true");
  await shot("w5-timer-en-marcha", "photo");
  // Equipo
  await widget("stats");
  await delay(300);
  const st = await read(`({ head: document.querySelector(".nx-dw-state").textContent, v: [...document.querySelectorAll(".nx-dw-trio dd")].map((v) => v.textContent), pulse: !!document.querySelector(".nx-dw-pulse") })`);
  check("W5 Equipo: la respuesta primero, el programa que más memoria usa y lo libre en GB", st.head === "Todo va bienNavegador DEMO usa 2,1 GB" && /^\d+ %$/.test(st.v[0]) && st.v[1] === "6,1 GB libres" && st.v[2] === "170 GB libres" && st.pulse, JSON.stringify(st));
  for (const [load, text, top] of [["memory", "Queda poca memoria", true], ["disk", "Queda poco espacio en C:", false]]) {
    await widget("stats", "4x2", "load=" + load);
    await delay(300);
    const w = await read(`({ text: document.querySelector(".nx-dw-state b").textContent, warn: document.querySelector(".nx-dw-trio [data-warn] dt")?.textContent, top: !!document.querySelector(".nx-dw-state span") })`);
    check(`W5 Equipo avisa: «${text}»${top ? "" : ", sin culpar a un programa de otra cosa"}`, w.text === text && !!w.warn && w.top === top, JSON.stringify(w));
    await shot("w5-stats-" + load, "photo");
  }
  await widget("stats", "4x1");
  await delay(200);
  check("W5 Equipo 4 × 1: el número y la barra miden lo mismo (lo usado) y no pide el programa", await read(`[...document.querySelectorAll(".nx-dw-trio > div")].every((d) => Math.abs(parseInt(d.querySelector("dd").textContent) - 100 * +d.querySelector("i").style.transform.match(/[\\d.]+/)[0]) < 1)`));
  // Accesos
  await widget("links");
  const plain = await read(`({ n: document.querySelectorAll(".nx-dw-link").length, hero: !!document.querySelector(".nx-dw-hero") })`);
  check("W5 Accesos sin nada abierto todavía: ocho accesos, sin inventar un «último»", plain.n === 8 && !plain.hero, JSON.stringify(plain));
  await widget("links", "4x2", "recent=2,20,0,300");
  const hero = await read(`({ text: document.querySelector(".nx-dw-last span").textContent, n: document.querySelectorAll(".nx-dw-links .nx-dw-link").length, names: new Set([...document.querySelectorAll(".nx-dw-link")].map((b) => b.title)).size, lit: getComputedStyle(document.querySelector(".nx-dw-hero")).backgroundImage })`);
  check("W5 Accesos: lo último abierto, en grande y sin repetirse", hero.text === "Hace 20 min" && hero.n === 6 && hero.names === 7 && hero.lit.includes("gradient"), JSON.stringify(hero));
  await reset();
  await click(".nx-dw-hero");
  await delay(200);
  check("W5 un clic en un acceso lo abre (acción explícita, delegada a Windows)", (await calls()).some((c) => c.startsWith("open:")), JSON.stringify(await calls()));
  await widget("links", "1x4", "recent=7,5");
  check("W5 la columna muestra cinco, y lo último abierto ocupa el último hueco si quedaba fuera", await read(`(() => { const l = [...document.querySelectorAll(".nx-dw-link")]; return l.length === 5 && l[4].dataset.last === "true"; })()`));
  // Nota
  await widget("note");
  await click(".nx-dw-text");
  await reset();
  await type("Comprar café");
  await delay(900);
  check("W5 la nota se guarda sola", (await calls()).includes("desk_widget:save") && (await read(`window.__lg.desk.data.note.notes[0].text`)) === "Comprar café", JSON.stringify(await calls()));
  await widget("note", "4x2", own({ text: "La nota de antes", at: 1 }));
  check("W5 la nota que ya había es la primera", (await read(`document.querySelector(".nx-dw-read p").textContent`)) === "La nota de antes");
  await widget("note", "4x2", own(NOTES) + "&menuhost=1");
  await read(`document.querySelector('.nx-dw-todo button[aria-checked="false"]').click()`);
  await delay(80);
  const done = await read(`({ raw: window.__lg.desk.data.note.notes[0].text, n: document.querySelectorAll(".nx-dw-todo[data-done]").length, edit: !!document.querySelector(".nx-dw-text") })`);
  check("W5 marcar una tarea solo cambia esa línea y no abre el editor", done.n === 2 && !done.edit && done.raw === NOTES.notes[0].text.replace("- Reservar", "- [x] Reservar"), JSON.stringify(done));
  await read(`document.querySelectorAll(".nx-dw-pages button")[1].click()`);
  await delay(80);
  check("W5 los puntos cambian de nota, y la corta se lee en grande", await read(`document.querySelector(".nx-dw-read").dataset.large === "true"`));
  await click(".nx-dw-read");
  check("W5 un clic en la nota la edita con el cursor al final", await read(`document.activeElement?.matches?.(".nx-dw-text") && document.activeElement.selectionStart === document.activeElement.value.length`));
  await type("!");
  await read(`document.querySelector(".nx-dw-add").click()`);
  await delay(120);
  const added = await read(`({ n: document.querySelectorAll(".nx-dw-pages button").length, focus: document.activeElement?.matches?.(".nx-dw-text"), two: window.__lg.desk.data.note.notes[1].text })`);
  check("W5 «Nota nueva» guarda lo escrito y abre una en blanco", added.n === 3 && added.focus && added.two.endsWith("6!"), JSON.stringify(added));
  await read(`document.querySelectorAll(".nx-dw-pages button")[0].click()`);
  await delay(80);
  check("W5 al salir, la nota en blanco no se queda", (await read(`document.querySelectorAll(".nx-dw-pages button").length`)) === 2);
  await read(`document.querySelector(".nx-dw").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 60, clientY: 60 }))`);
  await delay(150);
  await read(`[...document.querySelectorAll("aside button")].find((b) => b.textContent.trim() === "Borrar esta nota").click()`);
  await delay(120);
  const gone = await read(`({ n: window.__lg.desk.data.note.notes.length, undo: document.querySelector(".nx-dw-gone")?.textContent })`);
  await read(`document.querySelector(".nx-dw-gone button").click()`);
  await delay(120);
  check("W5 borrar una nota se puede deshacer y vuelve a su sitio", gone.n === 1 && /Nota borrada/.test(gone.undo) && (await read(`window.__lg.desk.data.note.notes[0].text`)).startsWith("Viaje a Cartagena"), JSON.stringify(gone));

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
    await widget("clock", "4x1", "", 88, { glass });
    const w = await skin(".nx-dw");
    check(`W7 ${glass}: el widget lleva el cuerpo, el filo y la tinta del estilo, como un contenedor`, rgb(w.bg) === rgb(box.bg) && w.img === box.img && w.rim === box.rim && w.ink === box.ink, JSON.stringify({ w, box }));
    await shot(`w7-reloj-${glass}`, "photo");
    await open(`floating=player&cover=1&at=13.2&paused=1&${ui({ glass, taskbar: { mode: "companion", widgetKind: "pill", waves: "off" } })}`, 352, 80, ".nx-pw");
    const pr = await read(`getComputedStyle(document.querySelector(".nx-pw")).borderTopLeftRadius`);
    check(`W7 ${glass}: la píldora del reproductor sigue redonda (30 px) con el estilo`, pr === "30px", pr);
    await shot(`w7-pildora-${glass}`, "photo");
  }
}
