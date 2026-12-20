// Regresiones: filas antes de paginar por contenedor y selección múltiple con apertura por doble clic.
// Edge sin interfaz + doble de NexCore. El tamaño real de la ventana, SQLite y los archivos se validan en el piloto.
export async function seleccionFilas(t) {
  const { page, read, rect, click, count, open, check, delay, until, calls, key, shot, G, names } = t;
  const ui = (l) => "ui=" + encodeURIComponent(JSON.stringify({ look: JSON.stringify({ v: 1, ...l }) }));
  const mouse = async (selector, index, { ctrl = false, times = 1, button = "left" } = {}) => {
    const r = await rect(selector, index);
    if (!r) throw new Error(`No existe ${selector} ${index}`);
    for (let n = 1; n <= times; n++)
      for (const type of ["mousePressed", "mouseReleased"])
        await page.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button, buttons: type === "mousePressed" ? (button === "left" ? 1 : 2) : 0, clickCount: n, modifiers: ctrl ? 2 : 0 });
    await delay(150);
  };
  const chosen = () => read(`[...document.querySelectorAll("[data-tile].selected")].map(t => Number(t.dataset.index))`);
  const opened = async () => (await calls()).filter((c) => c.startsWith("open:")).length;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ───────── F1 · Filas antes de paginar ─────────
  const tiles = async (n, rows) => {
    await open(`floating=${G(1)}&n=${n}&${ui({ sizing: "adaptive", ...(rows ? { rows: { [G(1).split("_")[2]]: rows } } : {}) })}`, 400, 420);
    await delay(400);
    return [await count("[data-tile]"), await count(".nx-pager")];
  };
  check("F1 sin elegir, hasta 4 filas (16) en una página", same(await tiles(16), [16, 0]));
  check("F1 sin elegir, el elemento 17 abre página", same(await tiles(17), [16, 1]));
  check("F1 con 2 filas: 8 sin páginas", same(await tiles(8, 2), [8, 0]));
  check("F1 con 2 filas: 9 paginan", same(await tiles(9, 2), [8, 1]));
  check("F1 con 8 filas: 32 sin páginas", same(await tiles(32, 8), [32, 0]));
  check("F1 con 8 filas: 33 paginan", same(await tiles(33, 8), [32, 1]));
  const pick = async (n) => {
    await click('button[aria-label="Opciones"]');
    await read(`[...document.querySelectorAll("aside.choices button")].find(b => b.textContent.startsWith("Tamaño en la cuadrícula")).click()`);
    await delay(150);
    const now = await read(`(() => { const s = document.querySelector(".nx-menu-select select"); return { value: s.value, all: [...s.options].map(o => o.value).join(), off: s.disabled }; })()`);
    if (n) await read(`(() => { const s = document.querySelector(".nx-menu-select select"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "${n}"); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    else await shot("f1-filas");
    await key("Escape", "Escape", 27); await key("Escape", "Escape", 27); await delay(400);
    return now;
  };
  await tiles(20);
  check("F1 el selector ofrece de 2 a 8 y empieza en 4", same(await pick(), { value: "4", all: "2,3,4,5,6,7,8", off: false }));
  await pick(2);
  check("F1 bajar a 2 se aplica al momento", same([await count("[data-tile]"), await count(".nx-pager")], [8, 1]), await count("[data-tile]"));
  await pick(5);
  check("F1 subir a 5 quita las páginas", same([await count("[data-tile]"), await count(".nx-pager")], [20, 0]), await count("[data-tile]"));
  check("F1 el valor se guarda para ese contenedor", (await pick()).value === "5");
  await open(`floating=${G(1)}&n=20&${ui({ sizing: "custom" })}`, 400, 420);
  check("F1 fuera del modo Adaptativo el selector está desactivado", (await pick()).off);

  // ───────── F2 · Clic, doble clic y selección múltiple ─────────
  for (const list of [false, true]) {
    const where = list ? "lista" : "cuadrícula";
    await open(`floating=${G(1)}&n=12${list ? "&list=1" : ""}`, 420, 420);
    if (list) { await read(`window.__TAURI_INTERNALS__.invoke("library", { request: { op: "listView", flag: true, profile: ${JSON.stringify(G(1).split("_")[1])}, target: ${JSON.stringify(G(1).split("_")[2])} } })`); await delay(400); }
    await mouse("[data-tile]", 1);
    check(`F2 (${where}) un clic selecciona y no abre`, same(await chosen(), [1]) && (await opened()) === 0);
    await mouse("[data-tile]", 3, { ctrl: true }); await mouse("[data-tile]", 4, { ctrl: true });
    check(`F2 (${where}) Ctrl + clic añade`, same(await chosen(), [1, 3, 4]));
    await mouse("[data-tile]", 3, { ctrl: true });
    check(`F2 (${where}) Ctrl + clic quita`, same(await chosen(), [1, 4]) && (await opened()) === 0);
    await mouse("[data-tile]", 4, { button: "right" });
    check(`F2 (${where}) clic derecho sobre un seleccionado conserva la selección`, same(await chosen(), [1, 4]) && (await read(`document.querySelector("aside.choices").innerText`)).includes("Quitar los 2 seleccionados"));
    await key("Escape", "Escape", 27);
    check(`F2 (${where}) Esc cierra primero el menú`, same(await chosen(), [1, 4]));
    await key("Escape", "Escape", 27);
    check(`F2 (${where}) Esc borra la selección`, same(await chosen(), []));
    await mouse("[data-tile]", 2);
    await mouse("[data-tile]", 2, { times: 2 });
    check(`F2 (${where}) el doble clic abre una vez`, (await opened()) === 1, await opened());
    await mouse("[data-tile]", 0, { ctrl: true, times: 2 });
    check(`F2 (${where}) Ctrl + doble clic no abre`, (await opened()) === 1);
    await read(`document.querySelector("[data-tile]").focus()`); await key("Enter", "Enter", 13);
    check(`F2 (${where}) Entrar abre con el teclado`, (await opened()) === 2);
  }
  await open(`floating=${G(1)}&n=5`, 420, 420);
  await mouse("[data-tile]", 0);
  const empty = await rect(".nx-body");
  await page.click({ x: empty.right - 30, y: empty.bottom - 20 }); await delay(150);
  check("F2 clic en un espacio vacío borra la selección", same(await chosen(), []));
  // Reordenar arrastrando no selecciona ni abre.
  const [from, to] = [await rect("[data-tile]", 0), await rect("[data-tile]", 2)];
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x + ((to.x + 20 - from.x) * i) / 8, y: from.y, button: "left", buttons: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x + 20, y: to.y, button: "left", clickCount: 1 }); await delay(300);
  check("F2 arrastrar reordena sin seleccionar ni abrir", (await calls()).some((c) => c.startsWith("moveTo:")) && same(await chosen(), []) && (await opened()) === 0);

  // ───────── F3 · Quitar varios ─────────
  await open(`floating=${G(1)}&n=12`, 420, 420);
  const before = await names();
  for (const i of [0, 2, 5]) await mouse("[data-tile]", i, { ctrl: true });
  check("F3 la cabecera dice cuántos hay y ofrece quitarlos", (await read(`document.querySelector(".nx-head").innerText`)).includes("3 seleccionados") && (await read(`document.querySelector(".nx-pick-actions").innerText`)).includes("Quitar 3"));
  await shot("f3-seleccion");
  await key("Delete", "Delete", 46);
  const ask = await read(`document.querySelector("form.editor").innerText`);
  check("F3 Supr pide confirmación con la cantidad y aclara que no borra archivos", ask.includes("¿Quitar 3 elementos del contenedor?") && ask.includes("se conservan"), ask);
  await shot("f3-confirmar");
  check("F3 el diálogo cabe en un contenedor bajo", await read(`(() => { const r = document.querySelector("form.editor").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`));
  await key("Escape", "Escape", 27);
  check("F3 cancelar no quita nada y conserva la selección", same(await names(), before) && same(await chosen(), [0, 2, 5]));
  await read(`document.querySelector(".nx-pick-actions .nx-btn").click()`); await delay(150);
  await read(`document.querySelector("form.editor button[type=submit]").click()`); await delay(400);
  check("F3 quita exactamente los elegidos, en una sola orden y sin alterar el orden", same(await names(), before.filter((_, i) => ![0, 2, 5].includes(i))) && (await calls()).filter((c) => c === "removeItems:3").length === 1 && (await count(".selected")) === 0);
  // La selección abarca páginas.
  await open(`floating=${G(1)}&n=40`, 400, 288);
  await mouse("[data-tile]", 0); await click('[data-pager-go="next"]'); await delay(300); await mouse("[data-tile]", 1, { ctrl: true });
  check("F3 la selección se conserva al cambiar de página", (await read(`document.querySelector(".nx-head").innerText`)).includes("2 seleccionados"));
  await open(`floating=${G(1)}&n=12`, 420, 146);
  for (const i of [0, 1]) await mouse("[data-tile]", i, { ctrl: true });
  await key("Delete", "Delete", 46);
  check("F3 en un contenedor de una fila los botones siguen a la vista", await read(`(() => { const b = document.querySelector("form.editor button[type=submit]").getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()`));
  await shot("f3-bajo");
}
