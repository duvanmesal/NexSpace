/**
 * NexDock Taskbar 1.0 · pure model: preferences, module registry, adaptive layout and window grouping.
 * No DOM and no native calls, so it runs under `node --test`. The host (Rust) reads the same document to size the
 * dock window; the C# agent supplies the live data (windows, media, system status).
 */

export type TaskbarMode = "classic" | "companion" | "replacement";
export type TaskbarLayout = "extended" | "centered" | "compact";
export type TaskbarPosition = "bottom" | "top";
export type ModuleId = "start" | "categories" | "apps" | "media" | "stats" | "system" | "clock";
/** How the now-playing module shows the cover: a square beside the text, or filling the module behind it. */
export type MediaArt = "thumbnail" | "cover";
/** Shape of the bar: «NexDock Obsidian» (sculpted neon glass) or «Taskbar clásica» (the plain pill). Looks only. */
export type BarShape = "obsidian" | "classic";
export type Variant = "full" | "compact";
export type StartAction = "launcher" | "windows" | "search";
export type Grouping = "grouped" | "separate";

export interface ModuleConfig {
  id: ModuleId;
  enabled: boolean;
  variant: Variant;
}
export interface PinnedApp {
  /** Executable path, or shell:AppsFolder\\<AUMID> for a packaged app (the identity used to merge with running windows). */
  path: string;
  name: string;
}
export interface TaskbarConfig {
  mode: TaskbarMode;
  shape: BarShape;
  layout: TaskbarLayout;
  position: TaskbarPosition;
  /** Bar thickness in logical px (horizontal height / vertical width). */
  height: number;
  /** Width of the centered bar, % of the work area. */
  width: number;
  /** Gap between modules (px). */
  gap: number;
  /** App icon size (px). */
  icon: number;
  radius: number | null;
  separators: boolean;
  modules: ModuleConfig[];
  startAction: StartAction;
  mediaArt: MediaArt;
  grouping: Grouping;
  /** Click on the active application minimizes it (like the Windows taskbar). */
  minimizeActive: boolean;
  labels: boolean;
  clock: { hour12: "auto" | "12" | "24"; seconds: boolean; date: boolean };
  fullscreen: "hide" | "keep";
  /** 0.3.0-beta.2 · When the active window covers the bar: step behind it (default) or keep the bar on top. */
  overlap: "aside" | "keep";
  /** Experimental: reserve the screen edge with a Windows AppBar (SHAppBarMessage). Off by default. */
  reserve: boolean;
  pinned: PinnedApp[];
}

export interface ModuleSpec {
  id: ModuleId;
  name: string;
  /** Logical px along the bar for each variant; `null` = depends on content (apps). */
  full: number;
  compact: number;
  /** Lower compacts first, then hides. Essential modules never hide. */
  priority: number;
  essential: boolean;
  /** Off until the person adds it (widgets). */
  optional?: boolean;
  /** The variants a user may pick; media also allows "hidden" through `enabled`. */
  description: string;
}

export const MODULES: Record<ModuleId, ModuleSpec> = {
  start: { id: "start", name: "Inicio y búsqueda", full: 236, compact: 104, priority: 6, essential: true, description: "Botón Inicio, búsqueda y organizador." },
  categories: { id: "categories", name: "Categorías de NexSpace", full: 0, compact: 0, priority: 2, essential: false, description: "Accesos a las categorías del perfil." },
  apps: { id: "apps", name: "Aplicaciones abiertas", full: 0, compact: 0, priority: 9, essential: true, description: "Fijadas y abiertas; ventana activa; cambiar, minimizar y restaurar." },
  media: { id: "media", name: "Reproducción", full: 340, compact: 132, priority: 3, essential: false, description: "Sesión multimedia de Windows: carátula, título, artista y controles." },
  stats: { id: "stats", name: "Equipo", full: 148, compact: 84, priority: 1, essential: false, optional: true, description: "Widget: uso real del procesador y de la memoria, cada 2 segundos." },
  system: { id: "system", name: "Sistema", full: 216, compact: 138, priority: 4, essential: false, description: "Red, volumen, batería (si la hay) y acceso a ajustes rápidos, notificaciones y bandeja." },
  clock: { id: "clock", name: "Fecha y hora", full: 128, compact: 76, priority: 8, essential: true, description: "Hora y fecha del sistema; calendario al pulsar." },
};
export const MODULE_IDS = Object.keys(MODULES) as ModuleId[];
export const DEFAULT_ORDER: ModuleId[] = ["start", "categories", "apps", "media", "stats", "system", "clock"];

