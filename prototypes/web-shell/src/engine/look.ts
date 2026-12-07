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

export const LOOK_VERSION = 1;
export const PRESET_IDS = ["liquid", "frosted", "fluent", "minimal", "solid"] as const;
export type PresetId = (typeof PRESET_IDS)[number];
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
  /** NexDock Taskbar 1.0 · mode, modules, layout and behaviour of the dock (not part of visual profiles). */
  taskbar: TaskbarConfig;
}
export type DockLook = Partial<Omit<Surface, "intensity">> & { spacing?: number; indicators?: "dot" | "bar" | "none" };
export type ContainerLook = Partial<Omit<Surface, "intensity">> & Partial<Layout>;
export type ProfileBody = Omit<Look, "v" | "containers" | "profiles" | "profile" | "sizing" | "frame" | "taskbar">;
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

export const DEFAULT_LOOK: Look = {
  v: LOOK_VERSION,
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
  profile: "liquid",
  sizing: "custom",
  frame: "standard",
  taskbar: DEFAULT_TASKBAR,
};

/** Built-in profiles: never stored, never deletable. Applying one replaces the global visual choices. */
export const BUILTIN_PROFILES: AppearanceProfile[] = PRESET_IDS.map((id) => ({
  id,
  name: PRESETS[id].name,
  body: profileBody({ ...DEFAULT_LOOK, preset: id, iconStyle: id === "minimal" || id === "solid" ? "minimal" : id === "fluent" ? "original" : "glass", header: id === "minimal" ? "compact" : "full", motion: id === "solid" ? "reduced" : "normal" }),
}));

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
  merged.theme = oneOf(raw.theme, ["dark", "light", "system"] as const) ?? base.theme;
  merged.motion = oneOf(raw.motion, ["reduced", "normal", "enhanced"] as const) ?? base.motion;
  merged.menus = oneOf(raw.menus, ["match", "solid"] as const) ?? base.menus;
  merged.extensions = oneOf(raw.extensions, ["hide-links", "show"] as const) ?? base.extensions;
  merged.dock = dockPart(obj(raw.dock));
  return profileBody(merged);
}

export function profileBody(look: Look): ProfileBody {
  const { v: _v, containers: _c, profiles: _p, profile: _id, sizing: _s, frame: _f, taskbar: _t, ...body } = look as Look;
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
  if (Object.keys(raw).length === 0) return base;
  const version = typeof raw.v === "number" ? raw.v : 0;
  if (version > LOOK_VERSION) return base; // written by a newer NexSpace: do not guess, keep safe defaults
  const look = { ...base, ...bodyPart(raw, base), v: LOOK_VERSION } as Look;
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
  look.taskbar = normalizeTaskbar(raw.taskbar);
  return look;
}

export const serializeLook = (look: Look) => JSON.stringify(look);

/* ───────── Inheritance ───────── */

export interface Effective extends Surface, Layout {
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
  const p = PRESETS[e.preset];
  const dark = env.dark;
  const tint = dark ? p.tint.dark : p.tint.light;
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
  const headerVeil = 1 - (1 - reflection) ** (e.preset === "liquid" ? 2 : 1) * (1 - reflection / 2) * (1 - 0.06);
  // Reading model (containers, NexDock). The full reflection only covers the header band (glass3.css: the
  // ::after gradient ends at --nx-reflection-h), where there is only the title at full ink and the tool glyphs at
  // 78 %. Below it only the corner glow (r/2) remains, and every text there is at least 78 % ink (--nx-ink-3 is
  // raised to 78 %). Both places still need 4.5:1 for text and 3:1 for glyphs over the worst backdrop.
  // Dense surfaces keep the strict model: 66 % ink anywhere, under the full reflection.
  const floor = native
    ? 0
    : env.dense
      ? Math.max(minimumAlpha(tint, dark, veil), minimumAlpha(tint, dark, 0))
      : Math.max(
          // The header has its own reading band (--nx-head-scrim, same tint): its alpha composes with the card's.
          1 - (1 - minimumAlpha(tint, dark, headerVeil, 1, 0.78)) / (1 - HEAD_SCRIM),
          minimumAlpha(tint, dark, reflection / 2, 0.78, 0.78),
          minimumAlpha(tint, dark, 0, 0.78, 0.78),
        );
  const alpha = native ? Math.min(requested, dark ? 0.5 : 0.62) : Math.max(requested, floor);
  const compensated = !native && !solid && requested + 0.004 < floor;
  const tint2 = mix(tint, dark ? [255, 255, 255] : [0, 0, 0], 0.07);
  const ink = dark ? INK_DARK : INK_LIGHT;
  const surfaceRgb: Rgb = mix(dark ? [255, 255, 255] : [0, 0, 0], tint, Math.max(alpha, 0.85));
  const accent = accentFor(e.accent, globalAccent, surfaceRgb);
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
  vars["--nx-depth"] = solid || native ? "none" : `linear-gradient(180deg, ${rgba(tint, 0)} 40%, ${rgba(tint, 0.12)} 100%)`;
  vars["--nx-rim"] = solid ? `inset 0 0 0 1px ${rgba(line, 0.08)}` : `inset 0 1px 0 ${rgba([255, 255, 255], highlight * 0.5)}, inset 0 -1px 0 rgba(0, 0, 0, ${dark ? 0.28 : 0.06})`;
  if (e.iconGap !== null) vars["--nx-gap"] = e.iconGap + "px";
  vars["--nx-dock-gap"] = e.spacing + "px";
  return {
    vars,
    compensated,
    alpha,
    data: {
      preset: e.preset,
      theme: dark ? "dark" : "light",
      icons: e.iconStyle,
      labels: e.labels,
      header: e.header,
      indicators: e.indicators,
      lookMotion: e.motion,
    },
  };
}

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
