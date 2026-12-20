/**
 * Liquid Glass 3.1 · appearance model. Pure: no DOM, no React, testable with `node --test`.
 *
 * One versioned document (`Look`) holds every visual choice. It travels inside the existing workspace
 * preferences (`UiPreferences.Look`, a JSON string), so there is a single configuration system and old
 * workspaces keep loading: a missing or broken document normalises to the defaults derived from the legacy
 * fields (material, accent, motion, tile size).
 *
 * Inheritance: global → (dock | container override) → effective value. Overrides store only differences.
 * Every token is computed here; the CSS layer only consumes `--nx-*` variables.
 */
import { contrast, ensureContrast, mix, parseHex, readableInk, toHex, type Rgb } from "./color.ts";

import { DEFAULT_TASKBAR, normalizeTaskbar, type TaskbarConfig } from "./taskbar.ts";
import { DEFAULT_WALLPAPER, normalizeWallpaper, parseRgb, type WallPalette, type WallpaperLook } from "./wallpaper.ts";
import { normalizeGrid, type GridLook } from "./grid.ts";

export const LOOK_VERSION = 1;
export const PRESET_IDS = ["liquid", "frosted", "fluent", "minimal", "solid"] as const;
export type PresetId = (typeof PRESET_IDS)[number];
/** Finishes of Liquid Glass: one global choice for every surface that uses that style. */
export const GLASS_IDS = ["clear", "frost", "reflect", "neon", "aurora", "dew", "onyx", "opal", "agate"] as const;
export type GlassId = (typeof GLASS_IDS)[number];
/**
 * Neon Liquid Glass: «neon» is Neon Eléctrico and «aurora» Neon Aurora (an aurora ribbon, ADR-027). Both
 * are dark glass by design, so they only paint with a dark theme; the light theme keeps the clean crystal.
 */
export const isNeon = (glass: GlassId) => glass === "neon" || glass === "aurora";
/** The minimal finishes (ADR-027): Cuarzo Rocío, Ónix Eclipse, Ópalo Prisma and Ágata Tinta. Dark glass too (ui/minimal.css). */
export const MINIMAL_IDS = ["dew", "onyx", "opal", "agate"] as const;
export const isMinimal = (glass: GlassId) => (MINIMAL_IDS as readonly string[]).includes(glass);
/**
 * Finishes painted by ui/minimal.css with Liquid Glass and a dark theme (ADR-027): the four minimal ones and the three basic
 * ones (Diamante Nítido, Selenita Bruma, Zafiro Marea). The basic ones keep their earlier glass with the light theme.
 */
export const isMineral = (glass: GlassId) => isMinimal(glass) || glass === "clear" || glass === "frost" || glass === "reflect";
/** Finishes that only exist as dark glass: picking one selects the dark theme; with the light theme they show «clear». */
export const darkOnly = (glass: GlassId) => isNeon(glass) || isMinimal(glass);
/** Finish painted by ui/minimal.css that the bar wears, if any (its lit edge is drawn by taskbar/Obsidian.tsx). */
export const minimalBar = (look: { preset: string; glass: GlassId; theme: Theme }, systemDark = true): GlassId | undefined =>
  look.preset === "liquid" && isMineral(look.glass) && (look.theme === "dark" || (look.theme === "system" && systemDark)) ? look.glass : undefined;
/** The bar follows the style chosen in «Estilos y materiales», whatever its shape: is that style Neon? */
export const neonBar = (look: { preset: string; glass: GlassId }) => look.preset === "liquid" && isNeon(look.glass);
/** Neon glass of the bar: the clearer one only with «Aurora». */
/** reproductor-v3 · Ónix Eclipse and Diamante Nítido: the glass reacts to the mouse like a liquid (instead of the light that follows it). */
export const liquidPointer = (look: { preset: string; glass: GlassId; taskbar?: { pointer?: string } }) =>
  look.preset === "liquid" && (look.glass === "onyx" || look.glass === "clear") && look.taskbar?.pointer !== "light";
export const obsidianTone = (glass: GlassId): "neon" | "aurora" => (glass === "aurora" ? "aurora" : "neon");
export type Theme = "dark" | "light" | "system";
export type Shadow = "none" | "soft" | "normal" | "deep";
export type Labels = "always" | "hover" | "hidden";
export type IconStyle = "original" | "glass" | "minimal";
export type Motion = "reduced" | "normal" | "enhanced";
export type IconSize = "auto" | 32 | 40 | 48 | 64;
export type Header = "full" | "compact";
export type Density = "compact" | "comfortable" | "large";
/** Liquid Glass 3.2 · window sizing: one size class for all, height fitted to the rows in use, or free. */
export type Sizing = "uniform" | "adaptive" | "custom";
export type FrameClass = "compact" | "standard" | "large";
export const SIZINGS: Sizing[] = ["uniform", "adaptive", "custom"];
export const FRAME_CLASSES: FrameClass[] = ["compact", "standard", "large"];
/** Rows an adaptive container may show before it uses pages. */
export const ROW_CHOICES = [2, 3, 4, 5, 6, 7, 8];
export const DEFAULT_ROWS = 4;

/** Logical size of each class (CSS px). Chosen so that two rows plus the pager fit exactly (see layout.test). */
export const FRAME_SIZES: Record<FrameClass, { width: number; height: number }> = {
  compact: { width: 336, height: 272 },
  standard: { width: 400, height: 288 },
  large: { width: 488, height: 376 },
};

