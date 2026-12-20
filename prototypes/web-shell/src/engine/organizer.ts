import type { DeskKind } from "../widgets/model";

/**
 * ADR-033 · Organizador por secciones: lo que se guarda y las reglas que no dependen de la pantalla. Un organizador es
 * un contenedor; sus accesos siguen siendo las referencias del contenedor y aquí solo se dice en qué sección sale cada
 * uno. El host valida lo mismo (src-tauri/src/organizer.rs).
 */
export type Todo = { id: string; text: string; done: boolean };
export type WebLink = { id: string; name: string; url: string };
type Base = { id: string; name: string; half: boolean };
export type OpenSection = Base & { type: "open"; items: string[] };
export type AppsSection = Base & { type: "apps"; items: string[]; rows: boolean };
export type FolderSection = Base & { type: "folder"; item: string | null; show: number; seen: number };
export type TodoSection = Base & { type: "todo"; todos: Todo[] };
export type LinksSection = Base & { type: "links"; links: WebLink[] };
export type WidgetSection = Base & { type: "widget"; kind: DeskKind; size: [number, number] };
export type Section = OpenSection | AppsSection | FolderSection | TodoSection | LinksSection | WidgetSection;
export type SectionType = Exclude<Section["type"], "widget">;
export type TabIcon = "work" | "study" | "play" | "download" | "grid";
export type OrgTab = { id: string; name: string; icon: TabIcon; sections: Section[] };
export type OrganizerLayout = { tab: string; tabs: OrgTab[]; uses?: Record<string, number> };

export const MAX_TABS = 8;
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const SECTION_INFO: Record<SectionType, { name: string; text: string }> = {
  open: { name: "Abrir todo", text: "Un botón que abre las apps y carpetas que elijas" },
  apps: { name: "Accesos", text: "Aplicaciones, archivos y carpetas" },
  folder: { name: "Carpeta en vivo", text: "Lo último de una carpeta, siempre al día" },
  todo: { name: "Pendientes", text: "Una lista corta para marcar" },
  links: { name: "Enlaces", text: "Páginas web que usas para esto" },
};
/** El nombre con el que nace cada sección (el de su contenido, no el del tipo). */
const BORN: Record<SectionType, string> = { open: "Empezar", apps: "Accesos", folder: "Últimos archivos", todo: "Pendientes", links: "Enlaces" };

export function makeSection(type: SectionType, patch: Partial<Section> = {}): Section {
  const base = { id: newId(), name: BORN[type], half: false };
  const own = {
    open: { type, items: [] as string[] },
    apps: { type, items: [] as string[], rows: false },
    folder: { type, item: null, show: 5, seen: 0 },
    todo: { type, todos: [] as Todo[] },
    links: { type, links: [] as WebLink[] },
  }[type];
  return { ...base, ...own, ...patch } as Section;
}
export const widgetSection = (kind: DeskKind, size: [number, number]): Section => ({ id: newId(), type: "widget", name: "", half: size[0] <= 2, kind, size });

// ───────── Plantillas ─────────
export type TemplateId = "work" | "study" | "play" | "download" | "blank";
export const TEMPLATES: Array<{ id: TemplateId; name: string; text: string; icon: TabIcon }> = [
  { id: "work", name: "Trabajo", text: "Abrir todo, aplicaciones, pendientes y últimos archivos", icon: "work" },
  { id: "study", name: "Estudio", text: "Materias, entregas y apuntes recientes", icon: "study" },
  { id: "play", name: "Ocio", text: "Juegos, algo para escuchar y tus enlaces", icon: "play" },
  { id: "download", name: "Descargas", text: "Lo último que llegó a una carpeta, al día", icon: "download" },
  { id: "blank", name: "En blanco", text: "Empieza vacío y ponlo a tu gusto", icon: "grid" },
];
export function templateTab(id: TemplateId, name = ""): OrgTab {
  const t = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[4];
  const s: Record<TemplateId, () => Section[]> = {
    work: () => [
      makeSection("open", { name: "Empezar a trabajar" }),
      makeSection("apps", { name: "Aplicaciones", half: true }),
      makeSection("todo", { half: true }),
      makeSection("folder"),
      makeSection("links"),
    ],
    study: () => [
      makeSection("open", { name: "Empezar a estudiar" }),
      makeSection("apps", { name: "Materias" }),
      makeSection("todo", { name: "Entregas" }),
      makeSection("folder", { name: "Apuntes recientes" }),
    ],
    play: () => [makeSection("apps", { name: "Juegos" }), makeSection("apps", { name: "Para escuchar", half: true }), makeSection("links", { half: true })],
    download: () => [makeSection("folder", { name: "Lo último que llegó", show: 12 } as Partial<Section>)],
    blank: () => [makeSection("apps")],
  };
  return { id: newId(), name, icon: t.icon, sections: s[id]() };
}