export const DEFAULT_TASKBAR: TaskbarConfig = {
  mode: "classic",
  shape: "obsidian",
  layout: "centered",
  position: "bottom",
  height: 64,
  width: 80,
  gap: 10,
  icon: 30,
  radius: null,
  separators: true,
  modules: DEFAULT_ORDER.map((id) => ({ id, enabled: !MODULES[id].optional, variant: "full" })),
  startAction: "launcher",
  mediaArt: "thumbnail",
  grouping: "grouped",
  minimizeActive: true,
  labels: false,
  clock: { hour12: "auto", seconds: false, date: true },
  fullscreen: "hide",
  overlap: "aside",
  reserve: false,
  pinned: [],
};

const pick = <T,>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : fallback;

/** What can be pinned and started again: a program, or a packaged app through its AppUserModelID. */
export const PINNABLE = /^(?:[a-z]:\\.+\.exe|shell:appsfolder\\[\w.-]+![\w.-]+)$/i;

/** Repairs a stored document. The replacement mode is not available yet: it is read back as companion. */
export function normalizeTaskbar(raw: unknown): TaskbarConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const d = DEFAULT_TASKBAR;
  const seen = new Set<ModuleId>();
  const modules: ModuleConfig[] = [];
  for (const m of Array.isArray(r.modules) ? r.modules : []) {
    if (!m || !MODULE_IDS.includes(m.id) || seen.has(m.id)) continue;
    seen.add(m.id);
    modules.push({ id: m.id, enabled: MODULES[m.id as ModuleId].essential ? true : m.enabled !== false, variant: pick(m.variant, ["full", "compact"], "full") });
  }
  // Modules added in a later version, or missing from the document, are appended in their default place.
  for (const id of DEFAULT_ORDER) if (!seen.has(id)) modules.splice(Math.min(DEFAULT_ORDER.indexOf(id), modules.length), 0, { id, enabled: !MODULES[id].optional, variant: "full" });
  const pinned: PinnedApp[] = [];
  for (const p of Array.isArray(r.pinned) ? r.pinned : []) {
    if (pinned.length >= 24 || !p || typeof p.path !== "string" || !PINNABLE.test(p.path) || p.path.length > 400) continue;
    if (pinned.some((q) => samePath(q.path, p.path))) continue;
    pinned.push({ path: p.path, name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 80) : baseName(p.path) });
  }
  const c = r.clock && typeof r.clock === "object" ? r.clock : {};
  return {
    mode: r.mode === "replacement" ? "companion" : pick(r.mode, ["classic", "companion"], d.mode),
    // A bar already in use before this option existed keeps its look: the new one is chosen, never imposed.
    shape: pick(r.shape, ["obsidian", "classic"], r.mode === "companion" || r.mode === "replacement" ? "classic" : d.shape),
    layout: pick(r.layout, ["extended", "centered", "compact"], d.layout),
    position: pick(r.position, ["bottom", "top"], d.position),
    height: clamp(r.height, 48, 96, d.height),
    width: clamp(r.width, 40, 100, d.width),
    gap: clamp(r.gap, 4, 24, d.gap),
    icon: clamp(r.icon, 20, 40, d.icon),
    radius: r.radius == null ? null : clamp(r.radius, 8, 48, 28),
    separators: r.separators !== false,
    modules,
    startAction: pick(r.startAction, ["launcher", "windows", "search"], d.startAction),
    mediaArt: pick(r.mediaArt, ["thumbnail", "cover"], d.mediaArt),
    grouping: pick(r.grouping, ["grouped", "separate"], d.grouping),
    minimizeActive: r.minimizeActive !== false,
    labels: r.labels === true,
    clock: { hour12: pick(c.hour12, ["auto", "12", "24"], "auto"), seconds: c.seconds === true, date: c.date !== false },
    fullscreen: pick(r.fullscreen, ["hide", "keep"], d.fullscreen),
    overlap: pick(r.overlap, ["aside", "keep"], d.overlap),
    reserve: r.reserve === true,
    pinned,
  };
}

