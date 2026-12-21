import { useEffect, useMemo, useRef, useState } from "react";
import { adaptiveVars, type WallPalette } from "../engine/wallpaper";
import { useWallpaperPalette } from "./wallpaper";
import { invoke } from "@tauri-apps/api/core";
import { contrast, ensureContrast, parseHex, readableInk, toHex } from "../engine/color";
import { AUTO_DENSITY, PRESETS, effectiveLook, lookTokens, normalizeLook, platePad, tilePadTop, tileSpec, type Effective, type Look, type TokenResult } from "../engine/look";
import type { Ui } from "../bridge";
import { label } from "../bridge";
import { DEFAULT_UI } from "../bridge";

/** Curated accents. The first is the default ("sea-glass"), deliberately not blue. */
export const ACCENTS = [
  { key: "sea-glass", name: "Mar", hex: "#7fd1c2" },
  { key: "copper", name: "Cobre", hex: "#e0a07e" },
  { key: "blue-hour", name: "Hora azul", hex: "#8fb4de" },
  { key: "amber", name: "Ámbar", hex: "#e3c37a" },
  { key: "rose", name: "Rosa", hex: "#d79bb0" },
  { key: "sage", name: "Salvia", hex: "#a7b894" },
] as const;

/** Approximate darkest/lightest surface the glass can have; accent text must read on it. */
const SURFACE: [number, number, number] = [27, 31, 38];

export function accentColours(accent: string) {
  const base = parseHex(accent === "system" ? ACCENTS[0].hex : accent) ?? parseHex(ACCENTS[0].hex)!;
  const readable = ensureContrast(base, SURFACE, 4.5);
  return { accent: toHex(readable), ink: toHex(readableInk(readable)), ratio: contrast(readable, SURFACE) };
}

/**
 * Whether this window may use the native material: only the containers (`group_*`) and the workspace manager, whose
 * glass fills the window. Mirrors `takes_native` in src-tauri/src/material.rs (the host enforces it too).
 */
export const takesNative = (windowLabel: string) => windowLabel.startsWith("group_") || windowLabel === "organize";

/** What the host reported for this window's native material (see src-tauri/src/material.rs). */
export type NativeReport = {
  active: boolean;
  /** Only with NEXSPACE_FORCE_NATIVE_MATERIAL=1 (isolated pipeline tests). */
  forced?: boolean;
  support?: { native: boolean; reason: string | null };
};
/** Applied CSS material (data-material) and why the requested one was replaced, if it was. */
export type Resolved = { material: "native" | "glass" | "reinforced" | "solid"; fallback: string | null; wantsNative: boolean };

/**
 * Pure resolution of the requested material. `native` is used only when the host confirmed it is active;
 * "system" (Automático) prefers native, then glass, and becomes solid when Windows reduces transparency.
 * Only windows whose glass is the whole window (containers, the manager) use native: DWM paints the acrylic over
 * the entire window rectangle, so widgets, the player, NexDock and its popups — which keep transparent room around
 * their shape — would show a grey box outside the glass. They stay on Cristal (`framed`).
 */
export function resolveMaterial(requested: Ui["material"], env: { reduceTransparency: boolean; forcedColors: boolean; framed: boolean }, report?: NativeReport): Resolved {
  if (env.forcedColors) return { material: "solid", fallback: requested === "solid" ? null : "high-contrast", wantsNative: false };
  const automatic = requested === "system";
  const wantsNative = (requested === "native" || (automatic && !env.reduceTransparency)) && !env.framed;
  if (wantsNative && report?.active) return { material: "native", fallback: null, wantsNative };
  if (automatic) return { material: env.reduceTransparency ? "solid" : "glass", fallback: null, wantsNative };
  if (requested === "native")
    return { material: "glass", fallback: env.framed ? "framed" : report?.support?.reason ?? (report ? "unavailable" : "pending"), wantsNative };
  return { material: requested, fallback: null, wantsNative: false };
}

