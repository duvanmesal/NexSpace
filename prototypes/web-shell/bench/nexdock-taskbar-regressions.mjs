// Regresiones de NexDock Taskbar 1.0: módulos, plan de espacio, estados de aplicaciones (sin depender del color),
// clic activo → minimizar, desbordamiento, reproducción sin datos, sistema real/sin batería, reloj, orientación
// vertical, modo clásico intacto y ajustes (borrador, aplicar, cancelar, restablecer, reemplazo desactivado).
// Edge sin interfaz + agente simulado (bench/liquid-glass.tsx, datos marcados DEMO). Ventanas, GSMTC, iconos reales
// y sistema reales se validan en el piloto aislado con NEXSPACE_TASKBAR_DEMO=1.
export async function taskbar(t) {
  const { read, click, count, open, check, delay, until, calls, key, shot } = t;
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
  await click('[role="tab"][id="tab-look"]');
  await delay(300);
  await read(`document.getElementById("look-taskbar").click()`); await delay(200);
  const replacement = await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-mode"] [role=radio]')].map(b => ({ t: b.textContent, d: b.disabled }))`);
  check("T7 el modo Reemplazo aparece desactivado como «Todavía no disponible»", replacement.some((r) => /Reemplazo/.test(r.t) && /no disponible/i.test(r.t) && r.d), JSON.stringify(replacement));
  check("T7 en modo clásico los ajustes de la barra están desactivados", await read(`document.querySelector(".nx-look-section fieldset").disabled`));
  const setUiBefore = (await calls()).filter((c) => c === "setUi").length;
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-mode"] [role=radio]')].find(b => b.textContent.includes("complementaria")).click()`); await delay(150);
  await read(`document.querySelector('[aria-label="Bajar Inicio y búsqueda"]').click()`); await delay(120);
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-layout"] [role=radio]')].find(b => b.textContent === "Extendida").click()`); await delay(120);
  check("T7 los cambios quedan en borrador hasta Aplicar", (await calls()).filter((c) => c === "setUi").length === setUiBefore && /sin aplicar/.test(await read(`document.querySelector(".nx-look-bar [role=status]").textContent`)));
  await shot("tb-personalizacion-modulos", "photo");
  await read(`[...document.querySelectorAll(".nx-look-bar .nx-btn")].find(b => b.textContent.trim() === "Cancelar").click()`); await delay(150);
  check("T7 Cancelar descarta el borrador (vuelve a clásico)", await read(`document.querySelector(".nx-look-section fieldset").disabled`));
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-tb-mode"] [role=radio]')].find(b => b.textContent.includes("complementaria")).click()`); await delay(150);
  await read(`document.querySelector('[aria-label="Bajar Inicio y búsqueda"]').click()`); await delay(120);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await until(async () => (await calls()).filter((c) => c === "setUi").length === setUiBefore + 1, "Aplicar no guardó.");
  const saved = JSON.parse(await read(`window.__lg.ui().look`)).taskbar;
  check("T7 Aplicar guarda modo y orden en el documento de apariencia", saved.mode === "companion" && saved.modules[0].id === "categories" && saved.modules[1].id === "start", JSON.stringify(saved).slice(0, 200));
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
  await click('[role="tab"][id="tab-look"]'); await delay(300);
  await read(`document.getElementById("look-taskbar").click()`); await delay(200);
  await radio("nx-h-tb-sec", "Sí"); await delay(120);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(100);
  await radio("nx-h-tb-sep", "No"); await delay(900);
  check("T8 un cambio hecho mientras se guarda el anterior no se pierde", /^No$/.test(await checked("nx-h-tb-sep")) && /sin aplicar/.test(await status()), await status());
  await apply(); await delay(600);
  now = await stored();
  check("T8 y se puede aplicar después, con el anterior activo", now.clock.seconds === true && now.separators === false, JSON.stringify([now.clock, now.separators]));
  await open(`floating=organize&agent=dead&${ui({}, tb())}`, 760, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(300);
  await read(`document.getElementById("look-taskbar").click()`); await delay(200);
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
  const white = await read(`(() => { const g = getComputedStyle(document.querySelector(".nx-tb-cover"), "::after").backgroundImage; const a = [...g.matchAll(/rgba\\(7, 10, 18, ([\\d.]+)\\)/g)].map(x => Number(x[1])); const lum = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; const l = Math.min(...a.slice(0, -1)); const px = [7, 10, 18].map(c => lum(255 * (1 - l) + c * l)); const L = .2126 * px[0] + .7152 * px[1] + .0722 * px[2]; return { min: l, controls: a[a.length - 1], ratio: 1.05 / (L + .05), ink: getComputedStyle(document.querySelector(".nx-tb-meta b")).color }; })()`);
  check("T9 sobre una portada blanca el texto mantiene contraste AA (≥ 4,5:1) por el velo", white.ratio >= 4.5 && white.controls >= 0.45 && white.ink === "rgb(255, 255, 255)", JSON.stringify(white));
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

  // ───────── T10 · Ajustes de portada, reemplazo bloqueado y práctica; widget, panel de sistema y separador ─────────
  await open(`floating=organize&${ui({}, tb({ position: "top", height: 72 }))}`, 820, 760, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(300);
  await read(`document.getElementById("look-taskbar").click()`); await delay(250);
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
  check("T10 lo poco frecuente está en Opciones avanzadas, cerradas", await read(`(() => { const d = [...document.querySelectorAll("fieldset .nx-more")][0]; return !d.open && /avanzadas/.test(d.querySelector("summary").textContent) && !!d.querySelector("#nx-h-tb-reserve"); })()`));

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
}
