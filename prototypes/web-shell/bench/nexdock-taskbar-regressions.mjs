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
  check("T2 separadores integrados entre módulos", (await count(".nx-tb-sep")) === mods.length - 1);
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
}
