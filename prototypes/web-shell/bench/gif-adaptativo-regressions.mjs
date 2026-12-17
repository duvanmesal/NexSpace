// mockups-gif-adaptativo (aprobado 2026-12-16): la imagen o GIF del logo se integra en el vidrio («Automático»: solo
// la luz si sus bordes son oscuros, bordes fundidos si son claros; el Aura derrama su color) y el modo «Colores del
// fondo de pantalla» tiñe NexDock y los contenedores con la paleta del fondo, con carruseles y colores fijados.
// Edge sin interfaz + doble de bench/liquid-glass.tsx (datos DEMO): las imágenes y los fondos los genera el doble,
// nunca son archivos del usuario. El fondo real de Windows y su aviso de cambio se validan en el piloto.
export async function gifAdaptativo(t) {
  const { read, click, open, check, delay, until, calls, shot, page, G } = t;
  const ui = (look, o = {}) => "ui=" + encodeURIComponent(JSON.stringify({ ...o, look: JSON.stringify({ v: 1, preset: "liquid", ...look }) }));
  const NAME = "logo-00112233aabbccdd.png";
  const bar = (extra = {}) => ({
    taskbar: {
      mode: "companion",
      modules: ["start", "logo", "categories", "apps", "media", "system", "clock"].map((id) => ({ id, enabled: true, variant: "full" })),
      logoImage: NAME,
      logoExtra: 60,
      ...extra,
    },
  });
  const lens = () =>
    read(`(() => {
      const b = document.querySelector(".nx-tb-logo"), i = b?.querySelector(".nx-tb-logo-img");
      if (!b || !i) return null;
      const cb = getComputedStyle(b), ci = getComputedStyle(i), a = document.querySelector(".nx-tb-logo-aura");
      return { blend: b.dataset.blend, bg: cb.backgroundColor, shadow: cb.boxShadow, mask: ci.webkitMaskImage || ci.maskImage, filter: ci.filter,
        aura: !!a, a2: a ? a.style.getPropertyValue("--a2") : "", fx: !!document.querySelector("#nx-logo-light") };
    })()`);
  const blendIs = (v) => until(async () => (await read(`document.querySelector(".nx-tb-logo")?.dataset.blend`)) === v, `El logo no llegó a «${v}».`, 4000);

  // ───────── H1 · Imagen clara: bordes fundidos, sin cápsula ─────────
  await open(`floating=dock&${ui({ glass: "onyx", ...bar() })}`, 1600, 84, ".nx-tb-logo-img");
  await blendIs("fade");
  const h1 = await lens();
  check("H1 «Automático» con una imagen de bordes claros: bordes fundidos con la barra", h1.blend === "fade" && /linear-gradient/.test(h1.mask), JSON.stringify(h1));
  check("H1 sin la cápsula de antes: sin fondo propio ni sombra, y sin Aura (no es una imagen oscura)", /rgba\(0, 0, 0, 0\)|transparent/.test(h1.bg) && h1.shadow === "none" && !h1.aura, JSON.stringify(h1));

  // ───────── H2 · GIF oscuro: solo su luz, con el Aura ─────────
  await open(`floating=dock&logoimg=dark&${ui({ glass: "onyx", ...bar() })}`, 1600, 84, ".nx-tb-logo-img");
  await blendIs("light");
  await delay(700);
  const h2 = await lens();
  check("H2 «Automático» con un GIF de fondo negro: solo la luz (el negro se vuelve vidrio)", h2.blend === "light" && /url\("?#nx-logo-light"?\)/.test(h2.filter) && h2.fx, JSON.stringify(h2));
  check("H2 el Aura toma el color de la luz del GIF y lo derrama en la barra", h2.aura && /rgba\(\d+,\d+,\d+,0\.\d+\)/.test(h2.a2) && !/rgba\(0,0,0/.test(h2.a2), JSON.stringify(h2));
  for (const [glass, name] of [["neon", "neon"], ["onyx", "onix"], ["dew", "cuarzo"], ["opal", "opalo"], ["agate", "agata"]])
    for (const shape of ["obsidian", "classic"]) {
      await open(`floating=dock&logoimg=dark&${ui({ glass, ...bar({ shape }) })}`, 1600, 84, ".nx-tb-logo-img");
      await blendIs("light");
      await delay(650);
      await shot(`h2-gif-luz-${name}-${shape}`);
    }

  // ───────── H3 · Las demás formas que se pueden elegir ─────────
  await open(`floating=dock&logoimg=dark&${ui({ glass: "onyx", ...bar({ logoBlend: "frame" }) })}`, 1600, 84, ".nx-tb-logo-img");
  await blendIs("frame");
  const h3 = await lens();
  check("H3 «Con marco» deja la cápsula de antes, sin máscara ni Aura", !/gradient/.test(h3.mask ?? "") && !h3.aura, JSON.stringify(h3));
  await open(`floating=dock&logoimg=dark&${ui({ glass: "onyx", ...bar({ logoBlend: "oval" }) })}`, 1600, 84, ".nx-tb-logo-img");
  await blendIs("oval");
  check("H3 «Óvalo» recorta en una elipse suave", /radial-gradient/.test((await lens()).mask), JSON.stringify(await lens()));
  await open(`floating=dock&logoimg=dark&${ui({ glass: "onyx", ...bar({ logoAura: false }) })}`, 1600, 84, ".nx-tb-logo-img");
  await blendIs("light");
  check("H3 sin «Derramar su color en la barra» no hay Aura", !(await lens()).aura);

  // ───────── H4 · Menú del logo ─────────
  await read(`localStorage.setItem("nx-dockpanel", JSON.stringify({ kind: "logo" }))`);
  await open(`floating=dockpanel&${ui(bar())}`, 300, 720, ".nx-dp-list");
  const menu = await read(`({ radios: [...document.querySelectorAll(".nx-dockpanel [aria-labelledby=nx-logo-blend] [role=menuitemradio]")].map(b => b.textContent.trim() + ":" + b.getAttribute("aria-checked")),
    aura: document.querySelector(".nx-dockpanel [role=menuitemcheckbox]")?.getAttribute("aria-checked"),
    h: document.querySelector(".nx-dockpanel").scrollHeight, room: document.querySelector(".nx-dockpanel").clientHeight })`);
  check(
    "H4 «Integración en la barra» ofrece las cinco formas, con «Automático» marcado",
    JSON.stringify(menu.radios) === JSON.stringify(["Automático:true", "Fundido:false", "Solo la luz:false", "Óvalo:false", "Con marco:false"]),
    JSON.stringify(menu.radios),
  );
  check("H4 «Derramar su color en la barra» está encendido por defecto", menu.aura === "true", String(menu.aura));
  check("H4 el menú cabe en su panel de 300 × 720", menu.h <= menu.room + 1, JSON.stringify([menu.h, menu.room]));
  await shot("h4-menu-logo");
  await read(`[...document.querySelectorAll(".nx-dockpanel [role=menuitemradio]")].find(b => b.textContent.trim() === "Solo la luz").click()`);
  await until(async () => (await read(`(() => { try { return JSON.parse(window.__lg.ui().look || "{}").taskbar?.logoBlend; } catch { return null; } })()`)) === "light", "«Solo la luz» no se guardó.", 3000);
  check("H4 elegir «Solo la luz» lo guarda", true);

  // ───────── W1 · Apagado por defecto: no se lee el fondo ─────────
  const wall = (extra = {}) => ({ wallpaper: { on: true, strength: 60, slideshow: "auto", ...extra } });
  const rootWall = () =>
    read(`(() => { const r = document.documentElement, s = r.style; return { wall: r.dataset.wall ?? null, tint: s.getPropertyValue("--ad-tint"), accent2: s.getPropertyValue("--ad-accent"), accent: s.getPropertyValue("--accent"), glass: s.getPropertyValue("--nx-glass-tint") }; })()`);
  await open(`floating=dock&${ui({ glass: "onyx", taskbar: { mode: "companion", shape: "obsidian" } })}`, 1600, 84, ".nx-tb-app");
  await delay(300);
  const off = await rootWall();
  check("W1 apagado por defecto: ni se pide el fondo ni se tiñe nada", off.wall === null && !(await calls()).some((c) => c.startsWith("wallpaper_sample")), JSON.stringify(off));

  // ───────── W2 · NexDock toma los colores del fondo ─────────
  await open(`floating=dock&wall=sunset&${ui({ glass: "onyx", taskbar: { mode: "companion", shape: "obsidian" }, ...wall() })}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await rootWall()).wall === "on", "NexDock no tomó los colores del fondo.", 4000);
  const on = await rootWall();
  check("W2 NexDock tiñe su vidrio y su acento con la paleta del fondo", on.tint && on.accent2 && on.accent !== off.accent && on.glass !== off.glass, JSON.stringify([off, on]));
  const legible = await read(`(() => {
    const hex = document.documentElement.style.getPropertyValue("--ad-tint").trim();
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), over = c.map(v => 255 * 0.38 + v * 0.62);
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = 0.2126 * lin(over[0]) + 0.7152 * lin(over[1]) + 0.0722 * lin(over[2]);
    return +(1.05 / (L + 0.05)).toFixed(2);
  })()`);
  check("W2 el texto blanco mantiene 4,5:1 sobre el tinte incluso con un fondo blanco detrás", legible >= 4.5, String(legible));
  await shot("w2-dock-adaptativo-obsidian");
  await open(`floating=dock&wall=forest&${ui({ glass: "neon", taskbar: { mode: "companion", shape: "classic" }, ...wall() })}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await rootWall()).wall === "on", "NexDock clásico no tomó los colores.", 4000);
  await shot("w2-dock-adaptativo-clasica-neon");

  // ───────── W3 · Los contenedores también, y el Espacio de trabajo (decisión del usuario, 2026-12-16) ─────────
  await open(`floating=${G(1)}&n=12&wall=sunset&${ui({ glass: "opal", ...wall() })}`, 400, 288);
  await until(async () => (await rootWall()).wall === "on", "El contenedor no tomó los colores del fondo.", 4000);
  check("W3 un contenedor toma los colores del fondo", true);
  await shot("w3-contenedor-adaptativo");
  await open(`floating=organize&wall=sunset&${ui({ glass: "opal", ...wall() })}`, 900, 640, ".nx-organizer");
  await delay(400);
  await until(async () => (await rootWall()).wall === "on", "El Espacio de trabajo no se tiñó.", 4000).catch(() => {});
  check("W3 el Espacio de trabajo también se tiñe", (await rootWall()).wall === "on");

  // ───────── W4 · Fondo gris: solo el vidrio ─────────
  await open(`floating=dock&wall=grey&${ui({ glass: "onyx", taskbar: { mode: "companion" }, ...wall() })}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await rootWall()).wall !== null, "El fondo gris no se aplicó.", 4000);
  const grey = await rootWall();
  check("W4 con un fondo gris se tiñe el vidrio y el acento sigue siendo el tuyo", grey.wall === "grey" && !grey.accent2 && grey.accent === off.accent, JSON.stringify(grey));

  // ───────── W5 · Carruseles ─────────
  await open(`floating=dock&slides=fast&${ui({ glass: "onyx", taskbar: { mode: "companion" }, ...wall() })}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await rootWall()).wall === "on", "El carrusel no dio colores.", 4000);
  const carousel = await rootWall();
  check("W5 un carrusel rápido (1 min) usa, en «Automático», una paleta de todas sus fotos", (await calls()).includes("wallpaper_sample:true"), JSON.stringify((await calls()).filter((c) => c.startsWith("wallpaper"))));
  await open(`floating=dock&slides=fast&${ui({ glass: "onyx", taskbar: { mode: "companion" }, ...wall({ slideshow: "follow" }) })}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await rootWall()).wall === "on", "«Seguir cada foto» no dio colores.", 4000);
  const photo = await rootWall();
  check("W5 «Seguir cada foto» usa la foto en pantalla (otra paleta) y no lee la carpeta", photo.tint !== carousel.tint && (await calls()).includes("wallpaper_sample:false"), JSON.stringify([carousel.tint, photo.tint]));
  // Llega la foto siguiente: se lee enseguida, pero el color no cambia antes de 30 s.
  await read(`window.__lg.wallStep = 1; window.dispatchEvent(new CustomEvent("nx-wallpaper")); true`);
  await delay(1500);
  const asked = (await calls()).filter((c) => c === "wallpaper_sample:false").length;
  check("W5 el aviso de Windows hace leer el fondo otra vez", asked >= 2, String(asked));
  check("W5 siguiendo cada foto, el color no cambia antes de 30 s del anterior", (await rootWall()).tint === photo.tint);

  // ───────── W6 · Colores fijados ─────────
  const fixed = { tint: "#1a2440", tint2: "#212d4f", light: "#eef1f8", accent: "#ff8a5c", accent2: "#7fd0ff", swatches: [] };
  await open(`floating=dock&${ui({ glass: "onyx", taskbar: { mode: "companion" }, ...wall({ fixed }) })}`, 1600, 84, ".nx-tb-app");
  await until(async () => (await rootWall()).wall === "on", "Los colores fijados no se aplicaron.", 4000);
  check("W6 con los colores fijados no se lee el fondo y se usan esos colores", !(await calls()).some((c) => c.startsWith("wallpaper_sample")) && (await rootWall()).accent2.trim() === "#ff8a5c");

  // ───────── W7 · Contraste alto: no se aplica ─────────
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await open(`floating=dock&wall=sunset&${ui({ glass: "onyx", taskbar: { mode: "companion" }, ...wall() })}`, 1600, 84, ".nx-tb-app");
  await delay(900);
  check("W7 con contraste alto de Windows el modo no tiñe nada", (await rootWall()).wall === null);
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });

  // ───────── W8 · Apariencia › Colores y tema ─────────
  await open(`floating=organize&wall=sunset&${ui({ glass: "onyx" })}`, 900, 720, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(200);
  await click("#look-view-advanced");
  await delay(200);
  await click("#look-colors");
  await delay(300);
  const sw = await read(`document.querySelector('.nx-wall [role=switch]')?.getAttribute("aria-checked")`);
  check("W8 «Colores del fondo de pantalla» está en Colores y tema, apagado", sw === "false", String(sw));
  await read(`document.querySelector('.nx-wall [role=switch]').click()`);
  await until(async () => (await read(`document.querySelectorAll(".nx-wall-chip").length`)) >= 3, "No se mostraron los colores del fondo.", 4000);
  const panel = await read(`({ chips: document.querySelectorAll(".nx-wall-chip").length, text: document.querySelector(".nx-wall").textContent, fix: [...document.querySelectorAll(".nx-wall button")].find(b => b.textContent.includes("Fijar"))?.disabled })`);
  check("W8 al encenderlo muestra la paleta, la intensidad, el carrusel y «Fijar estos colores»", panel.chips >= 3 && /Intensidad del tinte/.test(panel.text) && /Con un carrusel de fotos/.test(panel.text) && panel.fix === false, JSON.stringify({ ...panel, text: panel.text.slice(0, 160) }));
  check("W8 dice qué lee y qué no toca", /no se copia, no se guarda y no cambia nada de Windows/.test(panel.text));
  await read(`document.querySelector(".nx-wall")?.scrollIntoView(); true`);
  await delay(200);
  await shot("w8-apariencia-colores-fondo");

  // ───────── W9 · Wallpaper Engine y «Tomar colores de una imagen…» (prueba manual del usuario, 2026-12-16) ─────────
  await open(`floating=organize&wall=sunset&wallsrc=engine&${ui({ glass: "onyx", ...wall() })}`, 900, 720, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(200);
  await click("#look-view-advanced");
  await delay(200);
  await click("#look-colors");
  await until(async () => (await read(`document.querySelectorAll(".nx-wall-chip").length`)) >= 3, "Sin colores con Wallpaper Engine.", 4000);
  check("W9 con Wallpaper Engine la paleta dice de dónde sale", /Del fondo de Wallpaper Engine/.test(await read(`document.querySelector(".nx-wall").textContent`)));
  check("W9 el texto de privacidad nombra Wallpaper Engine y la imagen elegida", /vista previa del fondo que muestra/.test(await read(`document.querySelector(".nx-wall").textContent`)) && /Una imagen elegida tampoco se copia/.test(await read(`document.querySelector(".nx-wall").textContent`)));
  const sunset = await read(`document.querySelector(".nx-wall-chip").style.background`);
  await read(`[...document.querySelectorAll(".nx-wall button")].find(b => b.textContent.includes("Tomar colores de una imagen")).click()`);
  await until(async () => /De una imagen que elegiste/.test(await read(`document.querySelector(".nx-wall").textContent`)), "La imagen elegida no dio colores.", 4000);
  const ocean = await read(`document.querySelector(".nx-wall-chip").style.background`);
  check("W9 «Tomar colores de una imagen…» pide la imagen al host y usa sus colores", (await calls()).includes("wallpaper_pick_image") && ocean !== sunset, JSON.stringify([sunset, ocean]));
  check("W9 con colores de una imagen aparece «Volver a seguir el fondo»", [...(await read(`[...document.querySelectorAll(".nx-wall button")].map(b => b.textContent)`))].some((t) => t.includes("Volver a seguir el fondo")));
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await delay(300);
  const saved = JSON.parse((await read(`window.__lg.ui()`)).look).wallpaper;
  check("W9 «Aplicar» guarda solo los colores de la imagen (ninguna ruta ni copia)", saved.from === "image" && !!saved.fixed?.tint && !JSON.stringify(saved).match(/[\\/]|\.(png|jpe?g|gif)/i), JSON.stringify(saved).slice(0, 200));
  await read(`[...document.querySelectorAll(".nx-wall button")].find(b => b.textContent.includes("Volver a seguir el fondo")).click()`);
  await delay(200);
  check("W9 «Volver a seguir el fondo» quita los colores de la imagen", /Del fondo de Wallpaper Engine/.test(await read(`document.querySelector(".nx-wall").textContent`)));
  await open(`floating=organize&wall=sunset&pick=bad&${ui({ glass: "onyx", ...wall() })}`, 900, 720, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]');
  await delay(200);
  await click("#look-view-advanced");
  await delay(200);
  await click("#look-colors");
  await until(async () => (await read(`document.querySelectorAll(".nx-wall-chip").length`)) >= 3, "Sin colores.", 4000);
  await read(`[...document.querySelectorAll(".nx-wall button")].find(b => b.textContent.includes("Tomar colores de una imagen")).click()`);
  await until(async () => !!(await read(`document.querySelector(".nx-wall [role=alert]")?.textContent`)), "Sin aviso de imagen ilegible.", 3000);
  check("W9 una imagen que no se puede leer avisa y deja los colores como estaban", /No se pudo leer esa imagen/.test(await read(`document.querySelector(".nx-wall [role=alert]").textContent`)) && /Del fondo actual/.test(await read(`document.querySelector(".nx-wall").textContent`)));

  // ───────── W10 · El Espacio de trabajo también toma los colores del fondo ─────────
  await open(`floating=organize&wall=forest&${ui({ glass: "onyx", ...wall() })}`, 900, 720, ".nx-organizer");
  await until(async () => (await rootWall()).wall === "on", "El Espacio de trabajo no tomó los colores del fondo.", 4000);
  check("W10 el Espacio de trabajo se tiñe con el fondo (bosque: verde)", /^#[0-9a-f]{6}$/i.test((await rootWall()).accent2.trim()), JSON.stringify(await rootWall()));
  await shot("w10-espacio-de-trabajo-bosque");
  await open(`floating=organize&wall=forest&${ui({ glass: "onyx" })}`, 900, 720, ".nx-organizer");
  await delay(900);
  check("W10 con el modo apagado el Espacio de trabajo no se tiñe ni lee el fondo", (await rootWall()).wall === null && !(await calls()).some((c) => c.startsWith("wallpaper_sample")));
}