export const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const baseName = (path: string) => (path.split("\\").pop() ?? path).replace(/\.exe$/i, "");

/** Moves a module one place (reorder from the settings list). Pure. */
export function moveModule(config: TaskbarConfig, id: ModuleId, offset: -1 | 1): TaskbarConfig {
  const modules = [...config.modules];
  const i = modules.findIndex((m) => m.id === id);
  const j = i + offset;
  if (i < 0 || j < 0 || j >= modules.length) return config;
  [modules[i], modules[j]] = [modules[j], modules[i]];
  return { ...config, modules };
}

/** Module list as the bar really uses it: the «Compacta» layout shows every module in its compact form. */
export const effectiveModules = (c: TaskbarConfig): ModuleConfig[] =>
  c.layout === "compact" ? c.modules.map((m) => ({ ...m, variant: "compact" })) : c.modules;

/**
 * Chooses one module's form. «Compacta» overrides every module, so asking for a full one there used to be saved and
 * ignored: it now leaves that layout for «Ajustada al contenido», keeping the other modules as they were seen.
 */
export function setVariant(c: TaskbarConfig, id: ModuleId, variant: Variant): TaskbarConfig {
  const modules = effectiveModules(c).map((m) => (m.id === id ? { ...m, variant } : m));
  if (c.layout !== "compact") return { ...c, modules };
  return variant === "compact" ? c : { ...c, layout: "centered", modules };
}

/**
 * The same bar in another shape. Asking for a shape asks for the bar, so the classic dock becomes the companion bar;
 * modules, pinned applications, order and every other choice stay exactly as they were.
 */
export const withShape = (c: TaskbarConfig, shape: BarShape): TaskbarConfig => ({ ...c, shape, mode: c.mode === "classic" ? "companion" : c.mode });

/** The compact clock has no room for the date: showing it asks for the full clock. */
export function setDate(c: TaskbarConfig, date: boolean): TaskbarConfig {
  const next = { ...c, clock: { ...c.clock, date } };
  return date && effectiveModules(c).some((m) => m.id === "clock" && m.variant === "compact") ? setVariant(next, "clock", "full") : next;
}
/** Whether the date is really on the bar. */
export const dateShown = (c: TaskbarConfig) => c.clock.date && !effectiveModules(c).some((m) => m.id === "clock" && m.variant === "compact");

/** Fingerprint (32-bit FNV-1a) of what NexDock paints; the dock reports it and «Aplicar» waits for that report. */
export function fingerprint(config: TaskbarConfig, glass = ""): number {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify([config, glass])) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h;
}

// ───────── Adaptive layout ─────────

export interface PlannedModule {
  id: ModuleId;
  variant: Variant;
  /** Logical px reserved along the bar (apps: what is left). */
  size: number;
}
export interface DockPlan {
  modules: PlannedModule[];
  /** Modules hidden because there was no room (reported in the settings preview). */
  dropped: ModuleId[];
  /** Room left for the apps strip (px); below one icon the strip scrolls. */
  appsRoom: number;
}

/** Width of one app button for the given icon size. */
export const appPitch = (icon: number) => icon + 22;

/**
 * Decides each module's variant for the available length. Essential modules (start, apps, clock) are never
 * hidden; the others compact first (lowest priority first) and then hide. The apps strip receives the rest and
 * scrolls when the windows do not fit, so icons are never squeezed.
 * In a vertical bar every module uses its compact form.
 */
