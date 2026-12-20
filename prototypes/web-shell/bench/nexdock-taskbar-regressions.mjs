// Regresiones de NexDock Taskbar 1.0: módulos, plan de espacio, estados de aplicaciones (sin depender del color),
// clic activo → minimizar, desbordamiento, reproducción sin datos, sistema real/sin batería, reloj, orientación
// vertical, modo clásico intacto y ajustes (borrador, aplicar, cancelar, restablecer, reemplazo desactivado).
// Edge sin interfaz + agente simulado (bench/liquid-glass.tsx, datos marcados DEMO). Ventanas, GSMTC, iconos reales
// y sistema reales se validan en el piloto aislado con NEXSPACE_TASKBAR_DEMO=1.
export async function taskbar(t) {
  const { read, click, count, open, check, delay, until, calls, key, shot, page } = t;
  const ui = (o, l) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, ...(l ? { look: JSON.stringify({ v: 1, ...l }) } : {}) }));
  const tb = (extra = {}) => ({ taskbar: { mode: "companion", ...extra } });
  const modules = () => read(`[...document.querySelectorAll(".nx-tb-module")].map(m => m.dataset.module + ":" + m.dataset.variant)`);

  // ───────── T1 · Clásico sin cambios ─────────
  await open(`floating=dock`, 420, 70, ".nx-dock");
  check("T1 en modo clásico NexDock no cambia (sin barra de módulos, con botones de categoría)", (await count(".nx-taskbar")) === 0 && (await count(".nx-dock-btn")) > 0);
  check("T1 en modo clásico no se consulta al agente de ventanas", !(await calls()).some((c) => c.startsWith("taskbar:")));

  // ───────── T2 · Cinco módulos y estados ─────────
  await open(`floating=dock&${ui({}, { preset: "liquid", ...tb() })}`, 1600, 84, ".nx-tb-app");
  const mods = await modules();
  check("T2 la barra muestra inicio, categorías, aplicaciones, reproducción, sistema y fecha/hora", ["start", "categories", "apps", "media", "system", "clock"].every((m) => mods.some((x) => x.startsWith(m + ":"))), JSON.stringify(mods));
  check("T2 separadores integrados entre módulos", (await count(".nx-taskbar > .nx-tb-sep")) === mods.length - 1);
  const states = await read(`[...document.querySelectorAll(".nx-tb-app")].map(a => a.dataset.state + "/" + a.dataset.count)`);
  check("T2 estados: activa con 2 ventanas agrupadas, minimizada y abierta", states.includes("active/2") && states.includes("minimized/1") && states.includes("open/1"), JSON.stringify(states));
  const ind = await read(`Object.fromEntries([...document.querySelectorAll(".nx-tb-app")].map(a => { const r = a.querySelector(".nx-tb-ind").getBoundingClientRect(); const cs = getComputedStyle(a.querySelector(".nx-tb-ind")); return [a.dataset.state, { w: Math.round(r.width), h: Math.round(r.height), fill: cs.backgroundColor }]; }))`);
  check("T2 los estados se distinguen por forma, no solo por color (activa más larga, minimizada hueca)", ind.active.w > ind.open.w && ind.minimized.fill === "rgba(0, 0, 0, 0)", JSON.stringify(ind));
  const labels = await read(`[...document.querySelectorAll(".nx-tb-app")].map(a => a.getAttribute("aria-label"))`);
  check("T2 cada aplicación tiene nombre accesible con su estado", labels.every((l) => l && l.includes(",")), JSON.stringify(labels));
  check("T2 la reproducción muestra solo los datos de la sesión (DEMO) y desactiva lo no admitido", /DEMO/.test(await read(`document.querySelector(".nx-tb-meta")?.textContent ?? ""`)) && (await read(`[...document.querySelectorAll(".nx-tb-media button")].some(b => b.disabled)`)));
  const sys = await read(`document.querySelector(".nx-tb-system")?.textContent ?? ""`);
  check("T2 sin batería no se muestra porcentaje; red local no se anuncia como Internet", !/%.*bater/i.test(sys) && !(await read(`[...document.querySelectorAll(".nx-tb-stat")].some(b => /Internet/.test(b.getAttribute("aria-label") || "") && !/sin/i.test(b.getAttribute("aria-label")))`)), sys);
  check("T2 la hora es la del sistema", /\d{1,2}:\d{2}/.test(await read(`document.querySelector(".nx-tb-time")?.textContent ?? ""`)));
  const pill = await read(`(() => { const n = document.querySelector(".nx-taskbar"); const r = n.getBoundingClientRect(); return { r: parseFloat(getComputedStyle(n).borderTopLeftRadius), h: r.height, over: n.scrollWidth - n.clientWidth }; })()`);
  check("T2 forma de píldora sin desbordar", pill.r >= pill.h / 2 - 1 && pill.over <= 1, JSON.stringify(pill));
  await shot("tb-barra-completa", "photo");

  // ───────── T3 · Clic: activar / minimizar / lista ─────────
  await read(`window.__lg.calls.length = 0`);
  await click('.nx-tb-app[data-state="open"]');
  await until(async () => (await calls()).some((c) => c.startsWith("taskbar:activate:")), "No se activó la ventana.");
  check("T3 pulsar una aplicación abierta la activa", true);
  await until(async () => (await read(`document.querySelector('.nx-tb-app[data-state="active"][data-count="1"]') !== null`)), "La activa no cambió.");
  await read(`window.__lg.calls.length = 0`);
  await click('.nx-tb-app[data-state="active"]');
  await delay(200);
  check("T3 pulsar la aplicación activa la minimiza", (await calls()).some((c) => c.startsWith("taskbar:minimize:")), JSON.stringify(await calls()));
  await read(`window.__lg.calls.length = 0`);
  await click('.nx-tb-app[data-count="2"]');
  await delay(200);
  check("T3 una aplicación con varias ventanas abre su lista", (await calls()).includes("surface:dockpanel"), JSON.stringify(await calls()));
  await read(`document.querySelector(".nx-tb-app").focus()`);
  await key("ArrowRight", "ArrowRight", 39);
  check("T3 flechas recorren las aplicaciones", (await read(`document.activeElement === document.querySelectorAll(".nx-tb-app")[1]`)));

  // ───────── T3b · Búsqueda del panel (0.3.0-beta.2) ─────────
  // En la app real todas las búsquedas del panel fallaban con stale-profile; el doble ahora exige el perfil activo.
  await read(`localStorage.setItem("nx-dockpanel", JSON.stringify({ kind: "search" }))`);
  await open(`floating=dockpanel&${ui({}, { preset: "liquid", ...tb() })}`, 420, 560, ".nx-dp-search input");
  await read(`window.__lg.calls.length = 0`);
  await read(`(() => { const i = document.querySelector(".nx-dp-search input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "inform"); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await until(async () => /Informe anual DEMO/.test(await read(`document.querySelector(".nx-dp-search").innerText`)), "La búsqueda del panel no mostró resultados de Windows.", 4000).catch(() => {});
  const found = await read(`[...document.querySelectorAll(".nx-dp-search .nx-dp-item")].map(b => b.innerText.replace(/\\s+/g, " ").trim())`);
  const sc = await calls();
  check("T3b la búsqueda del panel no envía peticiones sin perfil (stale-profile)", !sc.some((c) => c.startsWith("stale-profile:")), JSON.stringify(sc));
  check("T3b encuentra elementos de NexSpace, aplicaciones y archivos de Windows", found.some((f) => /Informe/.test(f) && !/DEMO/.test(f)) && found.some((f) => /Informes DEMO/.test(f)) && found.some((f) => /Informe anual DEMO/.test(f)) && !found.some((f) => /undefined/.test(f)), JSON.stringify(found));
  // 0.3.0-beta.2 · iconos reales: llegan después, cada uno a su resultado; sin icono queda el símbolo de reserva.
  await until(async () => (await read(`[...document.querySelectorAll(".nx-dp-search .nx-dp-item img")].length`)) > 0, "sin iconos", 3000).catch(() => {});
  const pics = await read(`[...document.querySelectorAll(".nx-dp-search .nx-dp-item")].map(b => [b.querySelector(".nx-dp-text").textContent, b.querySelector("img")?.src.slice(0, 22) ?? (b.querySelector("svg") ? "svg" : "nada")])`);
  check("T3c icono real en la aplicación que lo tiene y símbolo de reserva en el resto", pics.some(([n, i]) => n === "Informes DEMO" && i === "data:image/png;base64,") && pics.some(([n, i]) => /anual DEMO/.test(n) && i === "svg") && pics.every(([, i]) => i !== "nada"), JSON.stringify(pics));
  await read(`localStorage.removeItem("nx-dockpanel")`);

  // ───────── T4 · Desbordamiento y plan de espacio ─────────
  await open(`floating=dock&extra=24&${ui({}, tb({ layout: "extended" }))}`, 900, 84, ".nx-tb-app");
  const over = await read(`(() => { const s = document.querySelector(".nx-tb-strip"); return { scroll: s.scrollWidth > s.clientWidth, bar: document.querySelector(".nx-taskbar").scrollWidth - document.querySelector(".nx-taskbar").clientWidth, arrows: document.querySelectorAll(".nx-tb-scroll").length }; })()`);
  check("T4 con muchas aplicaciones la lista se desplaza (con flecha) y la barra no desborda", over.scroll && over.bar <= 1 && over.arrows >= 1, JSON.stringify(over));
  const narrow = await modules();
  check("T4 en poco espacio se compactan u ocultan primero los módulos de baja prioridad", narrow.some((m) => m.startsWith("start:")) && narrow.some((m) => m.startsWith("clock:")) && (!narrow.some((m) => m.startsWith("categories:")) || narrow.some((m) => m.endsWith(":compact"))), JSON.stringify(narrow));
  await shot("tb-barra-compacta", "photo");

  // ───────── T5 · Módulos sin datos / agente detenido ─────────
  await open(`floating=dock&media=0&windows=0&${ui({}, tb())}`, 1400, 84, ".nx-tb-media");
  check("T5 sin reproducción: estado vacío sin metadatos inventados", /Sin reproducción/.test(await read(`document.querySelector(".nx-tb-media").textContent`)));
  check("T5 sin ventanas: mensaje de estado", /Sin aplicaciones abiertas/.test(await read(`document.querySelector(".nx-tb-apps").textContent`)));
  await shot("tb-modulo-sin-datos", "photo");
  await open(`floating=dock&agent=off&${ui({}, tb())}`, 1400, 84, ".nx-tb-empty");
  check("T5 si el agente no está disponible se indica, sin tumbar la barra", /no disponible/i.test(await read(`document.querySelector(".nx-taskbar").textContent`)));

  // ───────── T6 · Configuración: módulos, variantes, vertical, estilos ─────────
  await open(`floating=dock&${ui({}, tb({ modules: [{ id: "clock", enabled: true, variant: "compact" }, { id: "start", enabled: true, variant: "full" }, { id: "apps", enabled: true, variant: "full" }, { id: "media", enabled: false, variant: "full" }, { id: "system", enabled: true, variant: "full" }, { id: "categories", enabled: false, variant: "full" }] }))}`, 1400, 84, ".nx-tb-app");
  const custom = await modules();
  check("T6 orden y activación de módulos respetados (reloj primero, sin reproducción ni categorías)", custom[0] === "clock:compact" && !custom.some((m) => /^(media|categories):/.test(m)), JSON.stringify(custom));
  await open(`floating=dock&vertical=1&${ui({}, tb())}`, 92, 900, ".nx-tb-app");
  const vert = await read(`(() => { const n = document.querySelector(".nx-taskbar"); const r = n.getBoundingClientRect(); return { o: n.dataset.orientation, tall: r.height > r.width, over: n.scrollHeight - n.clientHeight }; })()`);
  check("T6 orientación vertical: columna sin desbordar", vert.o === "vertical" && vert.tall && vert.over <= 1, JSON.stringify(vert));
  await shot("tb-barra-vertical", "photo");
  for (const preset of ["liquid", "frosted", "fluent", "minimal", "solid"]) {
    await open(`floating=dock&${ui({}, { preset, ...tb() })}`, 1600, 84, ".nx-tb-app");
    const p = await read(`document.documentElement.dataset.preset || document.querySelector("[data-preset]")?.dataset.preset`);
    check(`T6 estilo ${preset} aplicado a la barra`, p === preset, String(p));
  }
  await open(`floating=dock&${ui({}, { preset: "liquid", theme: "light", ...tb() })}`, 1600, 84, ".nx-tb-app");
  await shot("tb-liquid-claro", "light");

  // ───────── T8 · Ancho ajustado al contenido (centrada) ─────────
  // El doble no mueve ventanas: se emula al host poniendo el ancho de la ventana en la longitud informada (+20 de margen).
  const fit = async () => { const f = (await calls()).filter((c) => c.startsWith("taskbar:fit:")).map((c) => Number(c.split(":")[2])); return f[f.length - 1]; };
  const hugAt = async (query) => {
    await open(`floating=dock&${query}&${ui({}, tb())}`, 1600, 84, ".nx-tb-module");
    await until(async () => (await fit()) > 0, "la barra no informó su longitud", 4000);
    const natural = await fit();
    await t.viewport(natural + 20, 84); await delay(300);
    const after = await fit();
    const layout = await read(`(() => { const n = document.querySelector(".nx-taskbar"); const s = document.querySelector(".nx-tb-strip"); return { over: n.scrollWidth - n.clientWidth, clipped: s ? s.scrollWidth - s.clientWidth : 0, arrows: document.querySelectorAll(".nx-tb-scroll").length, w: n.getBoundingClientRect().width, mods: [...n.children].map(m => (m.dataset.module ?? "|") + Math.round(m.getBoundingClientRect().width)).join(" ") }; })()`);
    return { natural, after, ...layout };
  };
  const few = await hugAt("media=0&windows=0");
  const some = await hugAt("media=0");
  const full = await hugAt("x=1");
  const more = await hugAt("extra=6");
  check("T8 la barra mide su contenido y deja ver el escritorio a ambos lados (≤ 75 % de 1920 px)", few.natural < 1440 && full.natural < 1440 && few.over <= 1, JSON.stringify(few));
  check("T8 con más aplicaciones abiertas o reproducción la barra crece; con menos se acorta", full.natural > some.natural && more.natural > full.natural && few.natural < more.natural, `${few.natural} · ${some.natural} · ${full.natural} · ${more.natural}`);
  check("T8 a su longitud natural no desborda ni recorta aplicaciones (sin flechas)", [full, more].every((r) => r.over <= 1 && r.clipped <= 1 && r.arrows === 0), JSON.stringify([full, more]));
  check("T8 la longitud informada es estable tras ajustar la ventana (sin bucle de redimensionado)", Math.abs(full.after - full.natural) < 2, `${full.natural} / ${full.after}`);
  await shot("tb-ajustada-contenido", "photo");
  // Más aplicaciones de las que caben en el ancho máximo: la ventana se queda en el máximo y la lista se desplaza.
  await open(`floating=dock&extra=40&${ui({}, tb())}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await fit()) > 0, "sin longitud", 4000);
  const wanted = await fit();
  await t.viewport(1536, 84); await delay(400);
  const capped = await read(`(() => { const n = document.querySelector(".nx-taskbar"); const s = document.querySelector(".nx-tb-strip"); return { over: n.scrollWidth - n.clientWidth, scroll: s.scrollWidth > s.clientWidth, arrows: document.querySelectorAll(".nx-tb-scroll").length, clock: !!document.querySelector(".nx-tb-time") }; })()`);
  check("T8 en el ancho máximo las aplicaciones se desplazan con anterior/siguiente sin estirar la barra", wanted > 1536 && capped.over <= 1 && capped.scroll && capped.arrows >= 1 && capped.clock, JSON.stringify({ wanted, ...capped }));
  await shot("tb-ajustada-maximo", "photo");

  // ───────── T7 · Ajustes: borrador, aplicar, cancelar, restablecer ─────────
  await open(`floating=organize&${ui({ material: "glass" })}`, 760, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(300);
  await read(`document.getElementById("look-dock").click()`); await delay(200);
  const replacement = await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-mode"] [role=radio]')].map(b => ({ t: b.textContent, d: b.disabled }))`);
  check("T7 el modo Reemplazo aparece desactivado como «Todavía no disponible»", replacement.some((r) => /Reemplazo/.test(r.t) && /no disponible/i.test(r.t) && r.d), JSON.stringify(replacement));
  check("T7 en modo clásico se ven los ajustes del NexDock clásico, no los de la barra (un solo apartado)", await read(`document.getElementById("nx-h-tb-modules") === null && document.getElementById("nx-h-dock") !== null`));
  const setUiBefore = (await calls()).filter((c) => c === "setUi").length;
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-mode"] [role=radio]')].find(b => b.textContent.includes("complementaria")).click()`); await delay(150);
  await read(`document.querySelector('[aria-label="Bajar Inicio y búsqueda"]').click()`); await delay(120);
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-layout"] [role=radio]')].find(b => b.textContent === "Extendida").click()`); await delay(120);
  check("T7 los cambios quedan en borrador hasta Aplicar", (await calls()).filter((c) => c === "setUi").length === setUiBefore && /sin aplicar/.test(await read(`document.querySelector(".nx-look-bar [role=status]").textContent`)));
  await shot("tb-personalizacion-modulos", "photo");
  await read(`[...document.querySelectorAll(".nx-look-bar .nx-btn")].find(b => b.textContent.trim() === "Cancelar").click()`); await delay(150);
  check("T7 Cancelar descarta el borrador (vuelve a clásico)", await read(`document.getElementById("nx-h-tb-modules") === null && document.getElementById("nx-h-dock") !== null`));
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-mode"] [role=radio]')].find(b => b.textContent.includes("complementaria")).click()`); await delay(150);
  await read(`document.querySelector('[aria-label="Bajar Inicio y búsqueda"]').click()`); await delay(120);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await until(async () => (await calls()).filter((c) => c === "setUi").length === setUiBefore + 1, "Aplicar no guardó.");
  const saved = JSON.parse(await read(`window.__lg.ui().look`)).taskbar;
  check("T7 Aplicar guarda modo y orden en el documento de apariencia", saved.mode === "companion" && saved.modules[0].id === "logo" && saved.modules[1].id === "start" /* ADR-029: Logo (apagado) va justo después de Inicio */, JSON.stringify(saved).slice(0, 200));
  await read(`[...document.querySelectorAll(".nx-look-section .nx-btn")].find(b => b.textContent.includes("Restablecer NexDock Taskbar")).click()`); await delay(150);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await until(async () => (await calls()).filter((c) => c === "setUi").length === setUiBefore + 2, "Restablecer no se aplicó.");
  const reset = JSON.parse(await read(`window.__lg.ui().look`)).taskbar;
  check("T7 Restablecer NexDock Taskbar recupera el orden y conserva el modo", reset.mode === "companion" && reset.modules[0].id === "start", JSON.stringify(reset.modules?.map((m) => m.id)));
  const unnamed = await read(`[...document.querySelectorAll(".nx-look-section button, .nx-look-section input")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)).length`);
  check("T7 todos los controles de la sección tienen nombre accesible", unnamed === 0, String(unnamed));

  // ───────── T8 · Opciones consecutivas sin reiniciar (A→B→A) y confirmación de «Aplicar» ─────────
  const status = () => read(`document.querySelector(".nx-look-bar [role=status]").textContent`);
  const radio = (group, text) => read(`[...document.querySelectorAll('[aria-labelledby="${group}"] [role=radio]')].find(b => b.textContent.startsWith(${JSON.stringify(text)})).click()`);
  const apply = async () => { await until(async () => read(`!document.querySelector(".nx-look-bar .nx-btn.primary").disabled`), "Aplicar sigue desactivado.", 3000); await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await until(async () => /aplicada/.test(await status()), "Aplicar no confirmó.", 3000); };
  const stored = async () => JSON.parse(await read(`window.__lg.ui().look`)).taskbar;
  const checked = (group) => read(`document.querySelector('[aria-labelledby="${group}"] [aria-checked="true"]').textContent`);
  await radio("nx-h-tb-overlap", "Mantener"); await apply();
  await radio("nx-h-tb-full", "Mantenerla"); await apply();
  let now = await stored();
  check("T8 dos opciones aplicadas seguidas quedan activas las dos", now.overlap === "keep" && now.fullscreen === "keep", JSON.stringify([now.overlap, now.fullscreen]));
  await radio("nx-h-tb-overlap", "Apartarse"); await apply();
  now = await stored();
  check("T8 volver una a su valor no toca la otra, y la pantalla muestra lo guardado", now.overlap === "aside" && now.fullscreen === "keep" && /Apartarse/.test(await checked("nx-h-tb-overlap")) && /Mantenerla/.test(await checked("nx-h-tb-full")));
  await radio("nx-h-tb-layout", "Compacta"); await apply();
  const pick = (name, text) => read(`[...[...document.querySelectorAll('[aria-labelledby="nx-h-tb-modules"] li')].find(l => l.textContent.includes(${JSON.stringify(name)})).querySelectorAll("[role=radio]")].find(b => b.textContent === ${JSON.stringify(text)}).click()`);
  await pick("Reproducción", "Completo"); await apply();
  now = await stored();
  check("T8 en «Compacta», pedir un módulo completo se aplica (antes se guardaba y la barra lo ignoraba)", now.layout === "centered" && now.modules.find((m) => m.id === "media").variant === "full" && now.modules.find((m) => m.id === "system").variant === "compact", JSON.stringify(now.modules));
  const painted = await open(`floating=dock&${ui({}, { preset: "liquid", ...tb({ ...now }) })}`, 1600, 84, ".nx-tb-app").then(modules);
  check("T8 la barra pinta ese módulo completo y los demás compactos", painted.includes("media:full") && painted.includes("system:compact"), JSON.stringify(painted));
  await open(`floating=organize&slow=1&${ui({}, tb())}`, 760, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced"); await delay(300);
  await read(`document.getElementById("look-dock").click()`); await delay(200);
  await radio("nx-h-tb-sec", "Sí"); await delay(120);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(100);
  await radio("nx-h-tb-sep", "No"); await delay(900);
  check("T8 un cambio hecho mientras se guarda el anterior no se pierde", /^No$/.test(await checked("nx-h-tb-sep")) && /sin aplicar/.test(await status()), await status());
  await apply(); await delay(600);
  now = await stored();
  check("T8 y se puede aplicar después, con el anterior activo", now.clock.seconds === true && now.separators === false, JSON.stringify([now.clock, now.separators]));
  await open(`floating=organize&agent=dead&${ui({}, tb())}`, 760, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced"); await delay(300);
  await read(`document.getElementById("look-dock").click()`); await delay(200);
  await radio("nx-h-tb-overlap", "Mantener"); await delay(120);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(600);
  check("T8 si NexDock no confirma, se muestra el error y no «aplicada»", !/aplicada/.test(await status()) && /no responde/.test(await read(`document.body.innerText`)), await status());

  // ───────── T9 · Portada: miniatura y fondo del reproductor ─────────
  const media = () => read(`(() => { const m = document.querySelector(".nx-tb-media"), b = m.getBoundingClientRect(); const inside = (e) => { const r = e.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1; }; const img = m.querySelector("img"), c = m.querySelector(".nx-tb-cover"), t = m.querySelector(".nx-tb-meta b"); const r = img?.getBoundingClientRect(); return { mode: m.dataset.art ?? null, image: m.dataset.image ?? null, src: img?.src.slice(-60) ?? null, loaded: img ? img.naturalWidth > 0 : null, fills: !!c && r.width >= b.width - 1 && r.height >= b.height - 1, w: Math.round(b.width), square: r ? Math.abs(r.width - r.height) < 1 : null, note: !!m.querySelector(".nx-tb-art svg"), buttons: [...m.querySelectorAll("button")].every(inside), title: t?.textContent, tip: t?.parentElement.title, cut: t ? getComputedStyle(t).textOverflow : null, ink: t ? getComputedStyle(t).color : null, label: m.getAttribute("aria-label") }; })()`);
  const bar = (query, extra = {}) => open(`floating=dock&${query}&${ui({}, { preset: "liquid", ...tb(extra) })}`, 1700, 84, ".nx-tb-media");
  await bar("cover=1");
  let m = await media();
  check("T9 por defecto, miniatura: portada cuadrada junto al texto", m.mode === "thumbnail" && m.image === "true" && m.square && m.loaded && !m.fills && m.buttons, JSON.stringify(m));
  await bar("cover=1", { mediaArt: "cover" });
  m = await media();
  check("T9 fondo del reproductor: la portada llena todo el módulo, con título y controles encima", m.mode === "cover" && m.fills && m.loaded && m.buttons && /DEMO/.test(m.title), JSON.stringify(m));
  const order = await read(`(() => { const c = document.querySelector(".nx-tb-cover"); const b = document.querySelector(".nx-tb-media .nx-tb-play").getBoundingClientRect(); return { hit: !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest(".nx-tb-play"), hidden: c.getAttribute("aria-hidden") }; })()`);
  check("T9 la portada no tapa los controles y es decorativa para lectores de pantalla", order.hit && order.hidden === "true", JSON.stringify(order));
  await shot("tb-portada-fondo", "photo");
  await bar("cover=white", { mediaArt: "cover" });
  // 0.3.0-beta.3 · la portada se ve a través del material: el contraste se calcula con el velo real bajo todo el título
  // (velo del material, --pl-keep adaptado a la claridad de la portada, imagen con su brillo sobre el material).
  await until(async () => (await read(`getComputedStyle(document.querySelector(".nx-tb-media")).getPropertyValue("--pl-keep").trim()`)) === "80%", "La portada blanca no reforzó el velo.", 3000).catch(() => {});
  const white = await read(`(() => { const m = document.querySelector(".nx-tb-media"), cs = getComputedStyle(m), b = m.getBoundingClientRect(), t = m.querySelector(".nx-tb-meta b").getBoundingClientRect();
    const rgba = (v) => (v.match(/[\\d.]+/g) || []).map(Number); const scrim = rgba(cs.getPropertyValue("--pl-scrim")), end = rgba(cs.getPropertyValue("--pl-scrim-end")), mat = rgba(cs.getPropertyValue("--pl-mat").replace(/#(..)(..)(..)/, (_, r, g, b) => [r, g, b].map(h => parseInt(h, 16)).join(",")));
    const keep = parseFloat(cs.getPropertyValue("--pl-keep")) / 100, bri = parseFloat(cs.getPropertyValue("--pl-bri")), op = parseFloat(cs.getPropertyValue("--pl-imgop"));
    const alpha = (f) => f <= .26 ? scrim[3] : f <= .62 ? scrim[3] + (scrim[3] * keep - scrim[3]) * (f - .26) / .36 : scrim[3] * keep + (end[3] - scrim[3] * keep) * (f - .62) / .38;
    const lum = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
    const fg = rgba(getComputedStyle(m.querySelector(".nx-tb-meta b")).color); const L = (c) => .2126 * lum(c[0]) + .7152 * lum(c[1]) + .0722 * lum(c[2]);
    let worst = 99; for (let x = t.left; x <= t.right; x += 4) { const f = (x - b.left) / b.width, img = Math.min(1, f / .22) * op, a = alpha(f);
      const under = mat.slice(0, 3).map((c) => c * (1 - img) + Math.min(255, 255 * bri) * img); const px = under.map((c, k) => c * (1 - a) + scrim[k] * a);
      const l1 = L(fg), l2 = L(px); worst = Math.min(worst, (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05)); }
    return { ratio: Math.round(worst * 100) / 100, keep, material: m.dataset.material, ink: getComputedStyle(m.querySelector(".nx-tb-meta b")).color }; })()`);
  check("T9 sobre una portada blanca el texto mantiene contraste AA (≥ 4,5:1) por el velo del material", white.ratio >= 4.5 && white.keep === 0.8, JSON.stringify(white));
  await shot("tb-portada-blanca", "light");
  await bar("song=long&cover=1", { mediaArt: "cover" });
  m = await media();
  check("T9 un título largo termina en puntos suspensivos, entero en su descripción, sin cortar controles", m.cut === "ellipsis" && m.tip.includes(m.title) && m.label.includes(m.title) && m.buttons && m.w <= 401, JSON.stringify(m));
  for (const mode of ["thumbnail", "cover"]) {
    await bar("x=1", { mediaArt: mode });
    m = await media();
    check(`T9 sin portada (${mode}): nota musical, sin imagen rota`, m.image === "false" && m.src === null && m.note && m.buttons, JSON.stringify(m));
    await bar("media=0", { mediaArt: mode });
    check(`T9 sin reproducción (${mode}): estado vacío, sin portada inventada`, /Sin reproducción/.test(await read(`document.querySelector(".nx-tb-media").textContent`)) && (await count(".nx-tb-media img")) === 0 && (await count(".nx-tb-media button")) === 0);
  }
  // Cambio de canción: la portada nueva sustituye a la anterior y una canción sin portada no conserva la de antes.
  await bar("cover=1", { mediaArt: "cover" });
  const send = (d) => read(`window.dispatchEvent(new CustomEvent("nx-taskbar", { detail: ${JSON.stringify(d)} }))`);
  const song = (title, art) => ({ t: "media", state: "session", status: "playing", title, artist: "DEMO", source: "NexSpace.Demo", art, can: { play: true, pause: true, toggle: true, next: true, previous: true } });
  await send({ t: "art", key: "c2", data: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#0a5"/></svg>') + "#segunda" });
  await send(song("Segunda DEMO", "c2")); await delay(200);
  m = await media();
  check("T9 al cambiar de canción cambian a la vez título y portada", m.title === "Segunda DEMO" && m.src.endsWith("#segunda") && m.fills, JSON.stringify(m));
  await send(song("Tercera DEMO", null)); await delay(200);
  m = await media();
  check("T9 una canción sin portada no muestra la de la anterior", m.title === "Tercera DEMO" && m.src === null && m.note, JSON.stringify(m));
  await open(`floating=dock&vertical=1&cover=1&${ui({}, tb({ mediaArt: "cover" }))}`, 92, 900, ".nx-tb-media");
  check("T9 en vertical se usa la miniatura (no cabe un fondo)", (await media()).mode === "thumbnail");
  await bar("cover=1", { mediaArt: "cover", modules: [{ id: "media", enabled: true, variant: "compact" }] });
  m = await media();
  check("T9 compacto: portada de fondo con controles, sin título cortado", m.fills && m.buttons && m.title === undefined, JSON.stringify(m));

  // ───────── T11 · 0.3.0-beta.3: portada a través del material, ensanchar arrastrando el borde, mover el reproductor y olas ─────────
  await bar("cover=1", { mediaArt: "cover" });
  const layers = await read(`(() => { const m = document.querySelector(".nx-tb-media"); const cs = getComputedStyle(m); const img = m.querySelector(".nx-pl-img img"); return { material: m.dataset.material, layers: [...m.querySelectorAll(".nx-tb-cover > *")].map(e => e.className), focus: cs.getPropertyValue("--pl-focus").trim(), pos: img && getComputedStyle(img).objectPosition, lens: getComputedStyle(m.querySelector(".nx-tb-ctrl")).backdropFilter, thumb: getComputedStyle(m.querySelector(".nx-tb-art")).display, ring: cs.getPropertyValue("--pl-ring").trim() }; })()`);
  check("T11 la portada pasa por el material: brillo, imagen recortada por su foco, tinte, velo y reflejo; controles en lente", !!layers.material && layers.layers.join() === "nx-pl-glow,nx-pl-img,nx-pl-grade,nx-pl-scrim,nx-pl-sheen" && layers.pos?.endsWith(layers.focus) && /blur/.test(layers.lens) && layers.thumb === "none" && !!layers.ring, JSON.stringify(layers));
  await shot("tb-portada-material", "photo");
  const width = () => read(`Math.round(document.querySelector('.nx-tb-module[data-module="media"]').getBoundingClientRect().width)`);
  const closed = await width();
  await click(".nx-tb-media .nx-tb-meta"); await delay(150);
  check("T11 un clic en el reproductor ya no cambia su ancho", (await width()) === closed, `${closed} → ${await width()}`);
  // Ratón: sujetar el borde derecho y arrastrar hacia fuera; sigue al puntero en el acto, sin espera.
  await read(`window.__lg.calls.length = 0`);
  const grip = await read(`(() => { const g = document.querySelector('.nx-tb-module[data-module="media"] .nx-tb-grip[data-side="end"]'); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, cursor: getComputedStyle(g).cursor }; })()`);
  const gm = (type, x) => page.send("Input.dispatchMouseEvent", { type, x, y: grip.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  await gm("mousePressed", grip.x);
  for (let i = 1; i <= 8; i++) { await gm("mouseMoved", grip.x + 15 * i); await delay(25); }
  const during = await width();
  await gm("mouseReleased", grip.x + 120); await delay(150);
  const opened = await width();
  check("T11 arrastrando el borde del reproductor se ensancha con el puntero y el ancho se guarda", grip?.cursor === "ew-resize" && during >= closed + 60 && opened === during && opened <= closed + 321 && (await read(`document.querySelector('.nx-tb-module[data-module="media"]').dataset.expanded`)) === "true" && (await calls()).includes("setUi"), `${JSON.stringify(grip)} · ${closed} → ${during} → ${opened}`);
  await click(".nx-tb-media .nx-tb-play"); await delay(100);
  check("T11 los controles siguen funcionando con el reproductor ensanchado (no cambian su ancho)", (await width()) === opened && (await calls()).includes("taskbar:media:toggle"));
  await read(`document.querySelector('.nx-tb-module[data-module="media"]').focus()`);
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37, modifiers: 8 });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37, modifiers: 8 }); await delay(150);
  check("T11 Mayús+flecha izquierda lo estrecha 40 px y se anuncia", (await width()) === opened - 40 && /más ancho/.test(await read(`[...document.querySelectorAll(".nx-sr[role=status]")].map(e => e.textContent).join(" ")`)), String(await width()));
  await read(`(() => { const g = document.querySelector('.nx-tb-grip[data-side="start"]'); g.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); })()`); await delay(150);
  check("T11 doble clic en un borde vuelve al ancho normal", (await width()) === closed, String(await width()));
  // reproductor-v4 · el asa también lo estrecha por debajo de «Completo», de forma continua, hasta 232 px.
  const sg = await read(`(() => { const g = document.querySelector('.nx-tb-module[data-module="media"] .nx-tb-grip[data-side="end"]'); const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const sm = (type, x) => page.send("Input.dispatchMouseEvent", { type, x, y: sg.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  await read(`window.__lg.calls.length = 0`);
  await sm("mousePressed", sg.x);
  for (let i = 1; i <= 6; i++) { await sm("mouseMoved", sg.x - 12 * i); await delay(25); }
  await sm("mouseReleased", sg.x - 72); await delay(200);
  const slim = await width();
  const nr = await read(`(() => { const m = document.querySelector('.nx-tb-module[data-module="media"]'); return { narrow: m.dataset.narrow ?? null, said: [...document.querySelectorAll(".nx-sr[role=status]")].map(e => e.textContent).join(" "), saved: JSON.parse(JSON.parse(window.__lg.ui().look).taskbar ? window.__lg.ui().look : "{}").taskbar?.playerExtra }; })()`);
  check("T11 v4 · arrastrando el asa hacia dentro se estrecha por debajo de «Completo» y se guarda en negativo", slim < closed - 40 && slim >= 232 && !!nr.narrow && nr.saved < 0 && /más estrecho/.test(nr.said) && (await calls()).includes("setUi"), `${closed} → ${slim} · ${JSON.stringify(nr)}`);
  await sm("mousePressed", sg.x - 72);
  for (let i = 1; i <= 8; i++) { await sm("mouseMoved", sg.x - 72 - 60 * i); await delay(25); }
  await sm("mouseReleased", sg.x - 600); await delay(200);
  check("T11 v4 · no baja de 232 px", (await width()) === 232, String(await width()));
  await read(`(() => { const g = document.querySelector('.nx-tb-grip[data-side="start"]'); g.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); })()`); await delay(150);
  // Teclado: Espacio levanta, flechas mueven, Espacio suelta (y se guarda); Escape cancela.
  // Visual order (the DOM keeps the planned order while the player is moved; flex `order` shows the new one).
  const barOrder = () => read(`[...document.querySelectorAll(".nx-taskbar > .nx-tb-module")].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map(m => m.dataset.module).join()`);
  const before = await barOrder();
  await read(`window.__lg.calls.length = 0`);
  await read(`document.querySelector('.nx-tb-module[data-module="media"]').focus()`);
  await key(" ", "Space", 32); await delay(80);
  await key("ArrowLeft", "ArrowLeft", 37); await delay(120);
  const moving = await barOrder();
  const said = await read(`document.querySelector(".nx-sr[role=status]")?.textContent ?? ""`);
  await key(" ", "Space", 32); await delay(300);
  const moved = await barOrder();
  check("T11 con el teclado el reproductor pasa al hueco anterior, se anuncia y se guarda", moving === moved && moved.indexOf("media") < before.indexOf("media") && /antes de/.test(said) && (await calls()).includes("setUi"), `${before} → ${moved} · ${said} · ${JSON.stringify(await calls())}`);
  await read(`document.querySelector('.nx-tb-module[data-module="media"]').focus()`);
  await key(" ", "Space", 32); await delay(60);
  await key("ArrowRight", "ArrowRight", 39); await delay(60);
  await key("Escape", "Escape", 27); await delay(150);
  check("T11 Escape cancela el movimiento", (await barOrder()) === moved, await barOrder());
  // Ratón: mantener 0,4 s y arrastrar hasta el principio de la barra.
  const pr = await read(`(() => { const r = document.querySelector(".nx-tb-media .nx-tb-meta").getBoundingClientRect(); const s = document.querySelector('.nx-tb-module[data-module="start"]').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2, to: s.x + 4 }; })()`);
  const mouse = (type, x, extra = {}) => page.send("Input.dispatchMouseEvent", { type, x, y: pr.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse", ...extra });
  await read(`window.__lg.calls.length = 0`);
  await mouse("mousePressed", pr.x); await delay(520);
  const lifted = await read(`!!document.querySelector('.nx-tb-module[data-lifted]')`);
  for (let i = 1; i <= 12; i++) { await mouse("mouseMoved", pr.x + (pr.to - pr.x) * i / 12); await delay(30); }
  await mouse("mouseReleased", pr.to); await delay(300);
  const dragged = await barOrder();
  check("T11 manteniendo pulsado 0,4 s el reproductor se levanta y se puede llevar al principio de la barra", lifted && dragged.startsWith("media") && (await calls()).includes("setUi") && (await width()) === closed, `${lifted} · ${dragged}`);
  // Ratón como lo usa una persona: pulsar y arrastrar enseguida (sin esperar) también lo mueve, y no selecciona texto.
  const pr2 = await read(`(() => { const r = document.querySelector(".nx-tb-media .nx-tb-meta").getBoundingClientRect(); const c = document.querySelector('.nx-tb-module[data-module="clock"]').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2, to: c.right - 4 }; })()`);
  await read(`window.__lg.calls.length = 0; getSelection().removeAllRanges()`);
  await mouse("mousePressed", pr2.x);
  const trace = [];
  for (let i = 1; i <= 14; i++) { await mouse("mouseMoved", pr2.x + (pr2.to - pr2.x) * i / 14); await delay(20); trace.push(await read(`(() => { const m = document.querySelector('.nx-tb-module[data-module="media"]'); const r = m.getBoundingClientRect(); return (m.dataset.lifted ? "L" : "-") + Math.round(r.left) + "-" + Math.round(r.right) + ":" + [...document.querySelectorAll(".nx-taskbar > .nx-tb-module")].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map(s => s.dataset.module[0]).join(""); })()`)); }
  await mouse("mouseReleased", pr2.to); await delay(300);
  const quick = await barOrder();
  check("T11 pulsar y arrastrar enseguida mueve el reproductor (al final) sin seleccionar el título", quick.endsWith("media") && (await calls()).includes("setUi") && (await read(`getSelection().toString()`)) === "" && (await read(`getComputedStyle(document.querySelector(".nx-taskbar")).userSelect`)) === "none", `${quick} · «${await read(`getSelection().toString()`)}» · ${JSON.stringify(pr2)} · ${trace.join(" ")}`);
  // Olas: el lienzo no recibe el ratón; con niveles llega el oleaje encima de la barra y se pide la lectura a NexCore.
  await bar("cover=1", { mediaArt: "cover", waves: "vivid" });
  const wave = async () => { for (let i = 0; i < 24; i++) { await read(`window.dispatchEvent(new CustomEvent("nx-taskbar", { detail: { t: "levels", peak: ${[0.2, 0.7, 0.5, 0.3][i % 4]} } }))`); await delay(33); }
    return read(`(() => { const c = document.querySelector(".nx-tb-waves"); if (!c) return null; const n = document.querySelector(".nx-taskbar").getBoundingClientRect(), d = devicePixelRatio; const g = c.getContext("2d").getImageData(0, 0, c.width, Math.max(1, Math.floor((n.top - 1) * d))).data; let on = 0; for (let i = 3; i < g.length; i += 4) if (g[i] > 8) on++; return { on, events: getComputedStyle(c).pointerEvents }; })()`); };
  const w1 = await wave();
  check("T11 olas: con niveles el borde superior se mueve sobre la barra; el lienzo no recibe el ratón y se piden niveles", w1 && w1.on > 50 && w1.events === "none" && (await calls()).includes("taskbar:levels"), JSON.stringify(w1));
  await shot("tb-olas", "photo");
  // ADR-035: las olas van a su ritmo, no al de la pantalla, y en silencio no se pide ni un fotograma.
  const frames = (ms, during = "") => read(`new Promise((ok) => { const own = window.requestAnimationFrame; let n = 0; window.requestAnimationFrame = (f) => (n++, own.call(window, f)); ${during} setTimeout(() => { window.requestAnimationFrame = own; clearInterval(window.__son); ok(n); }, ${ms}); })`);
  const son = `let k = 0; window.__son = setInterval(() => dispatchEvent(new CustomEvent("nx-taskbar", { detail: { t: "levels", peak: [0.2, 0.7, 0.5, 0.3][k++ % 4] } })), 33);`;
  await wave(); await wave(); // pasado el oleaje de «canción nueva» (la portada recién cargada), que va a 60 durante 1,5 s
  const fs = await frames(2000, son);
  check("T11 ADR-035 · con música, unos 30 fotogramas por segundo y no los de la pantalla", fs >= 44 && fs <= 70, `${fs} en 2 s`);
  await delay(2500);
  const f0 = await frames(1500);
  check("T11 ADR-035 · la canción sigue sin sonar nada: ni un fotograma, y el lienzo queda limpio", f0 === 0 && (await read(`(() => { const c = document.querySelector(".nx-tb-waves"); return !c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v) => v > 8); })()`)), `${f0}`);
  await wave();
  check("T11 ADR-035 · al volver el sonido, vuelven las olas", (await wave()).on > 50);
  // (Diamante, el vidrio por defecto, dibuja además la reacción líquida al ratón: aquí se elige la luz para ver solo las olas.)
  await bar("cover=1", { mediaArt: "cover", waves: "off", pointer: "light" });
  check("T11 olas desactivadas: sin lienzo ni lecturas", (await count(".nx-tb-waves")) === 0 && !(await calls()).includes("taskbar:levels"), `${await count(".nx-tb-waves")} · ${await read(`JSON.stringify({ ...document.documentElement.dataset })`)} · ${JSON.stringify(await calls())}`);
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await read(`window.__lg.calls.length = 0`);
  await bar("cover=1", { mediaArt: "cover", waves: "vivid" });
  const w2 = await wave();
  check("T11 con movimiento reducido el borde queda recto y no se piden niveles", (!w2 || w2.on === 0) && !(await calls()).includes("taskbar:levels"), JSON.stringify(w2));
  await page.send("Emulation.setEmulatedMedia", { features: [] });

  // ───────── T10 · Ajustes de portada, reemplazo bloqueado y práctica; widget, panel de sistema y separador ─────────
  await open(`floating=organize&${ui({}, tb({ position: "top", height: 72 }))}`, 820, 760, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced"); await delay(300);
  await read(`document.getElementById("look-dock").click()`); await delay(250);
  const choice = () => read(`(() => { const b = [...document.querySelectorAll('[aria-labelledby="nx-h-tb-art"] [role=radio]')]; return { names: b.map(x => x.textContent), on: b.map(x => x.getAttribute("aria-checked")), shots: document.querySelectorAll(".nx-mediashot .nx-tb-media").length, inert: [...document.querySelectorAll(".nx-mediashot")].every(x => x.inert), covers: document.querySelectorAll(".nx-mediashot .nx-tb-cover img").length }; })()`);
  let c = await choice();
  check("T10 Apariencia ofrece Miniatura y Fondo del reproductor con vista previa de cada una", c.names.length === 2 && /^Miniatura/.test(c.names[0]) && /^Fondo del reproductor/.test(c.names[1]) && c.on.join() === "true,false" && c.shots === 2 && c.covers === 1 && c.inert, JSON.stringify(c));
  await read(`window.__lg.calls.length = 0`);
  await radio("nx-h-tb-art", "Fondo"); await delay(150);
  check("T10 elegirla es un borrador hasta Aplicar", (await choice()).on.join() === "false,true" && !(await calls()).includes("setUi") && /sin aplicar/.test(await status()));
  await read(`document.querySelector('[aria-labelledby="nx-h-tb-art"]').scrollIntoView({ block: "center" })`);
  await shot("tb-ajuste-portada", "photo");
  await apply();
  let s1 = await stored();
  check("T10 Aplicar guarda el modo de portada y no toca el resto", s1.mediaArt === "cover" && s1.position === "top" && s1.height === 72 && s1.mode === "companion", JSON.stringify([s1.mediaArt, s1.position, s1.height]));
  await radio("nx-h-tb-art", "Miniatura"); await apply();
  check("T10 y se puede volver a Miniatura", (await stored()).mediaArt === "thumbnail");
  await radio("nx-h-tb-mode", "Clásico"); await apply();
  s1 = await stored();
  check("T10 volver a Clásico conserva los ajustes de la barra", s1.mode === "classic" && s1.position === "top" && s1.height === 72, JSON.stringify(s1).slice(0, 120));
  const info = await read(`(() => { const d = document.querySelector(".nx-more"); return { closed: !d.open, sum: d.querySelector("summary").textContent, text: d.textContent }; })()`);
  check("T10 el reemplazo explica que está bloqueado y cómo se recuperaría", info.closed && /Bloqueado/.test(info.text) && /Ctrl\+Alt\+Mayús\+R/.test(info.text), info.sum);
  const press = (text) => read(`[...document.querySelectorAll(".nx-practice button")].find(b => b.textContent === ${JSON.stringify(text)}).click()`);
  await read(`document.querySelector(".nx-more").open = true; window.__lg.calls.length = 0`);
  await press("Practicar la recuperación"); await delay(150);
  check("T10 la práctica pide confirmación y avisa de que es una simulación", !(await calls()).some((x) => x.includes("practice:start")) && /simulación/.test(await read(`document.querySelector(".nx-practice").textContent`)));
  await press("Cancelar"); await delay(100);
  check("T10 cancelar no empieza nada", !(await calls()).some((x) => x.includes("practice:start")));
  await press("Practicar la recuperación"); await delay(100); await press("Empezar la práctica"); await delay(150);
  check("T10 solo tras confirmar empieza", (await calls()).includes("taskbar:practice:start"), JSON.stringify(await calls()));
  await read(`window.dispatchEvent(new CustomEvent("nx-practice", { detail: { state: "hidden" } }))`); await delay(100);
  await press("Restaurar ahora"); await delay(100);
  check("T10 mientras está oculta se puede restaurar desde NexSpace", (await calls()).includes("taskbar:practice:restore"));
  await read(`window.dispatchEvent(new CustomEvent("nx-practice", { detail: { state: "restored", reason: "hotkey" } }))`); await delay(100);
  check("T10 y se dice cómo volvió", /volvió con Ctrl\+Alt\+Mayús\+R/.test(await read(`document.querySelector(".nx-practice [role=status]").textContent`)));
  // 0.3.0-beta.3 · un solo apartado: las opciones de la barra se ven al elegir la barra (aquí, en borrador).
  await radio("nx-h-tb-mode", "Barra complementaria"); await delay(150);
  check("T10 lo poco frecuente está en Opciones avanzadas, cerradas", await read(`(() => { const d = [...document.querySelectorAll(".nx-look-section .nx-more")].find(x => /avanzadas/.test(x.querySelector("summary")?.textContent ?? "")); return !!d && !d.open && /avanzadas/.test(d.querySelector("summary").textContent) && !!d.querySelector("#nx-h-tb-reserve"); })()`));

  await open(`floating=dock&${ui({}, tb({ pinned: [{ path: "C:\\Demo\\calc.exe", name: "Calc DEMO" }, { path: "shell:AppsFolder\\Demo.App_abc!App", name: "Tienda DEMO" }], modules: [{ id: "stats", enabled: true, variant: "full" }] }))}`, 1700, 84, ".nx-tb-app");
  const strip = await read(`(() => { const s = document.querySelector(".nx-tb-strip"); return [...s.children].map(x => x.classList.contains("nx-tb-sep") ? "|" : x.dataset.state); })()`);
  check("T10 una línea separa las fijadas de las abiertas", strip.join(" ").startsWith("pinned pinned | "), strip.join(" "));
  check("T10 el widget de equipo pide sus datos al agente y no inventa valores", (await calls()).includes("taskbar:stats") && /Equipo…/.test(await read(`document.querySelector('[data-module="stats"]').textContent`)));
  await send({ t: "stats", cpu: 12, memory: 48, usedGb: 7.6, totalGb: 15.8 }); await delay(150);
  check("T10 el widget muestra procesador y memoria con nombre accesible", /Procesador 12 %, memoria 48 % \(7\.6 de 15\.8 GB\)/.test(await read(`document.querySelector(".nx-tb-stats").getAttribute("aria-label")`)));
  await read(`window.__lg.calls.length = 0`);
  await click(".nx-tb-more"); await delay(200);
  check("T10 «Más controles del sistema» abre su panel", (await calls()).includes("surface:dockpanel"));
  await read(`localStorage.setItem("nx-dockpanel", JSON.stringify({ kind: "system" }))`);
  await open(`floating=dockpanel&${ui({}, { preset: "liquid", ...tb() })}`, 320, 424, ".nx-dp-system input");
  const sp = await read(`(() => { const p = document.querySelector(".nx-dp-system"); return { vol: p.querySelector("input[type=range]").value, text: p.innerText, over: Math.max(p.scrollHeight - p.clientHeight, ...[...p.querySelectorAll("ul")].map(u => u.scrollHeight - u.clientHeight)), unnamed: [...p.querySelectorAll("button, input")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim())).length }; })()`);
  check("T10 panel de sistema: volumen, red y accesos de Windows, con el límite de la bandeja a la vista", sp.vol === "40" && /Ajustes rápidos/.test(sp.text) && /Notificaciones/.test(sp.text) && /bandeja/.test(sp.text) && sp.unnamed === 0, JSON.stringify(sp));
  check("T10 el panel de sistema cabe sin desplazar", sp.over <= 1, String(sp.over));
  await shot("tb-panel-sistema", "photo");
  await read(`window.__lg.calls.length = 0`);
  await read(`[...document.querySelectorAll(".nx-dp-system button")].find(b => /Notificaciones/.test(b.textContent)).click()`); await delay(150);
  check("T10 «Notificaciones» usa el atajo de Windows", (await calls()).includes("taskbar:shell:notifications"), JSON.stringify(await calls()));
  await read(`localStorage.removeItem("nx-dockpanel")`);
  // ───────── T12 · reproductor-v3: widget propio, Tormenta, olas en vertical y vidrio líquido ─────────
  const tbNow = () => read(`JSON.parse(window.__lg.ui().look).taskbar`);
  const mm = (type, x, y) => page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  // El banco no entrega el ratón fuera de la página: se abre más alta y con 220 px de «escritorio» sobre la barra.
  const roomy = async (extra) => { await open(`floating=dock&cover=1&${ui({}, { preset: "liquid", ...tb({ mediaArt: "cover", waves: "vivid", ...extra }) })}`, 1700, 304, ".nx-tb-media");
    await read(`(() => { const s = document.createElement("style"); s.textContent = ".nx-app.role-dock #root:has(> .nx-taskbar){padding:220px 10px 10px !important}"; document.head.append(s); })()`); await delay(250); };
  await roomy({});
  await read(`window.__lg.calls.length = 0`);
  const pp = await read(`(() => { const r = document.querySelector(".nx-tb-media .nx-tb-meta").getBoundingClientRect(), n = document.querySelector(".nx-taskbar").getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2, top: n.top }; })()`);
  await mm("mousePressed", pp.x, pp.y);
  for (const dy of [4, 10, 20, 30]) { await mm("mouseMoved", pp.x, pp.top - dy); await delay(30); }
  const pulled = await read(`document.querySelector('.nx-tb-module[data-module="media"]').style.translate`);
  check("T12 tirar del reproductor hacia fuera lo estira hacia el puntero (sin soltarlo aún)", /px/.test(pulled) && !(await calls()).includes("player_widget:show"), pulled);
  for (const dy of [60, 90, 140, 200]) { await mm("mouseMoved", pp.x + 40, pp.top - dy); await delay(30); }
  const gone = await read(`document.querySelector('.nx-tb-module[data-module="media"]')?.style.opacity`);
  check("T12 al pasar el umbral sale como widget (se pide su ventana) y el hueco de la barra se vacía", (await calls()).includes("player_widget:show") && gone === "0", `${gone} · ${JSON.stringify(await calls())}`);
  await mm("mouseReleased", pp.x + 40, pp.top - 200); await delay(500);
  let tw = await tbNow();
  check("T12 al soltarlo lejos de la barra se guarda como widget, con su posición", tw.playerPlace === "widget" && !!tw.playerWidget && Number.isFinite(tw.playerWidget.x) && (await calls()).includes("setUi"), JSON.stringify([tw.playerPlace, tw.playerWidget]));
  await until(async () => (await count('.nx-tb-module[data-module="media"]')) === 0, "El reproductor siguió en la barra.", 3000).catch(() => {});
  check("T12 con el widget fuera, la barra ya no lleva reproductor (el ajuste de módulos se conserva)", (await count('.nx-tb-module[data-module="media"]')) === 0 && tw.modules.some((m) => m.id === "media" && m.enabled));
  // El widget dice dónde lo sueltan: lejos se guarda su sitio; cerca del borde vuelve a la barra.
  const nb = await read(`(() => { const n = document.querySelector(".nx-taskbar").getBoundingClientRect(); return { x: screenX + n.left, y: screenY + n.top }; })()`);
  await read(`window.__lg.calls.length = 0`);
  await send({ t: "player-widget", phase: "end", x: nb.x + 300, y: nb.y - 400 }); await delay(400);
  tw = await tbNow();
  check("T12 soltar el widget lejos guarda su nueva posición y sigue fuera", tw.playerPlace === "widget" && tw.playerWidget.x === nb.x + 300 && tw.playerWidget.y === nb.y - 400, JSON.stringify(tw.playerWidget));
  // Píldora (forma inicial): ventana de 80 px de alto; su borde inferior queda a 10 px de la barra.
  await send({ t: "player-widget", phase: "end", x: nb.x + 300, y: nb.y - 90 }); await delay(400);
  tw = await tbNow();
  await until(async () => (await count('.nx-tb-module[data-module="media"]')) === 1, "El reproductor no volvió.", 3000).catch(() => {});
  // reproductor-v4 · ya no se oculta al instante: la barra abre el hueco (invisible) y pide al widget que se encoja en él.
  const gap = await read(`(() => { const m = document.querySelector('.nx-tb-module[data-module="media"]'); const r = m?.getBoundingClientRect(); return m ? { arriving: m.dataset.arriving ?? null, opacity: getComputedStyle(m).opacity, x: Math.round(screenX + r.left), w: Math.round(r.width), sent: window.__lg.widget } : null; })()`);
  check("T12 soltar el widget junto a la barra lo devuelve a ella: abre su hueco y pide la absorción", tw.playerPlace === "bar" && gap?.arriving === "true" && gap.opacity === "0" && (await calls()).includes("player_widget:absorb") && gap.sent.op === "absorb" && gap.sent.x === gap.x && gap.sent.w === gap.w, JSON.stringify([tw.playerPlace, gap, await calls()]));
  await send({ t: "player-arrived" }); await delay(500);
  const landed = await read(`(() => { const m = document.querySelector('.nx-tb-module[data-module="media"]'); return { arriving: m.dataset.arriving ?? null, arrived: m.dataset.arrived ?? null, opacity: getComputedStyle(m).opacity }; })()`);
  check("T12 v4 · cuando el widget se ha ido, el reproductor aterriza en el hueco y se ve", landed.arriving === null && !!landed.arrived && landed.opacity === "1", JSON.stringify(landed));
  // Fallo informado (2026-12-15): tras devolverlo, la animación de llegada fijaba transform y el reproductor ya no seguía al puntero.
  const lp = await read(`(() => { const r = document.querySelector(".nx-tb-media .nx-tb-meta").getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; })()`);
  await mm("mousePressed", lp.x, lp.y);
  for (let i = 1; i <= 6; i++) { await mm("mouseMoved", lp.x - 20 * i, lp.y); await delay(30); }
  const follows = await read(`getComputedStyle(document.querySelector('.nx-tb-module[data-module="media"]')).transform`);
  await mm("mouseReleased", lp.x - 120, lp.y); await delay(300);
  check("T12 tras devolverlo desde el widget, el reproductor se puede volver a arrastrar por la barra", /matrix\(/.test(follows) && !/, 0, 0\)$/.test(follows), follows);
  await open(`floating=dock&cover=1&${ui({}, { preset: "liquid", ...tb({ mediaArt: "cover", waves: "vivid", playerPlace: "widget", playerWidget: { x: 500, y: 300 } }) })}`, 1700, 84, ".nx-tb-app");
  await read(`window.__lg.calls.length = 0`);
  // reproductor-v4 · NexDock elige la forma siguiente y conserva el centro del widget.
  await send({ t: "player-kind" }); await delay(400);
  const nk = await tbNow();
  check("T13 NexDock pasa a la forma siguiente (Píldora, la inicial → Tarjeta) y conserva el centro del widget", nk.widgetKind === "card" && nk.playerWidget.x === 500 + (316 - 212) / 2 && nk.playerWidget.y === 300 + (80 - 316) / 2, JSON.stringify([nk.widgetKind, nk.playerWidget]));
  await send({ t: "player-dock" }); await delay(400);
  check("T12 «Devolver a la barra» (o cerrar el widget) lo devuelve", (await tbNow()).playerPlace === "bar");
  await roomy({ playerPull: false });
  await read(`window.__lg.calls.length = 0`);
  const pq = await read(`(() => { const r = document.querySelector(".nx-tb-media .nx-tb-meta").getBoundingClientRect(), n = document.querySelector(".nx-taskbar").getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2, top: n.top }; })()`);
  await mm("mousePressed", pq.x, pq.y);
  for (const dy of [10, 40, 90, 160]) { await mm("mouseMoved", pq.x, pq.top - dy); await delay(30); }
  await mm("mouseReleased", pq.x, pq.top - 160); await delay(300);
  check("T12 con «Sacarlo arrastrando» en No, tirar hacia fuera no lo saca", !(await calls()).some((c) => c.startsWith("player_widget:show")) && (await count('.nx-tb-module[data-module="media"]')) === 1);

  // Olas con bandas: graves, medios y agudos (NexCore). Tormenta también mueve el borde de dentro.
  const bands = async (n = 30) => { for (let i = 0; i < n; i++) { await send({ t: "levels", peak: [0.3, 0.8, 0.5, 0.4][i % 4], bass: [0.1, 0.9, 0.2, 0.15][i % 4], mid: 0.5, high: [0.1, 0.2, 0.8, 0.1][i % 4] }); await delay(33); } };
  const ink = (x0, y0, x1, y1) => read(`(() => { const c = document.querySelector(".nx-tb-waves"); if (!c) return null; const d = devicePixelRatio; const g = c.getContext("2d").getImageData(Math.floor(${x0} * d), Math.floor(${y0} * d), Math.max(1, Math.floor((${x1} - ${x0}) * d)), Math.max(1, Math.floor((${y1} - ${y0}) * d))).data; let on = 0; for (let i = 3; i < g.length; i += 4) if (g[i] > 8) on++; return on; })()`);
  await bar("cover=1", { mediaArt: "cover", waves: "storm" });
  await bands();
  const sn = await read(`(() => { const n = document.querySelector(".nx-taskbar").getBoundingClientRect(); return { top: n.top, bottom: n.bottom, w: innerWidth, h: innerHeight }; })()`);
  const outer = await ink(0, 0, sn.w, sn.top - 0.5), inner = await ink(0, sn.bottom + 0.5, sn.w, sn.h);
  check("T12 Tormenta: con bandas se agita el borde de fuera y también el de dentro (opuesto)", outer > 50 && inner > 20, JSON.stringify({ outer, inner }));
  await shot("tb-olas-tormenta", "photo");
  await open(`floating=dock&vertical=1&cover=1&${ui({}, { preset: "liquid", ...tb({ mediaArt: "cover", waves: "vivid" }) })}`, 92, 900, ".nx-tb-media");
  await bands();
  const vn = await read(`(() => { const n = document.querySelector(".nx-taskbar").getBoundingClientRect(); return { left: n.left, right: n.right, h: innerHeight }; })()`);
  const right = await ink(vn.right + 0.5, 0, 92, vn.h), left = await ink(0, 0, vn.left - 0.5, vn.h);
  // (Junto a la pantalla solo queda el eco de 3 px que ya tenía la barra horizontal en su borde de dentro.)
  check("T12 barra vertical: las olas salen por el borde exterior (derecho), no por el de la pantalla", right > 50 && right > 4 * left, JSON.stringify({ right, left }));
  await shot("tb-olas-vertical", "photo");

  // Vidrio líquido (Ónix y Diamante): el borde se estira hacia el ratón y los iconos cercanos crecen; la luz no se pinta.
  await open(`floating=dock&cover=1&${ui({}, { preset: "liquid", glass: "onyx", ...tb({ mediaArt: "cover", waves: "vivid" }) })}`, 1700, 84, ".nx-tb-media");
  const lq = await read(`(() => { const a = document.querySelector(".nx-tb-app").getBoundingClientRect(), n = document.querySelector(".nx-taskbar").getBoundingClientRect(); return { x: a.x + a.width / 2, y: a.y + a.height / 2, top: n.top, pointer: document.documentElement.dataset.pointer, light: [...document.querySelectorAll(".nx-lq")].every(e => getComputedStyle(e).display === "none") }; })()`);
  check("T12 Ónix usa «Vidrio líquido» por defecto y no pinta la luz que sigue al ratón", lq.pointer === "liquid" && lq.light, JSON.stringify(lq));
  for (let i = 0; i < 6; i++) { await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: lq.x, y: lq.top - 4 + i * 0.2, pointerType: "mouse" }); await delay(40); }
  await delay(250);
  const lens = await read(`Math.max(...[...document.querySelectorAll(".nx-tb-module button, .nx-tb-module .nx-tb-app")].map(b => +(b.style.scale || 1)))`);
  const stretch = await ink(lq.x - 30, 0, lq.x + 30, lq.top - 0.5);
  check("T12 el borde se estira hacia el puntero y los iconos cercanos crecen como bajo una lente (≤ 1,085)", stretch > 20 && lens > 1.01 && lens <= 1.0851, JSON.stringify({ stretch, lens }));
  await open(`floating=dock&cover=1&${ui({}, { preset: "liquid", glass: "onyx", ...tb({ mediaArt: "cover", pointer: "light" }) })}`, 1700, 84, ".nx-tb-media");
  check("T12 «Luz que sigue al ratón» devuelve la luz en Ónix", (await read(`document.documentElement.dataset.pointer ?? ""`)) === "");
  await open(`floating=dock&cover=1&${ui({}, { preset: "liquid", glass: "aurora", ...tb({ mediaArt: "cover" }) })}`, 1700, 84, ".nx-tb-media");
  check("T12 los demás estilos conservan su luz", (await read(`document.documentElement.dataset.pointer ?? ""`)) === "");
  await open(`floating=group_00000000-0000-0000-0000-000000000001_10000000-0000-0000-0000-000000000001&n=12&${ui({}, { preset: "liquid", glass: "clear" })}`, 400, 288, ".nx-grid");
  const gc = await read(`(() => { const t = document.querySelector(".nx-grid > *").getBoundingClientRect(), c = document.querySelector(".nx-card").getBoundingClientRect(); return { x: t.x + t.width / 2, y: t.y + t.height / 2, top: c.top }; })()`);
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: gc.x, y: gc.top + 8, pointerType: "mouse" }); await delay(60);
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: gc.x, y: gc.top + 8, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" }); await delay(300);
  const rim = await read(`(() => { const c = document.querySelector(".nx-lg"); if (!c) return null; const g = c.getContext("2d").getImageData(0, 0, c.width, Math.floor(14 * devicePixelRatio)).data; let on = 0; for (let i = 3; i < g.length; i += 4) if (g[i] > 8) on++; return on; })()`);
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: gc.x, y: gc.top + 8, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" }); await delay(60);
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: gc.x, y: gc.y, pointerType: "mouse" }); await delay(250);
  const tile = await read(`+(document.querySelector(".nx-grid > *").style.scale || 1)`);
  check("T12 contenedor en Diamante: el canto se hunde hacia el puntero al pulsar y el icono bajo el ratón crece", rim > 30 && tile > 1.01, JSON.stringify({ rim, tile }));
  await delay(1800);
  const still = await read(`new Promise((ok) => { const own = window.requestAnimationFrame; let n = 0; window.requestAnimationFrame = (f) => (n++, own.call(window, f)); setTimeout(() => { window.requestAnimationFrame = own; ok(n); }, 1000); })`);
  check("T12 ADR-035 · con el puntero quieto sobre un contenedor el vidrio se asienta y no pide fotogramas", still === 0 && (await read(`+(document.querySelector(".nx-grid > *").style.scale || 1)`)) > 1.01, `${still}`);
  await shot("contenedor-vidrio-liquido", "photo");

  // El widget: mismo reproductor en su vidrio, con olas arriba y abajo, arrastrable y (widgets-v2) con «Devolver a la
  // barra» en su menú de clic derecho, sin botón fijo.
  await open(`floating=player&cover=1&menuhost=1&${ui({}, { preset: "liquid", ...tb({ waves: "storm", lyrics: false, widgetKind: "actual" }) })}`, 392, 124, ".nx-pw .nx-cw-cov");
  const menuOpen = async () => { await read(`document.querySelector(".nx-pw").focus()`); await key("F10", "F10", 121, 8); await delay(200); };
  await menuOpen();
  const pw = await read(`(() => { const n = document.querySelector(".nx-pw").getBoundingClientRect(); return { l: n.left, t: n.top, w: n.width, h: n.height, art: !!document.querySelector(".nx-pw .nx-cw-cov img"), title: document.querySelector(".nx-pw .nx-cw-t b")?.textContent ?? "", dock: [...document.querySelectorAll(".nx-wmenu button")].map((b) => b.textContent).join("|"), fixed: !!document.querySelector(".nx-pw-dock") }; })()`);
  check("T12 el widget es el reproductor en su propio vidrio, con 10 px de margen para las olas", pw.l === 10 && pw.t === 10 && pw.w === 372 && pw.h === 104 && pw.art && /DEMO/.test(pw.title) && /Devolver a la barra/.test(pw.dock) && !pw.fixed, JSON.stringify(pw));
  await bands(24);
  const wTop = await ink(0, 0, 392, 9.5), wBot = await ink(0, 114.5, 392, 124);
  check("T12 las olas del widget mueven su borde de arriba y el de abajo", wTop > 30 && wBot > 10, JSON.stringify({ wTop, wBot }));
  await shot("widget-reproductor", "photo");
  await read(`window.__lg.calls.length = 0`);
  const wt = await read(`(() => { const r = document.querySelector(".nx-pw .nx-cw-t").getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; })()`);
  await mm("mousePressed", wt.x, wt.y);
  for (let i = 1; i <= 6; i++) { await mm("mouseMoved", wt.x + i * 8, wt.y - i * 5); await delay(30); }
  await mm("mouseReleased", wt.x + 48, wt.y - 30); await delay(150);
  const wc = await calls();
  check("T12 arrastrar el widget lo mueve y al soltar avisa a NexDock", wc.includes("player_widget:move") && wc.at(-1) === "player_widget:end", JSON.stringify(wc));
  await read(`window.__lg.calls.length = 0`);
  await menuOpen();
  await read(`[...document.querySelectorAll(".nx-wmenu button")].find((b) => b.textContent.includes("Devolver a la barra")).click()`); await delay(150);
  check("T12 «Devolver a la barra» (menú de clic derecho) pide volver", (await calls()).includes("player_widget:dock"));
  await read(`document.querySelector(".nx-pw").focus(); window.__lg.calls.length = 0`);
  await key("ArrowLeft", "ArrowLeft", 37); await delay(750);
  check("T12 con el teclado las flechas mueven el widget", (await calls()).includes("player_widget:move") && (await calls()).includes("player_widget:end"), JSON.stringify(await calls()));

  // ───────── T13 · reproductor-v4: seis formas del widget con letra sincronizada (datos DEMO, letra inventada) ─────────
  const FORMS = { actual: [392, 168, "strip"], pill: [352, 80, "one"], card: [308, 392, "strip"], lyrics: [468, 292, "stage"], disc: [260, 260, "one"], column: [184, 460, "column"] };
  for (const [kind, [w, h, mode]] of Object.entries(FORMS)) {
    await open(`floating=player&cover=1&at=13.2&paused=1&${ui({}, { preset: "liquid", ...tb({ widgetKind: kind, waves: "off" }) })}`, w, h, ".nx-pw .nx-ly");
    const f = await read(`(() => { const n = document.querySelector(".nx-pw").getBoundingClientRect(), ly = document.querySelector(".nx-ly"); const now = ly.querySelector('[data-at="now"]') ?? ly.querySelector(".nx-ly-c") ?? ly.querySelector("svg"); const t = now?.textContent ?? ""; const over = [...document.querySelectorAll(".nx-pw button, .nx-pw .nx-pw-meta b")].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > n.right + 1 || r.bottom > n.bottom + 1 || r.left < n.left - 1); }).map(e => e.className || e.tagName); return { glass: [Math.round(n.left), Math.round(n.top), Math.round(n.width), Math.round(n.height)], mode: ly.dataset.mode, line: t.trim(), lit: ly.querySelectorAll(".nx-ly-w[data-on]").length, play: !!document.querySelector(".nx-pw .nx-cw-play"), dock: !!document.querySelector(".nx-pw-dock"), over }; })()`);
    check(`T13 forma «${kind}»: vidrio ${w - 20} × ${h - 20}, la línea que suena con sus palabras encendidas, controles dentro`, f.glass.join() === [10, 10, w - 20, h - 20].join() && f.mode === mode && /palabra a palabra/.test(f.line) && f.lit >= 1 && f.play && !f.dock && f.over.length === 0, JSON.stringify(f));
    await shot("widget-" + kind, "photo");
  }
  await read(`window.__lg.calls.length = 0`);
  await open(`floating=player&cover=1&lyrics=none&${ui({}, { preset: "liquid", ...tb({ widgetKind: "card", waves: "off" }) })}`, 308, 392, ".nx-pw .nx-ly");
  const none = await read(`document.querySelector(".nx-ly").textContent`);
  check("T13 sin letra, la tarjeta dice dónde se buscó (en «Automático», LRCLIB) y cómo añadirla", /LRCLIB/.test(none) && /archivo \.lrc/.test(none), none);
  check("T13 por defecto la letra se busca sola: archivo .lrc y, si no hay, en línea", (await calls()).includes("taskbar:lyrics:web"), JSON.stringify(await calls()));
  await read(`window.__lg.calls.length = 0`);
  const body = await read(`(() => { const r = document.querySelector(".nx-pw .nx-cw-t").getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; })()`);
  await mm("mousePressed", body.x, body.y); await mm("mouseReleased", body.x, body.y); await delay(150);
  check("T13 un clic en el widget (sin arrastrar) pide la forma siguiente", (await calls()).includes("player_widget:kind") && !(await calls()).includes("player_widget:end"), JSON.stringify(await calls()));
  await read(`document.querySelector(".nx-pw").focus(); window.__lg.calls.length = 0`);
  await key("Enter", "Enter", 13); await delay(150);
  check("T13 Intro en el widget también cambia de forma", (await calls()).includes("player_widget:kind"), JSON.stringify(await calls()));
  await open(`floating=player&cover=1&${ui({}, { preset: "liquid", ...tb({ widgetKind: "card", waves: "off", lyrics: false }) })}`, 308, 392, ".nx-pw .nx-cw-cov");
  check("T13 con «Mostrar la letra: No» no se pide ni se muestra letra", !(await calls()).some((c) => c.startsWith("taskbar:lyrics")) && !/palabra a palabra/.test(await read(`document.querySelector(".nx-ly")?.textContent ?? ""`)));

  // Ajustes: dónde está el reproductor, sacarlo arrastrando, Tormenta y la reacción al ratón.
  await open(`floating=organize&${ui({}, tb())}`, 820, 760, ".nx-organizer");
  // Fallo informado (2026-12-15): el Espacio de trabajo no se podía mover. Se arrastra por su cabecera, como un contenedor.
  await read(`window.__lg.calls.length = 0`);
  const oh = await read(`(() => { const r = document.querySelector(".nx-organizer > .nx-head .nx-title").getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; })()`);
  await mm("mousePressed", oh.x, oh.y); for (let i = 1; i <= 4; i++) { await mm("mouseMoved", oh.x + 15 * i, oh.y + 6 * i); await delay(40); } await mm("mouseReleased", oh.x + 60, oh.y + 24); await delay(200);
  const oc = await calls();
  check("T13 el Espacio de trabajo se mueve arrastrando su cabecera (inicio, movimiento y fin al host)", oc.includes("frame:begin") && oc.includes("frame:update") && oc.includes("frame:end"), JSON.stringify(oc));
  await read(`window.__lg.calls.length = 0`);
  await click(".nx-organizer > .nx-head .nx-tool").catch(() => {}); await delay(100);
  check("T13 el botón Cerrar de la cabecera no inicia un arrastre", !(await calls()).includes("frame:begin"), JSON.stringify(await calls()));
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced"); await delay(300);
  await read(`document.getElementById("look-dock").click()`); await delay(250);
  const opts = await read(`Object.fromEntries(["nx-h-tb-place", "nx-h-tb-pull", "nx-h-tb-waves", "nx-h-tb-pointer"].map(g => [g, [...document.querySelectorAll('[aria-labelledby="' + g + '"] [role=radio]')].map(b => b.textContent)]))`);
  check("T12 Apariencia ofrece En la barra / Widget, Sacarlo arrastrando, Tormenta y la reacción al ratón", opts["nx-h-tb-place"].join() === "En la barra,Widget" && opts["nx-h-tb-pull"].length === 2 && opts["nx-h-tb-waves"].includes("Tormenta") && opts["nx-h-tb-pointer"].join() === "Vidrio líquido,Luz que sigue al ratón", JSON.stringify(opts));
  check("T12 la nota dice que el sonido se analiza en memoria sin grabarse ni enviarse", /analiza en memoria/.test(await read(`document.querySelector(".nx-look-section").textContent`)) && /no lo graba/.test(await read(`document.querySelector(".nx-look-section").textContent`)));
  await radio("nx-h-tb-place", "Widget"); await radio("nx-h-tb-waves", "Tormenta"); await apply();
  const sv = await stored();
  check("T12 Aplicar guarda el widget y Tormenta", sv.playerPlace === "widget" && sv.waves === "storm", JSON.stringify([sv.playerPlace, sv.waves]));
  const v4 = await read(`Object.fromEntries(["nx-h-tb-wkind", "nx-h-tb-lyrics", "nx-h-tb-lysrc"].map(g => [g, [...document.querySelectorAll('[aria-labelledby="' + g + '"] [role=radio]')].map(b => b.textContent)]))`);
  const note = await read(`document.querySelector(".nx-look-section").textContent`);
  check("T13 Apariencia ofrece las seis formas, la letra y su origen («Automático» por defecto avisa de lo que envía y de que Spotify no comparte su letra)", v4["nx-h-tb-wkind"].join() === "Actual,Píldora,Tarjeta,Letra,Portada,Columna" && v4["nx-h-tb-lyrics"].length === 2 && v4["nx-h-tb-lysrc"].join() === "Automático,Solo archivos .lrc" && /Carpeta de letras/.test(note) && /título, el artista, el álbum y la duración/.test(note) && /Spotify/.test(note), JSON.stringify(v4));
  await radio("nx-h-tb-lysrc", "Solo archivos"); await delay(150);
  check("T13 con «Solo archivos .lrc» la nota dice que no se consulta nada en línea", /No se consulta ningún servicio en línea/.test(await read(`document.querySelector(".nx-look-section").textContent`)));
  await radio("nx-h-tb-wkind", "Portada"); await apply();
  const sv4 = await stored();
  check("T13 Aplicar guarda la forma y el origen de la letra", sv4.widgetKind === "disc" && sv4.lyricsSource === "lrc", JSON.stringify([sv4.widgetKind, sv4.lyricsSource]));
}