/** Visual values that a container or the dock may override. `null` = take it from the preset. */
export interface Surface {
  preset: PresetId;
  opacity: number | null; // 20..95 (%)
  intensity: number; // 0..100
  reflections: number | null; // 0..100
  shadow: Shadow | null;
  radius: number | null; // 4..24 px (CSS; DWM caps native windows at 8 px)
  accent: string | null; // #rrggbb; null = global accent
}
export interface Layout {
  iconSize: IconSize;
  iconGap: number | null; // 0..16 px
  density: Density;
  labels: Labels;
  iconStyle: IconStyle;
  header: Header;
}
export interface Look extends Surface, Layout {
  v: number;
  /** Finish of the Liquid Glass style (ignored by the other styles, kept when switching between them). */
  glass: GlassId;
  theme: Theme;
  motion: Motion;
  /** Menus and floating sheets: follow the surface material or stay solid (most legible). */
  menus: "match" | "solid";
  /** 0.3.0-beta.2 · File extensions in labels: hide those of shortcuts and links (.lnk, .url) or show them all. */
  extensions: "hide-links" | "show";
  dock: DockLook;
  containers: Record<string, ContainerLook>;
  profiles: AppearanceProfile[];
  profile: string | null;
  /** Window sizing of the containers (not part of visual profiles: applying a profile never resizes windows). */
  sizing: Sizing;
  frame: FrameClass;
  /** Rows of each adaptive container before it uses pages, by container id; absent = `DEFAULT_ROWS`. */
  rows: Record<string, number>;
  /** NexDock Taskbar 1.0 · mode, modules, layout and behaviour of the dock (not part of visual profiles). */
  taskbar: TaskbarConfig;
  /** mockups-gif-adaptativo · «Colores del fondo de pantalla»: NexDock and the containers take the wallpaper's colours. */
  wallpaper: WallpaperLook;
  /** ADR-032 · the grid of the desktop. Absent in a document written before it: the Workspace offers to align. */
  grid?: GridLook;
  /** Step at which the welcome resumes. NexCore sets «pending» in a brand-new library; gone once it was completed or left. */
  welcome?: "pending" | "dock" | "offer";
}
export type DockLook = Partial<Omit<Surface, "intensity">> & { spacing?: number; indicators?: "dot" | "bar" | "none" };
export type ContainerLook = Partial<Omit<Surface, "intensity">> & Partial<Layout>;
export type ProfileBody = Omit<Look, "v" | "containers" | "profiles" | "profile" | "sizing" | "frame" | "rows" | "taskbar" | "wallpaper" | "welcome" | "grid">;
export interface AppearanceProfile {
  id: string;
  name: string;
  body: ProfileBody;
}

export interface PresetSpec {
  name: string;
  text: string;
  /** Surface tint per theme. */
  tint: { dark: Rgb; light: Rgb };
  opacity: number; // 0..1
  reflections: number; // 0..100
  shadow: Shadow;
  radius: number;
  /** Top edge highlight (0..1, before intensity). */
  highlight: number;
  /** Uniform border alpha (0..1). */
  border: number;
  /** In-window blur for sheets and menus (px). The desktop behind the window is never blurred by CSS. */
  blur: number;
  controls: "lifted" | "soft" | "outlined" | "bare" | "solid";
  /** Legacy CSS material the preset requests (native = Windows acrylic when the system allows it). */
  material: "glass" | "solid" | "system";
}

export const PRESETS: Record<PresetId, PresetSpec> = {
  liquid: {
    name: "Liquid Glass",
    text: "Translúcido, con luz especular y volumen",
    tint: { dark: [14, 22, 38], light: [244, 248, 255] },
    opacity: 0.66, reflections: 100, shadow: "normal", radius: 20, highlight: 0.7, border: 0.14, blur: 22,
    controls: "lifted", material: "glass",
  },
  frosted: {
    name: "Frosted Glass",
    text: "Esmerilado, neutro y difuso",
    tint: { dark: [60, 64, 72], light: [228, 231, 236] },
    opacity: 0.8, reflections: 25, shadow: "soft", radius: 16, highlight: 0.22, border: 0.2, blur: 32,
    controls: "soft", material: "glass",
  },
  fluent: {
    name: "Fluent",
    text: "Al estilo de Windows 11; acrílico si Windows lo permite",
    tint: { dark: [32, 32, 32], light: [243, 243, 243] },
    opacity: 0.84, reflections: 10, shadow: "normal", radius: 8, highlight: 0.14, border: 0.14, blur: 24,
    controls: "outlined", material: "system",
  },
  minimal: {
    name: "Minimal",
    text: "Poca ornamentación y controles compactos",
    tint: { dark: [24, 26, 30], light: [250, 250, 251] },
    opacity: 0.9, reflections: 0, shadow: "none", radius: 12, highlight: 0.06, border: 0.06, blur: 0,
    controls: "bare", material: "glass",
  },
  solid: {
    name: "Solid",
    text: "Opaco, máxima legibilidad y el más ligero",
    tint: { dark: [26, 32, 44], light: [240, 243, 248] },
    opacity: 1, reflections: 0, shadow: "soft", radius: 8, highlight: 0.1, border: 0.12, blur: 0,
    controls: "solid", material: "solid",
  },
};

/**
 * Finishes of Liquid Glass. Each one is clean by construction: one uniform 1 px edge, no grain, no inner shadows.
 * Without Windows acrylic nothing can blur the desktop behind the window, so none of them pretends to: «Vidrio
 * esmerilado» is a nearly opaque milky veil. `veil` is the strongest white light over the content area; it enters
 * the reading model (lookTokens), so a finish can never make the text unreadable.
 */
export interface GlassSpec extends Pick<PresetSpec, "name" | "text" | "tint" | "opacity" | "reflections" | "highlight" | "border"> {
  veil: number;
}
const CLEAR: GlassSpec = {
  name: "", text: "",
  tint: { dark: [14, 22, 36], light: [247, 250, 254] },
  opacity: 0.68, reflections: 45, highlight: 0.5, border: 0.3, veil: 0.06,
};
export const GLASSES: Record<GlassId, GlassSpec> = {
  clear: {
    name: "Diamante Nítido",
    text: "Transparente, con un filo de luz y cortes como facetas",
    tint: { dark: [14, 22, 36], light: [247, 250, 254] },
    opacity: 0.68, reflections: 45, highlight: 0.5, border: 0.3, veil: 0.06,
  },
  frost: {
    name: "Selenita Bruma",
    text: "Vidrio lechoso y satinado, con una bruma perlada arriba",
    tint: { dark: [47, 61, 83], light: [220, 229, 241] },
    opacity: 0.93, reflections: 40, highlight: 0.4, border: 0.24, veil: 0.065,
  },
  reflect: {
    name: "Zafiro Marea",
    text: "Azul que vira a violeta; la luz entra en ondas, como el agua",
    tint: { dark: [11, 22, 52], light: [230, 239, 255] },
    opacity: 0.84, reflections: 100, highlight: 0.6, border: 0.26, veil: 0.09,
  },
  neon: {
    name: "Neon Eléctrico",
    text: "Vidrio azul noche con un filo de luz neón; para fondos oscuros",
    tint: { dark: [9, 18, 50], light: [247, 250, 254] },
    opacity: 0.78, reflections: 100, highlight: 0.5, border: 0.3, veil: 0.09,
  },
  aurora: {
    name: "Neon Aurora",
    text: "Una cinta de aurora verde, turquesa y magenta sobre vidrio de noche",
    tint: { dark: [20, 31, 70], light: [247, 250, 254] },
    opacity: 0.84, reflections: 100, highlight: 0.5, border: 0.3, veil: 0.09,
  },
  // The minimal finishes keep the numbers of «clear» (reading model, previews); ui/minimal.css paints their glass.
  dew: { ...CLEAR, name: "Cuarzo Rocío", text: "Minimalista: vidrio sin color; la luz solo en dos esquinas" },
  onyx: { ...CLEAR, name: "Ónix Eclipse", text: "Minimalista: negro mate y una media luna de luz cálida" },
  opal: { ...CLEAR, name: "Ópalo Prisma", text: "Minimalista: vidrio neutro; la luz se abre en color en dos esquinas" },
  agate: { ...CLEAR, name: "Ágata Tinta", text: "Minimalista: todo en un solo color, el de «Colores y tema»" },
};
/** Numbers of a style, with the finish applied when the style is Liquid Glass. */
export const presetSpec = (e: Pick<Look, "preset" | "glass">): PresetSpec & { veil: number } => {
  const base = { ...PRESETS[e.preset], veil: 0 };
  if (e.preset !== "liquid") return base;
  const { name: _n, text: _t, ...glass } = GLASSES[e.glass];
  return { ...base, ...glass };
};

