// Registros (plan R2, docs/phase-4/PLAN_REGISTROS_Y_REPORTES.md): pestaña del Espacio de trabajo con el registro común.
// Datos simulados: bench/liquid-glass.tsx crea 2400 líneas inventadas al abrir y una más por cada lectura en vivo.
export async function registros(t) {
  const { read, click, open, check, delay, until, calls, key, type } = t;
  const rows = () => read(`document.querySelectorAll(".nx-logs-row").length`);
  const status = () => read(`document.getElementById("nx-logs-status").textContent`);
  const total = async () => Number((await status()).match(/de (\d+) líneas/)?.[1] ?? 0);
  const shown = async () => Number((await status()).match(/^(\d+) de/)?.[1] ?? 0);
  const chip = (group, name) => read(`[...document.querySelectorAll('.nx-logs-chips[aria-label="${group}"] .nx-logs-chip')].find(b => b.textContent.startsWith(${JSON.stringify(name)})).click()`);

  await open(`floating=organize`, 900, 760, ".nx-organizer");
  check("R2 el Espacio de trabajo tiene la pestaña Registros", await read(`!!document.getElementById("tab-settings")`));
  await click("#tab-settings"); await click("#tab-logs");
  await until(async () => (await read(`!!document.getElementById("nx-logs-status")`)) && (await total()) >= 2400, "Registros no cargó.", 5000);
  check("R2 al abrir lee el final del archivo (2400 líneas simuladas)", (await calls()).includes("logs_read:all") && (await total()) >= 2400, await status());
  check("R2 la lista es virtual: miles de líneas, pocas filas en la página", (await rows()) < 90, String(await rows()));
  const firstRow = await read(`document.querySelector(".nx-logs-row").getAttribute("aria-posinset")`);
  check("R2 lo más reciente va primero y cada fila dice su posición", firstRow === "1" && (await read(`document.querySelector(".nx-logs-list").getAttribute("role")`)) === "listbox");

  // En vivo: llegan líneas nuevas sin recargar.
  const before = await total();
  await until(async () => (await total()) > before, "No llegaron líneas en vivo.", 4000);
  check("R2 en vivo llegan líneas nuevas cada segundo", (await calls()).includes("logs_read:after") && /En vivo/.test(await status()), await status());

  // Quien lee líneas antiguas no pierde el sitio cuando llegan nuevas arriba.
  await read(`document.querySelector(".nx-logs-list").scrollTop = 600`); await delay(100);
  const under = await read(`(() => { const l = document.querySelector(".nx-logs-list"); const y = l.scrollTop; return [...document.querySelectorAll(".nx-logs-row")].find(r => parseFloat(r.style.transform.match(/translateY\\(([\\d.]+)px/)[1]) >= y).querySelector("time").getAttribute("datetime"); })()`);
  const pos = await read(`document.querySelector(".nx-logs-list").scrollTop`);
  await until(async () => (await read(`document.querySelector(".nx-logs-list").scrollTop`)) > pos, "La lista no se desplazó con las líneas nuevas.", 4000);
  const still = await read(`(() => { const l = document.querySelector(".nx-logs-list"); const y = l.scrollTop; return [...document.querySelectorAll(".nx-logs-row")].find(r => parseFloat(r.style.transform.match(/translateY\\(([\\d.]+)px/)[1]) >= y).querySelector("time").getAttribute("datetime"); })()`);
  check("R2 al llegar líneas nuevas, la que se estaba leyendo sigue en el mismo sitio", still === under, JSON.stringify([under, still]));
  await read(`document.querySelector(".nx-logs-list").scrollTop = 0`);

  // Pausa: no se mueve la lista, cuenta lo que espera y al reanudar lo añade.
  await click("#nx-logs-pause");
  const frozen = await total();
  await until(async () => /Reanudar \(\d+ nuevas\)/.test(await read(`document.getElementById("nx-logs-pause").textContent`)), "La pausa no contó líneas nuevas.", 4000);
  check("R2 en pausa la lista no cambia y el botón cuenta las líneas que esperan", (await total()) === frozen && (await read(`document.getElementById("nx-logs-pause").getAttribute("aria-pressed")`)) === "true", await status());
  await click("#nx-logs-pause"); await delay(150);
  check("R2 al reanudar se añaden las líneas que esperaban", (await total()) > frozen && /En vivo/.test(await status()), await status());

  // Filtros: nivel, parte y texto.
  for (const n of ["Avisos", "Información", "Detalle"]) await chip("Niveles", n);
  await delay(150);
  const lv = await read(`[...new Set([...document.querySelectorAll(".nx-logs-row")].map(r => r.dataset.lvl))]`);
  check("R2 el filtro de nivel deja solo los errores", lv.length === 1 && lv[0] === "error", JSON.stringify(lv));
  const errorsCount = await read(`[...document.querySelectorAll('.nx-logs-chips[aria-label="Niveles"] .nx-logs-chip')][0].querySelector(".nx-logs-count").textContent`);
  check("R2 cada nivel dice cuántas líneas tiene", Number(errorsCount) > 0, errorsCount);
  await chip("Partes de NexSpace", "Barra"); await chip("Partes de NexSpace", "NexCore"); await delay(150);
  const parts = await read(`[...new Set([...document.querySelectorAll(".nx-logs-row .nx-logs-part")].map(e => e.textContent))]`);
  check("R2 el filtro de parte quita la Barra y NexCore", parts.length === 1 && parts[0] === "Interfaz", JSON.stringify(parts));
  await chip("Partes de NexSpace", "Barra"); await chip("Partes de NexSpace", "NexCore");
  await read(`document.querySelector('.nx-logs input[aria-label="Filtrar registros"]').focus()`);
  await type("COMEXCEPTION");
  const evs = await read(`[...new Set([...document.querySelectorAll(".nx-logs-row .nx-logs-ev")].map(e => e.textContent))]`);
  check("R2 el filtro de texto busca también en los datos y no distingue mayúsculas", evs.length === 1 && evs[0] === "taskbar.fail", JSON.stringify(evs));
  await click('.nx-logs .nx-search .nx-tool');
  for (const n of ["Avisos", "Información", "Detalle"]) await chip("Niveles", n);
  await delay(150);

  // Teclado y detalle.
  await read(`document.querySelector(".nx-logs-list").focus()`);
  await key("ArrowDown", "ArrowDown", 40); await key("ArrowDown", "ArrowDown", 40);
  const active = await read(`document.querySelector(".nx-logs-list").getAttribute("aria-activedescendant")`);
  const detail = await read(`document.querySelector(".nx-logs-detail").textContent`);
  check("R2 con las flechas se elige una línea y se ven todos sus datos", active === "nx-log-1" && /Evento/.test(detail) && /Parte/.test(detail), JSON.stringify([active, detail.slice(0, 80)]));
  await key("End", "End", 35);
  const end = await read(`document.querySelector(".nx-logs-list").getAttribute("aria-activedescendant")`);
  check("R2 Fin va a la línea más antigua y la muestra", end === `nx-log-${(await shown()) - 1}` && (await read(`!!document.getElementById(${JSON.stringify(end)})`)), end);
  await key("c", "KeyC", 67, 2);
  await until(async () => /Línea copiada/.test(await read(`document.querySelector(".nx-toasts")?.textContent ?? ""`)), "Ctrl+C no copió.", 2000).catch(() => {});
  check("R2 Ctrl+C copia la línea elegida", /Línea copiada/.test(await read(`document.querySelector(".nx-toasts")?.textContent ?? ""`)));

  // Registro detallado y carpeta.
  await read(`window.__lg.calls.length = 0`);
  await click("#nx-logs-verbose"); await delay(200);
  check("R2 «Activar 30 min» enciende el registro detallado y dice hasta cuándo", (await calls()).includes("logs_verbose:30") && /activo hasta las/.test(await read(`document.querySelector(".nx-logs-verbose").textContent`)), JSON.stringify(await calls()));
  await click("#nx-logs-verbose"); await delay(200);
  check("R2 «Desactivar» lo apaga", (await calls()).includes("logs_verbose:0") && /desactivado/.test(await read(`document.querySelector(".nx-logs-verbose").textContent`)));
  await read(`[...document.querySelectorAll(".nx-logs-bar .nx-btn")].find(b => b.textContent.includes("Abrir carpeta")).click()`); await delay(150);
  check("R2 «Abrir carpeta» pide al host abrir la carpeta de registros", (await calls()).includes("logs_folder"));

  const unnamed = await read(`[...document.querySelectorAll(".nx-logs button, .nx-logs input")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title)).length`);
  check("R2 todos los controles de Registros tienen nombre accesible", unnamed === 0, String(unnamed));
  check("R2 la pestaña explica que los registros no salen del equipo y que se quitan rutas y correos", /no se envían a ningún sitio/.test(await read(`document.querySelector(".nx-logs-privacy").textContent`)) && /<ruta>/.test(await read(`document.querySelector(".nx-logs-privacy").textContent`)));
  check("R2 las rutas de los mensajes ya llegan sustituidas", (await read(`document.querySelector(".nx-logs").textContent`)).includes("<ruta>") || (await read(`[...document.querySelectorAll(".nx-logs-row .nx-logs-msg")].some(e => e.textContent.includes("<ruta>"))`)));

  // Tamaño con el que se abre en el piloto (720 × 600): el mensaje conserva sitio (fallo visto en la captura real).
  await open(`floating=organize&logs=quiet`, 720, 600, ".nx-organizer");
  await click("#tab-settings"); await click("#tab-logs");
  await until(async () => (await read(`document.querySelectorAll(".nx-logs-row").length`)) > 0, "Registros no cargó a 720 px.", 5000);
  const msgW = await read(`Math.round(document.querySelector(".nx-logs-row .nx-logs-msg").getBoundingClientRect().width)`);
  check("R2 a 720 px el mensaje de cada línea tiene sitio para leerse", msgW >= 120, String(msgW));
  await t.shot("registros-720");
  // Ventana estrecha: el detalle pasa debajo de la lista.
  await open(`floating=organize&logs=quiet`, 600, 720, ".nx-organizer");
  await click("#tab-settings"); await click("#tab-logs");
  await until(async () => (await read(`document.querySelectorAll(".nx-logs-row").length`)) > 0, "Registros no cargó en ventana estrecha.", 5000);
  const cols = await read(`getComputedStyle(document.querySelector(".nx-logs-main")).gridTemplateColumns.split(" ").length`);
  const overflow = await read(`document.querySelector(".nx-logs").scrollWidth <= document.querySelector(".nx-logs").clientWidth + 1`);
  check("R2 en una ventana estrecha el detalle pasa debajo y nada se sale de lado", cols === 1 && overflow, JSON.stringify([cols, overflow]));
  await t.shot("registros-estrecha");

  // ───────── Informar de un problema (plan R3) ─────────
  // Ajustes con rutas y nombres personales inventados: nada de eso puede llegar al paquete.
  const look = JSON.stringify({ v: 1, accent: "#ff00aa", taskbar: { mode: "companion", lyricsFolder: "C:\\Users\\Ana\\Letras", pinned: [{ path: "C:\\Users\\Ana\\Juego\\juego.exe", name: "Juego de Ana" }] } });
  const withUi = "ui=" + encodeURIComponent(JSON.stringify({ look }));
  await open(`floating=organize&logs=quiet&${withUi}`, 900, 760, ".nx-organizer");
  await click("#tab-settings"); await click("#tab-logs");
  await until(async () => (await read(`!!document.getElementById("nx-logs-report")`)), "Sin botón de informe.", 5000);
  await click("#nx-logs-report"); await delay(150);
  const form = await read(`({ label: !!document.querySelector(".nx-report textarea")?.labels?.length, legend: document.querySelector(".nx-report legend")?.textContent, options: [...document.querySelectorAll(".nx-report-when input[type=radio]")].map(i => i.parentElement.textContent.trim()) })`);
  check("R3 «Informar de un problema» pide qué pasó (campo con etiqueta) y cuándo", form.label && form.legend === "¿Cuándo pasó?" && form.options.join() === "Hace unos minutos,Hace un cuarto de hora,Hace una hora,Otra hora", JSON.stringify(form));
  await read(`[...document.querySelectorAll(".nx-report-when input")][3].click()`); await delay(100);
  check("R3 «Otra hora» muestra un campo de fecha y hora", await read(`!!document.querySelector(".nx-report-date")`));
  await read(`[...document.querySelectorAll(".nx-report-when input")][1].click()`); await delay(100);
  await read(`document.querySelector(".nx-report textarea").focus()`);
  await type("Al devolver el reproductor a NexDock desapareció.");
  await read(`window.__lg.calls.length = 0`);
  const sent = Date.now();
  await click("#nx-report-preview");
  await until(async () => (await read(`document.querySelectorAll(".nx-report-file").length`)) === 4, "Sin vista previa.", 4000);
  const asked = await read(`window.__lg.report`);
  const span = asked.to - asked.from, middle = (asked.from + asked.to) / 2;
  check("R3 la vista previa pide 10 minutos antes y después de la hora elegida (hace un cuarto de hora)", span === 20 * 60_000 && Math.abs(middle - (sent - 15 * 60_000)) < 5000, JSON.stringify([span, sent - middle]));
  const settingsText = JSON.stringify(asked.settings);
  check("R3 los ajustes del paquete no llevan rutas, nombres de apps ni colores elegidos", !/Ana|Letras|juego|ff00aa|C:/i.test(settingsText) && /"pinnedApps":1/.test(settingsText) && /"lyricsFolderChosen":true/.test(settingsText), settingsText.slice(0, 200));
  const files = await read(`[...document.querySelectorAll(".nx-report-file summary")].map(s => s.textContent)`);
  check("R3 la vista previa enseña los cuatro archivos y qué lleva cada uno", /descripcion\.txt.*tu descripción/.test(files[0]) && /registro\.jsonl · 12 líneas/.test(files[1]) && /sistema\.json.*WebView2 143.*1 monitor/.test(files[2]) && /ajustes\.json/.test(files[3]), JSON.stringify(files));
  check("R3 la descripción se ve tal cual y la nota dice que no se envía nada", /desapareció/.test(await read(`document.querySelector(".nx-report-file pre").textContent`)) && /No se envía nada/.test(await read(`document.querySelector(".nx-report-preview").textContent`)));
  await click("#nx-report-create");
  await until(async () => /Paquete creado/.test(await read(`document.querySelector(".nx-report").textContent`)), "No se creó el paquete.", 4000);
  const made = await read(`window.__lg.created`);
  check("R3 «Crear paquete» escribe lo que se vio (mismo token) con la descripción", made.token === "demo-token" && /desapareció/.test(made.description) && /NexSpace-informe-20261216-131500\.zip/.test(await read(`document.querySelector(".nx-report-done").textContent`)), JSON.stringify(made));
  await read(`[...document.querySelectorAll(".nx-report-done .nx-btn")].find(b => b.textContent.includes("Explorador")).click()`); await delay(150);
  check("R3 «Mostrar en el Explorador» pide al host señalar el paquete", (await calls()).includes("report_reveal"));
  const unnamedR = await read(`[...document.querySelectorAll(".nx-report button, .nx-report input, .nx-report textarea")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)).length`);
  check("R3 todos los controles del informe tienen nombre accesible", unnamedR === 0, String(unnamedR));
  await read(`[...document.querySelectorAll(".nx-report-done .nx-btn")].find(b => b.textContent.includes("Volver")).click()`); await delay(200);
  check("R3 «Volver a Registros» vuelve a la lista", await read(`!!document.querySelector(".nx-logs-list") && !document.querySelector(".nx-report")`));
  await t.shot("registros-informe-hecho");

  // Cerrar el selector de carpeta no crea nada ni pierde la vista previa.
  await open(`floating=organize&logs=quiet&pick=cancel`, 900, 760, ".nx-organizer");
  await click("#tab-settings"); await click("#tab-logs");
  await until(async () => (await read(`!!document.getElementById("nx-logs-report")`)), "Sin botón de informe.", 5000);
  await click("#nx-logs-report"); await delay(150);
  await click("#nx-report-preview");
  await until(async () => (await read(`document.querySelectorAll(".nx-report-file").length`)) === 4, "Sin vista previa.", 4000);
  await t.shot("registros-informe-vista-previa");
  await click("#nx-report-create"); await delay(300);
  check("R3 si no se elige carpeta, no hay paquete, se avisa y la vista previa sigue", (await read(`document.querySelectorAll(".nx-report-file").length`)) === 4 && /No se creó el paquete/.test(await read(`document.querySelector(".nx-toasts")?.textContent ?? ""`)));
}