/**
 * Enables the material cross-fade only while it runs: a permanent background-color transition keeps WebView2
 * GPU layers alive (+20 MB with four windows, bench/Measure-Visual.mjs).
 */
const switchTimers = new WeakMap<HTMLElement, number>();
function markSwitch(root: HTMLElement) {
  root.classList.add("nx-material-switch");
  clearTimeout(switchTimers.get(root));
  switchTimers.set(root, window.setTimeout(() => root.classList.remove("nx-material-switch"), 600));
}

/** Which surface a window paints: the global look, the dock, or one container (per-container overrides). */
export type Scope = { kind: "global" | "dock" | "container"; id?: string };

/** Every inline variable the look may set; cleared when the system takes over (high contrast). */
const TOKEN_KEYS = new Set<string>();
const DATA_KEYS = ["preset", "glass", "theme", "icons", "labels", "header", "indicators", "lookMotion", "neon", "min", "pointer"] as const;

const media = (q: string) => typeof matchMedia === "function" && matchMedia(q).matches;
export const systemDark = () => !media("(prefers-color-scheme: light)");

/** The material the legacy resolver should be asked for, given the preset (Fluent asks for acrylic, Solid for solid). */
export function requestedMaterial(ui: Ui, effective: Effective): Ui["material"] {
  const wanted = PRESETS[effective.preset].material;
  if (wanted === "solid") return "solid";
  if (wanted === "system" && ui.material === "glass") return "system";
  if (ui.material === "solid" && effective.preset !== "solid") return "glass";
  return ui.material;
}

export const globalAccent = (ui: Ui) => (ui.accent === "system" || !/^#[0-9a-f]{6}$/i.test(ui.accent) ? ACCENTS[0].hex : ui.accent);

export interface Applied extends Resolved {
  look: Look;
  effective: Effective;
  tokens?: TokenResult;
}

/** Writes tokens and data attributes onto an element (the document root, or the preview inside Appearance). */
export function paint(target: HTMLElement, tokens: TokenResult | undefined) {
  const style = target.style;
  if (!tokens) {
    for (const k of TOKEN_KEYS) style.removeProperty(k);
    for (const k of DATA_KEYS) delete target.dataset[k];
    return;
  }
  for (const [k, v] of Object.entries(tokens.vars)) {
    TOKEN_KEYS.add(k);
    style.setProperty(k, v);
  }
  for (const k of TOKEN_KEYS) if (!(k in tokens.vars)) style.removeProperty(k);
  for (const k of DATA_KEYS)
    if (k in tokens.data) target.dataset[k] = tokens.data[k];
    else delete target.dataset[k];
  style.colorScheme = tokens.data.theme;
}

/** Tile geometry variables for the effective layout. */
function paintTiles(target: HTMLElement, effective: Effective) {
  const spec = tileSpec(effective);
  const set = (name: string, text: string) => target.style.setProperty(name, text);
  set("--nx-tile-min", spec.tileMinW + "px");
  set("--nx-tile-h", spec.tileH + "px");
  set("--nx-row-h", spec.rowH + "px");
  set("--nx-art", spec.art + "px");
  set("--nx-icon-size", spec.art + "px");
  set("--nx-gap", spec.gap + "px");
  set("--nx-icon-gap", spec.gap + "px");
  set("--nx-plate-pad", (effective.iconStyle === "glass" ? platePad(spec.art, effective.iconSize === "auto") : 0) + "px");
  set("--nx-tile-pad-top", tilePadTop(effective) + "px");
  const auto = AUTO_DENSITY[effective.density] ?? AUTO_DENSITY.comfortable;
  set("--nx-tile-inner", (effective.iconSize === "auto" ? auto.inner : 4) + "px");
  set("--nx-tile-pad-bottom", (effective.iconSize === "auto" ? 2 : 4) + "px");
  target.dataset.density = effective.density;
}

/** Applies the user's presentation choices to the document. Idempotent and cheap. */
/** mockups-gif-adaptativo · the colours of the wallpaper (ui/adaptive.css paints them over the style). */
const WALL_KEYS = new Set<string>();
function paintWall(root: HTMLElement, wall: { palette: WallPalette; strength: number } | undefined) {
  const vars = wall ? adaptiveVars(wall.palette, wall.strength) : {};
  for (const k of WALL_KEYS) if (!(k in vars)) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) {
    WALL_KEYS.add(k);
    root.style.setProperty(k, v);
  }
  if (wall) {
    root.dataset.wall = wall.palette.accent ? "on" : "grey";
  } else delete root.dataset.wall;
}