/** Painted layers of a Liquid Glass finish: edge (border colour and one inner line) and light (background layers). */
function glassLayers(id: GlassId, dark: boolean, light: number): { border: string; edge: string; gloss: string; head: string | null } {
  const w = (a: number) => rgba([255, 255, 255], Math.min(1, a * light));
  if (isMinimal(id)) id = "clear";
  const border = dark ? rgba([255, 255, 255], { clear: 0.3, frost: 0.24, reflect: 0.26, neon: 0.3, aurora: 0.3 }[id as "clear"]) : rgba([20, 32, 51], 0.16);
  const edge = dark ? `inset 0 1px 0 ${rgba([255, 255, 255], { clear: 0.2, frost: 0.14, reflect: 0.26, neon: 0.2, aurora: 0.2 }[id as "clear"])}` : "inset 0 0 0 1px rgba(255, 255, 255, 0.7)";
  if (id === "aurora") return {
    // Only previews and cards outside the windows use these layers: ui/neon.css paints the real ones.
    border: "rgba(109, 255, 191, 0.8)", edge: "inset 8px 6px 12px -9px rgba(109, 255, 191, 0.7), inset -8px -6px 12px -9px rgba(255, 127, 216, 0.7)", head: null,
    gloss: "radial-gradient(60% 70% at 0% 0%, rgba(80, 255, 190, 0.2), rgba(80, 255, 190, 0) 70%), radial-gradient(70% 80% at 100% 100%, rgba(200, 90, 255, 0.3), rgba(200, 90, 255, 0) 70%)",
  };
  if (isNeon(id)) return {
    // Only previews and cards outside the windows use these layers: ui/neon.css paints the real ones.
    border: "rgba(104, 190, 255, 0.8)", edge: "inset 8px 6px 12px -9px rgba(88, 225, 255, 0.7), inset -8px -6px 12px -9px rgba(176, 100, 255, 0.8)", head: null,
    gloss: "radial-gradient(60% 70% at 0% 0%, rgba(54, 190, 255, 0.22), rgba(54, 190, 255, 0) 70%), radial-gradient(70% 80% at 100% 100%, rgba(142, 76, 255, 0.34), rgba(142, 76, 255, 0) 70%)",
  };
  if (id === "clear") return { border, edge, head: null, gloss: `linear-gradient(118deg, ${w(dark ? 0.06 : 0.5)} 0%, ${w(dark ? 0.02 : 0.2)} 22%, rgba(255, 255, 255, 0) 46%)` };
  if (id === "frost") return {
    border, edge,
    head: dark ? "linear-gradient(180deg, rgba(16, 24, 38, 0.6), rgba(16, 24, 38, 0.46))" : "linear-gradient(180deg, rgba(255, 255, 255, 0.5), rgba(255, 255, 255, 0.3))",
    gloss: `linear-gradient(180deg, ${w(dark ? 0.06 : 0.45)} 0%, ${w(dark ? 0.02 : 0.15)} 55%, rgba(255, 255, 255, 0) 100%)`,
  };
  // Two crisp diagonal sheens towards the top-right corner and a violet glow in the bottom-right one.
  const a = dark ? 0.085 : 0.55, b = dark ? 0.05 : 0.35, none = "rgba(255, 255, 255, 0)";
  return {
    border, edge, head: null,
    gloss: [
      `radial-gradient(70% 90% at 100% 100%, ${rgba([138, 92, 255], (dark ? 0.34 : 0.2) * Math.min(1, light))}, rgba(138, 92, 255, 0) 70%)`,
      `radial-gradient(60% 80% at 0% 100%, ${rgba([40, 130, 255], (dark ? 0.2 : 0.14) * Math.min(1, light))}, rgba(40, 130, 255, 0) 70%)`,
      `linear-gradient(116deg, ${none} 50%, ${w(a * 0.35)} 50.3%, ${w(a)} 66%, ${none} 66.3%, ${none} 71%, ${w(b * 0.4)} 71.3%, ${w(b)} 79%, ${none} 79.3%)`,
    ].join(", "),
  };
}

export const DEFAULT_LOOK: Look = {
  v: LOOK_VERSION,
  glass: "neon",
  preset: "liquid",
  opacity: null,
  intensity: 60,
  reflections: null,
  shadow: null,
  radius: null,
  accent: null,
  iconSize: "auto",
  iconGap: null,
  density: "comfortable",
  labels: "always",
  iconStyle: "glass",
  header: "full",
  theme: "dark",
  motion: "normal",
  menus: "match",
  extensions: "hide-links",
  dock: {},
  containers: {},
  profiles: [],
  profile: "neon",
  sizing: "custom",
  frame: "standard",
  rows: {},
  taskbar: DEFAULT_TASKBAR,
  wallpaper: DEFAULT_WALLPAPER,
};

/** Built-in profiles: never stored, never deletable. Applying one replaces the global visual choices. */
export const BUILTIN_PROFILES: AppearanceProfile[] = [{ id: "neon", name: "Neon Liquid Glass", body: profileBody(DEFAULT_LOOK) }, ...PRESET_IDS.map((id) => ({
  id,
  name: PRESETS[id].name,
  body: profileBody({ ...DEFAULT_LOOK, glass: "clear", preset: id, iconStyle: id === "minimal" || id === "solid" ? "minimal" : id === "fluent" ? "original" : "glass", header: id === "minimal" ? "compact" : "full", motion: id === "solid" ? "reduced" : "normal" }),
}))];

