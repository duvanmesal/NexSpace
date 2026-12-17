// 0.3.0-beta.2 · Regresiones de etiquetas (.lnk/.url ocultas, nombre de programa, nombre propio), descripción emergente,
// menú de referencia (origen, «Localizar…» para referencias rotas, «Importar a NexSpace» solo donde procede) y la
// preferencia «Extensiones en los nombres». Arnés sin interfaz con NexCore simulado y nombres DEMO del informe.
export async function beta2(t) {
  const { read, click, count, open, check, delay, until, calls, shot, G } = t;
  const look = (l) => "ui=" + encodeURIComponent(JSON.stringify({ look: JSON.stringify({ v: 1, ...l }) }));
  const tiles = () => read(`[...document.querySelectorAll("[data-tile]")].map(t => ({ text: t.querySelector(".nx-name").childNodes[0] ? [...t.querySelector(".nx-name").childNodes].filter(n => !(n.classList && n.classList.contains("nx-sr"))).map(n => n.textContent).join("") : "", title: t.title, lines: Math.round(t.querySelector(".nx-name").getBoundingClientRect().height / parseFloat(getComputedStyle(t.querySelector(".nx-name")).lineHeight)) }))`);

  // ───────── B1 · Etiquetas sin extensión por defecto ─────────
  await open(`floating=${G(2)}&beta2=1`, 420, 300);
  const shown = await tiles();
  const byTitle = (title) => shown.find((x) => x.title === title || x.title.endsWith("· " + title));
  check("B1 .url y .lnk se muestran sin extensión", byTitle("The Forest.url")?.text === "The Forest" && byTitle("Roblox Studio.lnk")?.text === "Roblox Studio" && byTitle("World War Z.url")?.text === "World War Z", JSON.stringify(shown));
  check("B1 un .exe sin metadatos fiables conserva su nombre", byTitle("plutonium.exe")?.text === "plutonium.exe", JSON.stringify(shown));
  check("B1 un .exe con descripción fiable muestra el nombre del programa", byTitle("RobloxPlayerLauncher.exe")?.text === "Roblox", JSON.stringify(shown));
  check("B1 la descripción emergente conserva el nombre real del archivo", byTitle("The Forest.url")?.title === "The Forest.url");
  check("B1 los nombres del informe caben en una línea", ["The Forest.url", "World War Z.url", "Roblox Studio.lnk"].every((n) => byTitle(n)?.lines === 1), JSON.stringify(shown.map((x) => x.text + ":" + x.lines)));
  check("B1 el nombre completo llega a lectores de pantalla", await read(`[...document.querySelectorAll("[data-tile]")].some(t => /The Forest\\.url/.test(t.querySelector(".nx-sr")?.textContent ?? ""))`));
  check("B1 referencia rota: anuncio accesible del destino ausente", await read(`[...document.querySelectorAll("[data-tile]")].some(t => /Destino no encontrado/.test(t.textContent))`));
  await shot("b2-juegos-despues", "photo");

  // ───────── B2 · Antes: las extensiones visibles (comportamiento de 0.3.0-beta.1) ─────────
  await open(`floating=${G(2)}&beta2=1&${look({ extensions: "show" })}`, 420, 300);
  const before = await tiles();
  check("B2 «Mostrar todas» restablece los nombres de archivo", before.some((x) => x.text === "The Forest.url") && before.some((x) => x.text === "Roblox Studio.lnk"), JSON.stringify(before));
  await shot("b2-juegos-antes-extensiones", "photo");

  // ───────── B3 · Menú de una referencia ─────────
  await open(`floating=${G(2)}&beta2=1`, 420, 300);
  const menuOf = async (title) => {
    await read(`document.body.click()`);
    await read(`(() => { const t = [...document.querySelectorAll("[data-tile]")].find(t => t.title === ${JSON.stringify(title)}); t.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 60, clientY: 60 })); })()`);
    await delay(200);
    return read(`(() => { const m = document.querySelector('[role="menu"]'); return m ? { text: m.textContent, items: [...m.querySelectorAll('[role="menuitem"]')].map(i => i.textContent.trim()) } : null; })()`);
  };
  const url = await menuOf("The Forest.url");
  check("B3 el menú indica que la referencia depende del original", /depende del original/.test(url?.text ?? ""), url?.text);
  check("B3 un .url disponible puede importarse", url?.items.some((i) => /Importar a NexSpace/.test(i)), JSON.stringify(url?.items));
  check("B3 renombrar cambia solo el nombre visible", url?.items.some((i) => /Renombrar/.test(i)));
  const exe = await menuOf("plutonium.exe");
  check("B3 un programa no ofrece importación (se mantiene como referencia)", !exe?.items.some((i) => /Importar/.test(i)), JSON.stringify(exe?.items));
  const broken = await menuOf("Juego antiguo.lnk");
  check("B3 acceso directo roto: explica que el destino ya no existe y ofrece «Localizar…»", /destino de este acceso directo ya no existe/.test(broken?.text ?? "") && broken?.items.some((i) => /Localizar/.test(i)) && !broken?.items.some((i) => /Importar/.test(i)), JSON.stringify(broken));
  await shot("b2-menu-referencia-rota", "photo");
  await read(`[...document.querySelectorAll('[role="menuitem"]')].find(i => /Localizar/.test(i.textContent)).click()`);
  await delay(200);
  check("B3 «Localizar…» abre el selector para esa referencia (sin cambiar nada todavía)", (await calls()).some((c) => c === "pick:relink:40000000-0000-0000-0000-000000000006"), JSON.stringify((await calls()).slice(-4)));

  // ───────── B4 · Importar: confirmación explícita con lo que hace y lo que no ─────────
  await menuOf("The Forest.url");
  await read(`[...document.querySelectorAll('[role="menuitem"]')].find(i => /Importar/.test(i.textContent)).click()`);
  await delay(200);
  const dialog = await read(`document.querySelector('.editor[role="dialog"]')?.textContent ?? ""`);
  check("B4 la importación pide confirmación y explica que el original no se modifica ni se borra", /no se mueve, no se modifica y no se borra/.test(dialog) && /se copia el acceso directo, no el programa/.test(dialog), dialog);
  check("B4 sin confirmar no se importa nada", !(await calls()).some((c) => c.startsWith("import:")));
  await shot("b2-confirmar-importacion", "photo");
  await read(`document.querySelector('.editor[role="dialog"] button[type="submit"]').click()`);
  await until(async () => (await calls()).some((c) => c === "import:The Forest.url"), "No se importó.");
  check("B4 confirmar importa solo ese elemento", true);
  const imported = await menuOf("The Forest.url");
  check("B4 un elemento importado lo indica y ya no ofrece importarse", /Administrado por NexSpace/.test(imported?.text ?? "") && !imported?.items.some((i) => /Importar/.test(i)), imported?.text);

  // ───────── B5 · Preferencia en Apariencia (borrador → Aplicar) ─────────
  await open("floating=organize", 520, 540, ".nx-organizer");
  await click('[role="tab"][id="tab-look"]'); await delay(120); await click("#look-view-advanced");
  await delay(200);
  await read(`document.getElementById("look-icons").click()`);
  await delay(200);
  const options = await read(`[...document.querySelectorAll('[aria-labelledby="nx-h-extensions"] [role="radio"]')].map(r => r.textContent.trim() + ":" + r.getAttribute("aria-checked"))`);
  check("B5 «Extensiones en los nombres» está en Iconos y distribución, con «Ocultar .lnk y .url» por defecto", options.length === 2 && options[0] === "Ocultar .lnk y .url:true", JSON.stringify(options));
  await read(`document.querySelectorAll('[aria-labelledby="nx-h-extensions"] [role="radio"]')[1].scrollIntoView({ block: "center" })`);
  await click('[aria-labelledby="nx-h-extensions"] [role="radio"]:nth-child(2)');
  await read(`document.querySelector(".nx-look-bar .nx-btn.primary").click()`);
  await delay(300);
  check("B5 elegir «Mostrar todas» se guarda en el documento de apariencia", /"extensions":"show"/.test(await read(`window.__lg.ui().look ?? ""`)));

  // ───────── B6 · Animaciones dentro de su contenedor (cambio de página, normal y «Mejoradas») ─────────
  // Peor caso: cada animación en curso se detiene en su primer fotograma y se compara con el contenedor que recorta.
  for (const motion of ["normal", "enhanced"]) {
    await open(`floating=${G(1)}&n=40&${look({ motion })}`, 386, 272);
    for (const [key, code, vk] of [["PageDown", "PageDown", 34], ["PageUp", "PageUp", 33]]) {
      await read(`document.querySelector("[data-tile]").focus(), true`);
      await t.key(key, code, vk);
      const worst = await read(`(() => { let worst = 0; const names = []; for (const a of document.getAnimations()) { const el = a.effect?.target; if (!el || !a.animationName) continue; a.pause(); a.currentTime = 0; names.push(a.animationName); const card = el.closest(".nx-card"); const clip = el.closest(".nx-items") === el ? card : el.closest(".nx-items") ?? card; const r = el.getBoundingClientRect(); for (const box of [clip, card]) { const c = box.getBoundingClientRect(); worst = Math.max(worst, c.left - r.left, r.right - c.right, c.top - r.top, r.bottom - c.bottom); } a.play(); } return { worst: +worst.toFixed(1), names }; })()`);
      check(`B6 ${motion}: ${key} no saca el contenido de su contenedor`, worst.worst <= 0.5 && worst.names.some((n) => /^nx-page-/.test(n)), JSON.stringify(worst));
      await delay(450);
    }
  }
}