// ───────── Accesos ─────────
export const activeTab = (o: OrganizerLayout): OrgTab => o.tabs.find((t) => t.id === o.tab) ?? o.tabs[0];
const everySection = (o: OrganizerLayout) => o.tabs.flatMap((t) => t.sections);

/** Accesos del contenedor que no salen en ninguna sección (recién añadidos o soltados encima). */
export function unplaced(o: OrganizerLayout, ids: readonly string[]): string[] {
  const used = new Set(everySection(o).flatMap((s) => (s.type === "apps" || s.type === "open" ? s.items : s.type === "folder" && s.item ? [s.item] : [])));
  return ids.filter((id) => !used.has(id));
}
/** Los coloca en la primera sección de accesos de la pestaña abierta. `null` si no hay nada que colocar o dónde. */
export function adopt(o: OrganizerLayout, ids: readonly string[], section?: string): OrganizerLayout | null {
  const fresh = unplaced(o, ids);
  const tab = activeTab(o);
  const into = tab.sections.find((s) => s.type === "apps" && s.id === section) ?? tab.sections.find((s) => s.type === "apps");
  if (!fresh.length || !into) return null;
  return editSection(o, into.id, (s) => (s.type === "apps" ? { ...s, items: [...s.items, ...fresh] } : s));
}
export function editSection(o: OrganizerLayout, id: string, f: (s: Section) => Section): OrganizerLayout {
  return { ...o, tabs: o.tabs.map((t) => ({ ...t, sections: t.sections.map((s) => (s.id === id ? f(s) : s)) })) };
}
export function editTab(o: OrganizerLayout, id: string, f: (t: OrgTab) => OrgTab): OrganizerLayout {
  return { ...o, tabs: o.tabs.map((t) => (t.id === id ? f(t) : t)) };
}
/** Lleva un acceso a otra sección (o a otro sitio de la misma), justo antes de `before` (o al final). */
export function moveItem(o: OrganizerLayout, item: string, to: string, before: string | null = null): OrganizerLayout {
  const out = { ...o, tabs: o.tabs.map((t) => ({ ...t, sections: t.sections.map((s) => (s.type === "apps" ? { ...s, items: s.items.filter((i) => i !== item) } : s)) })) };
  return editSection(out, to, (s) => {
    if (s.type !== "apps") return s;
    const at = before === null ? -1 : s.items.indexOf(before);
    return { ...s, items: at < 0 ? [...s.items, item] : [...s.items.slice(0, at), item, ...s.items.slice(at)] };
  });
}
export function moveSection(t: OrgTab, id: string, to: number): OrgTab {
  const from = t.sections.findIndex((s) => s.id === id);
  if (from < 0) return t;
  const rest = t.sections.filter((s) => s.id !== id);
  const at = Math.max(0, Math.min(rest.length, to));
  return { ...t, sections: [...rest.slice(0, at), t.sections[from], ...rest.slice(at)] };
}

// ───────── Forma según el tamaño ─────────
/** Dos columnas si hay ancho; en uno bajo, una sección a la vez y las demás en pestañas. */
export function shapeOf(width: number, height: number): { columns: 1 | 2; single: boolean } {
  return { columns: width >= 520 ? 2 : 1, single: height > 0 && height < 360 };
}
/** Filas de secciones: dos medias seguidas van juntas; una media suelta ocupa todo el ancho. */
export function rowsOf(sections: Section[], columns: 1 | 2): Section[][] {
  const out: Section[][] = [];
  for (const s of sections) {
    const last = out[out.length - 1];
    if (columns === 2 && s.half && last?.length === 1 && last[0].half) last.push(s);
    else out.push([s]);
  }
  return out;
}

// ───────── Ordenar por mí ─────────
export type SortMode = "type" | "use" | "name";
type Kind = { id: string; category: string; name: string };
const GROUPS: Array<{ name: string; rows: boolean; of: string[] }> = [
  { name: "Aplicaciones", rows: false, of: ["Aplicación", "Acceso directo", "Sistema"] },
  { name: "Juegos", rows: false, of: ["Juego"] },
  { name: "Documentos", rows: true, of: ["Documento"] },
  { name: "Carpetas", rows: false, of: ["Carpeta"] },
  { name: "Imágenes", rows: true, of: ["Imagen"] },
  { name: "Música y vídeo", rows: true, of: ["Multimedia"] },
  { name: "Otros archivos", rows: true, of: ["Archivo comprimido", "Archivo"] },
];
const byName = (a: Kind, b: Kind) => a.name.localeCompare(b.name, "es", { numeric: true, sensitivity: "base" });
/**
 * Separa los accesos de la pestaña por tipo. Solo cambia en qué sección sale cada uno: las demás secciones se quedan, y
 * las de accesos se sustituyen, en su sitio, por una por tipo. Devuelve la propuesta; nada se guarda.
 */