export const LIMITS = { opacity: [20, 95], intensity: [0, 100], reflections: [0, 100], radius: [4, 24], iconGap: [0, 16], spacing: [4, 20] } as const;
export const MAX_PROFILES = 24;
export const MAX_DOCUMENT = 60_000; // characters; the host refuses larger documents

const SHADOWS: Shadow[] = ["none", "soft", "normal", "deep"];
const ICON_SIZES: IconSize[] = ["auto", 32, 40, 48, 64];

const clampNum = (v: unknown, [lo, hi]: readonly [number, number]): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null;
const oneOf = <T,>(v: unknown, options: readonly T[]): T | undefined => (options as readonly unknown[]).includes(v) ? (v as T) : undefined;
const hex = (v: unknown): string | null => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Legacy preferences that existed before Look (UiPreferences fields). */
export interface LegacyUi {
  material?: string;
  motion?: string;
  accent?: string;
  tileSize?: string;
  look?: string;
}

/** Defaults for a workspace that never stored a Look: respects what the user chose in Liquid Glass 2.0. */
export function migrateLegacy(ui: LegacyUi | undefined): Look {
  const look = structuredCloneLook(DEFAULT_LOOK);
  if (!ui) return look;
  if (ui.material === "solid") Object.assign(look, { preset: "solid", profile: null });
  if (ui.material === "reinforced") Object.assign(look, { opacity: 90, profile: null });
  if (ui.motion === "reduced") look.motion = "reduced";
  look.density = oneOf(ui.tileSize, ["compact", "comfortable", "large"] as const) ?? "comfortable";
  return look;
}

function structuredCloneLook(look: Look): Look {
  return JSON.parse(JSON.stringify(look)) as Look;
}

function surfacePart(raw: Record<string, unknown>, partial: boolean): Partial<Surface> {
  const out: Partial<Surface> = {};
  const preset = oneOf(raw.preset, PRESET_IDS);
  if (preset) out.preset = preset;
  for (const key of ["opacity", "reflections", "radius"] as const) {
    if (raw[key] === null && !partial) out[key] = null;
    const n = clampNum(raw[key], LIMITS[key]);
    if (n !== null) out[key] = n;
  }
  const intensity = clampNum(raw.intensity, LIMITS.intensity);
  if (intensity !== null) out.intensity = intensity;
  const shadow = oneOf(raw.shadow, SHADOWS);
  if (shadow) out.shadow = shadow;
  const accent = hex(raw.accent);
  if (accent) out.accent = accent;
  return out;
}

function layoutPart(raw: Record<string, unknown>): Partial<Layout> {
  const out: Partial<Layout> = {};
  const size = oneOf(raw.iconSize, ICON_SIZES);
  if (size !== undefined) out.iconSize = size;
  const gap = clampNum(raw.iconGap, LIMITS.iconGap);
  if (gap !== null) out.iconGap = gap;
  const density = oneOf(raw.density, ["compact", "comfortable", "large"] as const);
  if (density) out.density = density;
  const labels = oneOf(raw.labels, ["always", "hover", "hidden"] as const);
  if (labels) out.labels = labels;
  const style = oneOf(raw.iconStyle, ["original", "glass", "minimal"] as const);
  if (style) out.iconStyle = style;
  const header = oneOf(raw.header, ["full", "compact"] as const);
  if (header) out.header = header;
  return out;
}

function dockPart(raw: Record<string, unknown>): DockLook {
  const out: DockLook = surfacePart(raw, true);
  delete (out as Partial<Surface>).intensity;
  const spacing = clampNum(raw.spacing, LIMITS.spacing);
  if (spacing !== null) out.spacing = spacing;
  const indicators = oneOf(raw.indicators, ["dot", "bar", "none"] as const);
  if (indicators) out.indicators = indicators;
  return out;
}

function containerPart(raw: Record<string, unknown>): ContainerLook {
  const out: ContainerLook = { ...surfacePart(raw, true), ...layoutPart(raw) };
  delete (out as Partial<Surface>).intensity;
  return out;
}

function bodyPart(raw: Record<string, unknown>, base: Look): ProfileBody {
  const merged = { ...base, ...surfacePart(raw, false), ...layoutPart(raw) } as Look;
  merged.glass = oneOf(raw.glass, GLASS_IDS) ?? "clear"; // documents written before the neon finish keep what they showed
  merged.theme = oneOf(raw.theme, ["dark", "light", "system"] as const) ?? base.theme;
  merged.motion = oneOf(raw.motion, ["reduced", "normal", "enhanced"] as const) ?? base.motion;
  merged.menus = oneOf(raw.menus, ["match", "solid"] as const) ?? base.menus;
  merged.extensions = oneOf(raw.extensions, ["hide-links", "show"] as const) ?? base.extensions;
  merged.dock = dockPart(obj(raw.dock));
  return profileBody(merged);
}

export function profileBody(look: Look): ProfileBody {
  const { v: _v, containers: _c, profiles: _p, profile: _id, sizing: _s, frame: _f, rows: _r, taskbar: _t, wallpaper: _wp, welcome: _w, grid: _g, ...body } = look as Look;
  return JSON.parse(JSON.stringify(body)) as ProfileBody;
}

/**
 * Validates and repairs any input: unknown keys are dropped, numbers are clamped, invalid values fall back
 * to the defaults (or to the legacy preferences when the document is missing). Never throws.
 */
