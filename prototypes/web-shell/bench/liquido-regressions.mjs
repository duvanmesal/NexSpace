// Regresiones del vidrio líquido y de los cuatro acabados minimalistas (ADR-027): Cuarzo Rocío, Ónix Eclipse, Ópalo
// Prisma y Ágata Tinta solo con tema oscuro; la luz del canto sigue al puntero y la forma; la selección se desliza y
// desaparece; las pistas toman el color de su portada y del estilo sin perder contraste.
// Edge sin interfaz + doble de bench/liquid-glass.tsx (datos DEMO). Las ventanas reales se prueban en el laboratorio.
export async function liquido(t) {
  const { page, read, click, open, check, delay, until, shot, G } = t;
  const ui = (look, o = {}) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, look: JSON.stringify({ v: 1, preset: "liquid", ...look }) }));
  const card = () => read(`(() => { const c = document.querySelector(".nx-card"), q = (p, k) => getComputedStyle(c, p)[k], l = c.querySelector(":scope > .nx-lq");
    return { min: document.documentElement.dataset.min ?? null, neon: document.documentElement.dataset.neon ?? null, rim: q("::before", "content") !== "none" && q("::before", "backgroundImage") !== "none",
      w: c.offsetWidth, h: c.offsetHeight, per: document.querySelectorAll("[data-tile]").length, lq: l ? l.children.length : 0, lqShown: l ? getComputedStyle(l).display !== "none" : false,
      rimOpacity: l ? +getComputedStyle(l.querySelector(".nx-lq-rim")).opacity : -1, lx: l ? l.style.getPropertyValue("--lx") : "", ly: l ? l.style.getPropertyValue("--ly") : "" }; })()`);
  const move = async (x, y) => {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await delay(120);
  };

  // ───────── L1 · Los cuatro acabados minimalistas ─────────
  await open(`floating=${G(1)}&n=12&${ui({ glass: "clear" })}`, 400, 288);
  const plain = await card();
  for (const glass of ["dew", "onyx", "opal", "agate"]) {
    await open(`floating=${G(1)}&n=12&${ui({ glass })}`, 400, 288);
    const c = await card();
    check(`L1 ${glass}: su vidrio y su filo, con el mismo tamaño y contenido`, c.min === glass && c.neon === null && c.rim && c.w === plain.w && c.h === plain.h && c.per === plain.per, JSON.stringify(c));
    for (const b of ["dark", "light", "photo"]) await shot(`l1-${glass}-${b}`, b);
    await open(`floating=${G(1)}&n=12&${ui({ glass, theme: "light" })}`, 400, 288);
    check(`L1 ${glass} con tema claro: cristal claro, sin el acabado oscuro`, (await card()).min === null && (await read(`document.documentElement.dataset.theme`)) === "light");
  }
  await open(`floating=${G(1)}&n=12&${ui({ preset: "solid", glass: "opal" })}`, 400, 288);
  check("L1 otro estilo visual con un acabado minimalista guardado: no se aplica", (await card()).min === null);
  // Ágata Tinta toma el color de «Colores y tema».
  const agate = async (accent) => {
    await open(`floating=${G(1)}&n=12&${ui({ glass: "agate" }, { accent })}`, 400, 288);
    return read(`getComputedStyle(document.querySelector(".nx-card")).backgroundImage`);
  };
  check("L1 Ágata Tinta sigue el color elegido", (await agate("#e0a07e")) !== (await agate("#7f9cf5")));

  // ───────── L2 · La luz del canto ─────────
  await open(`floating=${G(1)}&n=12&${ui({ glass: "neon" })}`, 400, 288);
  const rest = await card();
  check("L2 cada ventana lleva una capa de luz, una sola y con sus cinco partes", rest.lq === 5 && rest.lqShown && (await read(`document.querySelectorAll(".nx-lq").length`)) === 1, JSON.stringify(rest));
  await move(380, 150);
  await delay(500);
  const lit = await card();
  check("L2 la luz sigue al puntero y se enciende cerca de él", lit.lx !== rest.lx && parseFloat(lit.lx) > 300 && lit.rimOpacity > rest.rimOpacity, JSON.stringify([rest, lit]));
  check("L2 la capa no recibe clics ni cambia el contenido", (await read(`getComputedStyle(document.querySelector(".nx-lq")).pointerEvents`)) === "none" && lit.per === rest.per && lit.w === rest.w);
  await shot("l2-luz-neon", "photo");
  await open(`floating=${G(1)}&n=12&${ui({ glass: "neon", reflections: 0 })}`, 400, 288);
  await move(380, 150);
  check("L2 «Reflejos» a 0 apaga la luz", (await card()).rimOpacity === 0);
  await open(`floating=${G(1)}&n=12&${ui({ preset: "solid" })}`, 400, 288);
  check("L2 fuera de Liquid Glass no hay luz", !(await card()).lqShown);
  for (const glass of ["clear", "frost", "reflect", "aurora", "dew", "onyx", "opal", "agate"]) {
    // reproductor-v3 · Diamante y Ónix reaccionan como vidrio líquido; su luz vuelve con «Luz que sigue al ratón».
    const own = glass === "clear" || glass === "onyx";
    await open(`floating=${G(1)}&n=12&${ui({ glass, ...(own ? { taskbar: { pointer: "light" } } : {}) })}`, 400, 288);
    await move(30, 270);
    await delay(450);
    const c = await card();
    check(`L2 ${glass}: también lleva la luz${own ? " (con «Luz que sigue al ratón»)" : ""}`, c.lqShown && c.rimOpacity > 0, JSON.stringify(c));
    if (own) {
      await open(`floating=${G(1)}&n=12&${ui({ glass })}`, 400, 288);
      await move(30, 270);
      await delay(450);
      const v = await card();
      check(`L2 ${glass}: con «Vidrio líquido» (por defecto) la luz no se pinta`, !v.lqShown && (await read(`document.documentElement.dataset.pointer`)) === "liquid", JSON.stringify(v));
    }
    await shot(`l2-luz-${glass}`, "photo");
  }
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await open(`floating=${G(1)}&n=12&${ui({ glass: "opal" })}`, 400, 288);
  const forced = await card();
  check("L2 contraste alto: sin luz ni acabado", !forced.lqShown && forced.min === null, JSON.stringify(forced));
  await page.send("Emulation.setEmulatedMedia", { features: [] });

  // ───────── L3 · La barra: los acabados y la luz siguen la forma ─────────
  const bar = () => read(`(() => { const n = document.querySelector("nav.nx-taskbar"); if (!n) return null; const l = n.querySelector(":scope > .nx-lq"), e = n.querySelector(":scope > svg.nx-ob-glass");
    return { skin: n.dataset.skin ?? null, finish: e?.dataset.finish ?? null, svgs: [...n.querySelectorAll(":scope > svg.nx-ob")].length, lq: !!l && getComputedStyle(l).display !== "none",
      ring: l ? getComputedStyle(l.querySelector(".nx-lq-rim")).webkitMaskImage.includes("data:image/svg") : false, bg: getComputedStyle(n).backgroundImage.slice(0, 40),
      mods: [...n.querySelectorAll(".nx-tb-module")].map(m => m.dataset.module).join() }; })()`);
  const dock = (tb = {}, look = {}, extra = "") => open(`floating=dock&${extra}${ui({ glass: "opal", ...look, taskbar: { mode: "companion", ...tb } })}`, 1600, 84, ".nx-tb-module");
  for (const glass of ["dew", "onyx", "opal", "agate"]) {
    const light = glass === "onyx" ? { pointer: "light" } : {};
    await dock({ shape: "classic", ...light }, { glass });
    const c = await bar();
    await dock({ shape: "obsidian", ...light }, { glass });
    const o = await bar();
    check(`L3 ${glass}: las dos formas llevan el acabado; Obsidian dibuja su filo con sus colores`, c.skin === null && o.skin === null && c.svgs === 0 && o.svgs === 1 && o.finish === glass && c.bg === o.bg, JSON.stringify([c, o]));
    check(`L3 ${glass}: la luz sigue la silueta esculpida`, o.lq && o.ring && c.lq && !c.ring, JSON.stringify([c, o]));
    await shot(`l3-barra-${glass}`, "photo");
  }
  await dock({ shape: "obsidian" }, { glass: "neon" });
  const neonBar = await bar();
  check("L3 Neon conserva su vidrio y recibe la misma luz", neonBar.skin === "neon" && neonBar.lq && neonBar.ring, JSON.stringify(neonBar));
  const natural = await read(`(() => { const n = document.querySelector("nav.nx-taskbar"), k = [...n.children].filter(x => !x.matches(".nx-ob, .nx-ob-probe, .nx-lq, .nx-tb-wglow")); return k.length; })()`);
  check("L3 la capa de luz no cuenta como módulo al medir la barra", natural === (await read(`document.querySelectorAll("nav.nx-taskbar > .nx-tb-module, nav.nx-taskbar > .nx-tb-sep").length`)));

  // ───────── L4 · Pistas con el color de su portada y del estilo ─────────
  const track = () => read(`(() => { const m = document.querySelector(".nx-tb-media"); return { tone: m.dataset.tone, var: m.style.getPropertyValue("--tb-tone"), bg: getComputedStyle(m, "::before").backgroundImage, ring: getComputedStyle(m.querySelector(".nx-tb-play")).backgroundImage }; })()`);
  await dock({ shape: "classic", mediaArt: "thumb" }, { glass: "opal" }, "cover=1&");
  await until(async () => (await track()).tone === "cover", "la portada no da color");
  const warm = await track();
  await dock({ shape: "classic", mediaArt: "thumb" }, { glass: "opal" });
  const none = await track();
  await dock({ shape: "classic", mediaArt: "thumb" }, { glass: "onyx" });
  const onyx = await track();
  check("L4 la pista toma el color de su portada", warm.tone === "cover" && /^#[0-9a-f]{6}$/.test(warm.var) && warm.bg.includes("gradient") && warm.bg !== none.bg, JSON.stringify([warm.var, none.tone]));
  check("L4 sin portada, la pista toma los colores del estilo y cambia con él", none.tone === "style" && none.bg !== onyx.bg && none.ring !== onyx.ring, JSON.stringify([none, onyx, await read(`document.documentElement.dataset.min + "|" + getComputedStyle(document.documentElement).getPropertyValue("--nx-track-a")`)]));
  // Contraste: el texto blanco de la pista sobre su degradado, con un fondo blanco detrás de la ventana (el peor caso).
  const contrastOf = async (sel) => {
    const box = await read(`(() => { document.documentElement.style.background = "#fff"; const r = document.querySelector("${sel}").getBoundingClientRect(); document.querySelectorAll(".nx-tb-meta b, .nx-tb-meta small").forEach(e => e.style.setProperty("color", "transparent", "important")); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const png = await page.send("Page.captureScreenshot", { format: "png", clip: { x: box.x, y: box.y, width: Math.max(1, box.w), height: Math.max(1, box.h), scale: 1 } });
    await read(`(() => { document.documentElement.style.background = ""; document.querySelectorAll(".nx-tb-meta b, .nx-tb-meta small").forEach(e => e.style.removeProperty("color")); })()`);
    return read(`new Promise(ok => { const i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data;
      const lin = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; let worst = 99; for (let p = 0; p < d.length; p += 4) { const L = .2126 * lin(d[p]) + .7152 * lin(d[p + 1]) + .0722 * lin(d[p + 2]); worst = Math.min(worst, 1.05 / (L + .05)); } ok(+worst.toFixed(2)); }; i.src = "data:image/png;base64,${png.data}"; })`);
  };
  for (const [name, look, extra] of [["Ópalo con portada", { glass: "opal" }, "cover=1&"], ["Ónix", { glass: "onyx" }, ""], ["Cuarzo con portada blanca", { glass: "dew" }, "cover=white&"], ["Neon", { glass: "neon" }, "cover=1&"], ["Diamante", { glass: "clear" }, "cover=1&"]]) {
    await dock({ shape: "obsidian", mediaArt: "thumb" }, look, extra);
    await delay(300);
    const title = await contrastOf(".nx-tb-meta b"), artist = await contrastOf(".nx-tb-meta small");
    check(`L4 ${name}: título y artista se leen sobre el degradado (≥ 4.5:1)`, title >= 4.5 && artist >= 4.5, `${title} / ${artist}`);
    await shot(`l4-pista-${name.replace(/[^\p{L}]+/gu, "-")}`, "photo");
  }

  // ───────── L5 · La selección que se desliza ─────────
  await open(`floating=organize&${ui({ glass: "opal" })}`, 900, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(400);
  const ghosts = () => read(`document.querySelectorAll(".nx-glide").length`);
  await read(`document.getElementById("look-colors").click()`);
  const during = await ghosts();
  await delay(700);
  const after = await ghosts();
  const selected = await read(`document.getElementById("look-colors").getAttribute("aria-current")`);
  check("L5 al elegir otra sección, su fondo se desliza y luego desaparece", during === 1 && after === 0 && selected === "page", `${during} → ${after}, ${selected}`);
  check("L5 la sección elegida recupera su propio fondo", (await read(`document.getElementById("look-colors").style.background`)) === "");
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await open(`floating=organize&${ui({ glass: "opal" })}`, 900, 640, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(300);
  await read(`document.getElementById("look-colors").click()`);
  check("L5 con movimiento reducido no se desliza", (await ghosts()) === 0);
  await page.send("Emulation.setEmulatedMedia", { features: [] });
}
