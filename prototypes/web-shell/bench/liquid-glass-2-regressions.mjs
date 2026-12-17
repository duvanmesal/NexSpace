// Regresiones de Liquid Glass 2.0 (Fase 3). Edge sin interfaz + doble de NexCore: comprueban la lógica de
// materiales y respaldo, la geometría sin margen, cabecera, paginador, búsqueda, NexDock y movimiento reducido.
// El aspecto real del acrílico de Windows NO se puede comprobar aquí (no hay DWM): ver Test-RealWebView.mjs y
// docs/liquid-glass/fase3-liquid-glass-2/README.md.
import { decodePng } from "./liquid-glass-regressions.mjs";

const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [hi, lo] = a > b ? [a, b] : [b, a]; return (hi + 0.05) / (lo + 0.05); };

export async function glass2(t) {
  const { page, read, click, count, open, check, delay, until, calls, viewport, shot, G } = t;
  const ui = (o) => "ui=" + encodeURIComponent(JSON.stringify(o));
  const fills = (sel) => read(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return Math.abs(r.left) < 0.6 && Math.abs(r.top) < 0.6 && Math.abs(r.right - innerWidth) < 0.6 && Math.abs(r.bottom - innerHeight) < 0.6; })()`);
  const material = () => read(`[document.documentElement.dataset.material, document.documentElement.dataset.materialFallback ?? null]`);
  const radius = (sel) => read(`parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(sel)})).borderTopLeftRadius)`);

  // El Edge sin interfaz hereda la preferencia del equipo; se fija para que el resultado no dependa de Windows.
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "no-preference" }] });

  // ───────── G1 · Geometría: la tarjeta ocupa la ventana (sin anillo transparente que capture clics) ─────────
  await open(`floating=${G(1)}&n=40`);
  check("G1 el contenedor ocupa toda la ventana (sin margen transparente)", await fills(".nx-card"));
  const hit = await read(`(() => { const e = document.elementFromPoint(2, innerHeight / 2); return !!e?.closest(".nx-card"); })()`);
  check("G1 un clic a 2 px del borde cae dentro de la tarjeta visible", hit);
  await open("floating=dock", 340, 70, ".nx-dock-btn");
  check("G1 NexDock ocupa toda su ventana", await fills(".nx-dock"));
  await open("floating=organize", 520, 540, ".nx-organizer");
  check("G1 el organizador ocupa toda su ventana", await fills(".nx-card"));

  // ───────── G2 · Materiales y respaldo ─────────
  await open(`floating=${G(1)}&n=40`);
  check("G2 el material predeterminado es el cristal estándar", (await material())[0] === "glass");
  check("G2 sin material nativo pedido no se toca DWM", !(await calls()).some((c) => c === "material:true"));
  await open(`floating=${G(1)}&n=40&${ui({ material: "native" })}`);
  await until(async () => (await calls()).some((c) => c.startsWith("material:")), "No se pidió el material nativo.");
  await delay(150);
  const off = await material();
  check("G2 nativo con la transparencia de Windows desactivada → cristal estándar, con motivo", off[0] === "glass" && off[1] === "transparency-off", JSON.stringify(off));
  check("G2 el respaldo conserva el radio del cristal", (await radius(".nx-card")) >= 12);
  await open(`floating=${G(1)}&n=40&native=on&${ui({ material: "native", look: JSON.stringify({ v: 1, glass: "clear" }) })}`);
  await until(async () => (await material())[0] === "native", "El material nativo no se aplicó con el host disponible.");
  check("G2 nativo disponible → data-material=native", (await material())[0] === "native");
  check("G2 en nativo la tarjeta usa el radio de DWM (8 px)", (await radius(".nx-card")) === 8, String(await radius(".nx-card")));
  // El velo puede ser un color o, en los acabados minerales (ADR-027), un degradado: todas sus capas, translúcidas.
  const nativeWash = await read(`(() => { const s = getComputedStyle(document.querySelector(".nx-card")); return s.backgroundColor + " " + s.backgroundImage; })()`);
  const washAlphas = [...nativeWash.matchAll(/rgba\([^)]*?([\d.]+)\)/g)].map((m) => +m[1]).filter((a) => a > 0);
  check("G2 en nativo el velo es más translúcido que el cristal", washAlphas.length > 0 && Math.max(...washAlphas) < 0.7, nativeWash);
  await open(`floating=${G(1)}&n=40&native=on&${ui({ material: "system" })}`);
  await until(async () => (await material())[0] === "native", "Automático no eligió el nativo disponible.");
  check("G2 «Automático» usa el nativo cuando Windows lo permite", true);
  await open(`floating=${G(1)}&n=40&${ui({ material: "system" })}`);
  await delay(300);
  check("G2 «Automático» sin nativo usa cristal estándar", (await material())[0] === "glass", JSON.stringify(await material()));
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] });
  await open(`floating=${G(1)}&n=40&native=on&${ui({ material: "system" })}`);
  await delay(300);
  check("G2 «Automático» con transparencia reducida → sólido", (await material())[0] === "solid", JSON.stringify(await material()));
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "no-preference" }] });
  await open(`floating=category_00000000-0000-0000-0000-000000000001_c1&native=on&${ui({ material: "native" })}`, 300, 300, "[data-tile], .nx-empty");
  await delay(300);
  check("G2 la ventana emergente de categoría conserva el cristal (necesita su cola transparente)", (await material())[0] === "glass", JSON.stringify(await material()));

  // Apariencia: selector y explicación del respaldo.
  await open(`floating=organize&${ui({ material: "glass" })}`, 520, 540, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(300);
  const radios = await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-material"] [role="radio"]')].map(b => b.textContent.trim())`);
  const orgMark = await read(`(() => { const m = document.querySelector(".nx-organizer .nx-head .nx-mark"); const r = m?.getBoundingClientRect(); return r ? [r.width, r.height, !!m.closest(".nx-mark-box")] : null; })()`);
  check("G3 el organizador conserva su icono de cabecera en la placa de marca", !!orgMark && orgMark[0] >= 12 && orgMark[2], JSON.stringify(orgMark));
  check("G2 Apariencia ofrece nativo, cristal, reforzado, sólido y automático", ["Acrílico de Windows", "Cristal", "Reforzado", "Sólido", "Automático"].every((n) => radios.some((r) => r.startsWith(n))), JSON.stringify(radios));
  await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-material"] [role="radio"]')].find(b => b.textContent.trim().startsWith("Acrílico de Windows")).click()`);
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`); await delay(150);
  await until(async () => (await calls()).includes("setUi"), "No se guardó el material.");
  await delay(400);
  const note = await read(`document.querySelector("#nx-material-status")?.textContent ?? ""`);
  check("G2 Apariencia explica por qué el nativo no está disponible, sin ofrecer cambiar Windows", /Efectos de transparencia/.test(note) && !/activar(é|emos)|se activará/i.test(note), note);
  check("G2 el organizador queda en cristal estándar mientras el nativo no está disponible", (await material())[0] === "glass");
  await open(`floating=organize&native=forced&${ui({ material: "native" })}`, 520, 540, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await until(async () => (await material())[0] === "native", "El nativo forzado no se aplicó.");
  const forcedNote = await read(`document.querySelector("#nx-material-status")?.textContent ?? ""`);
  check("G2 con el nativo activo (forzado en pruebas) el estado dice «activo», no «no disponible»", /activo/.test(forcedNote) && /Forzado/.test(forcedNote) && !/No disponible/.test(forcedNote), forcedNote);
  await open(`floating=organize&${ui({ material: "native" })}`, 520, 540, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(300);
  await shot("30-apariencia-materiales", "dark");
  let transition = "";
  for (const [name, id] of [["Sólido", "solid"], ["Reforzado", "reinforced"], ["Cristal", "glass"]]) {
    await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-material"] [role="radio"]')].find(b => b.textContent.trim().startsWith(${JSON.stringify(name)})).click()`);
    await until(async () => (await material())[0] === id, `No cambió a ${id}.`, 4000);
    transition ||= await read(`getComputedStyle(document.querySelector(".nx-card")).transitionProperty`);
  }
  check("G2 el cambio de material se refleja al instante (sólido, reforzado, cristal)", true);
  check("G2 durante el cambio de material se anima solo el color de fondo (sin desenfoques animados)", /background-color/.test(transition) && !/filter/.test(transition), transition);
  await delay(900);
  const idle = await read(`[document.documentElement.classList.contains("nx-material-switch"), getComputedStyle(document.querySelector(".nx-card")).transitionProperty]`);
  check("G2 en reposo la tarjeta no conserva transiciones de color (evita capas GPU permanentes)", !idle[0] && !/background-color/.test(idle[1]), JSON.stringify(idle));

  // ───────── G3 · Cabecera, paginador y búsqueda ─────────
  await open(`floating=${G(1)}&n=40`);
  const head = await read(`(() => {
    const h = document.querySelector(".nx-head").getBoundingClientRect();
    // 3.2: the actions share one visible pill (.nx-head-actions); the affordance is the button's or the pill's.
    const tools = [...document.querySelectorAll(".nx-head .nx-tool")].map(b => { const r = b.getBoundingClientRect(), own = getComputedStyle(b), group = b.closest(".nx-head-actions"), cs = own.backgroundColor === "rgba(0, 0, 0, 0)" && own.boxShadow === "none" && group ? getComputedStyle(group) : own; return { w: r.width, h: r.height, bg: cs.backgroundColor, border: cs.boxShadow, opacity: Number(own.opacity) }; });
    const mark = document.querySelector(".nx-head .nx-mark-box")?.getBoundingClientRect();
    const title = getComputedStyle(document.querySelector(".nx-title"));
    return { height: h.height, tools, mark: mark ? { w: mark.width, h: mark.height } : null, weight: Number(title.fontWeight) };
  })()`);
  check("G3 cabecera de altura uniforme (44 px)", Math.round(head.height) === 44, String(head.height));
  check("G3 los botones de cabecera son reconocibles sin hover (fondo o borde visibles, opacidad ≥ 0,9)", head.tools.length >= 3 && head.tools.every((x) => x.opacity >= 0.9 && (x.bg !== "rgba(0, 0, 0, 0)" || x.border !== "none")), JSON.stringify(head.tools));
  check("G3 áreas de clic de cabecera ≥ 28 × 28 px", head.tools.every((x) => x.w >= 28 && x.h >= 28));
  check("G3 el icono del contenedor va en una placa de acento y el título tiene peso ≥ 600", head.mark && head.mark.w >= 24 && head.weight >= 600, JSON.stringify(head));
  const pager = await read(`(() => {
    const prev = document.querySelector('[data-pager-go="prev"]'), dots = [...document.querySelectorAll(".nx-dot")];
    const widths = dots.map(d => parseFloat(getComputedStyle(d, "::before").width) * (new DOMMatrix(getComputedStyle(d, "::before").transform).a || 1));
    const p = document.querySelector(".nx-pager").getBoundingClientRect();
    return { prevDisabled: prev.disabled, prevOpacity: Number(getComputedStyle(prev).opacity), active: widths[0], other: widths[1], height: p.height };
  })()`);
  check("G3 la flecha deshabilitada se distingue (opacidad ≤ 0,5)", pager.prevDisabled && pager.prevOpacity <= 0.5, JSON.stringify(pager));
  check("G3 el punto activo es una píldora más ancha que los demás", pager.active > pager.other * 1.8, JSON.stringify(pager));
  check("G3 el paginador ocupa ≤ 38 px de alto", pager.height <= 38, String(pager.height));
  await t.key("f", "KeyF", 70, 2);
  const field = await read(`document.querySelector(".nx-head .nx-search").getBoundingClientRect().height`);
  check("G3 el campo de búsqueda es compacto (≤ 32 px)", field <= 32, String(field));
  await t.type("informe");
  await until(() => read(`!!document.querySelector(".nx-count-chip")`), "Sin indicador de resultados.");
  check("G3 la búsqueda muestra un indicador de resultados junto al campo", /\d/.test(await read(`document.querySelector(".nx-count-chip").textContent`)));
  await shot("31-busqueda-compacta", "dark");

  // ───────── G4 · NexDock 2.0 ─────────
  for (const [query, w, h, name] of [["", 340, 70, "horizontal"], ["&vertical=1", 70, 340, "vertical"]]) {
    await open(`floating=dock${query}`, w, h, ".nx-dock-btn");
    const dock = await read(`(() => { const b = [...document.querySelectorAll(".nx-dock-btn")].map(x => x.getBoundingClientRect()); const d = document.querySelector(".nx-dock");
      return { same: b.every(r => Math.abs(r.width - b[0].width) < 0.5 && Math.abs(r.height - b[0].height) < 0.5), vertical: d.classList.contains("vertical"), inside: b.every(r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5) }; })()`);
    check(`G4 NexDock ${name}: botones de tamaño uniforme y dentro de la ventana`, dock.same && dock.inside, JSON.stringify(dock));
    check(`G4 NexDock ${name}: orientación correcta`, dock.vertical === (name === "vertical"));
    if (name === "horizontal") await shot("32-nexdock-horizontal", "dark");
  }
  await open(`floating=organize`, 520, 540, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await read(`document.getElementById("look-dock").click()`); await delay(150);
  const dockChoices = await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-dock-layout"] [role="radio"]')].map(b => b.textContent.trim())`);
  check("G4 Apariencia ofrece NexDock horizontal, vertical y compacto", ["Horizontal", "Vertical", "Compacto"].every((n) => dockChoices.some((c) => c.startsWith(n))), JSON.stringify(dockChoices));

  // ───────── G5 · Movimiento ─────────
  await open(`floating=${G(1)}&n=40`);
  const enter = await read(`getComputedStyle(document.querySelector(".nx-card")).animationName`);
  check("G5 la tarjeta entra con una animación propia (transform/opacity)", /nx-enter/.test(enter), enter);
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await open(`floating=${G(1)}&n=40`);
  const reduced = await read(`(() => { const d = (sel) => getComputedStyle(document.querySelector(sel)).animationDuration; return [d(".nx-card"), d(".nx-items")]; })()`);
  check("G5 con movimiento reducido no hay animaciones", reduced.every((x) => parseFloat(x) === 0), JSON.stringify(reduced));
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await open(`floating=${G(1)}&n=40&${ui({ material: "solid" })}`);
  const solidDur = await read(`parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nx-dur-slow"))`);
  check("G5 el material sólido acorta las transiciones", solidDur <= 140, String(solidDur));

  // ───────── G6 · Legibilidad por material sobre píxeles reales ─────────
  for (const mat of ["glass", "reinforced", "solid"]) {
    await open(`floating=${G(1)}&n=20&labels=1&${ui({ material: mat })}`);
    const targets = await read(`(() => {
      const out = [];
      for (const [sel, need] of [[".nx-name", 4.5], [".nx-pagelabel", 4.5], [".nx-title", 4.5], [".nx-pager .nx-tool svg", 3], [".nx-head .nx-tool svg", 3]])
        for (const el of [...document.querySelectorAll(sel)].slice(0, 6)) { const r = el.getBoundingClientRect(); if (r.width < 2) continue; const cs = getComputedStyle(el); out.push({ sel, need, x: r.left, y: r.top, w: r.width, h: r.height, color: sel.includes("svg") ? cs.stroke : cs.color }); }
      return out; })()`);
    await read(`(() => { const s = document.createElement("style"); s.id = "__hide"; s.textContent = "*{color:transparent!important;text-shadow:none!important} svg *,svg{stroke:transparent!important;fill:transparent!important} img{visibility:hidden!important}"; document.head.append(s); return true; })()`);
    let worst = Infinity, where = "";
    for (const css of ["#ffffff", "#000000", "repeating-conic-gradient(#fff 0% 25%, #000 0% 50%) 0 0 / 24px 24px", "linear-gradient(135deg, #f7e7b4 0%, #87b6e8 45%, #274a78 100%)"]) {
      await read(`document.documentElement.style.background = ${JSON.stringify(css)}; true`);
      await delay(120);
      const { data } = await page.send("Page.captureScreenshot", { format: "png" });
      const png = decodePng(Buffer.from(data, "base64"));
      for (const tg of targets) {
        const m = /rgba?\(([^)]+)\)/.exec(tg.color); if (!m) continue;
        const [r, g, b, a = 1] = m[1].split(",").map(Number);
        for (let y = Math.max(0, Math.floor(tg.y)); y < Math.min(png.h, Math.ceil(tg.y + tg.h)); y += 2)
          for (let x = Math.max(0, Math.floor(tg.x)); x < Math.min(png.w, Math.ceil(tg.x + tg.w)); x += 2) {
            const o = (y * png.w + x) * 4, bg = [png.px[o], png.px[o + 1], png.px[o + 2]];
            const c = ratio(lum(r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)), lum(...bg)) / (tg.need / 4.5);
            if (c < worst) { worst = c; where = `${tg.sel} ${css.slice(0, 12)}`; }
          }
      }
    }
    await read(`document.getElementById("__hide")?.remove(); document.documentElement.style.background = ""; true`);
    check(`G6 legibilidad ${mat} sobre blanco, negro, damero y degradado (texto ≥ 4,5:1, iconos ≥ 3:1)`, worst >= 4.5, `${worst.toFixed(2)} · ${where}`);
  }
  await viewport(386, 272);
}