export function normalizeLook(input: unknown, legacy?: LegacyUi): Look {
  const base = migrateLegacy(legacy);
  let raw: Record<string, unknown>;
  try {
    raw = obj(typeof input === "string" ? (input.trim() ? JSON.parse(input) : {}) : input);
  } catch {
    return base;
  }
  const { welcome, ...choices } = raw;
  const mark = oneOf(welcome, ["pending", "dock", "offer"] as const);
  const pending = mark ? { welcome: mark } : {};
  if (Object.keys(choices).length === 0) return { ...base, ...pending }; // nothing chosen yet
  const version = typeof raw.v === "number" ? raw.v : 0;
  if (version > LOOK_VERSION) return base; // written by a newer NexSpace: do not guess, keep safe defaults
  const look = { ...base, ...bodyPart(raw, base), ...pending, v: LOOK_VERSION } as Look;
  look.containers = {};
  for (const [id, value] of Object.entries(obj(raw.containers)).slice(0, 400)) {
    if (!ID.test(id)) continue;
    const part = containerPart(obj(value));
    if (Object.keys(part).length) look.containers[id] = part;
  }
  look.profiles = [];
  const seen = new Set(BUILTIN_PROFILES.map((p) => p.id));
  for (const value of Array.isArray(raw.profiles) ? raw.profiles.slice(0, MAX_PROFILES) : []) {
    const p = obj(value);
    const id = typeof p.id === "string" && ID.test(p.id) && !seen.has(p.id) ? p.id : null;
    const name = typeof p.name === "string" ? p.name.trim().slice(0, 40) : "";
    if (!id || !name) continue;
    seen.add(id);
    look.profiles.push({ id, name, body: bodyPart(obj(p.body), base) });
  }
  look.profile = typeof raw.profile === "string" && seen.has(raw.profile) ? raw.profile : null;
  look.sizing = oneOf(raw.sizing, SIZINGS) ?? base.sizing;
  look.frame = oneOf(raw.frame, FRAME_CLASSES) ?? base.frame;
  look.rows = {};
  for (const [id, value] of Object.entries(obj(raw.rows)).slice(0, 400))
    if (ID.test(id) && ROW_CHOICES.includes(value as number) && value !== DEFAULT_ROWS) look.rows[id] = value as number;
  look.taskbar = normalizeTaskbar(raw.taskbar);
  look.wallpaper = normalizeWallpaper(raw.wallpaper);
  if (raw.grid && typeof raw.grid === "object") look.grid = normalizeGrid(raw.grid);
  else delete look.grid;
  return look;
}

export const serializeLook = (look: Look) => JSON.stringify(look);

/* ───────── Inheritance ───────── */

export interface Effective extends Surface, Layout {
  glass: GlassId;
  /** Only read for the mouse reaction of Ónix and Diamante (absent in previews built by hand). */
  taskbar?: { pointer?: string };
  theme: Theme;
  motion: Motion;
  menus: "match" | "solid";
  spacing: number;
  indicators: "dot" | "bar" | "none";
}

const defined = <T extends object>(part: T): Partial<T> =>
  Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Effective values for one surface: global → dock or container override. */
export function effectiveLook(look: Look, scope: { kind: "global" | "dock" | "container"; id?: string } = { kind: "global" }): Effective {
  const base: Effective = { ...look, spacing: 8, indicators: "dot" };
  if (scope.kind === "dock") {
    const d = defined(look.dock);
    // A different preset on the dock resets the preset-driven values the dock did not set itself.
    const reset = d.preset && d.preset !== look.preset ? { opacity: null, reflections: null, shadow: null, radius: null } : {};
    return { ...base, ...reset, ...d } as Effective;
  }
  if (scope.kind === "container" && scope.id && look.containers[scope.id]) {
    const c = defined(look.containers[scope.id]);
    const reset = c.preset && c.preset !== look.preset ? { opacity: null, reflections: null, shadow: null, radius: null } : {};
    return { ...base, ...reset, ...c } as Effective;
  }
  return base;
}

/** Stores only the differences with the global look. Returns the override (empty = inherit). */
export function diffOverride<T extends object>(global: Partial<T>, wanted: Partial<T>): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(wanted) as Array<[keyof T, T[keyof T]]>) {
    if (v !== undefined && v !== null && JSON.stringify(v) !== JSON.stringify(global[k])) out[k] = v;
  }
  return out;
}

/* ───────── Tokens ───────── */

export interface Env {
  /** Resolved theme (system preference already applied). */
  dark: boolean;
  /** Resolved CSS material of the window (native = DWM acrylic is active behind it). */
  material: "native" | "glass" | "reinforced" | "solid";
  /** Windows "Animation effects" off (prefers-reduced-motion): always wins over the look. */
  reduceMotion?: boolean;
  /**
   * Dense reading surface (organizer, search popups): long secondary text at 66 % ink anywhere, so the opacity
   * floor is computed for that text under the full reflection. Containers and NexDock are not dense (see lookTokens).
   */
  dense?: boolean;
  /**
   * mockups-gif-adaptativo · the wallpaper palette of this window's monitor and its strength (0..100). It tints the
   * glass (the opacity floor below is then computed for that tint, so text stays legible) and gives the accent.
   */
  wall?: { palette: WallPalette; strength: number };
}

export interface TokenResult {
  vars: Record<string, string>;
  /** Requested opacity was raised to keep text legible (the stored value is untouched). */
  compensated: boolean;
  /** Effective surface alpha (0..1). */
  alpha: number;
  data: Record<string, string>;
}