export function planDock(config: TaskbarConfig, length: number, opts: { vertical?: boolean; categories?: number; apps?: number } = {}): DockPlan {
  const { vertical = false, categories = 0, apps = 0 } = opts;
  const pitch = appPitch(config.icon);
  // Room the open apps need before other modules may keep their full size: up to four icons (plus the scroll
  // arrows when there are more), never fewer than two.
  const shown = Math.min(Math.max(apps, 2), 4);
  const minApps = shown * pitch + (apps > shown ? 56 : 16);
  const active = config.modules.filter((m) => m.enabled);
  const size = (m: ModuleConfig, v: Variant) =>
    m.id === "categories" ? Math.max(categories, 1) * (vertical ? 44 : pitch) + 8 : m.id === "apps" ? 0 : vertical ? 44 : m.id === "media" && v === "full" ? (config.mediaArt === "cover" ? (config.shape === "obsidian" ? 490 : 400) : MODULES.media.full + (config.shape === "obsidian" ? 30 : 0)) : MODULES[m.id][v];
  const plan = active.map((m) => ({ id: m.id, variant: (vertical ? "compact" : m.variant) as Variant, size: 0 }));
  const sepCost = config.gap + (config.separators ? 1 : 0);
  const fixed = () => plan.reduce((s, p) => s + size(active.find((m) => m.id === p.id)!, p.variant), 0) + (plan.length - 1) * sepCost + 24;
  const dropped: ModuleId[] = [];
  const byPriority = [...plan].sort((a, b) => MODULES[a.id].priority - MODULES[b.id].priority);
  for (const p of byPriority) {
    if (length - fixed() >= minApps) break;
    if (p.variant === "full" && MODULES[p.id].compact > 0) p.variant = "compact";
  }
  for (const p of byPriority) {
    if (length - fixed() >= minApps) break;
    if (!MODULES[p.id].essential) {
      plan.splice(plan.indexOf(p), 1);
      dropped.push(p.id);
    }
  }
  const appsRoom = Math.max(0, length - fixed());
  for (const p of plan) p.size = p.id === "apps" ? Math.min(appsRoom, Math.max(minApps, apps * pitch + 16)) : size(active.find((m) => m.id === p.id)!, p.variant);
  return { modules: plan, dropped, appsRoom };
}

// ───────── Open windows ─────────

export interface WindowInfo {
  /** Window handle as a decimal string (opaque for the UI). */
  id: string;
  /** Application identity: executable path, lower-case. */
  app: string;
  name: string;
  title: string;
  icon: string | null;
  minimized: boolean;
  /** True when this is the last active external window (the dock itself never counts). */
  active: boolean;
  /** The agent can launch this executable again (not packaged apps). */
  launchable: boolean;
}
export interface AppEntry {
  key: string;
  name: string;
  icon: string | null;
  path: string | null;
  pinned: boolean;
  windows: WindowInfo[];
  active: boolean;
  /** Every window is minimized (the app is open but nothing is on screen). */
  minimized: boolean;
}

/**
 * Keeps every entry where it was: Windows lists its windows from front to back, so without this the icons moved on
 * every change of focus. Pinned ones first (their own order), then the known ones, then the new ones.
 */
