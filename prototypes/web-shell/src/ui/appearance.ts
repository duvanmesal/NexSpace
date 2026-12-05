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

/** Applies the user's presentation choices to the document. Idempotent and cheap. */
export function applyAppearance(ui: Ui | undefined = DEFAULT_UI, root: HTMLElement = document.documentElement) {
  const value = { ...DEFAULT_UI, ...ui };
  const reduceTransparency = typeof matchMedia === "function" && matchMedia("(prefers-reduced-transparency: reduce)").matches;
  // "system" follows Windows: solid when "Transparency effects" is off. Every other choice is explicit.
  root.dataset.material = value.material === "system" ? (reduceTransparency ? "solid" : "glass") : value.material;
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
}