const INK_DARK: Rgb = [244, 247, 251];
const INK_LIGHT: Rgb = [20, 32, 51];
const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})`;

/**
 * Smallest surface alpha at which the weakest text (ink-3, 0.66) keeps 4.5:1 and glyphs 3:1 on the worst
 * backdrop: white behind a dark surface, black behind a light one. The reflection (white veil) is included,
 * because the header text sits under it. Without real blur this worst case is the honest bound.
 */
export function minimumAlpha(tint: Rgb, dark: boolean, reflection: number, weakInk = 0.66, glyphInk = 0.8): number {
  const backdrop: Rgb = dark ? [255, 255, 255] : [0, 0, 0];
  const ink = dark ? INK_DARK : INK_LIGHT;
  for (let a = 0.2; a <= 1.0001; a += 0.01) {
    let surface = mix(backdrop, tint, a);
    surface = mix(surface, [255, 255, 255], reflection);
    const weak = mix(surface, ink, weakInk);
    const glyph = mix(surface, ink, glyphInk);
    if (contrast(weak, surface) >= 4.5 && contrast(glyph, surface) >= 3) return Math.min(1, +a.toFixed(2));
  }
  return 1;
}

/** Alpha of the reading band under the header of containers (tint over the card's own wash). */
const HEAD_SCRIM = 0.3;

const SHADOW_CSS: Record<Shadow, { depth: string; elevate: string }> = {
  none: { depth: "none", elevate: "none" },
  soft: { depth: "inset 0 -10px 18px -14px rgba(0, 0, 0, 0.35)", elevate: "0 4px 12px rgba(0, 0, 0, 0.22), 0 1px 2px rgba(0, 0, 0, 0.2)" },
  normal: { depth: "inset 0 -14px 24px -16px rgba(0, 0, 0, 0.5)", elevate: "0 10px 24px rgba(0, 0, 0, 0.34), 0 2px 5px rgba(0, 0, 0, 0.28)" },
  deep: { depth: "inset 0 -20px 32px -18px rgba(0, 0, 0, 0.62)", elevate: "0 18px 40px rgba(0, 0, 0, 0.46), 0 4px 10px rgba(0, 0, 0, 0.32)" },
};

export function accentFor(hexValue: string | null, fallback: string, surface: Rgb) {
  const base = parseHex(hexValue ?? fallback) ?? parseHex(fallback) ?? ([127, 209, 194] as Rgb);
  const readable = ensureContrast(base, surface, 3.2);
  return { accent: toHex(readable), ink: toHex(readableInk(readable)), ratio: contrast(readable, surface) };
}

/** All CSS variables for one surface. `globalAccent` is the legacy/global accent hex. */
export function lookTokens(e: Effective, env: Env, globalAccent: string): TokenResult {
  const liquid = e.preset === "liquid";
  const dark = env.dark;
  const neon = liquid && dark && isNeon(e.glass);
  const minimal = liquid && dark && isMineral(e.glass);
  const glass: GlassId = darkOnly(e.glass) && !neon && !minimal ? "clear" : e.glass;
  const p = presetSpec({ preset: e.preset, glass });
  const wallK = env.wall ? Math.max(0, Math.min(1, env.wall.strength / 100)) : 0;
  const ownTint = dark ? p.tint.dark : p.tint.light;
  const tint: Rgb = env.wall ? mix(ownTint, parseRgb(dark ? env.wall.palette.tint : env.wall.palette.light), wallK) : ownTint;
  if (env.wall?.palette.accent && !e.accent) globalAccent = env.wall.palette.accent;
  const k = Math.min(1.6, Math.max(0, e.intensity / 60)); // 60 = the preset as designed
  const reflections = (e.reflections ?? p.reflections) / 100;
  const reflection = (dark ? 0.07 : 0.5) * reflections * Math.min(1.2, k);
  const native = env.material === "native";
  const solid = env.material === "solid" || e.preset === "solid";
  let requested = e.opacity !== null ? e.opacity / 100 : p.opacity;
  if (env.material === "reinforced") requested = Math.max(requested, 0.92);
  if (solid) requested = 1;
  // Text sits both under the reflection and below it: the floor must hold in both places.
  // The card paints the reflection (::after) plus a corner glow of half its strength (--nx-sheen): at the top-left
  // corner the white veil is 1 − (1 − r)(1 − r/2).
  const veil = 1 - (1 - reflection) * (1 - reflection / 2);
  // Header band: reflection (twice in Liquid Glass: the specular corner has the same strength), corner glow, and
  // the header's own tint band (at most 6 % ink, glass2.css/glass3.css).
  const headerVeil = 1 - (1 - reflection) ** (liquid ? 2 : 1) * (1 - reflection / 2) * (1 - 0.06);
  // Reading model (containers, NexDock). The full reflection only covers the header band (glass3.css: the
  // ::after gradient ends at --nx-reflection-h), where there is only the title at full ink and the tool glyphs at
  // 78 %. Below it only the corner glow (r/2) remains, and every text there is at least 78 % ink (--nx-ink-3 is
  // raised to 78 %). Both places still need 4.5:1 for text and 3:1 for glyphs over the worst backdrop.
  // Dense surfaces keep the strict model: 66 % ink anywhere, under the full reflection.
  const floor = native
    ? 0
    : env.dense
      ? Math.max(minimumAlpha(tint, dark, Math.max(veil, p.veil)), minimumAlpha(tint, dark, 0))
      : Math.max(
          // The header has its own reading band (--nx-head-scrim, same tint): its alpha composes with the card's.
          1 - (1 - minimumAlpha(tint, dark, headerVeil, 1, 0.78)) / (1 - HEAD_SCRIM),
          minimumAlpha(tint, dark, Math.max(reflection / 2, p.veil), 0.78, 0.78),
          minimumAlpha(tint, dark, 0, 0.78, 0.78),
        );
  const alpha = native ? Math.min(requested, dark ? 0.5 : 0.62) : Math.max(requested, floor);
  const compensated = !native && !solid && requested + 0.004 < floor;
  const tint2 = mix(tint, dark ? [255, 255, 255] : [0, 0, 0], 0.07);
  const ink = dark ? INK_DARK : INK_LIGHT;
  const surfaceRgb: Rgb = mix(dark ? [255, 255, 255] : [0, 0, 0], tint, Math.max(alpha, 0.85));
  // The default accent («Mar») turns into the cyan of the neon edge; one the person chose is kept.
  const accent = accentFor(e.accent, neon && globalAccent.toLowerCase() === "#7fd1c2" ? "#62dcff" : globalAccent, surfaceRgb);
  const highlight = Math.min(0.95, p.highlight * k * (dark ? 1 : 1.6));
  const shadow = SHADOW_CSS[e.shadow ?? p.shadow];
  const radius = native ? 8 : (e.radius ?? p.radius);
  const line = dark ? [255, 255, 255] as Rgb : [20, 32, 51] as Rgb;
  const controls = {
    lifted: { bg: dark ? 0.08 : 0.6, edge: dark ? 0.12 : 0.1, lift: true },
    soft: { bg: dark ? 0.07 : 0.5, edge: dark ? 0.06 : 0.06, lift: false },
    outlined: { bg: dark ? 0.05 : 0.7, edge: dark ? 0.14 : 0.14, lift: false },
    bare: { bg: 0, edge: dark ? 0.1 : 0.12, lift: false },
    solid: { bg: dark ? 0.08 : 0.9, edge: dark ? 0.14 : 0.16, lift: false },
  }[p.controls];
  const controlBg = dark || controls.bg === 0 ? rgba(dark ? [255, 255, 255] : [255, 255, 255], controls.bg) : rgba([255, 255, 255], controls.bg);
  const durations = e.motion === "reduced" || env.reduceMotion ? [0, 0, 0] : e.motion === "enhanced" ? [140, 240, 380] : solid ? [90, 120, 120] : [110, 180, 300];
  const vars: Record<string, string> = {
    "--nx-ink": toHex(ink),
    "--nx-ink-2": rgba(ink, 0.78),
    "--nx-ink-3": rgba(ink, env.dense || native ? 0.66 : 0.78),
    "--nx-glyph": rgba(ink, 0.82),
    "--nx-label-shadow": dark ? "0 1px 2px rgba(0, 0, 0, 0.6)" : "0 1px 1px rgba(255, 255, 255, 0.55)",
    "--nx-edge": rgba(line, dark ? 0.16 : 0.14),
    "--nx-edge-strong": rgba(line, dark ? 0.32 : 0.28),
    "--nx-rule": rgba(line, dark ? 0.1 : 0.1),
    "--nx-hover": rgba(line, dark ? 0.09 : 0.06),
    "--nx-press": rgba(line, dark ? 0.16 : 0.11),
    "--nx-danger": dark ? "#ff9b9b" : "#b42318",
    "--nx-input-bg": dark ? "rgba(0, 0, 0, 0.28)" : "rgba(255, 255, 255, 0.78)",
    "--nx-control-bg": controlBg,
    "--nx-control-edge": rgba(line, controls.edge),
    "--nx-control-lift": controls.lift ? `inset 0 1px 0 rgba(255, 255, 255, ${dark ? 0.18 * k : 0.9}), 0 1px 2px rgba(0, 0, 0, ${dark ? 0.28 : 0.12})` : "none",
    "--nx-edge-top": rgba([255, 255, 255], highlight),
    "--nx-glass-opacity": String(+alpha.toFixed(3)),
    "--nx-glass-tint": toHex(tint),
    "--nx-glass-blur": p.blur + "px",
    "--nx-blur": p.blur + "px",
    "--nx-glass-reflection": rgba([255, 255, 255], reflection),
    "--nx-glass-highlight": rgba([255, 255, 255], highlight),
    "--nx-glass-border": rgba(line, p.border * (dark ? 1 : 1.2)),
    "--nx-glass-shadow": shadow.depth,
    "--nx-elevate": shadow.elevate,
    "--nx-surface-radius": radius + "px",
    "--nx-r-card": radius + "px",
    "--nx-r-lg": radius + "px",
    "--nx-r-dock": radius + "px",
    "--nx-control-radius": Math.max(6, Math.round(radius * 0.55)) + "px",
    "--accent": accent.accent,
    "--accent-ink": accent.ink,
    "--nx-dur-fast": durations[0] + "ms",
    "--nx-dur": durations[1] + "ms",
    "--nx-dur-slow": durations[2] + "ms",
    "--nx-animation-duration": durations[1] + "ms",
  };
  if (!native) {
    vars["--nx-wash"] = rgba(tint, alpha);
    vars["--nx-wash-2"] = rgba(tint2, Math.min(1, alpha + 0.04));
  } else {
    vars["--nx-wash"] = rgba(tint, alpha);
    vars["--nx-wash-2"] = rgba(tint2, Math.min(1, alpha + 0.1));
  }
  vars["--nx-head-scrim"] = env.dense || native || solid ? "transparent" : rgba(tint, HEAD_SCRIM);
  vars["--nx-float"] = e.menus === "solid" || solid ? rgba(tint2, 1) : rgba(tint2, Math.max(0.96, alpha));
  vars["--nx-sheen"] = solid || reflection === 0
    ? "none"
    : `radial-gradient(120% 70% at 0% 0%, ${rgba([255, 255, 255], reflection / 2)}, rgba(255, 255, 255, 0) 60%)`;
  // Liquid Glass 3.2 · depth: the lower part of the surface gains up to 12 % more of its own tint. It only adds
  // opacity (more contrast for every text below the header), so it stays inside the reading model above.
  vars["--nx-depth"] = solid || native || liquid ? "none" : `linear-gradient(180deg, ${rgba(tint, 0)} 40%, ${rgba(tint, 0.12)} 100%)`;
  vars["--nx-rim"] = solid ? `inset 0 0 0 1px ${rgba(line, 0.08)}` : `inset 0 1px 0 ${rgba([255, 255, 255], highlight * 0.5)}, inset 0 -1px 0 rgba(0, 0, 0, ${dark ? 0.28 : 0.06})`;
  if (liquid) {
    // 0.3.0-beta.2 · The finish replaces every older layer (glow, rim, depth): see ui/materials.css.
    const layers = glassLayers(glass, dark, solid ? 0 : (e.reflections === null ? 1 : e.reflections / 100) * Math.min(1.2, k));
    vars["--nx-sheen"] = "none";
    vars["--nx-mat-border"] = layers.border;
    vars["--nx-mat-edge"] = e.shadow === null || e.shadow === "none" ? layers.edge : `${layers.edge}, ${shadow.depth}`;
    vars["--nx-mat-gloss"] = solid ? "none" : layers.gloss;
    vars["--nx-mat-head"] = solid ? "none" : (layers.head ?? "none");
    // NexDock over anything: without the native blur the bar is at least 86 % opaque, with a veil of navy
    // (or of blue-white): a clean frosted look instead of grey. An opacity the person chose, and the native material, are left alone.
    vars["--nx-dock-veil"] = native || solid || e.opacity !== null || alpha >= 0.86 ? "transparent" : rgba(dark ? [10, 23, 56] : [246, 250, 255], 1 - (1 - 0.86) / (1 - alpha));
  }
  if (neon) Object.assign(vars, neonVars(Math.min(1, reflections * Math.min(1, k))));
  if (minimal) Object.assign(vars, minimalVars(e.accent ?? globalAccent, Math.min(1, reflections * Math.min(1, k))));
  Object.assign(vars, liquidVars(liquid && !solid ? Math.min(1, reflections * Math.min(1.2, k)) : 0, dark));
  if (e.iconGap !== null) vars["--nx-gap"] = e.iconGap + "px";
  vars["--nx-dock-gap"] = e.spacing + "px";
  return {
    vars,
    compensated,
    alpha,
    data: {
      preset: e.preset,
      glass,
      ...(neon ? { neon: e.glass } : {}),
      ...(minimal ? { min: e.glass } : {}),
      // The style as drawn: in the light theme the dark-only styles are Diamante, and behave as it does too.
      ...(liquidPointer({ preset: e.preset, glass, taskbar: e.taskbar }) ? { pointer: "liquid" } : {}),
      theme: dark ? "dark" : "light",
      icons: e.iconStyle,
      labels: e.labels,
      header: e.header,
      indicators: e.indicators,
      lookMotion: e.motion,
    },
  };
}

/**
 * Inks, rules and states of Neon Liquid Glass (ui/neon.css). Brighter secondary text than the other finishes: its
 * glass is more colourful, so the same 4.5:1 needs more light. `light` (0..1) comes from «Reflejos» and «Intensidad».
 */
const neonVars = (light: number): Record<string, string> => ({
  "--nx-ink": "#f4f8ff",
  "--nx-ink-2": "rgba(230, 239, 255, 0.93)",
  "--nx-ink-3": "rgba(212, 225, 252, 0.88)",
  "--nx-glyph": "rgba(232, 241, 255, 0.92)",
  "--nx-label-shadow": "0 1px 3px rgba(2, 5, 18, 0.85)",
  "--nx-rule": "rgba(140, 178, 255, 0.17)",
  "--nx-edge": "rgba(150, 188, 255, 0.24)",
  "--nx-hover": "rgba(150, 190, 255, 0.13)",
  "--nx-press": "rgba(150, 190, 255, 0.22)",
  "--nx-control-bg": "rgba(4, 9, 30, 0.34)",
  "--nx-control-edge": "rgba(160, 196, 255, 0.2)",
  "--nx-input-bg": "rgba(3, 7, 24, 0.46)",
  "--nx-sel": "rgba(86, 170, 255, 0.2)",
  "--nx-sel-edge": "rgba(104, 214, 255, 0.62)",
  "--nx-focus": "#bff3ff",
  "--nx-float": "rgba(9, 15, 40, 0.97)",
  "--nx-head-scrim": "transparent",
  "--nx-neon-glow": String(+light.toFixed(2)),
  "--nx-neon-edge": String(+(0.6 + 0.4 * light).toFixed(2)),
});

/**
 * Minimal finishes (ui/minimal.css). Ágata Tinta takes its colour from the accent; the body is that colour darkened
 * until white text keeps 4.5:1 at the finish's lowest opacity (0.84) even over a white wallpaper. `light` dims the edge.
 */
export function minimalVars(accent: string, light: number): Record<string, string> {
  const base = parseHex(accent) ?? ([31, 183, 166] as Rgb);
  const ink: Rgb = [255, 255, 255];
  const body = (k: number, floor: Rgb) => {
    for (let s = k; s >= 0; s -= 0.02) {
      const c = mix(floor, base, s);
      const over = mix([255, 255, 255], c, 0.84);
      if (contrast(mix(over, ink, 0.84), over) >= 4.5) return c;
    }
    return floor;
  };
  return {
    "--m-c": toHex(base),
    "--m-c-top": toHex(body(0.4, [3, 16, 18])),
    "--m-c-bot": toHex(body(0.22, [3, 9, 12])),
    "--m-light": String(+(0.55 + 0.45 * light).toFixed(2)),
  };
}

/**
 * Liquid light (ui/liquid.css, ui/liquid.ts): how strong the moving specular light and the refracted light at the rim
 * are. 0 = none (other styles, «Reflejos» at 0). The light theme gets less: white light reads less on light glass.
 */
export const liquidVars = (light: number, dark: boolean): Record<string, string> => ({
  "--lq": String(+(light * (dark ? 1 : 0.7)).toFixed(2)),
});

/* ───────── Icon layout ───────── */

export interface TileSpec {
  tileMinW: number;
  tileH: number;
  rowH: number;
  art: number;
  gap: number;
}
/**
 * Liquid Glass 3.2 · automatic tile metrics per density. The tile holds the icon plate (Glass) or a larger bare
 * icon (Original, Minimal), two label lines of 15 px and its paddings (top, icon-label gap, bottom):
 * comfortable 5 + (32 + 2·4) + 3 + 30 + 2 = 80 px. Two rows plus the pager fit the 3.1 frame (386 × 272).
 */
export const AUTO_DENSITY: Record<Density, TileSpec & { padTop: number; inner: number }> = {
  compact: { tileMinW: 72, tileH: 70, rowH: 30, art: 28, gap: 4, padTop: 3, inner: 2 },
  comfortable: { tileMinW: 84, tileH: 80, rowH: 34, art: 32, gap: 6, padTop: 5, inner: 3 },
  large: { tileMinW: 106, tileH: 100, rowH: 42, art: 44, gap: 8, padTop: 7, inner: 4 },
};
/** Kept for callers and tests written against 3.1. */
export const LEGACY_DENSITY = AUTO_DENSITY;

/** Plate padding of the Glass icon style: ⅛ of the icon with the automatic size, 16 % with an explicit size. */
export const platePad = (art: number, auto = false) => Math.round(art * (auto ? 0.125 : 0.16));
/** Top padding of a tile. */
export const tilePadTop = (l: Pick<Layout, "iconSize" | "iconStyle"> & { density?: Density }) =>
  l.iconSize === "auto" ? AUTO_DENSITY[l.density ?? "comfortable"].padTop : 8;

/**
 * Tile geometry for the layout choices. With the automatic size the tile keeps one footprint per density for
 * every icon style: Glass draws the icon on a plate, Original and Minimal use the plate's room for a larger
 * icon (so switching styles never changes the page capacity). Labels take two lines (always), one (hover) or
 * none (hidden: name in the tooltip and the accessible name).
 */
export function tileSpec(l: Pick<Layout, "iconSize" | "density" | "labels" | "iconStyle" | "iconGap">): TileSpec {
  const auto = AUTO_DENSITY[l.density] ?? AUTO_DENSITY.comfortable;
  const gap = l.iconGap ?? auto.gap;
  const lines = l.labels === "always" ? 2 : l.labels === "hover" ? 1 : 0;
  const labelH = lines ? 4 + lines * 15 : 0;
  if (l.iconSize === "auto") {
    const box = auto.art + 2 * platePad(auto.art, true);
    const art = l.iconStyle === "glass" ? auto.art : box;
    const { padTop: _p, inner: _i, ...base } = auto;
    if (l.labels === "always") return { ...base, art, gap };
    return { ...base, art, gap, tileH: Math.max(auto.padTop + box + labelH + 4, box + 16) };
  }
  const art = l.iconSize;
  const plate = l.iconStyle === "glass" ? platePad(art) * 2 : 0;
  const pad = { compact: 6, comfortable: 8, large: 12 }[l.density];
  const tileH = Math.max(art + plate + 2 * pad + labelH, art + plate + 12);
  const tileMinW = Math.max(art + plate + 16, lines ? { compact: 64, comfortable: 80, large: 96 }[l.density] : 0);
  return { tileMinW, tileH, rowH: Math.max(auto.rowH, Math.min(48, Math.round(art * 0.6) + 12)), art, gap };
}