export function applyAppearance(ui: Ui | undefined = DEFAULT_UI, root: HTMLElement = document.documentElement, report?: NativeReport, scope: Scope = { kind: "global" }, lookOverride?: Look, wall?: { palette: WallPalette; strength: number }): Applied {
  const value = { ...DEFAULT_UI, ...ui };
  const look = lookOverride ?? normalizeLook(value.look, value);
  const effective = effectiveLook(look, scope);
  const forcedColors = media("(forced-colors: active)");
  const resolved = resolveMaterial(requestedMaterial(value, effective), {
    reduceTransparency: media("(prefers-reduced-transparency: reduce)"),
    forcedColors,
    framed: !takesNative(label),
  }, report);
  const previous = root.dataset.material;
  if (previous && previous !== resolved.material) markSwitch(root);
  root.dataset.material = resolved.material;
  if (resolved.fallback) root.dataset.materialFallback = resolved.fallback;
  else delete root.dataset.materialFallback;
  // Motion: the look decides, but Windows "reduce motion" always wins (tokens.css media query).
  root.dataset.motion = effective.motion === "reduced" ? "reduced" : "system";
  paintTiles(root, effective);
  const dark = effective.theme === "system" ? systemDark() : effective.theme === "dark";
  // High contrast: the wallpaper's colours are not used (system colours win).
  const adaptive = forcedColors ? undefined : wall;
  const tokens = forcedColors ? undefined : lookTokens(effective, { dark, material: resolved.material, reduceMotion: media("(prefers-reduced-motion: reduce)"), dense: scope.kind === "global", wall: adaptive }, globalAccent(value));
  paint(root, tokens);
  paintWall(root, adaptive);
  if (forcedColors) {
    const colours = accentColours(value.accent);
    root.style.setProperty("--accent", colours.accent);
    root.style.setProperty("--accent-ink", colours.ink);
  }
  return { ...resolved, look, effective, tokens };
}

/** Tokens for a preview element: same maths, never touches the window material. */
export function previewTokens(ui: Ui, look: Look, scope: Scope = { kind: "global" }) {
  const effective = effectiveLook(look, scope);
  const dark = effective.theme === "system" ? systemDark() : effective.theme === "dark";
  const material = PRESETS[effective.preset].material === "solid" ? "solid" : "glass";
  return { effective, tokens: lookTokens(effective, { dark, material }, globalAccent(ui)), spec: tileSpec(effective) };
}

/** Paints a preview element (inline variables + data attributes) for a draft look. */
export function paintPreview(target: HTMLElement, ui: Ui, look: Look, scope: Scope = { kind: "global" }) {
  const { effective, tokens } = previewTokens(ui, look, scope);
  paint(target, tokens);
  paintTiles(target, effective);
  target.dataset.material = tokens.data.preset === "solid" ? "solid" : "glass";
  return tokens;
}

/** Last report from the host for this window (one webview = one window). */
let lastReport: NativeReport | undefined;

async function requestNative(on: boolean): Promise<NativeReport | undefined> {
  try {
    return await invoke<NativeReport>("material", { native: on });
  } catch {
    return undefined; // host without the command: the CSS glass stays, which is always safe
  }
}

/**
 * Applies the appearance and keeps the native material in step with it. The CSS switches to "native" only after
 * the host confirms DWM applied it; when leaving native the CSS glass comes back first and DWM is cleared after,
 * so the window is never left without a surface. Re-evaluates when Windows changes transparency or contrast.
 */
