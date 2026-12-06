import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DENSITY, type Density } from "../engine/layout";
import { contrast, ensureContrast, parseHex, readableInk, toHex } from "../engine/color";
import type { Ui } from "../bridge";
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
 * Category popups never use native: their pointer tail needs transparent pixels outside the card.
 */
export function resolveMaterial(requested: Ui["material"], env: { reduceTransparency: boolean; forcedColors: boolean; popup: boolean }, report?: NativeReport): Resolved {
  if (env.forcedColors) return { material: "solid", fallback: requested === "solid" ? null : "high-contrast", wantsNative: false };
  const automatic = requested === "system";
  const wantsNative = (requested === "native" || (automatic && !env.reduceTransparency)) && !env.popup;
  if (wantsNative && report?.active) return { material: "native", fallback: null, wantsNative };
  if (automatic) return { material: env.reduceTransparency ? "solid" : "glass", fallback: null, wantsNative };
  if (requested === "native")
    return { material: "glass", fallback: env.popup ? "popup" : report?.support?.reason ?? (report ? "unavailable" : "pending"), wantsNative };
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

/** Applies the user's presentation choices to the document. Idempotent and cheap. */
export function applyAppearance(ui: Ui | undefined = DEFAULT_UI, root: HTMLElement = document.documentElement, report?: NativeReport) {
  const value = { ...DEFAULT_UI, ...ui };
  const media = (q: string) => typeof matchMedia === "function" && matchMedia(q).matches;
  const resolved = resolveMaterial(value.material, {
    reduceTransparency: media("(prefers-reduced-transparency: reduce)"),
    forcedColors: media("(forced-colors: active)"),
    popup: root.classList.contains("role-category"),
  }, report);
  const previous = root.dataset.material;
  if (previous && previous !== resolved.material) markSwitch(root);
  root.dataset.material = resolved.material;
  if (resolved.fallback) root.dataset.materialFallback = resolved.fallback;
  else delete root.dataset.materialFallback;
  root.dataset.motion = value.motion;
  root.dataset.density = value.tileSize;
  const density = DENSITY[value.tileSize as Density] ?? DENSITY.comfortable;
  const set = (name: string, text: string) => root.style.setProperty(name, text);
  set("--nx-tile-min", density.tileMinW + "px");
  set("--nx-tile-h", density.tileH + "px");
  set("--nx-row-h", density.rowH + "px");
  set("--nx-art", density.art + "px");
  set("--nx-gap", density.gap + "px");
  const colours = accentColours(value.accent);
  set("--accent", colours.accent);
  set("--accent-ink", colours.ink);
  return resolved;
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
export function useAppearance(ui: Ui | undefined) {
  const [state, setState] = useState<{ resolved: Resolved; report?: NativeReport }>();
  const key = JSON.stringify(ui ?? null);
  useEffect(() => {
    let live = true;
    const root = document.documentElement;
    async function sync() {
      let resolved = applyAppearance(ui, root, lastReport);
      if (resolved.wantsNative) {
        const report = await requestNative(true);
        if (!live) return;
        lastReport = report ?? { active: false, support: { native: false, reason: "host" } };
        resolved = applyAppearance(ui, root, lastReport);
      } else if (lastReport?.active) {
        resolved = applyAppearance(ui, root, undefined);
        lastReport = await requestNative(false);
      }
      if (live) setState({ resolved, report: lastReport });
    }
    void sync();
    const queries = typeof matchMedia === "function" ? ["(prefers-reduced-transparency: reduce)", "(forced-colors: active)"].map((q) => matchMedia(q)) : [];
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
    case "popup":
      return "Las ventanas emergentes de categoría usan Cristal.";
    case "pending":
      return "Comprobando si Windows lo permite…";
    default:
      return "No disponible en este equipo. Se usa Cristal.";
  }
}
