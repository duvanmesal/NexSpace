// Runs the real React surfaces against an in-memory NexCore double. Used by Test-LiquidGlass.mjs.
import React from "react";
import { createRoot } from "react-dom/client";
import { Floating } from "../src/Floating";
import { DEFAULT_UI } from "../src/bridge";
import { DESK_SIZES } from "../src/engine/grid";

const SIZES = DESK_SIZES as Record<string, [number, number][]>;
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
// Registros (plan R2): registro simulado con líneas inventadas. Al abrir, 2400; cada lectura en vivo añade una
// (?logs=quiet: ninguna).
const demoLog = { n: 0, verbose: 0 };
const DEMO_EVENTS: [string, string, string, string, unknown?][] = [
  ["info", "host", "host.start", "NexSpace arrancó", { version: "0.3.0", mode: "pilot" }],
  ["debug", "taskbar", "taskbar.out.foreground", "", { rect: [0, 0, 1920, 1080] }],
  ["error", "taskbar", "taskbar.fail", "media.attach", { type: "COMException", hresult: "0x80004005" }],
  ["info", "taskbar", "taskbar.levels", "device", undefined],
  ["error", "ui:dock", "ui.error", "TypeError: no se pudo leer la portada de <ruta>", { site: "index-3f9a.js:12:345" }],
  ["warn", "core", "core.backup", "No se pudo crear la copia de seguridad", { type: "IOException" }],
  ["error", "core", "core.request", "missing", { id: 42 }],
  ["info", "host", "logs.verbose", "Registro detallado activado", { minutes: 30 }],
];
const demoLine = (n: number, at: number) => {
  const [lvl, src, ev, msg, data] = DEMO_EVENTS[n % DEMO_EVENTS.length];
  return JSON.stringify({ t: new Date(at).toISOString(), lvl, src, ev, msg, ...(data === undefined ? {} : { data }), session: "demo", n });
};
const demoLogs = (after: number | null) => {
  const now = Date.now();
  let lines: string[] = [];
  if (after === null) {
    const start = demoLog.n;
    for (let i = 1; i <= 2400; i++) lines.push(demoLine(start + i, now - (2400 - i) * 1000));
    demoLog.n = start + 2400;
  } else if (params.get("logs") !== "quiet") {
    demoLog.n++;
    lines = [demoLine(demoLog.n, now)];
  }
  return { lines, last: demoLog.n, gap: false, now, verboseUntil: demoLog.verbose, folder: true };
};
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
function demoOrganizer(kinds: string, items: Item[]) {
  const ids = items.map((i) => i.id);
  const folder = items.find((i) => i.kind === "Folder")?.id ?? null;
  if (kinds !== "demo")
    return { tab: "t1", uses: {}, tabs: [{ id: "t1", name: "", icon: "grid", sections: [
      { id: "s1", type: "apps", name: "Accesos", half: false, rows: false, items: ids },
      ...kinds.split(",").filter(Boolean).map((k) => ({ id: "w-" + k, type: "widget", kind: k, name: "", half: false, size: SIZES[k]?.[0] ?? [4, 1] })),
    ] }] };
  return { tab: "t1", uses: { [ids[3]]: 9 }, tabs: [
    { id: "t1", name: "Trabajo", icon: "work", sections: [
      { id: "go", type: "open", name: "Empezar a trabajar", half: false, items: ids.slice(0, 3) },
      { id: "s1", type: "apps", name: "Aplicaciones", half: true, rows: false, items: ids.slice(0, 5).filter((i) => i !== folder) },
      { id: "td", type: "todo", name: "Pendientes", half: true, todos: [{ id: "a", text: "Enviar la propuesta", done: true }, { id: "b", text: "Revisar las fotos del martes", done: false }, { id: "c", text: "Llamar a Julián", done: false }] },
      { id: "lf", type: "folder", name: "Últimos archivos", half: false, item: folder, show: 5, seen: Date.now() - 3_600_000 },
      { id: "ln", type: "links", name: "Enlaces", half: false, links: [{ id: "l1", name: "Correo web", url: "https://example.com/correo" }, { id: "l2", name: "Tablero", url: "https://example.com/tablero" }] },
    ] },
    { id: "t2", name: "Estudio", icon: "study", sections: [{ id: "s2", type: "apps", name: "Materias", half: false, rows: true, items: ids.slice(5).filter((i) => i !== folder) }] },
  ] };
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
  // reproductor-v4 · posición y letra simuladas (texto inventado para el arnés, DEMO). ?lyrics=none|instrumental|error.
  timeline: { t: "timeline", position: Number(params.get("at") ?? 9), length: 200, at: Date.now(), rate: 1, playing: params.get("paused") !== "1" },
  lyrics: params.get("media") === "0" ? null : params.get("lyrics") && params.get("lyrics") !== "synced"
    ? { t: "lyrics", key: (params.get("song") === "long" ? "Título de demostración larguísimo para comprobar que no corta los controles ni el reloj · DEMO" : "Pista de demostración · DEMO") + "\u0001NexSpace (sesión de prueba)", state: params.get("lyrics"), source: "lrclib" }
    : {
        t: "lyrics", key: (params.get("song") === "long" ? "Título de demostración larguísimo para comprobar que no corta los controles ni el reloj · DEMO" : "Pista de demostración · DEMO") + "\u0001NexSpace (sesión de prueba)", state: "synced", source: "lrc",
        lines: [[0, ""], [4, "Primera línea de prueba del arnés"], [8, "la segunda llega cuando toca"], [12, "palabra a palabra se enciende"], [16, "una frase bastante más larga para comprobar que el texto no se sale del vidrio"], [21, ""], [25, "y vuelve la letra · DEMO"], [29, "última línea de la demostración"]],
      },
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
        if (fields.op === "cells" || fields.op === "fit") return {};
        return;
      }
      if (command === "logs_read") { calls.push("logs_read:" + (fields.after === null ? "all" : "after")); return demoLogs(fields.after); }
      if (command === "logs_verbose") { calls.push("logs_verbose:" + fields.minutes); demoLog.verbose = fields.minutes ? Date.now() + fields.minutes * 60000 : 0; return demoLog.verbose; }
      if (command === "logs_folder") { calls.push("logs_folder"); return; }
      if (command === "log") { if (String(fields.ev).startsWith("ui.dock.")) calls.push("log:" + fields.ev); return; }
      // Informar de un problema (plan R3): vista previa con líneas simuladas; ?pick=cancel simula cerrar el selector de carpeta.
      if (command === "report_preview") {
        calls.push("report_preview");
        (window as any).__lg.report = fields;
        const lines = Array.from({ length: 12 }, (_, i) => demoLine(i + 1, fields.from + i * 60_000));
        return { token: "demo-token", from: new Date(fields.from).toISOString(), to: new Date(fields.to).toISOString(), settings: fields.settings, lines,
          system: { nexspace: { version: "0.3.0", build: "demo" }, windows: { build: 26300, transparency: true, highContrast: false, composition: true }, webview2: "143.0.0.0", monitors: [{ width: 1920, height: 1080, scale: 1, primary: true }] } };
      }
      if (command === "report_create") {
        calls.push("report_create");
        (window as any).__lg.created = fields;
        return params.get("pick") === "cancel" ? null : { file: "NexSpace-informe-20261216-131500.zip" };
      }
      if (command === "report_reveal") { calls.push("report_reveal"); return; }
      // mockups-estilos-logo · imagen propia del logo simulada: un degradado generado aquí (nunca un archivo del usuario).
      // ?logo=bad simula un archivo que no es una imagen.
      if (command === "logo_take" || command === "logo_pick") {
        calls.push(command + (command === "logo_take" ? ":" + fields.token : ""));
        if (params.get("logo") === "bad") throw "logo-format";
        return "logo-00112233aabbccdd.png";
      }
      if (command === "logo_read") {
        calls.push("logo_read:" + fields.name);
        const c = document.createElement("canvas");
        c.width = 160; c.height = 60;
        const g = c.getContext("2d")!;
        if (params.get("logoimg") === "dark") {
          // mockups-gif-adaptativo · un «GIF» oscuro: fondo negro con un disco de luz (generado, nunca del usuario).
          g.fillStyle = "#000"; g.fillRect(0, 0, 160, 60);
          const disk = g.createRadialGradient(80, 30, 4, 80, 30, 46);
          disk.addColorStop(0, "#fff7d8"); disk.addColorStop(0.35, "#ffb648"); disk.addColorStop(0.7, "rgba(255,90,20,.5)"); disk.addColorStop(1, "rgba(0,0,0,0)");
          g.fillStyle = disk; g.fillRect(0, 0, 160, 60);
          return c.toDataURL("image/png");
        }
        const grad = g.createLinearGradient(0, 0, 160, 60);
        grad.addColorStop(0, "#ff5ea8"); grad.addColorStop(1, "#5ec8ff");
        g.fillStyle = grad; g.fillRect(0, 0, 160, 60);
        return c.toDataURL("image/png");
      }
      // mockups-gif-adaptativo · fondo de pantalla simulado (?wall=sunset|forest|grey|none, ?slides=fast|slow):
      // píxeles BGRA de un fondo generado aquí, como los daría el host. Nunca se lee una imagen del usuario.
      if (command === "wallpaper_sample") {
        calls.push("wallpaper_sample:" + fields.carousel);
        const kind = params.get("wall") ?? "sunset";
        if (kind === "none") throw "wallpaper-unavailable";
        const paint = (k: string, w: number, h: number) => {
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          const g = c.getContext("2d")!;
          const sky = g.createLinearGradient(0, 0, 0, h);
          const stops: Record<string, string[]> = {
            sunset: ["#1c1440", "#5a2a6e", "#e8743c", "#ffc47a"],
            forest: ["#0e2418", "#1d4a2c", "#3f7a48", "#c9dc96"],
            ocean: ["#06142e", "#0d3a6a", "#1f8fb8", "#9fe6f0"],
            grey: ["#3c3c3c", "#777777", "#a8a8a8", "#d0d0d0"],
          };
          (stops[k] ?? stops.sunset).forEach((s, i, all) => sky.addColorStop(i / (all.length - 1), s));
          g.fillStyle = sky; g.fillRect(0, 0, w, h);
          // ADR-032 · ?wall=halo: un fondo oscuro con un halo luminoso en el centro (la zona libre que debe respetarse).
          if (k === "halo") {
            g.fillStyle = "#0a0d1a"; g.fillRect(0, 0, w, h);
            const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 4);
            r.addColorStop(0, "#fff6d8"); r.addColorStop(0.5, "#f0b860"); r.addColorStop(1, "rgba(10,13,26,0)");
            g.fillStyle = r; g.fillRect(0, 0, w, h);
          }
          const d = g.getImageData(0, 0, w, h).data, out: number[] = [];
          for (let i = 0; i < d.length; i += 4) out.push(d[i + 2], d[i + 1], d[i], 255);
          return out;
        };
        const slides = params.get("slides");
        const slideshow = { on: !!slides, tickMs: slides === "fast" ? 60_000 : slides === "slow" ? 30 * 60_000 : 0 };
        const step = Number((window as any).__lg.wallStep ?? 0);
        const photo = slides ? ["sunset", "forest", "ocean"][step % 3] : kind;
        return {
          pixels: paint(photo, 48, 27),
          carousel: fields.carousel && slides ? ["sunset", "forest", "ocean"].flatMap((k) => paint(k, 24, 14)) : null,
          slideshow,
          // ?wallsrc=engine: el fondo viene de la vista previa de Wallpaper Engine (simulada).
          source: params.get("wallsrc") === "engine" ? "wallpaper-engine" : "windows",
        };
      }
      // «Tomar colores de una imagen…»: una imagen generada aquí (océano); ?pick=cancel cierra el diálogo, ?pick=bad falla.
      if (command === "wallpaper_pick_image") {
        calls.push("wallpaper_pick_image");
        if (params.get("pick") === "cancel") return null;
        if (params.get("pick") === "bad") throw "wallpaper-image";
        const c = document.createElement("canvas");
        c.width = 48; c.height = 27;
        const g = c.getContext("2d")!;
        const sea = g.createLinearGradient(0, 0, 0, 27);
        ["#06142e", "#0d3a6a", "#1f8fb8", "#9fe6f0"].forEach((s, i) => sea.addColorStop(i / 3, s));
        g.fillStyle = sea; g.fillRect(0, 0, 48, 27);
        const d = g.getImageData(0, 0, 48, 27).data, out: number[] = [];
        for (let i = 0; i < d.length; i += 4) out.push(d[i + 2], d[i + 1], d[i], 255);
        return { pixels: out };
      }
      if (command === "logo_clear") { calls.push("logo_clear"); return; }
      if (command === "logo_move") { calls.push("logo_move"); dispatchEvent(new CustomEvent("nx-logo-move")); return; }
      if (command === "frame") {
        calls.push("frame:" + fields.phase + (fields.phase.startsWith("fit") ? ":" + fields.dy : ""));
        // El host responde con el alto que da la pantalla.
        // `room` = alto máximo que da la pantalla simulada.
        if (fields.phase.startsWith("fit")) return { wanted: fields.dy, granted: Math.min(fields.dy || window.innerHeight, Number(params.get("room")) || Infinity) };
        return;
      }
      // reproductor-v3 · ventana del widget simulada: se anota cada operación y su posición.
      // ADR-033 · inicio con Windows simulado, solo en memoria (?boot=on|blocked|foreign).
      if (command === "autostart") {
        calls.push("autostart:" + fields.op + (fields.op === "set" ? ":" + fields.on : ""));
        const lg = (window as any).__lg;
        lg.boot ??= params.get("boot") ?? "off";
        if (fields.op === "set") lg.boot = fields.on ? "on" : "off";
        return { state: lg.boot, pilot: true, failed: false };
      }
      if (command === "player_widget") { calls.push("player_widget:" + fields.op); (window as any).__lg.widget = fields; return null; }
      // widgets-v2 · widgets del escritorio simulados: cuáles están puestos y lo que guarda cada uno, solo en memoria.
      if (command === "desk_widget") {
        const desk = ((window as any).__lg.desk ??= { on: (params.get("desk") ?? "").split(",").filter(Boolean), data: {} as Record<string, unknown> });
        const self = (params.get("floating") ?? "").startsWith("widget-") ? params.get("floating")!.slice(7) : "";
        // ADR-034 · ?size=4x2: tamaño del widget; ?own={…}: lo que ya tenía guardado; ?recent=k,min,…: accesos abiertos
        // hace esos minutos (k = posición en el contenedor); ?load=memory|disk|cpu: un equipo con ese problema.
        if (params.get("size")) desk.size ??= { [self]: params.get("size")!.split("x").map(Number) };
        if (params.get("own")) desk.data[self] ??= JSON.parse(params.get("own")!);
        calls.push("desk_widget:" + fields.op + (fields.kind ? ":" + fields.kind + ":" + fields.on : ""));
        switch (fields.op) {
          // Cada widget encendido, a la derecha y en fila, con su primer tamaño (ventana = vidrio + 10 px de margen).
          case "list": {
            const px = (n: number) => n * 88 + (n - 1) * 16 + 20;
            const placed = Object.fromEntries(desk.on.map((k: string, i: number) => {
              const cells = SIZES[k]?.[0] ?? [4, 1];
              return [k, { at: { x: 1440, y: 40 + i * 220 }, cells, window: [px(cells[0]), px(cells[1])], room: 10, sizes: SIZES[k] ?? [cells] }];
            }));
            return { on: desk.on, placed, inside: {} };
          }
          // ADR-032 · tamaño en celdas (el primero de cada widget) y colocación desde el modo organizar.
          case "size": if (fields.x) (desk.size ??= {})[self] = [fields.x, fields.y]; return { cells: (desk.size ??= {})[self] ?? SIZES[self]?.[0] ?? [4, 1], sizes: SIZES[self] ?? [[4, 1]] };
          case "place": return null;
          case "set": desk.on = fields.on ? [...new Set([...desk.on, fields.kind])] : desk.on.filter((k: string) => k !== fields.kind); return { on: desk.on };
          case "read": return desk.data[self] ?? null;
          case "save": desk.data[self] = fields.data; return null;
          case "move": case "end": return null;
          case "close": desk.on = desk.on.filter((k: string) => k !== self); return null;
          case "recent": {
            const list = (params.get("recent") ?? "").split(",").filter(Boolean).map(Number);
            return (desk.recent ??= Object.fromEntries(list.flatMap((k, i) => (i % 2 ? [] : [[items()[k].id, Date.now() - list[i + 1] * 60000 - 2000]]))));
          }
          case "load": {
            const bad = params.get("load"), n = (desk.reads = (desk.reads ?? 0) + 1), GB = 1024 ** 3;
            const curve = [14, 12, 16, 13, 11, 19, 34, 58, 47, 26, 18, 15, 14, 22, 31, 27, 17, 13, 12, 15, 24, 41, 36, 25, 23];
            return {
              cpu: bad === "cpu" ? 97 : curve[n % curve.length],
              memory: { used: (bad === "memory" ? 14.9 : 9.7) * GB, total: 15.8 * GB },
              disk: { free: (bad === "disk" ? 4.2 : 170) * GB, total: 476 * GB, drive: "C:" },
              top: fields.data?.top ? { name: "Navegador DEMO", bytes: (bad === "memory" ? 9.2 : 2.1) * GB } : null,
            };
          }
        }
        throw "unsupported-operation";
      }
      // ADR-033 · organizadores por secciones simulados. ?org=demo: dos pestañas con una sección de cada tipo;
      // ?org=clock,note: sus accesos y esos widgets; ?org=: solo accesos. La carpeta en vivo es ficticia.
      if (command === "organizer") {
        calls.push("organizer:" + fields.op + (fields.op === "link" ? ":" + fields.target : ""));
        const own = (params.get("floating") ?? "").split("_").slice(2).join("_");
        const lg = window as any;
        if (lg.__lg.org === undefined) lg.__lg.org = params.get("org") === null ? null : demoOrganizer(params.get("org")!, lib[own] ?? []);
        switch (fields.op) {
          case "list": return { ids: lg.__lg.org ? [own] : [], widgets: {} };
          case "read": return lg.__lg.org;
          case "save": lg.__lg.org = { ...structuredClone(fields.data), uses: lg.__lg.org?.uses ?? {} }; return null;
          case "set": lg.__lg.org = fields.data?.on ? (fields.data.tabs ? { tab: fields.data.tab, tabs: fields.data.tabs, uses: {} } : demoOrganizer("", [])) : null; lg.__lg.made = fields.data; window.dispatchEvent(new Event("nx-organizers")); return null;
          case "used": lg.__lg.org.uses = { ...lg.__lg.org.uses, [fields.target]: (lg.__lg.org.uses?.[fields.target] ?? 0) + 1 }; return null;
          case "folder": return { item: lib[own]?.find((i) => i.kind === "Folder")?.id ?? null, name: "Carpeta DEMO" };
          case "take": case "release": case "link": return null;
        }
        throw "unsupported-operation";
      }
      if (command === "pick") { calls.push(fields?.item ? "pick:relink:" + fields.item : "pick"); return; }
      if (command === "taskbar") {
        // NexDock Taskbar 1.0 · agente simulado (DEMO): ventanas, multimedia y sistema ficticios, marcados como demostración.
        if (fields.op !== "painted" && fields.op !== "confirm") calls.push(fields.op === "fit" ? `taskbar:fit:${fields.value}:${fields.action ?? 0}` : "taskbar:" + fields.op + (fields.id ? ":" + fields.id : "") + (fields.action ? ":" + fields.action : ""));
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
        case "liveList": {
          calls.push("liveList");
          if (params.get("live") === "gone") throw "live-missing";
          const min = 60_000, n = Date.now();
          const files: Array<[string, number, boolean?]> = [["Propuesta cliente v3.docx", 5], ["Logo final.png", 22], ["Presupuesto 2027.xlsx", 60 * 26], ["Acta reunión.pdf", 60 * 50], ["Facturas", 60 * 75, true], ["Notas.txt", 60 * 200], ["Fotos.zip", 60 * 400]];
          return { name: "Proyectos", total: files.length, entries: files.slice(0, r.limit).map(([name, m, folder]) => ({ name, folder: !!folder, modified: n - m * min })) };
        }
        case "liveOpen": case "liveReveal": case "livePin": calls.push(r.op + ":" + r.name); return true;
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