export function sortTab(tab: OrgTab, info: readonly Kind[], mode: SortMode, uses: Record<string, number> = {}): OrgTab {
  const known = new Map(info.map((k) => [k.id, k]));
  const mine = tab.sections.flatMap((s) => (s.type === "apps" ? s.items : [])).map((id) => known.get(id)).filter((k): k is Kind => !!k);
  if (!mine.length) return tab;
  const sorted = GROUPS.map((g) => {
    const of = mine.filter((k) => g.of.includes(k.category) || (g.name === "Otros archivos" && !GROUPS.some((x) => x.of.includes(k.category))));
    const list = mode === "name" ? [...of].sort(byName) : mode === "use" ? [...of].sort((a, b) => (uses[b.id] ?? 0) - (uses[a.id] ?? 0) || byName(a, b)) : of;
    return { ...g, items: list.map((k) => k.id) };
  }).filter((g) => g.items.length);
  const made = sorted.map((g) => makeSection("apps", { id: "por-" + newId(), name: g.name, rows: g.rows, half: sorted.length > 1 && g.items.length <= 4, items: g.items } as Partial<Section>));
  const at = tab.sections.findIndex((s) => s.type === "apps");
  return { ...tab, sections: [...tab.sections.slice(0, at), ...made, ...tab.sections.slice(at).filter((s) => s.type !== "apps")] };
}

// ───────── Textos ─────────
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** «Abre 4 aplicaciones y la carpeta Proyectos». */
export function opens(items: readonly Kind[]): string {
  const folders = items.filter((i) => i.category === "Carpeta");
  const games = items.filter((i) => i.category === "Juego").length;
  const apps = items.filter((i) => ["Aplicación", "Acceso directo", "Sistema"].includes(i.category)).length;
  const files = items.length - folders.length - games - apps;
  const parts = [
    apps && plural(apps, "aplicación", "aplicaciones"),
    games && plural(games, "juego", "juegos"),
    files && plural(files, "archivo", "archivos"),
    folders.length === 1 ? `la carpeta ${folders[0].name}` : folders.length && plural(folders.length, "carpeta", "carpetas"),
  ].filter(Boolean) as string[];
  if (!parts.length) return "";
  return "Abre " + (parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " y " + parts[parts.length - 1]);
}
/** Cuándo llegó o cambió: «hace 5 min», «hoy, 9:12», «ayer», «martes», «3 dic». */
export function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  if (min < 180) return `hace ${Math.floor(min / 60)} h`;
  const d = new Date(at), n = new Date(now);
  const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (days <= 0) return `hoy, ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (days === 1) return "ayer";
  if (days < 7) return d.toLocaleDateString("es", { weekday: "long" });
  return d.toLocaleDateString("es", d.getFullYear() === n.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}
const KINDS: Array<[string, RegExp]> = [
  ["doc", /^(docx?|odt|rtf|txt|md)$/], ["pdf", /^pdf$/], ["sheet", /^(xlsx?|ods|csv)$/], ["slides", /^(pptx?|odp|key)$/],
  ["image", /^(png|jpe?g|gif|webp|bmp|svg|heic|psd|ico)$/], ["media", /^(mp3|wav|flac|ogg|m4a|mp4|mkv|avi|mov|webm)$/], ["zip", /^(zip|7z|rar|tar|gz|iso)$/], ["app", /^(exe|msi|bat|cmd|lnk|appx|msix)$/],
];
/** La ficha de un archivo: sus letras (la extensión) y de qué tipo es (para su color). */
export function badge(name: string): { text: string; kind: string } {
  const ext = /\.([^.\s]{1,8})$/.exec(name)?.[1]?.toLowerCase() ?? "";
  return { text: ext.slice(0, 4).toUpperCase() || "—", kind: KINDS.find(([, re]) => re.test(ext))?.[0] ?? "other" };
}
/** Lo que se escribe en «Enlaces»: con o sin https://. `null` si no es una página web. */
export function webAddress(raw: string): { url: string; name: string } | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[\w.-]+:\d+/.test(text) ? text : "https://" + text);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || !/\.|^localhost$/.test(url.hostname)) return null;
    return { url: url.href, name: url.hostname.replace(/^www\./, "") };
  } catch {
    return null;
  }
}
