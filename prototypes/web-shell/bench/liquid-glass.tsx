// Runs the real React surfaces against an in-memory NexCore double. Used by Test-LiquidGlass.mjs.
import React from "react";
import { createRoot } from "react-dom/client";
import { Floating } from "../src/Floating";
import { DEFAULT_UI } from "../src/bridge";
import "../src/style.css";

type Item = { id: string; name: string; kind: string; status: string; added: number; ext: string; category: string; file?: string | null; friendly?: string | null; origin?: string };
const params = new URLSearchParams(location.search);
const PROFILE = "00000000-0000-0000-0000-000000000001";
const G1 = "10000000-0000-0000-0000-000000000001";
const G2 = "10000000-0000-0000-0000-000000000002";
const G3 = "10000000-0000-0000-0000-000000000003";
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const natural = (a: string, b: string) => fold(a).localeCompare(fold(b), "es", { numeric: true });

const base = ["Informe", "Presentación", "Fotos", "Proyecto", "Notas", "Factura", "Manual", "Plano", "Música", "Guion"];
const exts: Array<[string, string, string]> = [["pdf", "File", "Documento"], ["docx", "File", "Documento"], ["png", "File", "Imagen"], ["", "Folder", "Carpeta"], ["txt", "File", "Documento"], ["exe", "Application", "Aplicación"]];
function build(n: number, prefix = ""): Item[] {
  return Array.from({ length: n }, (_, i) => {
    const [ext, kind, category] = exts[(i * 7) % exts.length];
    const name = `${prefix}${base[(i * 3) % base.length]} ${String(i + 1).padStart(2, "0")}${ext ? "." + ext : ""}`;
    return { id: `20000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`, name, kind, status: "available", added: i, ext, category };
  });
}
const lib: Record<string, Item[]> = {
  [G1]: build(Number(params.get("n") ?? 40)),
  [G2]: build(5, "Juego · "),
  [G3]: build(3, "App · "),
};
if (params.get("labels") === "1") {
  // Nombres difíciles para comprobar los saltos de línea de las etiquetas.
  const extra = ["Herramientas", "Bibliografía.docx", "Presupuesto_2027-final.xlsx"].map((name, i): Item => ({ id: `30000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`, name, kind: "File", status: "available", added: -3 + i, ext: "docx", category: "Documento" }));
  lib[G1] = [...extra, ...lib[G1]];
}
if (params.get("beta2") === "1") {
  // 0.3.0-beta.2 · the «Juegos» container of the report (DEMO names; no real file behind them).
  const games: Array<[string, string, string, string | null]> = [
    ["The Forest.url", "File", "available", null], ["Roblox Studio.lnk", "Shortcut", "available", null],
    ["plutonium.exe", "Application", "available", null], ["World War Z.url", "File", "available", null],
    ["RobloxPlayerLauncher.exe", "Application", "available", "Roblox"], ["Juego antiguo.lnk", "Shortcut", "target-missing", null],
    ["Partida guardada.sav", "File", "missing", null],
  ];
  lib[G2] = games.map(([name, kind, status, friendly], i) => ({ id: `40000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`, name, kind, status, added: i, ext: name.split(".").pop()!, category: "Juego", file: name, friendly, origin: "reference" }));
}
const history: Record<string, string[][]> = {};
let ui = { ...DEFAULT_UI, ...JSON.parse(params.get("ui") || "{}") };
let size = 44;
let spacing = 8;
let collapsed = params.get("collapsed") === "1";
let list = params.get("list") === "1";
const calls: string[] = [];
const ownerId = () => (location.search.match(/floating=\w+_[^_]+_([^&]+)/)?.[1] ?? G1);
const items = (id = ownerId()) => lib[id] ?? lib[G1];
const row = (i: Item, index: number) => ({ id: i.id, name: i.name, status: i.status, kind: i.kind, key: "k" + i.id, index, category: i.category, file: i.file, friendly: i.friendly, origin: i.origin });
const search = (list: Item[], q: string) => {
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  return list.map((item, index) => ({ item, index })).filter(({ item }) => tokens.every((t) => fold(item.name).includes(t) || fold(item.ext) === t.replace(".", "") || fold(item.category).includes(t)));
};
function plan(list: Item[], mode: string) {
  const sorted = [...list].sort((a, b) =>
    mode === "name-desc" ? natural(b.name, a.name) : mode === "added" ? a.added - b.added : mode === "type" || mode === "category" || mode === "smart" ? natural(a.category, b.category) || natural(a.name, b.name) : natural(a.name, b.name));
  const changes = sorted.map((item, to) => ({ id: item.id, name: item.name, from: list.indexOf(item), to })).filter((c) => c.from !== c.to);
  return { sorted, changes, rules: ["Regla simulada del arnés."], moved: changes.length };
}
const glyph = (c: string, l: string) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40" rx="11" fill="${c}"/><text x="24" y="31" font-size="20" font-family="Segoe UI" text-anchor="middle" fill="#fff">${l}</text></svg>`);
const cover = (a: string, b: string) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="480" height="300" fill="url(#g)"/></svg>`);
const demoWin = (id: string, app: string, name: string, extra: Record<string, unknown> = {}) => ({ id, app, name, title: name + " · DEMO", icon: "app:" + app, minimized: false, active: false, launchable: true, ...extra });
const TASKBAR: any = {
  agent: "running",
  windows: {
    t: "windows",
    items: params.get("windows") === "0" ? [] : [
      demoWin("0x1", "c:\demo\notas.exe", "Notas DEMO", { active: true }),
      demoWin("0x2", "c:\demo\notas.exe", "Notas DEMO"),
      demoWin("0x3", "c:\demo\visor.exe", "Visor DEMO", { minimized: true }),
      demoWin("0x4", "c:\demo\terminal.exe", "Terminal DEMO"),
      ...Array.from({ length: Number(params.get("extra") ?? 0) }, (_, i) => demoWin("0x1" + i, `c:\demo\app${i}.exe`, `App ${i} DEMO`)),
    ],
  },
  media: params.get("media") === "0" ? { t: "media", state: "none" } : { t: "media", state: "session", status: "playing", title: params.get("song") === "long" ? "Título de demostración larguísimo para comprobar que no corta los controles ni el reloj · DEMO" : "Pista de demostración · DEMO", artist: "NexSpace (sesión de prueba)", source: "NexSpace.Demo", art: params.get("cover") ? "c1" : null, can: { play: false, pause: true, toggle: true, next: true, previous: false } },
  system: { t: "system", battery: { present: false, plugged: null, charging: false, percent: null }, network: { state: "local", kind: "ethernet", bars: null }, volume: { available: true, level: 40, muted: false } },
  images: {
    "icon:app:c:\demo\notas.exe": glyph("#3b82f6", "N"),
    "icon:app:c:\demo\visor.exe": glyph("#a855f7", "V"),
    "icon:app:c:\demo\terminal.exe": glyph("#334155", "T"),
    // Portadas inventadas: de color y blanca (peor caso para el texto claro).
    ...(params.get("cover") ? { "art:c1": params.get("cover") === "white" ? cover("#fff", "#fff") : cover("#3b2478", "#ff9d6c") } : {}),
  },
};
function notify() { setTimeout(() => window.dispatchEvent(new Event("library-changed")), 0); }

Object.assign(window, {
  IS_REACT_ACT_ENVIRONMENT: false,
  __lg: { calls, taskbar: () => TASKBAR, names: () => items().map((i) => i.name), size: () => size, ui: () => ui },
  __TAURI_INTERNALS__: {
    async invoke(command: string, fields: any) {
      if (command === "surface") { calls.push("surface:" + fields.op); return; }
      // Ventana de menú simulada: `menuhost=1` la acepta; sin ella, el panel dibuja el menú dentro (respaldo).
      if (command === "menu") {
        calls.push("menu:" + fields.op);
        if (params.get("menuhost") !== "1" && params.get("floating") !== "menu") throw "unsupported-operation";
        (window as any).__lg.menu = fields;
        return;
      }
      if (command === "material") {
        // Doble del material nativo: ?native=on simula Windows con transparencia; por defecto, desactivada.
        // ?native=forced reproduce NEXSPACE_FORCE_NATIVE_MATERIAL=1: activo aunque el sistema no lo permita.
        const on = params.get("native") === "on";
        const forced = params.get("native") === "forced";
        calls.push("material:" + fields.native);
        return { requested: fields.native, active: !!fields.native && (on || forced), forced: !!fields.native && forced, support: { native: on, reason: on ? null : "transparency-off" } };
      }
      if (command === "layout") {
        calls.push("layout:" + fields.op);
        // Solo las operaciones que cambian algo; «geometry» la piden también los avisos del organizador.
        if (fields.op !== "geometry") (window as any).__lg.last = fields;
        // Como el host: «Igualar tamaños» responde cuántos contenedores cambió.
        if (["standard", "match", "reset", "match-this"].includes(fields.op)) return { resized: fields.targets?.length ?? 1 };
        // 3.2 · geometría de un escritorio 1920 × 1040 con NexDock abajo: tres contenedores, uno bloqueado.
        if (fields.op === "geometry")
          return {
            monitors: [{ key: "A", work: [0, 0, 1920, 1040], scale: 1, primary: true }],
            dock: [760, 958, 400, 70],
            groups: [
              { id: "10000000-0000-0000-0000-000000000001", name: "Archivos", rect: [700, 300, 400, 288], monitor: "A", locked: false },
              { id: "10000000-0000-0000-0000-000000000002", name: "Juegos", rect: [40, 500, 400, 288], monitor: "A", locked: false },
              { id: "10000000-0000-0000-0000-000000000003", name: "Aplicaciones", rect: [1480, 24, 400, 288], monitor: "A", locked: true },
            ],
          };
        if (fields.op === "arrange") return { moved: fields.moves?.length ?? 0 };
        return;
      }
      if (command === "frame") {
        calls.push("frame:" + fields.phase + (fields.phase.startsWith("fit") ? ":" + fields.dy : ""));
        // El host responde con el alto que da la pantalla.
        // `room` = alto máximo que da la pantalla simulada.
        if (fields.phase.startsWith("fit")) return { wanted: fields.dy, granted: Math.min(fields.dy || window.innerHeight, Number(params.get("room")) || Infinity) };
        return;
      }
      if (command === "pick") { calls.push(fields?.item ? "pick:relink:" + fields.item : "pick"); return; }
      if (command === "taskbar") {
        // NexDock Taskbar 1.0 · agente simulado (DEMO): ventanas, multimedia y sistema ficticios, marcados como demostración.
        if (fields.op !== "painted" && fields.op !== "confirm") calls.push("taskbar:" + fields.op + (fields.id ? ":" + fields.id : "") + (fields.action ? ":" + fields.action : "") + (fields.op === "fit" ? ":" + fields.value : ""));
        // «Aplicar» espera esta confirmación; agent=dead simula un agente que no responde.
        if (fields.op === "confirm") {
          if (params.get("agent") === "dead") throw "taskbar-agent";
          const tb = JSON.parse(ui.look || "{}").taskbar ?? {};
          return { companion: (tb.mode ?? "classic") !== "classic", hideFullscreen: tb.fullscreen !== "keep", stepAside: tb.overlap !== "keep", reserved: tb.reserve === true };
        }
        if (fields.op === "practice") return fields.action === "status" ? null : { state: "starting" };
        if (fields.op === "snapshot") return params.get("agent") === "off" ? { agent: "stopped" } : structuredClone(TASKBAR);
        if (fields.op === "activate" || fields.op === "minimize") {
          const w = TASKBAR.windows.items.find((x) => x.id === fields.id);
          if (!w) throw "unknown-window";
          for (const x of TASKBAR.windows.items) x.active = false;
          w.active = fields.op === "activate";
          w.minimized = fields.op === "minimize";
          setTimeout(() => window.dispatchEvent(new CustomEvent("nx-taskbar", { detail: { t: "windows", items: TASKBAR.windows.items.map((x: any) => ({ ...x })) } })), 0);
        }
        return { ok: true };
      }
      const r = fields.request;
      // Igual que NexCore: fuera de estas operaciones, una petición sin el perfil activo se rechaza (0.3.0-beta.2:
      // la búsqueda del panel de NexDock no lo enviaba y fallaba en la app real, no en este doble).
      if (!["manifest", "diagnostics", "startup", "findSystem", "findIcons", "openFound"].includes(r.op) && r.profile !== PROFILE) {
        calls.push("stale-profile:" + r.op);
        throw "stale-profile";
      }
      const own = r.target ?? ownerId();
      const list0 = items(own);
      switch (r.op) {
        case "manifest":
          return { profile: PROFILE, profiles: [{ id: PROFILE, name: "Principal", shown: true }, { id: "p2", name: "Trabajo", shown: false }],
            groups: [{ id: G1, name: "Archivos", shown: true }, { id: G2, name: "Juegos", shown: true }, { id: G3, name: "Aplicaciones", shown: false }],
            categories: [{ id: "c1", name: "Archivos", glyph: "", containerId: G1 }, { id: "c2", name: "Juegos", glyph: "", containerId: G2 }, { id: "c3", name: "Aplicaciones", glyph: "", containerId: G3 }],
            vertical: params.get("vertical") === "1", selected: params.get("selected"), hotkey: true, ui, dock: { size, spacing } };
        case "page": {
          const offset = Math.min(Math.max(r.offset ?? 0, 0), list0.length), limit = r.limit ?? 24;
          calls.push(`page:${offset}:${limit}`);
          const undo = history[own]?.length > 0;
          return { name: own === G2 ? "Juegos" : own === G3 ? "Aplicaciones" : "Archivos", rows: list0.slice(offset, offset + limit).map((i, n) => row(i, offset + n)), art: {}, total: list0.length, offset, list, locked: false, collapsed, vertical: false, ui, canUndo: !!undo, organizable: true, multipleDisplays: true };
        }
        case "search": { const f = search(list0, r.query); return { query: r.query, total: f.length, rows: f.slice(0, 60).map(({ item, index }) => row(item, index)), art: {} }; }
        case "searchAll": {
          const rows = Object.entries(lib).filter(([id]) => r.flag || id !== G3).flatMap(([id, l]) => search(l, r.query).map(({ item, index }) => ({ row: row(item, index), ownerId: id, owner: id === G1 ? "Archivos" : id === G2 ? "Juegos" : "Aplicaciones", isCategory: false })));
          const names: Record<string, string> = { [G1]: "Archivos", [G2]: "Juegos", [G3]: "Aplicaciones" };
          const tokens = fold(r.query).split(/\s+/).filter(Boolean);
          const owners = Object.entries(names).filter(([id, n]) => (r.flag || id !== G3) && tokens.length > 0 && tokens.every((t) => fold(n).includes(t))).map(([id, n]) => ({ id, name: n, isCategory: false, count: lib[id].length }));
          return { query: r.query, total: rows.length, rows: rows.slice(0, 60), owners, art: {} };
        }
        case "findSystem": {
          // 0.3.0-beta.2 · búsqueda fuera de NexSpace simulada (DEMO): una aplicación de Inicio y un archivo del índice.
          calls.push("findSystem:" + r.query);
          if (!r.query || r.query.length < 2) return { apps: [], files: [], index: "skipped", appsSource: "skipped", scanned: 0 };
          const hit = fold("Informe").includes(fold(r.query));
          return { query: r.query, apps: hit ? [{ token: "a1", name: "Informes DEMO", kind: "app", detail: "Aplicación", path: null, source: "start" }] : [],
            files: hit ? [{ token: "f1", name: "Informe anual DEMO.pdf", kind: "file", detail: "C:\\DEMO", path: "C:\\DEMO\\Informe anual DEMO.pdf", source: "index" }] : [],
            index: "ok", appsSource: "start", scanned: 0 };
        }
        case "organizePreview": case "organizeApply": {
          const p = plan(list0, r.mode);
          if (r.op === "organizeApply") { (history[own] ??= []).push(list0.map((i) => i.id)); lib[own] = p.sorted; notify(); }
          calls.push(r.op + ":" + r.mode + ":" + r.capacity);
          return { mode: r.mode, rules: p.rules, moved: p.moved, changes: p.changes.slice(0, 200), applied: r.op === "organizeApply", canUndo: true };
        }
        case "organizeUndo": { const prev = history[own]?.pop(); if (!prev) throw "nothing-to-undo"; lib[own] = prev.map((id) => list0.find((i) => i.id === id)!).filter(Boolean); notify(); calls.push("organizeUndo"); return { canUndo: !!history[own]?.length }; }
        case "moveTo": { const from = list0.findIndex((i) => i.id === r.item); const [it] = list0.splice(from, 1); list0.splice(Math.min(r.index, list0.length), 0, it); calls.push(`moveTo:${r.index}`); notify(); return { canUndo: false }; }
        case "moveItem": { const from = list0.findIndex((i) => i.id === r.item); const to = from + Math.sign(r.offset); if (to >= 0 && to < list0.length) [list0[from], list0[to]] = [list0[to], list0[from]]; notify(); return true; }
        // 0.3.0-beta.2 · copia administrada de carpetas simulada (DEMO): «refuse=1» la rechaza; la copia termina al segundo sondeo.
        case "folderPlan": {
          calls.push("folderPlan:" + r.item);
          return { name: "Carpeta DEMO con un nombre bastante largo para comprobar el diálogo", refusal: params.get("refuse") === "1" ? "import-program-folder" : null, files: 12, folders: 3, bytes: 4_300_000, skipped: 2, skippedSample: [{ path: "a.exe", reason: "program" }], destination: "C:\\DEMO\\NexSpace\\imported" };
        }
        case "folderImport": calls.push("folderImport:" + r.item); return { job: "j1" };
        case "folderJob": {
          const n = calls.filter((c) => c === "folderJob").length;
          calls.push("folderJob");
          return n < 1 ? { state: "copying", copied: 4, total: 12, bytes: 1_000_000, totalBytes: 4_300_000 } : { state: "done", files: 12, folders: 3, bytes: 4_300_000, skipped: 2, path: "C:\\DEMO" };
        }
        case "findIcons": {
          calls.push("findIcons:" + r.query);
          const icons: Record<string, string | null> = {};
          const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
          for (const token of String(r.query).split(",")) if (token === "a1") icons[token] = png; else icons[token] = null;
          return { icons, pending: 0 };
        }
        case "import": { const it = list0.find((i) => i.id === r.item); if (it) it.origin = "imported"; calls.push("import:" + (it?.name ?? r.item)); notify(); return true; }
        case "rename": { const it = list0.find((i) => i.id === r.item); if (it) it.name = r.name; calls.push("rename:" + r.name); notify(); return true; }
        case "removeItems": lib[own] = list0.filter((i) => !r.items.includes(i.id)); calls.push("removeItems:" + r.items.length); notify(); return { removed: r.items.length };
        case "rows": { const l = JSON.parse(ui.look || "{}"); ui = { ...ui, look: JSON.stringify({ ...l, rows: { ...l.rows, [own]: r.index } }) }; calls.push("rows:" + r.index); notify(); return true; }
        case "remove": lib[own] = list0.filter((i) => i.id !== r.item); notify(); return true;
        case "open": calls.push("open:" + (list0.find((i) => i.id === r.item)?.name ?? r.item)); return true;
        case "collapse": collapsed = !!r.flag; notify(); return true;
        case "listView": list = !!r.flag; notify(); return true;
        case "setUi": if (params.get("slow")) await new Promise((done) => setTimeout(done, 400)); ui = { ...ui, ...r.ui }; calls.push("setUi"); notify(); return true;
        case "dockSize": size = r.index; notify(); return true;
        case "dockSpacing": spacing = Math.min(20, Math.max(4, r.index)); calls.push("dockSpacing:" + spacing); notify(); return true;
        default: calls.push("op:" + r.op); return true;
      }
    },
  },
});
createRoot(document.getElementById("root")!).render(<Floating />);
