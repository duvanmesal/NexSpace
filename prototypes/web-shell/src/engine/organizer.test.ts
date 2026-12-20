import test from "node:test";
import assert from "node:assert/strict";
import { adopt, ago, badge, makeSection, moveItem, moveSection, opens, rowsOf, shapeOf, sortTab, templateTab, TEMPLATES, unplaced, webAddress, type OrganizerLayout, type Section } from "./organizer.ts";

const org = (): OrganizerLayout => ({
  tab: "a",
  tabs: [
    { id: "a", name: "Trabajo", icon: "work", sections: [makeSection("open", { id: "o", items: ["1"] } as Partial<Section>), makeSection("apps", { id: "s", items: ["1", "2"] } as Partial<Section>), makeSection("folder", { id: "f", item: "9" } as Partial<Section>)] },
    { id: "b", name: "Ocio", icon: "play", sections: [makeSection("apps", { id: "g", items: ["3"] } as Partial<Section>)] },
  ],
});
const items = (o: OrganizerLayout, id: string) => (o.tabs.flatMap((t) => t.sections).find((s) => s.id === id) as { items: string[] }).items;

test("lo nuevo va a la primera sección de accesos de la pestaña abierta; lo demás no se toca", () => {
  const o = org();
  assert.deepEqual(unplaced(o, ["1", "2", "3", "9", "5"]), ["5"]);
  assert.deepEqual(items(adopt(o, ["5", "9"])!, "s"), ["1", "2", "5"]);
  assert.deepEqual(items(adopt({ ...o, tab: "b" }, ["5"])!, "g"), ["3", "5"]);
  assert.equal(adopt(o, ["1", "2", "3"]), null);
});
test("un acceso está en una sola sección de accesos al moverlo", () => {
  const o = moveItem(org(), "2", "g", "3");
  assert.deepEqual([items(o, "s"), items(o, "g"), items(o, "o")], [["1"], ["2", "3"], ["1"]]);
  assert.deepEqual(items(moveItem(org(), "2", "s", "1"), "s"), ["2", "1"]);
});
test("las secciones se reordenan y las medias van de dos en dos solo con ancho", () => {
  const t = org().tabs[0];
  assert.deepEqual(moveSection(t, "f", 0).sections.map((s) => s.id), ["f", "o", "s"]);
  assert.deepEqual(moveSection(t, "o", 9).sections.map((s) => s.id), ["s", "f", "o"]);
  const h = ["a", "b", "c"].map((id) => makeSection("todo", { id, half: true }));
  assert.deepEqual(rowsOf(h, 2).map((r) => r.length), [2, 1]);
  assert.deepEqual(rowsOf(h, 1).map((r) => r.length), [1, 1, 1]);
});
test("la forma sale del tamaño: 6×7 dos columnas, 4×6 una, 4×3 una sección a la vez", () => {
  assert.deepEqual(shapeOf(608, 712), { columns: 2, single: false });
  assert.deepEqual(shapeOf(400, 608), { columns: 1, single: false });
  assert.deepEqual(shapeOf(400, 296), { columns: 1, single: true });
});
test("cada plantilla trae secciones, y «En blanco» una de accesos", () => {
  for (const t of TEMPLATES) assert.ok(templateTab(t.id).sections.length >= 1);
  assert.deepEqual(templateTab("work").sections.map((s) => s.type), ["open", "apps", "todo", "folder", "links"]);
  assert.deepEqual(templateTab("blank").sections.map((s) => s.type), ["apps"]);
});
test("«Ordenar por mí» separa por tipo sin perder ni repetir accesos, y deja las demás secciones", () => {
  const info = [
    { id: "1", category: "Documento", name: "Informe 10" }, { id: "2", category: "Acceso directo", name: "Correo" }, { id: "3", category: "Carpeta", name: "Proyectos" },
    { id: "4", category: "Documento", name: "Informe 2" }, { id: "5", category: "Aplicación", name: "Editor" }, { id: "6", category: "Rarísimo", name: "x" },
  ];
  const tab = { ...org().tabs[0], sections: [makeSection("open", { id: "o", items: ["2"] } as Partial<Section>), makeSection("apps", { items: ["1", "2", "3"] } as Partial<Section>), makeSection("todo", { id: "t" }), makeSection("apps", { items: ["4", "5", "6"] } as Partial<Section>)] };
  const by = (mode: "type" | "use" | "name") => sortTab(tab, info, mode, { "5": 8 });
  const shown = (t: typeof tab) => t.sections.filter((s) => s.type === "apps").map((s) => [s.name, (s as { items: string[] }).items] as const);
  assert.deepEqual(shown(by("type")), [["Aplicaciones", ["2", "5"]], ["Documentos", ["1", "4"]], ["Carpetas", ["3"]], ["Otros archivos", ["6"]]]);
  assert.deepEqual(shown(by("use"))[0], ["Aplicaciones", ["5", "2"]]);
  assert.deepEqual(shown(by("name"))[1], ["Documentos", ["4", "1"]]);
  assert.deepEqual(by("type").sections.filter((s) => s.type !== "apps").map((s) => s.id), ["o", "t"]);
  assert.equal(by("type").sections[0].id, "o");
});
test("los textos dicen lo que pasa", () => {
  const a = { id: "1", category: "Acceso directo", name: "Correo" }, f = { id: "2", category: "Carpeta", name: "Proyectos" };
  assert.equal(opens([a, { ...a, id: "3" }, f]), "Abre 2 aplicaciones y la carpeta Proyectos");
  assert.equal(opens([a]), "Abre 1 aplicación");
  assert.equal(opens([]), "");
  const now = new Date(2026, 11, 18, 15, 0).getTime();
  assert.deepEqual([now - 20_000, now - 5 * 60_000, now - 3_700_000, new Date(2026, 11, 18, 9, 12).getTime(), new Date(2026, 11, 17, 23, 0).getTime(), new Date(2026, 11, 15).getTime()].map((t) => ago(t, now)), ["ahora", "hace 5 min", "hace 1 h", "hoy, 9:12", "ayer", "martes"]);
  assert.deepEqual([badge("Informe final.docx"), badge("a.PDF"), badge("sin")], [{ text: "DOCX", kind: "doc" }, { text: "PDF", kind: "pdf" }, { text: "—", kind: "other" }]);
});
test("un enlace es una página web", () => {
  assert.deepEqual(webAddress("www.ejemplo.com/a"), { url: "https://www.ejemplo.com/a", name: "ejemplo.com" });
  assert.equal(webAddress("http://localhost:3000")?.name, "localhost");
  for (const bad of ["", "hola", "C:\\x.exe", "file:///c:/x", "javascript:alert(1)", "a b.com", "https://u:p@x.com"]) assert.equal(webAddress(bad), null, bad);
});
