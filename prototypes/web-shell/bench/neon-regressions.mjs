// Regresiones de Neon Liquid Glass y de las dos formas de la barra (ADR-026): el acabado neón solo con tema oscuro,
// sin él nada cambia; NexDock Obsidian y Taskbar clásica se eligen con un clic y solo cambian la forma: el estilo es el elegido.
// Edge sin interfaz + doble de bench/liquid-glass.tsx (datos DEMO). Las ventanas reales se prueban en el laboratorio.
export async function neon(t) {
  const { page, read, click, count, open, check, delay, until, calls, shot, G } = t;
  const ui = (look, o = {}) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, look: JSON.stringify({ v: 1, preset: "liquid", ...look }) }));
  const card = () => read(`(() => { const c = document.querySelector(".nx-card"), q = (p, k) => getComputedStyle(c, p)[k];
    return { neon: document.documentElement.dataset.neon ?? null, rim: q("::before", "content") !== "none" && q("::before", "backgroundImage").includes("conic"), shadow: getComputedStyle(c).boxShadow, w: c.offsetWidth, h: c.offsetHeight, per: document.querySelectorAll("[data-tile]").length }; })()`);

  // ───────── N1 · El acabado ─────────
  await open(`floating=${G(1)}&n=12&${ui({ glass: "clear" })}`, 400, 288);
  const plain = await card();
  for (const glass of ["neon", "aurora"]) {
    await open(`floating=${G(1)}&n=12&${ui({ glass })}`, 400, 288);
    const c = await card();
    check(`N1 ${glass}: filo neón en el canto, sin halo por fuera y con el mismo tamaño y contenido`, c.neon === glass && c.rim && c.shadow === "none" && c.w === plain.w && c.h === plain.h && c.per === plain.per, JSON.stringify(c));
    for (const b of ["dark", "light", "photo"]) await shot(`n1-${glass}-${b}`, b);
    await open(`floating=${G(1)}&n=12&${ui({ glass, theme: "light" })}`, 400, 288);
    check(`N1 ${glass} con tema claro: cristal limpio claro, sin neón`, (await card()).neon === null && (await read(`document.documentElement.dataset.theme`)) === "light");
  }
  check("N1 los otros acabados no llevan neón", plain.neon === null && !plain.rim);
  await open(`floating=${G(1)}&n=12&${ui({ preset: "solid", glass: "neon" })}`, 400, 288);
  check("N1 otro estilo visual con el acabado neón guardado: sin neón", (await card()).neon === null);
  await open(`floating=${G(1)}&n=12&${ui({ glass: "neon", reflections: 0 })}`, 400, 288);
  check("N1 «Reflejos» a 0 apaga el resplandor y conserva el filo", (await read(`getComputedStyle(document.querySelector(".nx-card"), "::after").opacity`)) === "0" && (await card()).rim);
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await open(`floating=${G(1)}&n=12&${ui({ glass: "neon" })}`, 400, 288);
  check("N1 contraste alto: manda Windows, sin neón", (await card()).neon === null);

  // ───────── N2 · NexDock Obsidian y Taskbar clásica ─────────
  const bar = () => read(`(() => { const n = document.querySelector("nav.nx-taskbar"); if (!n) return null; const b = n.getBoundingClientRect(), s = n.querySelector(".nx-ob-body"), d = s?.querySelector("path")?.getAttribute("d") ?? "";
    return { shape: n.dataset.shape, skin: n.dataset.skin ?? null, ramps: (d.match(/C/g) ?? []).length, clip: getComputedStyle(n).clipPath.slice(0, 5), bg: getComputedStyle(n).backgroundColor, svgs: [...n.querySelectorAll(":scope > svg.nx-ob")].filter(x => getComputedStyle(x).display !== "none").length, bad: /NaN|undefined/.test(n.outerHTML.slice(0, 200000).replace(/data:[^"]*/g, "")), path: d.length, svgW: s ? Math.round(s.getBoundingClientRect().width - b.width) : 0,
      mods: [...n.querySelectorAll(".nx-tb-module")].map(m => m.dataset.module + ":" + m.dataset.variant).join(), apps: [...n.querySelectorAll(".nx-tb-app")].map(a => a.getAttribute("aria-label")).join("|"), over: [...n.querySelectorAll(".nx-tb-module")].some(m => { const r = m.getBoundingClientRect(); return r.left < b.left - 1 || r.right > b.right + 1; }) }; })()`);
  const dock = (tb = {}, look = {}, extra = "") => open(`floating=dock&${extra}${ui({ glass: "neon", ...look, taskbar: { mode: "companion", ...tb } })}`, 1600, 84, ".nx-tb-module");
  await dock({ shape: "obsidian" });
  check("N2 contraste alto: Obsidian no se dibuja y la barra sigue ahí", (await bar()).svgs === 0 && (await bar()).mods.includes("start:"), JSON.stringify(await bar()));
  await page.send("Emulation.setEmulatedMedia", { features: [] });
  await dock({});
  const classic = await bar();
  check("N2 una barra configurada antes de esta opción sigue siendo la clásica", classic.shape === "classic");
  check("N2 la clásica con el estilo Neon: cápsula lisa con el vidrio Neon", classic.skin === "neon" && classic.svgs === 2 && classic.ramps === 0, JSON.stringify(classic));
  await shot("n2-clasica", "photo");
  await dock({ shape: "obsidian" });
  const ob = await bar();
  check("N2 NexDock Obsidian dibuja su vidrio alrededor de la barra", ob.svgs === 2 && ob.path > 100 && !ob.bad && ob.svgW === 20, JSON.stringify(ob));
  check("N2 la forma nueva tiene relieve", ob.ramps >= 4 && ob.skin === "neon", `${ob.ramps}`);
  // El estilo se elige en «Estilos y materiales» y vale para las dos formas.
  const styles = {};
  for (const [name, look] of [["Diamante Nítido", { glass: "clear" }], ["Selenita Bruma", { glass: "frost" }], ["Zafiro Marea", { glass: "reflect" }], ["Neon", { glass: "neon" }], ["Aurora", { glass: "aurora" }], ["Cuarzo Rocío", { glass: "dew" }], ["Ónix Eclipse", { glass: "onyx" }], ["Ópalo Prisma", { glass: "opal" }], ["Ágata Tinta", { glass: "agate" }], ["Cristal limpio claro", { glass: "clear", theme: "light" }], ["Fluent", { preset: "fluent" }], ["Sólido", { preset: "solid" }]]) {
    await dock({ shape: "classic" }, look);
    const c = await bar();
    await dock({ shape: "obsidian" }, look);
    const o = await bar();
    const neon = look.glass === "neon" || look.glass === "aurora";
    check(`N2 ${name}: las dos formas llevan ese estilo y no otro`, c.skin === o.skin && (c.skin === "neon") === neon && c.bg === o.bg && (neon ? c.svgs === 2 && o.svgs === 2 : c.svgs === 0 && o.svgs === 1 && o.clip === "path("), JSON.stringify([c, o]));
    styles[name] = o.bg + o.skin;
    await shot("n2-estilo-" + name.replace(/[^\p{L}]+/gu, "-"), "photo");
  }
  check("N2 cambiar de estilo cambia la barra", new Set(Object.values(styles)).size >= 6, JSON.stringify(styles));
  await dock({ shape: "obsidian" });
  check("N2 los módulos y las aplicaciones son los mismos que en la clásica", ob.mods === classic.mods && ob.apps === classic.apps, `${ob.mods} / ${classic.mods}`);
  for (const b of ["dark", "light", "photo"]) await shot(`n2-obsidian-${b}`, b);
  for (const [name, tb, look, extra, w, h] of [
    ["en el tema claro (sigue oscura)", {}, { theme: "light" }], ["baja", { height: 48, icon: 20 }], ["alta y extendida", { height: 96, layout: "extended", icon: 40 }], ["compacta", { layout: "compact" }], ["con portada", { mediaArt: "cover" }],
    ["sin reproducción ni ventanas", {}, {}, "media=0&windows=0&"], ["con otro orden", { modules: [{ id: "media", variant: "full" }, { id: "clock", variant: "full" }, { id: "apps" }, { id: "start", variant: "compact" }] }], ["vertical", {}, {}, "vertical=1&", 92, 900],
  ]) {
    await dock({ shape: "obsidian", ...tb }, look ?? {}, extra ?? "");
    if (w) { await t.page.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await delay(400); }
    const b = await bar();
    check(`N2 Obsidian ${name}: se dibuja y ningún módulo se sale`, b.svgs === 2 && !b.bad && !b.over, JSON.stringify(b));
    if (name.startsWith("en el tema claro")) check("N2 Obsidian en el tema claro: sin el contorno de la barra clásica", (await read(`getComputedStyle(document.querySelector("nav.nx-taskbar")).boxShadow`)) === "none");
    await shot("n2-obsidian-" + name.replace(/[^\p{L}]+/gu, "-"), "photo");
  }
  // La peor portada posible (blanca): el fondo del título, medido en la captura con el texto oculto.
  await dock({ shape: "obsidian", mediaArt: "cover" }, {}, "cover=white&");
  await until(async () => read(`document.querySelector(".nx-tb-cover img")?.naturalWidth > 0`), "no cargó la portada");
  await read(`(() => { const z = document.createElement("style"); z.textContent = ".nx-tb-meta *{color:transparent!important;text-shadow:none!important}"; document.head.append(z); document.documentElement.style.background = "#fff"; })()`);
  await delay(300);
  const meta = await read(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".nx-tb-meta")); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
  const { data } = await page.send("Page.captureScreenshot", { format: "png" });
  const worst = await read(`new Promise(r => { const i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(${Math.round(meta.x)}, ${Math.round(meta.y)}, ${Math.round(meta.w)}, ${Math.round(meta.h)}).data; const lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; let m = 0; for (let k = 0; k < d.length; k += 4) m = Math.max(m, .2126 * lin(d[k]) + .7152 * lin(d[k + 1]) + .0722 * lin(d[k + 2])); r(1.05 / (m + .05)); }; i.src = "data:image/png;base64,${data}"; })`);
  check("N2 Obsidian con una portada blanca sobre fondo blanco: el título se lee (≥ 4,5:1)", worst >= 4.5, worst.toFixed(2));
  await shot("n2-obsidian-portada-blanca", "light");
  const ink = await read(`(() => { const e = document.querySelector(".nx-tb-time"); return e ? getComputedStyle(e).color : ""; })()`);
  check("N2 el texto de la barra es claro (nunca blanca con texto oscuro)", /rgb\((2[0-4]\d|25[0-5]), /.test(ink), ink);

  // ───────── N3 · La opción en Apariencia › NexDock Taskbar ─────────
  const start = { glass: "neon", taskbar: { mode: "companion", shape: "classic", height: 72, mediaArt: "cover", pinned: [{ path: "C:\\Apps\\a.exe", name: "A" }] } };
  const settings = async (look) => {
    await open(`floating=organize&${ui(look)}`, 720, 600, ".nx-organizer");
    await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
    await click("#look-dock");
    await delay(250);
  };
  const marked = () => read(`[...document.querySelectorAll("[data-shape-option]")].filter(b => b.getAttribute("aria-checked") === "true").map(b => b.dataset.shapeOption).join()`);
  const saved = () => read(`JSON.parse(window.__lg.ui().look).taskbar`);
  const pick = async (id) => { await read(`document.querySelector('[data-shape-option="${id}"]').scrollIntoView({ block: "center" })`); await click(`[data-shape-option="${id}"]`); await until(async () => (await saved()).shape === id, "no se guardó la forma"); await delay(200); };
  await settings(start);
  check("N3 se ofrecen «NexDock Obsidian» y «Taskbar clásica», con la actual marcada", JSON.stringify(await read(`[...document.querySelectorAll("[data-shape-option] strong")].map(e => e.textContent)`)) === JSON.stringify(["NexDock Obsidian", "Taskbar clásica"]) && (await marked()) === "classic");
  await shot("n3-opcion", "dark");
  await read(`window.__lg.calls.length = 0`);
  await pick("obsidian");
  const a = await saved();
  check("N3 un clic la cambia y la guarda, sin pulsar Aplicar", (await marked()) === "obsidian" && (await read(`document.querySelector(".nx-look-bar [role=status]").textContent`)) === "Sin cambios pendientes");
  const writes = (await calls()).filter((c) => !/^(taskbar|manifest|events?|page|icon|listen)/.test(c));
  check("N3 no se llama a nada que toque contenedores, categorías ni referencias", !writes.some((c) => /add|remove|rename|move|group|category|import|delete|position|frame/i.test(c)), JSON.stringify(writes));
  await pick("classic");
  const b = await saved();
  check("N3 ida y vuelta: solo cambia la forma", JSON.stringify({ ...a, shape: "classic" }) === JSON.stringify(b) && b.height === 72 && b.mediaArt === "cover" && b.pinned.length === 1, JSON.stringify(b));
  // 0.3.0-beta.3 · un solo apartado: al elegir «Clásico» (aunque sea en borrador) se ven las opciones del clásico y no
  // las formas de la barra; «Cancelar» vuelve a la barra con su forma.
  await read(`[...document.querySelectorAll("button")].find(x => x.textContent.startsWith("Clásico")).click()`);
  await delay(150);
  check("N3 al elegir Clásico desaparecen las formas de la barra y aparecen las opciones del clásico", (await count("[data-shape-option]")) === 0 && (await read(`document.getElementById("nx-h-dock") !== null`)));
  await read(`[...document.querySelectorAll(".nx-look-bar button")].find(x => x.textContent.trim() === "Cancelar").click()`);
  await delay(200);
  check("N3 «Cancelar» vuelve a la barra con su forma guardada", (await marked()) === "classic" && (await saved()).mode === "companion");
  await settings({ glass: "neon", taskbar: { mode: "classic" } });
  check("N3 en modo Clásico no se ofrecen formas de barra (se eligen tras pasar a la barra)", (await count("[data-shape-option]")) === 0);

  // ───────── N4 · El acabado en Apariencia › Estilos ─────────
  await open(`floating=organize&${ui({ glass: "clear", theme: "light" })}`, 720, 600, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await read(`document.querySelector('[data-glass-option="neon"]').scrollIntoView({ block: "center" })`);
  await click('[data-glass-option="neon"]');
  await delay(200);
  check("N4 elegir Neon lo enseña al momento y pasa al tema oscuro; se guarda al aplicar", (await read(`document.documentElement.dataset.neon`)) === "neon" && JSON.parse(await read(`window.__lg.ui().look`)).glass === "clear" && (await read(`document.querySelector(".nx-look-bar [role=status]").textContent`)) === "Cambios sin aplicar");
  await shot("n4-estilos", "dark");
  await read(`[...document.querySelectorAll(".nx-look-bar button")].find(x => x.textContent.trim() === "Aplicar").click()`);
  await until(async () => JSON.parse(await read(`window.__lg.ui().look`)).glass === "neon", "no se guardó");
  const n4 = JSON.parse(await read(`window.__lg.ui().look`));
  check("N4 guardado: acabado neón con tema oscuro", n4.glass === "neon" && n4.theme === "dark");
}