export function keepOrder(entries: AppEntry[], previous: readonly string[]): AppEntry[] {
  const place = (e: AppEntry, i: number) => {
    const at = previous.indexOf(e.key);
    return e.pinned ? i - entries.length : at < 0 ? previous.length + i : at;
  };
  return entries
    .map((e, i) => ({ e, at: place(e, i) }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.e);
}

/**
 * Merges pinned applications and open windows into the strip, in a stable order: pinned first (their order),
 * then running applications in order of appearance. Grouped: one entry per application. Separate: one entry per
 * window, and a pinned app that is running is not drawn twice.
 */
export function groupWindows(windows: WindowInfo[], pinned: PinnedApp[], grouping: Grouping): AppEntry[] {
  const entries: AppEntry[] = [];
  const entry = (w: WindowInfo[], key: string, pin?: PinnedApp): AppEntry => ({
    key,
    name: pin?.name ?? w[0]?.name ?? "",
    // 0.3.0-beta.2: a pinned app without windows uses the icon of its executable (key = lower-case path, as the agent sends it).
    icon: w.find((x) => x.icon)?.icon ?? (pin ? pin.path.toLowerCase() : null),
    path: pin?.path ?? (w[0]?.launchable ? w[0].app : null),
    pinned: !!pin,
    windows: w,
    active: w.some((x) => x.active),
    minimized: w.length > 0 && w.every((x) => x.minimized),
  });
  const used = new Set<string>();
  for (const p of pinned) {
    const mine = windows.filter((w) => samePath(w.app, p.path));
    mine.forEach((w) => used.add(w.id));
    if (grouping === "grouped" || mine.length === 0) entries.push(entry(mine, "pin:" + p.path.toLowerCase(), p));
    else mine.forEach((w, i) => entries.push(entry([w], "win:" + w.id, i === 0 ? p : undefined)));
  }
  const rest = windows.filter((w) => !used.has(w.id));
  if (grouping === "separate") rest.forEach((w) => entries.push(entry([w], "win:" + w.id)));
  else {
    const order: string[] = [];
    const byApp = new Map<string, WindowInfo[]>();
    for (const w of rest) {
      if (!byApp.has(w.app)) {
        byApp.set(w.app, []);
        order.push(w.app);
      }
      byApp.get(w.app)!.push(w);
    }
    for (const app of order) entries.push(entry(byApp.get(app)!, "app:" + app));
  }
  return entries;
}

/** What a click on an app button does. */
export type AppClick = { op: "launch"; path: string } | { op: "activate" | "minimize"; id: string } | { op: "list" } | { op: "none" };
export function clickAction(e: AppEntry, minimizeActive: boolean): AppClick {
  if (e.windows.length === 0) return e.path ? { op: "launch", path: e.path } : { op: "none" };
  if (e.windows.length > 1) return { op: "list" };
  const w = e.windows[0];
  if (w.active && !w.minimized && minimizeActive) return { op: "minimize", id: w.id };
  return { op: "activate", id: w.id };
}

// ───────── Clock ─────────

export function clockParts(now: Date, cfg: TaskbarConfig["clock"], locale?: string) {
  const hour12 = cfg.hour12 === "auto" ? undefined : cfg.hour12 === "12";
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", second: cfg.seconds ? "2-digit" : undefined, hour12 }).format(now);
  const date = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(now);
  const long = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
  return { time, date, long };
}
/** Milliseconds until the next visible change (next second or next minute). */
export const nextTick = (now: Date, seconds: boolean) => (seconds ? 1000 - now.getMilliseconds() : 60000 - (now.getSeconds() * 1000 + now.getMilliseconds())) + 15;

/** Month grid for the calendar panel: weeks starting on Monday, `null` outside the month. */
export function monthGrid(year: number, month: number): (number | null)[][] {
  const first = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** Battery readout for the System module. A PC without a battery shows nothing (not an error); a failed read says so. */
export type BatteryView = { kind: "hidden" } | { kind: "error"; label: string } | { kind: "battery"; label: string; level: "low" | "medium" | "full"; charging: boolean; percent: number };
export function batteryView(b: { state?: string; present: boolean; plugged: boolean | null; charging: boolean; percent: number | null; error?: boolean }): BatteryView {
  const state = b.state ?? (b.error ? "error" : b.present ? "present" : "none");
  if (state === "error") return { kind: "error", label: "No se pudo leer el estado de la batería" };
  if (state !== "present" || b.percent == null) return { kind: "hidden" };
  const percent = Math.max(0, Math.min(100, Math.round(b.percent)));
  return {
    kind: "battery",
    percent,
    charging: b.charging,
    level: percent < 20 ? "low" : percent < 60 ? "medium" : "full",
    label: `Batería ${percent} %${b.charging ? ", cargando" : b.plugged ? ", conectada" : ""}`,
  };
}
