// Regresiones de la bienvenida inicial: tema, recorrido y repetición. Edge sin interfaz + doble del host.
// El primer arranque de verdad (biblioteca nueva, reinicio, otras ventanas) se valida en el piloto (Test-Bienvenida.mjs).
export async function bienvenida(t) {
  const { page, read, click, count, open, check, delay, calls, key, shot, G } = t;
  const PENDING = encodeURIComponent(JSON.stringify({ look: JSON.stringify({ welcome: "pending" }) }));
  const first = (w = 720, h = 600) => open(`floating=organize&ui=${PENDING}`, w, h, ".nx-organizer");
  const stored = () => read(`JSON.parse(window.__lg.ui().look || "{}")`);
  const says = (sel) => read(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ""`);
  const push = async (text) => { await read(`[...document.querySelectorAll("button")].find(b => !b.hidden && b.textContent.trim() === ${JSON.stringify(text)}).click()`); await delay(350); };
  const esc = async () => { await key("Escape", "Escape", 27); await delay(350); };
  const theme = () => read(`document.documentElement.dataset.theme ?? ""`);
  const focused = () => read(`document.activeElement.textContent.trim() || document.activeElement.getAttribute("aria-label")`);
  const title = () => says(".nx-tour h2");

  // ───────── Cuándo aparece ─────────
  await open("floating=organize", 720, 600, ".nx-organizer");
  check("W1 sin primer inicio no hay bienvenida", (await count(".nx-welcome")) === 0 && (await count(".nx-tab")) === 3);
  await open("floating=dock", 420, 80, ".nx-dock");
  check("W1 NexDock no abre nada si no es el primer inicio", !(await calls()).some((c) => c.includes("organize")));
  await open(`floating=dock&ui=${PENDING}`, 420, 80, ".nx-dock");
  check("W1 en el primer inicio NexDock abre la ventana una vez", (await calls()).filter((c) => c.includes("organize")).length === 1, JSON.stringify(await calls()));
  await first();
  check("W1 el primer inicio muestra la elección de tema", (await count("[data-theme-option]")) === 3 && (await says(".nx-welcome h2")).includes("bienvenida"));
  check("W1 por mostrarse no guarda nada", !(await calls()).includes("setUi"));

  // ───────── Tema ─────────
  check("W2 marca el tema actual", (await read(`document.querySelector('[data-theme-option][aria-checked="true"]').dataset.themeOption`)) === "dark" && (await says(".nx-welcome-bar [role=status]")).includes("el actual"));
  const ink = await read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-ink").trim()`);
  await click('[data-theme-option="light"]');
  await delay(250);
  check("W2 probar un tema lo pinta al momento sin guardarlo", (await read(`getComputedStyle(document.documentElement).getPropertyValue("--nx-ink").trim()`)) !== ink && !(await calls()).includes("setUi"));
  check("W2 dice cuál está seleccionado", /Claro · Liquid Glass.*sin guardar/.test(await says(".nx-welcome-bar [role=status]")), await says(".nx-welcome-bar [role=status]"));
  await shot("w2-tema-claro", "busy");
  await read(`document.querySelector('[data-theme-option="light"]').focus()`);
  await key("ArrowLeft", "ArrowLeft", 37);
  await key("ArrowLeft", "ArrowLeft", 37);
  await key("ArrowLeft", "ArrowLeft", 37);
  await delay(200);
  check("W2 las flechas recorren los temas", (await read(`document.querySelector('[data-theme-option][aria-checked="true"]').dataset.themeOption`)) === "light");
  await push("Continuar");
  const saved = await stored();
  check("W2 «Continuar» guarda el tema y apunta que sigue en NexDock", saved.theme === "light" && saved.welcome === "dock" && (await count("[data-dock-mode]")) === 2, JSON.stringify(saved.welcome));

  // ───────── NexDock ─────────
  const bar = () => says(".nx-welcome-bar [role=status]");
  const mode = () => read(`document.querySelector('[data-dock-mode][aria-checked="true"]').dataset.dockMode`);
  check("W9 marca el modo en uso", (await mode()) === "classic" && /NexDock clásico.*el actual/.test(await bar()));
  check("W9 avisa de que Taskbar es experimental y no sustituye a Windows", /Experimental/.test(await says('[data-dock-mode="companion"]')) && /no sustituye/.test(await says('[data-dock-mode="companion"]')));
  const shots = await read(`[...document.querySelectorAll(".nx-dockshot")].map(b => { const n = b.querySelector("nav").getBoundingClientRect(), r = b.getBoundingClientRect(); return { inert: b.inert, in: n.left >= r.left && n.right <= r.right && n.top >= r.top && n.bottom <= r.bottom, w: n.width, cats: b.querySelectorAll("[data-category]").length, mods: b.querySelectorAll("[data-module]").length }; })`);
  check("W9 las vistas previas son las barras reales, enteras e inertes", shots.length === 2 && shots.every((x) => x.inert && x.in && x.w > 200 && x.cats === 3) && shots[0].mods === 0 && shots[1].mods === 6, JSON.stringify(shots));
  check("W9 la vista previa no llama al agente", !(await calls()).some((c) => c.startsWith("taskbar:")));
  await shot("w9-nexdock", "busy");
  await click('[data-dock-mode="companion"]');
  check("W9 elegir no guarda todavía", (await stored()).taskbar.mode === "classic" && /Taskbar.*sin guardar/.test(await bar()));
  await push("Atrás");
  check("W9 «Atrás» vuelve al tema, ya guardado", /Claro.*el actual/.test(await bar()));
  await push("Continuar");
  check("W9 y al volver conserva el modo elegido", (await mode()) === "companion" && /sin guardar/.test(await bar()));
  await push("Continuar");
  const moded = await stored();
  check("W9 «Continuar» activa Taskbar sin tocar sus demás opciones", moded.taskbar.mode === "companion" && moded.taskbar.overlap === "aside" && moded.taskbar.fullscreen === "hide" && moded.taskbar.reserve === false && moded.theme === "light" && moded.welcome === "offer", JSON.stringify(moded.taskbar));
  check("W2 después ofrece el recorrido", (await count(".nx-welcome-offer")) === 1 && (await focused()) === "Empezar recorrido", await focused());
  await push("Saltar recorrido");
  check("W2 se puede saltar el recorrido y queda por hecha", (await count(".nx-welcome, .nx-tour")) === 0 && (await count(".nx-tab")) === 3 && !("welcome" in (await stored())));
  await click("#tab-settings");
  await click("#set-welcome");
  await delay(250);
  await push("Solo el recorrido");
  for (let i = 0; i < 8; i++) await push("Siguiente");
  check("W9 con Taskbar, el recorrido explica Taskbar", /Taskbar \(experimental\)/.test(await title()) && (await read(`document.getElementById("look-dock").getAttribute("aria-current")`)) === "page", await title());

  // Sin el servicio de Windows no se finge que está activo.
  await open(`floating=organize&agent=dead&ui=${encodeURIComponent(JSON.stringify({ look: JSON.stringify({ welcome: "dock" }) }))}`, 720, 600, ".nx-organizer");
  check("W10 un inicio interrumpido se retoma en NexDock", (await count("[data-dock-mode]")) === 2);
  await click('[data-dock-mode="companion"]');
  await push("Continuar");
  await delay(400);
  check("W10 si no se puede activar, vuelve a clásico, lo explica y deshabilita la opción", (await stored()).taskbar.mode === "classic" && (await stored()).welcome === "dock" && /No se pudo/.test(await says('.nx-welcome [role="alert"]')) && (await read(`document.querySelector('[data-dock-mode="companion"]').disabled`)) && (await mode()) === "classic");
  await shot("w10-sin-agente", "busy");
  await push("Continuar");
  check("W10 y se puede seguir", (await count(".nx-welcome-offer")) === 1);
  await open(`floating=organize&ui=${encodeURIComponent(JSON.stringify({ look: JSON.stringify({ welcome: "offer" }) }))}`, 720, 600, ".nx-organizer");
  check("W10 también se retoma en el recorrido", (await count(".nx-welcome-offer")) === 1);

  await first();
  await click('[data-theme-option="light"]');
  await push("Omitir por ahora");
  const skipped = await stored();
  check("W3 «Omitir» conserva el tema y pasa a NexDock", skipped.theme === "dark" && skipped.profile === "neon" && skipped.welcome === "dock" && (await count("[data-dock-mode]")) === 2);
  await click('[data-dock-mode="companion"]');
  await push("Omitir por ahora");
  check("W3 «Omitir» conserva el modo de NexDock", (await stored()).taskbar.mode === "classic" && (await count(".nx-welcome-offer")) === 1);
  await first();
  await click('[data-theme-option="light"]');
  await esc();
  const left = await stored();
  check("W3 Esc conserva el tema, cierra y NexSpace sigue", left.theme === "dark" && !("welcome" in left) && (await count(".nx-welcome")) === 0 && (await count(".nx-tab")) === 3 && !(await calls()).some((c) => c.includes("dismiss")));
  await first();
  await click('button[aria-label="Cerrar"]');
  await delay(300);
  check("W3 cerrar la ventana también la da por hecha", !("welcome" in (await stored())) && (await calls()).some((c) => c.includes("dismiss")));

  // ───────── Recorrido ─────────
  await first();
  await push("Omitir por ahora");
  await push("Omitir por ahora");
  await push("Empezar recorrido");
  const seen = [];
  for (let i = 0; i < 10; i++) {
    await delay(250);
    seen.push(await title());
    const s = await read(`(() => { const ring = document.querySelector(".nx-tour-ring")?.getBoundingClientRect(), card = document.querySelector(".nx-tour").getBoundingClientRect();
      const b = document.querySelector(".nx-tour .primary").getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return { ring: !!ring && ring.width > 10 && ring.bottom <= innerHeight, over: !!ring && ring.bottom > card.top + 1, reach: !!hit?.closest(".nx-tour .primary"), bottom: b.bottom <= innerHeight, focus: document.activeElement.textContent.trim() }; })()`);
    check(`W4 paso «${seen[i]}»: destaca, no tapa y el foco queda en avanzar`, s.ring && !s.over && s.reach && s.bottom && s.focus === (i === 9 ? "Finalizar" : "Siguiente"), JSON.stringify(s));
    if (i === 1) check("W4 marca el botón que explica", (await read(`localStorage.getItem("nx-tour-spot")`)).startsWith("group.options:"));
    if (i === 3) await shot("w4-recorrido-tamano", "busy");
    if (i === 8) await shot("w4-recorrido-nexdock", "busy");
    if (i < 9) await push("Siguiente");
  }
  check("W4 recorre los diez pasos", seen.join() === "Contenedores,Añadir archivos y carpetas,Abrir y seleccionar,Cuadrícula y tamaño,Categorías,Perfiles,Búsqueda,Apariencia,NexDock clásico,Ajustes", seen.join());
  await push("Anterior");
  check("W4 «Anterior» vuelve", (await title()) === "NexDock clásico");
  await push("Siguiente");
  await push("Finalizar");
  check("W4 «Finalizar» lo cierra y quita el marco", (await count(".nx-tour, .nx-tour-ring")) === 0 && (await read(`localStorage.getItem("nx-tour-spot")`)) === null);

  await click("#set-welcome");
  await push("Solo el recorrido");
  check("W5 se puede repetir solo el recorrido", (await title()) === "Contenedores" && (await read(`localStorage.getItem("nx-tour-spot")`)).startsWith("group:"));
  await click(".nx-ws-profile");
  await delay(350);
  check("W5 si se abre otro apartado, el recorrido lo sigue", (await title()) === "Perfiles");
  await page.send("Emulation.setDeviceMetricsOverride", { width: 460, height: 420, deviceScaleFactor: 1, mobile: false });
  await delay(500);
  const fit = await read(`(() => { const r = document.querySelector(".nx-tour-ring").getBoundingClientRect(), x = document.querySelector(".nx-ws-profile").getBoundingClientRect(), b = document.querySelector(".nx-tour .primary").getBoundingClientRect(); return { near: Math.abs(r.x + 2 - x.x) < 2 && Math.abs(r.width - 4 - x.width) < 2, reach: b.bottom <= innerHeight && b.right <= innerWidth, wide: document.documentElement.scrollWidth <= innerWidth }; })()`);
  check("W5 al cambiar el tamaño el marco sigue al control y los botones caben", fit.near && fit.reach && fit.wide, JSON.stringify(fit));
  await shot("w5-recorrido-estrecho", "busy");
  await esc();
  check("W5 Esc cierra el recorrido, no la ventana", (await count(".nx-tour")) === 0 && !(await calls()).some((c) => c.includes("dismiss")));

  // ───────── Repetir desde Configuración; un tema guardado se respeta ─────────
  await open(`floating=organize&ui=${encodeURIComponent(JSON.stringify({ look: JSON.stringify({ v: 1, theme: "light", preset: "frosted", opacity: 70 }) }))}`, 720, 600, ".nx-organizer");
  await click("#tab-settings");
  await click("#set-welcome");
  await delay(300);
  await push("Volver a ver la bienvenida");
  check("W6 «Volver a ver la bienvenida» parte del tema guardado", /Claro · Frosted Glass.*el actual/.test(await says(".nx-welcome-bar [role=status]")), await says(".nx-welcome-bar [role=status]"));
  await push("Continuar");
  check("W6 continuar sin elegir no escribe nada", !(await calls()).includes("setUi"));
  check("W6 ni siquiera al pasar de paso", (await count("[data-dock-mode]")) === 2);
  await push("Omitir por ahora");
  await push("Saltar recorrido");
  await push("Volver a ver la bienvenida");
  await click('[data-theme-option="dark"]');
  await push("Continuar");
  const again = await stored();
  check("W6 elegir solo cambia el tema y conserva el resto", again.theme === "dark" && again.preset === "frosted" && again.opacity === 70);

  // ───────── Marco en otras ventanas ─────────
  await open(`floating=${G(1)}&n=6`, 400, 300);
  const mark = (v) => read(`window.dispatchEvent(new StorageEvent("storage", { key: "nx-tour-spot", newValue: ${JSON.stringify(v)} }))`).then(() => delay(100));
  const outlined = () => read(`getComputedStyle(document.querySelector(".nx-card")).outlineStyle === "solid"`);
  await mark("group:1");
  const on = await outlined();
  await mark("dock:1");
  check("W7 un contenedor se marca solo cuando se habla de contenedores", on && !(await outlined()));
  await mark("group.options:1");
  check("W7 y resalta su botón «Opciones»", (await read(`getComputedStyle(document.querySelector('button[aria-label="Opciones"]')).outlineStyle`)) === "solid");

  // ───────── Movimiento reducido y etiquetas ─────────
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await first();
  const still = await read(`document.getAnimations().filter(a => a.effect.getTiming().duration > 1).length`);
  check("W8 con movimiento reducido no hay animaciones", still === 0, String(still));
  const unnamed = await read(`[...document.querySelectorAll("button")].filter(b => !(b.getAttribute("aria-label") || b.textContent.trim())).length`);
  check("W8 todos los botones tienen nombre", unnamed === 0);
  await page.send("Emulation.setEmulatedMedia", { features: [] });
  for (const [w, h] of [[720, 600], [450, 420]]) {
    await first(w, h);
    const ok = await read(`(() => { const b = [...document.querySelectorAll(".nx-welcome-bar button")].map(x => x.getBoundingClientRect()); return b.every(r => r.right <= innerWidth && r.bottom <= innerHeight) && document.documentElement.scrollWidth <= innerWidth; })()`);
    check(`W8 «Continuar» y «Omitir» se ven a ${w}×${h}`, ok);
    await shot(`w8-bienvenida-${w}`, "busy");
    await push("Omitir por ahora");
    const fitted = await read(`(() => { const b = [...document.querySelectorAll(".nx-welcome-bar button")].map(x => x.getBoundingClientRect()), p = document.querySelector(".nx-panelbody"); return b.length === 3 && b.every(r => r.right <= innerWidth && r.bottom <= innerHeight) && p.scrollWidth <= p.clientWidth && p.clientHeight > 120; })()`);
    check(`W8 el paso de NexDock cabe a ${w}×${h}`, fitted);
    await shot(`w8-nexdock-${w}`, "busy");
  }
}