export function useAppearance(ui: Ui | undefined, scope: Scope = { kind: "global" }, draft?: Look, adaptive = false) {
  const [state, setState] = useState<{ resolved: Applied; report?: NativeReport }>();
  // mockups-gif-adaptativo · NexDock and the containers (`adaptive`) take the wallpaper's colours when it is on.
  const wallCfg = useMemo(() => (adaptive ? normalizeLook({ ...DEFAULT_UI, ...ui }.look, { ...DEFAULT_UI, ...ui }).wallpaper : null), [adaptive, ui?.look]);
  const palette = useWallpaperPalette(wallCfg);
  const wall = palette && wallCfg ? { palette, strength: wallCfg.strength } : undefined;
  const shownWall = useRef<string>("");
  const key = JSON.stringify([ui ?? null, scope, draft ?? null, wall ?? null]);
  useEffect(() => {
    let live = true;
    const root = document.documentElement;
    // A new palette (not the first one) fades in over 1.2 s: a cross-fade of the whole window (opacity only).
    const wallKey = wall ? JSON.stringify(wall) : "";
    const fade = !!shownWall.current && !!wallKey && wallKey !== shownWall.current;
    shownWall.current = wallKey;
    async function sync() {
      const first = () => applyAppearance(ui, root, lastReport, scope, draft, wall);
      let resolved: Applied;
      const start = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
      if (fade && start && !media("(prefers-reduced-motion: reduce)") && root.dataset.motion !== "reduced") {
        let applied: Applied | undefined;
        root.dataset.wallFade = "";
        const t = start.call(document, () => void (applied = first())) as { finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> };
        void t.finished?.finally(() => delete root.dataset.wallFade).catch(() => {});
        await t.updateCallbackDone?.catch(() => {});
        if (!live) return;
        resolved = applied ?? first();
      } else resolved = first();
      if (resolved.wantsNative) {
        const report = await requestNative(true);
        if (!live) return;
        lastReport = report ?? { active: false, support: { native: false, reason: "host" } };
        resolved = applyAppearance(ui, root, lastReport, scope, draft, wall);
      } else if (lastReport?.active) {
        resolved = applyAppearance(ui, root, undefined, scope, draft, wall);
        lastReport = await requestNative(false);
      }
      if (live) setState({ resolved, report: lastReport });
    }
    void sync();
    const queries = typeof matchMedia === "function" ? ["(prefers-reduced-transparency: reduce)", "(forced-colors: active)", "(prefers-color-scheme: light)", "(prefers-reduced-motion: reduce)"].map((q) => matchMedia(q)) : [];
    const changed = () => void sync();
    queries.forEach((q) => q.addEventListener("change", changed));
    return () => {
      live = false;
      queries.forEach((q) => q.removeEventListener("change", changed));
    };
  }, [key]);
  return state;
}

/** Human explanation of why the native material is not in use (shown in Appearance; never offers to change Windows). */
export function nativeReason(reason: string | null | undefined): string {
  switch (reason) {
    case "transparency-off":
      return "No disponible: «Efectos de transparencia» está desactivado en Windows (Configuración › Personalización › Colores). NexSpace no cambia ese ajuste; mientras tanto usa Cristal.";
    case "os-build":
      return "No disponible: requiere Windows 11 22H2 o posterior. Se usa Cristal.";
    case "high-contrast":
      return "No disponible con el contraste alto de Windows.";
    case "composition-off":
      return "No disponible: la composición de escritorio de Windows no está activa. Se usa Cristal.";
    case "framed":
      return "Los widgets, el reproductor, NexDock y sus ventanas emergentes usan Cristal; el acrílico se aplica solo a los contenedores y al Espacio de trabajo.";
    case "pending":
      return "Comprobando si Windows lo permite…";
    default:
      return "No disponible en este equipo. Se usa Cristal.";
  }
}
