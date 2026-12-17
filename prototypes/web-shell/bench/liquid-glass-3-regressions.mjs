// Regresiones de Liquid Glass 3.1: presets, tema claro, panel Apariencia (borrador, aplicar, cancelar,
// restablecer, cierre con cambios), herencia por contenedor, NexDock independiente, perfiles visuales,
// iconografía, etiquetas y capacidad. Edge sin interfaz + doble de NexCore (bench/liquid-glass.tsx).
// Lo que NO se puede comprobar aquí: el acrílico real de Windows (sin DWM) y la persistencia en SQLite
// (cubierta por las pruebas .NET de UiPreferences y por el piloto aislado).

const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [hi, lo] = lum(a) > lum(b) ? [lum(a), lum(b)] : [lum(b), lum(a)]; return (hi + 0.05) / (lo + 0.05); };
const parse = (text) => { const m = /rgba?\(([^)]+)\)/.exec(text); if (!m) { let h = text.trim().slice(1); if (h.length === 3) h = [...h].map((c) => c + c).join(""); const n = parseInt(h, 16); return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], a: 1 }; } const p = m[1].split(",").map(Number); return { rgb: [p[0], p[1], p[2]], a: p[3] ?? 1 }; };
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export async function glass3(t) {
  const { page, read, click, count, open, check, delay, until, calls, key, shot, G } = t;
  const look = (o) => JSON.stringify({ v: 1, ...o });
  const ui = (o, l) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, ...(l ? { look: look(l) } : {}) }));
  const v = (name, sel = ":root") => read(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).getPropertyValue(${JSON.stringify(name)}).trim()`);
  const data = (k) => read(`document.documentElement.dataset[${JSON.stringify(k)}] ?? null`);

  // ───────── L1 · Cinco presets distintos y medibles ─────────
  const sig = {};
  for (const preset of ["liquid", "frosted", "fluent", "minimal", "solid"]) {
    await open(`floating=${G(1)}&n=12&${ui({}, { preset })}`);
    sig[preset] = { wash: await v("--nx-wash"), radius: await v("--nx-r-card"), refl: await v("--nx-glass-reflection"), border: await v("--nx-glass-border"), lift: await v("--nx-control-lift"), preset: await data("preset") };
    await shot("lg31-preset-" + preset, "photo");
  }
  const keys = Object.keys(sig);
  const differences = keys.flatMap((a, i) => keys.slice(i + 1).map((b) => [a, b, ["wash", "radius", "refl", "border", "lift"].filter((k) => sig[a][k] !== sig[b][k]).length]));
  check("L1 cada preset se aplica a la ventana (data-preset)", keys.every((k) => sig[k].preset === k), JSON.stringify(keys.map((k) => sig[k].preset)));
  check("L1 los cinco presets difieren en al menos 3 de superficie, radio, reflejo, borde y controles", differences.every(([, , n]) => n >= 3), JSON.stringify(differences));
  check("L1 Solid es opaco y Liquid es más translúcido que Frosted", parse(sig.solid.wash).a === 1 && parse(sig.liquid.wash).a <= parse(sig.frosted.wash).a, `${sig.liquid.wash} · ${sig.frosted.wash} · ${sig.solid.wash}`);

  // ───────── L2 · Tema claro y legibilidad medida sobre el fondo más desfavorable ─────────
  for (const theme of ["dark", "light"]) {
    for (const preset of ["liquid", "frosted", "fluent", "minimal", "solid"]) {
      await open(`floating=${G(1)}&n=12&${ui({}, { preset, theme, opacity: 20 })}`);
      const wash = parse(await v("--nx-wash"));
      const ink = parse(await v("--nx-ink"));
      const surface = mixc(theme === "dark" ? [255, 255, 255] : [0, 0, 0], wash.rgb, wash.a);
      let weak = ratio(mixc(surface, ink.rgb, parse(await v("--nx-ink-3")).a), surface);
      // Los acabados minerales (ADR-027) pintan su propio vidrio con una opacidad mínima: se mide la ventana real,
      // con un fondo blanco detrás, en la caja de la etiqueta (el píxel más claro manda).
      if (await data("min")) {
        const box = await read(`(() => { document.documentElement.style.background = "#fff"; const n = document.querySelector(".nx-name"); n.style.setProperty("color", "transparent", "important"); const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
        const png = await page.send("Page.captureScreenshot", { format: "png", clip: { x: box.x, y: box.y, width: Math.max(1, box.w), height: Math.max(1, box.h), scale: 1 } });
        const ink3 = parse(await v("--nx-ink-3"));
        weak = await read(`new Promise(ok => { const i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data;
          const lin = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, L = (r, g, b) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b); const ink = ${JSON.stringify(ink3.rgb)}, a = ${ink3.a}; let worst = 99;
          for (let p = 0; p < d.length; p += 4) { const bg = [d[p], d[p + 1], d[p + 2]], fg = bg.map((v, k) => v + (ink[k] - v) * a), hi = Math.max(L(...fg), L(...bg)), lo = Math.min(L(...fg), L(...bg)); worst = Math.min(worst, (hi + .05) / (lo + .05)); } ok(worst); }; i.src = "data:image/png;base64,${png.data}"; })`);
        await read(`(() => { document.documentElement.style.background = ""; document.querySelector(".nx-name").style.removeProperty("color"); })()`);
      }
      const label = await read(`(() => { const n = document.querySelector(".nx-name"); return getComputedStyle(n).color; })()`);
      check(`L2 ${theme} · ${preset}: texto secundario ≥ 4,5:1 aun con opacidad 20 % (compensada)`, weak >= 4.5, weak.toFixed(2) + " · " + label);
    }
  }
  await open(`floating=${G(1)}&n=12&${ui({}, { theme: "light" })}`);
  await shot("lg31-tema-claro", "light");
  check("L2 el tema claro usa tinta oscura y color-scheme claro", (await v("--nx-ink")) === "#142033" && (await read(`document.documentElement.style.colorScheme`)) === "light");
  await open(`floating=${G(1)}&n=12&${ui({}, { theme: "dark" })}`);
  await shot("lg31-tema-oscuro", "dark");
  // Matriz de fondos exigida: oscuro, claro, fotografía y contraste alto, en los dos temas.
  for (const theme of ["dark", "light"]) {
    await open(`floating=${G(1)}&n=12&${ui({}, { theme })}`);
    for (const backdrop of ["dark", "light", "photo", "contrast"]) await shot(`lg31-fondo-${theme === "dark" ? "oscuro" : "claro"}-${backdrop}`, backdrop);
  }
  for (const preset of ["frosted", "fluent", "minimal", "solid"]) {
    await open(`floating=${G(1)}&n=12&${ui({}, { preset, theme: "light" })}`);
    await shot("lg31-preset-claro-" + preset, "photo");
  }

  // ───────── L3 · Iconografía, etiquetas y capacidad ─────────
  const artBox = () => read(`(() => { const a = document.querySelector(".nx-tile > .nx-art"); const s = getComputedStyle(a); return { pad: parseFloat(s.paddingTop), bg: s.backgroundImage, filter: s.filter, w: a.getBoundingClientRect().width }; })()`);
  await open(`floating=${G(1)}&n=12&${ui({}, { iconStyle: "glass" })}`);
  const glass = await artBox();
  await shot("lg31-iconos-glass", "photo");
  await open(`floating=${G(1)}&n=12&${ui({}, { iconStyle: "original" })}`);
  const original = await artBox();
  await shot("lg31-iconos-original", "photo");
  await open(`floating=${G(1)}&n=12&${ui({}, { iconStyle: "minimal" })}`);
  const minimal = await artBox();
  await shot("lg31-iconos-minimal", "photo");
  check("L3 Glass pone el icono original sobre una placa (relleno y fondo)", glass.pad > 0 && glass.bg !== "none", JSON.stringify(glass));
  check("L3 Original no añade placa", original.pad === 0 && original.bg === "none", JSON.stringify(original));
  check("L3 Minimal no tiene placa ni sombra", minimal.pad === 0 && minimal.filter === "none", JSON.stringify(minimal));
  const perPage = async (iconSize) => {
    await open(`floating=${G(1)}&n=60&${ui({}, { iconSize })}`, 386, 272);
    const r = await read(`(() => { const area = document.querySelector(".nx-items").getBoundingClientRect(); const tiles = [...document.querySelectorAll("[data-tile]")]; return { n: tiles.length, out: tiles.filter(t => { const b = t.getBoundingClientRect(); return b.right > area.right + 0.5 || b.bottom > area.bottom + 0.5 || b.left < area.left - 0.5; }).length, art: getComputedStyle(document.documentElement).getPropertyValue("--nx-art").trim() }; })()`);
    return r;
  };
  const sizes = {};
  for (const s of [32, 40, 48, 64]) sizes[s] = await perPage(s);
  check("L3 tamaños 32/40/48/64 aplican el tamaño de icono", [32, 40, 48, 64].every((s) => sizes[s].art === s + "px"), JSON.stringify(sizes));
  check("L3 a mayor icono, menos elementos por página y ninguno desbordado", sizes[32].n >= sizes[48].n && sizes[48].n >= sizes[64].n && Object.values(sizes).every((x) => x.out === 0 && x.n >= 1), JSON.stringify(sizes));
  // Etiquetas de dos líneas: la caja debe medir al menos su contenido (si se encoge, recorta p, g, y).
  const clipped = {};
  for (const density of ["compact", "comfortable", "large"])
    for (const iconSize of ["auto", 32, 64]) {
      await open(`floating=${G(1)}&n=12&${ui({}, { density, iconSize })}`, 386, 272);
      // Además de la caja, la tinta: posición del trazo descendente de la última línea con las métricas reales de
      // la fuente (canvas), frente al borde inferior visible de la etiqueta (caja de relleno).
      clipped[density + "/" + iconSize] = await read(`(() => {
        const ctx = document.createElement("canvas").getContext("2d");
        return [...document.querySelectorAll(".nx-tile .nx-name")].filter((n) => {
          const s = getComputedStyle(n), b = n.getBoundingClientRect();
          ctx.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily;
          const m = ctx.measureText("gjpqy"), lh = parseFloat(s.lineHeight);
          const lines = Math.round((b.height - parseFloat(s.paddingBottom)) / lh);
          const baseline = (lines - 1) * lh + (lh - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
          const ink = b.top + baseline + m.actualBoundingBoxDescent;
          return n.scrollHeight > Math.ceil(b.height) + 0.5 || !(ink <= b.bottom + 0.25) || b.bottom - parseFloat(s.paddingBottom) > n.closest(".nx-tile").getBoundingClientRect().bottom + 0.5;
        }).map((n) => n.textContent);
      })()`);
    }
  check("L3 ninguna etiqueta recorta trazos descendentes ni sale de su celda (3 densidades × 3 tamaños)", Object.values(clipped).every((x) => x.length === 0), JSON.stringify(clipped));
  await open(`floating=${G(1)}&n=12&${ui({}, { labels: "hidden" })}`);
  const hidden = await read(`(() => { const n = document.querySelector(".nx-tile .nx-name"); const t = n.closest("[data-tile]"); return { w: n.getBoundingClientRect().width, title: t.title, name: n.textContent.trim().length > 0 }; })()`);
  check("L3 etiquetas ocultas: invisibles, pero con nombre accesible y descripción emergente", hidden.w <= 1 && hidden.title.length > 0 && hidden.name, JSON.stringify(hidden));
  await open(`floating=${G(1)}&n=12&${ui({}, { labels: "hover" })}`);
  const hover = await read(`getComputedStyle(document.querySelector(".nx-tile .nx-name")).opacity`);
  check("L3 etiquetas al pasar el cursor: ocultas en reposo", Number(hover) === 0, hover);
  await open(`floating=${G(1)}&n=12&${ui({}, { header: "compact" })}`);
  check("L3 encabezado compacto (36 px)", Math.round(await read(`document.querySelector(".nx-panel > .nx-head").getBoundingClientRect().height`)) === 36);

  // ───────── L4 · Herencia por contenedor ─────────
  const idOf = (label) => label.split("_")[2];
  const containerLook = { preset: "liquid", containers: { [idOf(G(1))]: { preset: "solid", iconSize: 64, accent: "#e0a07e" } } };
  await open(`floating=${G(1)}&n=12&${ui({}, containerLook)}`);
  const own = { preset: await data("preset"), art: await v("--nx-art"), accent: await v("--accent") };
  await shot("lg31-contenedor-personalizado", "photo");
  await open(`floating=${G(2)}&n=12&${ui({}, containerLook)}`);
  const inherited = { preset: await data("preset"), art: await v("--nx-art") };
  check("L4 el contenedor personalizado usa su estilo, icono y acento", own.preset === "solid" && own.art === "64px" && own.accent !== "", JSON.stringify(own));
  check("L4 los demás contenedores heredan la configuración global", inherited.preset === "liquid" && inherited.art !== "64px", JSON.stringify(inherited));
  // Búsqueda y paginación siguen funcionando con la personalización.
  await open(`floating=${G(1)}&n=60&${ui({}, containerLook)}`);
  check("L4 con iconos de 64 px el contenedor sigue paginando", (await count(".nx-dot")) > 1 || (await read(`!!document.querySelector(".nx-pagelabel, .nx-pagejump select")`)));

  // ───────── L5 · NexDock independiente ─────────
  await open(`floating=dock&${ui({}, { preset: "liquid", dock: { preset: "solid", indicators: "bar" } })}`, 420, 80, ".nx-dock");
  const dock = { preset: await data("preset"), wash: parse(await v("--nx-wash")).a, ind: await data("indicators") };
  check("L5 NexDock usa su propio estilo e indicador", dock.preset === "solid" && dock.wash === 1 && dock.ind === "bar", JSON.stringify(dock));
  await shot("lg31-nexdock-personalizado", "photo");

  // ───────── L6 · Panel Apariencia: secciones, vista previa, borrador ─────────
  await open(`floating=organize&${ui({ material: "glass" })}`, 720, 600, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(300);
  const sections = await read(`[...document.querySelectorAll(".nx-look-nav button")].map(b => b.id)`);
  check("L6 Apariencia tiene 8 secciones (NexDock reúne clásico y Taskbar desde 0.3.0-beta.3)", sections.length === 8 && !sections.includes("look-taskbar"), JSON.stringify(sections));
  let rendered = 0;
  for (const id of sections) {
    await click("#" + id);
    if (await read(`!!document.querySelector(".nx-look-section .nx-look-title") && !!document.querySelector(".nx-preview-card")`)) rendered++;
  }
  check("L6 cada sección se muestra junto a la vista previa en vivo", rendered === sections.length, `${rendered}/${sections.length}`);
  const fitsNav = await read(`(() => { const n = document.querySelector(".nx-look-nav").getBoundingClientRect(); return [...document.querySelectorAll(".nx-look-nav button")].every(b => { const r = b.getBoundingClientRect(); return r.right <= n.right + 1 && r.width >= 40; }); })()`);
  check("L6 la navegación cabe en la ventana", fitsNav);
  await read(`document.getElementById("look-styles").click()`); await delay(150);
  await shot("lg31-apariencia-estilos", "photo");
  const before = { calls: (await calls()).filter((c) => c === "setUi").length, wash: await v("--nx-wash"), preview: await v("--nx-wash", ".nx-preview-card") };
  await read(`[...document.querySelectorAll('.nx-preset')].find(b => b.textContent.includes("Frosted")).click()`);
  await delay(250);
  const drafted = { wash: await v("--nx-wash"), preview: await v("--nx-wash", ".nx-preview-card"), status: await read(`document.querySelector(".nx-look-bar .nx-note").textContent`), dot: await count(".nx-pending") };
  check("L6 elegir un estilo cambia la vista previa y el organizador al instante", drafted.preview !== before.preview && drafted.wash !== before.wash, JSON.stringify({ before, drafted }));
  check("L6 el borrador no se guarda: no hay setUi y se indica «Cambios sin aplicar»", (await calls()).filter((c) => c === "setUi").length === before.calls && /sin aplicar/.test(drafted.status) && drafted.dot === 1, JSON.stringify(drafted));
  await read(`document.querySelector(".nx-look-bar .nx-btn:nth-of-type(2)").click()`); // Cancelar
  await delay(250);
  check("L6 «Cancelar» devuelve el aspecto guardado sin persistir nada", (await v("--nx-wash")) === before.wash && (await calls()).filter((c) => c === "setUi").length === before.calls);
  // Defecto del piloto: Minimal tras Fluent heredaba «Automático» (sólido sin efectos de transparencia).
  const sequence = {};
  for (const name of ["Fluent", "Minimal", "Solid", "Liquid", "Fluent", "Frosted"]) {
    await read(`[...document.querySelectorAll('.nx-preset')].find(b => b.textContent.includes(${JSON.stringify(name)})).click()`);
    await delay(120);
    sequence[name + Object.keys(sequence).length] = await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-material"] [role=radio]')].find(b => b.getAttribute("aria-checked") === "true")?.textContent.trim().match(/^(Automático|Cristal|Sólido|Reforzado|Acrílico de Windows)/)?.[1]`);
  }
  const mats = Object.values(sequence);
  check("L6 cada estilo lleva su material sin heredar el de otro (Minimal/Liquid/Frosted → Cristal, Fluent → Automático, Solid → Sólido)", mats[0] === "Automático" && mats[1] === "Cristal" && mats[2] === "Sólido" && mats[3] === "Cristal" && mats[4] === "Automático" && mats[5] === "Cristal", JSON.stringify(sequence));
  await read(`document.querySelector(".nx-look-bar .nx-btn:nth-of-type(2)").click()`); // Cancelar
  await delay(200);
  // Opacidad con compensación visible.
  await read(`document.getElementById("look-surface").click()`); await delay(150);
  await read(`(() => { const r = document.querySelector('input[type=range][aria-label="Opacidad"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(r, "20"); r.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await delay(250);
  const note = await read(`document.querySelector(".nx-field-note")?.textContent ?? ""`);
  check("L6 una opacidad ilegible se compensa y se explica sin cambiar el valor elegido", /Ajustada a \d+ %/.test(note) && (await read(`document.querySelector('input[type=range][aria-label="Opacidad"]').value`)) === "20", note);
  await shot("lg31-apariencia-superficie", "photo");
  // Aplicar guarda el documento con el valor.
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(150);
  await until(async () => (await calls()).filter((c) => c === "setUi").length === before.calls + 1, "«Aplicar» no guardó.");
  const stored = JSON.parse(await read(`window.__lg.ui().look`) || "{}");
  check("L6 «Aplicar» guarda el documento de apariencia versionado", stored.v === 1 && stored.opacity === 20, JSON.stringify(stored).slice(0, 160));
  check("L6 tras aplicar no quedan cambios pendientes", /sin cambios/i.test(await read(`document.querySelector(".nx-look-bar .nx-note").textContent`)) && (await count(".nx-pending")) === 0);
  // Restablecer carga los predeterminados en el borrador (sin guardar).
  await read(`document.querySelector(".nx-look-bar .nx-btn:nth-of-type(1)").click()`);
  await delay(200);
  check("L6 «Restablecer» vuelve a los valores predeterminados en el borrador", (await read(`document.querySelector('input[type=range][aria-label="Opacidad"]').value`)) !== "20" && /sin aplicar/.test(await read(`document.querySelector(".nx-look-bar .nx-note").textContent`)));
  // Cerrar con cambios pendientes pide confirmación y no cierra.
  const dismissBefore = (await calls()).filter((c) => c === "surface:dismiss").length;
  await key("Escape", "Escape", 27);
  await delay(200);
  check("L6 cerrar con cambios pendientes pide confirmación", (await read(`document.querySelector('.editor[role=dialog]')?.textContent ?? ""`)).includes("sin aplicar") && (await calls()).filter((c) => c === "surface:dismiss").length === dismissBefore);
  await read(`document.querySelector('.editor[role=dialog] .nx-btn:not(.primary)').click()`);
  await delay(150);

  // ───────── L7 · Contenedores y NexDock desde el panel ─────────
  await read(`document.getElementById("look-containers").click()`); await delay(150);
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-inherit"] [role=radio]')].find(b => b.textContent.includes("Personalizar")).click()`);
  await delay(200);
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-c-size"] [role=radio]')].find(b => b.textContent.trim() === "64").click()`);
  await delay(200);
  let draftLook = JSON.parse(await read(`JSON.stringify((() => { const s = document.querySelector(".nx-look-section select"); return s ? s.value : null; })())`));
  const option = await read(`document.querySelector(".nx-look-section select option:checked").textContent`);
  check("L7 un contenedor se puede personalizar y se marca como personalizado", /personalizado/.test(option), option + " · " + draftLook);
  await shot("lg31-apariencia-contenedor", "photo");
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-inherit"] [role=radio]')].find(b => b.textContent.includes("Heredar")).click()`);
  await delay(200);
  check("L7 «Heredar global» quita la sobrescritura", !/personalizado/.test(await read(`document.querySelector(".nx-look-section select option:checked").textContent`)));
  await read(`document.getElementById("look-dock").click()`); await delay(150);
  // Arrastre simulado 9 → 12 → 14: nada se envía mientras se arrastra; un único envío al soltar.
  const slide = (v) => read(`(() => { const r = document.querySelector('input[type=range][aria-label="Separación de NexDock"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(r, "${v}"); r.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  for (const v of [9, 12, 14]) await slide(v);
  await delay(150);
  const during = (await calls()).filter((c) => c.startsWith("dockSpacing:")).length;
  await read(`document.querySelector('input[type=range][aria-label="Separación de NexDock"]').dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))`);
  await until(async () => (await calls()).includes("dockSpacing:14"), "No se envió la separación de NexDock.");
  await delay(150);
  const sent = (await calls()).filter((c) => c.startsWith("dockSpacing:"));
  check("L7 la separación de NexDock se guarda una sola vez al soltar, no en cada movimiento", during === 0 && sent.length === 1, JSON.stringify({ during, sent }));
  const marks = await read(`[...document.querySelectorAll(".nx-immediate .nx-now")].map((n) => n.textContent.trim())`);
  check("L7 los ajustes inmediatos de NexDock están marcados en la interfaz", marks.length >= 1 && marks.every((m) => /al momento/.test(m)), JSON.stringify(marks));
  await shot("lg31-apariencia-nexdock", "photo");

  // ───────── L8 · Perfiles visuales ─────────
  await read(`document.getElementById("look-profiles").click()`); await delay(150);
  const builtins = await read(`[...document.querySelectorAll(".nx-profiles button")].map(b => b.querySelector("strong").textContent)`);
  check("L8 cinco perfiles predeterminados", ["Liquid Glass", "Frosted Glass", "Fluent", "Minimal", "Solid"].every((n) => builtins.includes(n)), JSON.stringify(builtins));
  await read(`[...document.querySelectorAll(".nx-look-section .nx-btn")].find(b => b.textContent.startsWith("Crear")).click()`);
  await delay(200);
  await read(`(() => { const i = document.querySelector('.editor[role=dialog] input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "Prueba aislada"); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await read(`document.querySelector('.editor[role=dialog] .nx-btn.primary').click()`);
  await delay(300);
  const withCustom = await read(`[...document.querySelectorAll(".nx-profiles button")].map(b => b.textContent)`);
  check("L8 crear un perfil visual desde los ajustes actuales", withCustom.some((x) => x.includes("Prueba aislada") && x.includes("Personalizado")), JSON.stringify(withCustom));
  await read(`[...document.querySelectorAll(".nx-look-section .nx-btn")].find(b => b.textContent === "Duplicar").click()`);
  await delay(200);
  await read(`document.querySelector('.editor[role=dialog] .nx-btn.primary').click()`);
  await delay(300);
  check("L8 duplicar un perfil", (await read(`[...document.querySelectorAll(".nx-profiles button")].filter(b => b.textContent.includes("Prueba aislada")).length`)) === 2);
  await read(`[...document.querySelectorAll(".nx-profiles button")].find(b => b.textContent.includes("Solid")).click()`);
  check("L8 los predeterminados no ofrecen «Eliminar»", !(await read(`[...document.querySelectorAll(".nx-look-section .nx-btn")].some(b => b.textContent === "Eliminar")`)));
  await read(`[...document.querySelectorAll(".nx-look-section .nx-btn")].find(b => b.textContent === "Aplicar perfil").click()`);
  await delay(250);
  check("L8 aplicar el perfil Solid cambia el borrador a Solid", (await data("preset")) === "solid", await data("preset"));
  await read(`[...document.querySelectorAll(".nx-profiles button")].find(b => b.textContent.includes("Prueba aislada")).click()`);
  await read(`[...document.querySelectorAll(".nx-look-section .nx-btn")].find(b => b.textContent === "Eliminar").click()`);
  await delay(200);
  check("L8 eliminar pide confirmación", (await read(`document.querySelector('.editor[role=dialog]')?.textContent ?? ""`)).includes("¿Eliminar"));
  await read(`document.querySelector('.editor[role=dialog] .nx-btn.primary').click()`);
  await delay(250);
  check("L8 eliminar quita solo ese perfil", (await read(`[...document.querySelectorAll(".nx-profiles button")].filter(b => b.textContent.includes("Prueba aislada")).length`)) === 1);
  await shot("lg31-apariencia-perfiles", "photo");
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(150);
  await delay(250);
  const finalLook = JSON.parse(await read(`window.__lg.ui().look`) || "{}");
  check("L8 los perfiles personalizados se guardan con «Aplicar» y no tocan perfiles de escritorio", finalLook.profiles?.length === 1 && (await read(`window.__lg.ui().material`)) === "solid", JSON.stringify(finalLook.profiles?.map((p) => p.name)));

  // ───────── L9 · Accesibilidad del panel ─────────
  const unnamed = await read(`[...document.querySelectorAll(".nx-look button, .nx-look input, .nx-look select")].filter(e => !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)).length`);
  check("L9 todos los controles de Apariencia tienen nombre accesible", unnamed === 0, String(unnamed));
  const small = await read(`[...document.querySelectorAll(".nx-look button, .nx-look input[type=range]")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).map(e => e.textContent.trim() || e.getAttribute("aria-label")).slice(0, 6)`);
  check("L9 objetivos de clic de al menos 24 px", small.length === 0, JSON.stringify(small));
  // Organizador estrecho: la navegación pasa a tira horizontal y sigue siendo usable.
  await open(`floating=organize&${ui({ material: "glass" })}`, 520, 540, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(250);
  const narrow = await read(`(() => { const n = document.querySelector(".nx-look-nav"); const p = document.querySelector(".nx-look-pick select").getBoundingClientRect(); return { nav: getComputedStyle(n).display, pick: p.width > 100 && p.right <= innerWidth, bar: document.querySelector(".nx-look-bar .nx-btn.primary").getBoundingClientRect().bottom <= innerHeight }; })()`);
  check("L9 en una ventana estrecha las secciones pasan a un selector dentro de la ventana y la barra sigue visible", narrow.nav === "none" && narrow.pick && narrow.bar, JSON.stringify(narrow));
  await shot("lg31-apariencia-estrecha", "photo");
}
