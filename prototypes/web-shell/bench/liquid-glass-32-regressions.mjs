// Regresiones de Liquid Glass 3.2: altura adaptativa, modo uniforme, cabecera agrupada, paginador con salto
// directo y teclado, iconos Original sin retoques, material (canto y profundidad), organización del escritorio
// con vista previa y deshacer, y modo de tamaño guardado en el documento de apariencia.
// Edge sin interfaz + doble de NexCore (bench/liquid-glass.tsx). El redimensionado real de la ventana, el
// bloqueo y la persistencia en SQLite se validan en el piloto aislado (Tauri/WebView2).

export async function glass32(t) {
  const { read, click, count, open, check, delay, until, calls, key, shot, G } = t;
  const ui = (o, l) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, ...(l ? { look: JSON.stringify({ v: 1, ...l }) } : {}) }));
  const fits = async () => (await calls()).filter((c) => c.startsWith("frame:fit"));

  // ───────── M1 · Altura adaptativa ─────────
  await open(`floating=${G(1)}&n=3&frame=288&${ui({}, { sizing: "adaptive" })}`, 400, 288);
  await until(async () => (await fits()).some((c) => Number(c.split(":")[2]) > 0), "sin petición de ajuste", 4000);
  const few = (await fits()).map((c) => Number(c.split(":")[2])).filter((n) => n > 0).pop();
  check("M1 con 3 elementos el contenedor pide el alto de una fila (≈ 142 px, nunca el marco completo)", few >= 132 && few <= 160, String(few));
  // El quinto elemento abre una fila, no una página (con una ventana que todavía tiene el alto de una).
  await open(`floating=${G(1)}&n=5&${ui({}, { sizing: "adaptive" })}`, 400, 146);
  await until(async () => (await fits()).some((c) => Number(c.split(":")[2]) > 0), "sin petición de ajuste", 4000);
  await delay(300);
  const five = (await fits()).map((c) => Number(c.split(":")[2])).pop();
  check("M1 con 5 elementos pide dos filas y no hay paginador", five > few + 60 && five < few + 110 && (await count(".nx-pager")) === 0 && (await count("[data-tile]")) === 5, `${few} → ${five}`);
  await open(`floating=${G(1)}&n=60&${ui({}, { sizing: "adaptive" })}`, 400, 288);
  await delay(500);
  check("M1 con 60 elementos y pantalla libre pide las 4 filas por defecto y pagina", (await fits()).map((c) => Number(c.split(":")[2])).pop() > 400 && (await count(".nx-pager")) === 1 && (await count("[data-tile]")) === 16);
  await open(`floating=${G(1)}&n=60&room=360&${ui({}, { sizing: "adaptive" })}`, 400, 360);
  await until(async () => (await count(".nx-pager")) === 1, "sin paginador", 4000);
  check("M1 solo pagina cuando la pantalla no da más alto", (await count("[data-tile]")) === 12, String(await count("[data-tile]")));
  const asked = new Set(await fits()).size;
  await click('[data-pager-go="next"]');
  await delay(300);
  check("M1 cambiar de página no pide otra altura", new Set(await fits()).size === asked);
  await open(`floating=${G(1)}&n=3&${ui({}, { sizing: "custom" })}`, 400, 288);
  await delay(300);
  check("M1 en modo personalizado no se ajusta la altura", (await fits()).every((c) => Number(c.split(":")[2]) <= 0), JSON.stringify(await fits()));

  // ───────── M2 · Uniforme: sin tirador ni acciones de tamaño sueltas ─────────
  await open(`floating=${G(1)}&n=12&${ui({}, { sizing: "uniform", frame: "standard" })}`, 400, 288);
  check("M2 en modo uniforme no hay tirador de redimensionado", (await count(".nx-grip")) === 0);
  await open(`floating=${G(1)}&n=12&${ui({}, { sizing: "custom" })}`, 400, 288);
  check("M2 en modo personalizado el tirador sigue disponible", (await count(".nx-grip")) === 1);

  // ───────── M3 · Cabecera, paginador e iconos ─────────
  await open(`floating=${G(1)}&n=60&${ui({})}`, 400, 288);
  const head = await read(`(() => { const t = document.querySelector(".nx-title").getBoundingClientRect(); const g = document.querySelector(".nx-head-actions").getBoundingClientRect(); return { title: t.width, actions: g.width, tools: document.querySelectorAll(".nx-head-actions .nx-tool").length }; })()`);
  check("M3 las acciones secundarias van agrupadas y el título conserva el espacio principal", head.tools === 3 && head.title > head.actions, JSON.stringify(head));
  await open(`floating=${G(1)}&n=200&${ui({}, { iconSize: 64 })}`, 400, 288);
  const pages = await read(`document.querySelectorAll(".nx-pagejump option").length`);
  check("M3 con muchas páginas aparece el salto directo (lista de páginas)", pages > 7, String(pages));
  await read(`(() => { const s = document.querySelector(".nx-pagejump select"); s.value = "5"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await delay(250);
  check("M3 el salto directo lleva a la página elegida", (await read(`document.querySelector(".nx-pagejump select").value`)) === "5");
  await read(`document.querySelector('[data-pager-go="next"]').focus()`);
  await key("End", "End", 35);
  await delay(250);
  check("M3 Fin en el paginador va a la última página", Number(await read(`document.querySelector(".nx-pagejump select").value`)) === pages - 1);
  await key("Home", "Home", 36);
  await delay(250);
  check("M3 Inicio en el paginador vuelve a la primera", (await read(`document.querySelector(".nx-pagejump select").value`)) === "0");
  await open(`floating=${G(1)}&n=12&${ui({}, { iconStyle: "original" })}`, 400, 288);
  const original = await read(`(() => { const a = document.querySelector(".nx-tile > .nx-art"); const cs = getComputedStyle(a); return { filter: cs.filter, bg: cs.backgroundImage, pad: cs.paddingTop, w: a.getBoundingClientRect().width }; })()`);
  check("M3 Original: icono sin sombra, placa ni relleno (el icono tal cual)", original.filter === "none" && original.bg === "none" && original.pad === "0px", JSON.stringify(original));
  await open(`floating=${G(1)}&n=12&${ui({}, { iconStyle: "glass" })}`, 400, 288);
  const glass = await read(`(() => { const a = document.querySelector(".nx-tile > .nx-art"); const cs = getComputedStyle(a); return { bg: cs.backgroundImage, w: a.getBoundingClientRect().width, h: a.getBoundingClientRect().height, fit: cs.objectFit }; })()`);
  check("M3 Glass: placa cuadrada con el icono contenido sin deformar", glass.bg !== "none" && Math.abs(glass.w - glass.h) < 0.5 && glass.fit === "contain", JSON.stringify(glass));
  check("M3 Original y Glass ocupan la misma caja (misma capacidad)", Math.abs(original.w - glass.w) < 0.5, `${original.w} · ${glass.w}`);

  // ───────── M4 · Material ─────────
  await open(`floating=${G(1)}&n=12&${ui({}, { preset: "liquid" })}`, 400, 288);
  const liquid = await read(`(() => { const c = document.querySelector(".nx-card"); const b = getComputedStyle(c, "::before"); return { ring: b.maskComposite || b.webkitMaskComposite || "", padding: b.paddingTop, depth: getComputedStyle(document.documentElement).getPropertyValue("--nx-depth").trim(), min: document.documentElement.dataset.min ?? null }; })()`);
  // 0.3.0-beta.2 · el canto superpuesto y la profundidad ensuciaban los bordes: los tres materiales usan un solo borde (U2).
  // Los acabados minerales (ADR-027) dibujan un solo filo de luz, fino, en lugar del borde: sigue sin profundidad.
  check("M4 Liquid: sin canto superpuesto ni profundidad (bordes limpios)", (liquid.padding === "0px" || (liquid.min !== null && parseFloat(liquid.padding) <= 2)) && liquid.depth === "none", JSON.stringify(liquid));
  await shot("lg32-liquid", "photo");
  await open(`floating=${G(1)}&n=12&${ui({}, { preset: "solid" })}`, 400, 288);
  check("M4 Solid no lleva profundidad ni canto", (await read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-depth").trim()`)) === "none");

  // ───────── M5 · ADR-032: los modos de tamaño y la distribución en columnas pasan a Mi espacio › Escritorio ─────────
  // (la cuadrícula, «Organizar el escritorio» y «Deshacer» los prueba bench/cuadricula-regressions.mjs).
  await open("floating=organize", 520, 640, ".nx-organizer");
  await click("#tab-space"); await click("#tab-desk");
  await until(async () => (await count(".nx-desk-map")) === 1, "sin mapa del escritorio", 3000);
  check("M5 ya no hay modos Uniforme/Adaptativo/Personalizado ni «Igualar tamaños»", (await count('[aria-labelledby="nx-h-sizing"]')) === 0 && (await count('button[data-action="equalize"]')) === 0);
  check("M5 el escritorio muestra los tres contenedores en su sitio", (await count(".nx-desk-map .piece")) === 3, String(await count(".nx-desk-map .piece")));
  check("M5 abrir la pestaña no mueve nada", !(await calls()).includes("layout:arrange"));
  await shot("lg32-organizar-escritorio", "dark");
}
