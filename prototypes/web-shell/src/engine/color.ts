/** Colour helpers for accent handling. Pure; WCAG 2.x relative luminance and contrast. */
export type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const toHex = ([r, g, b]: Rgb) =>
  "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export function contrast(a: Rgb, b: Rgb) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

/** Black or white, whichever reads better on `background`. */
export const readableInk = (background: Rgb): Rgb => (contrast(background, [255, 255, 255]) >= contrast(background, [0, 0, 0]) ? [255, 255, 255] : [0, 0, 0]);

/**
 * Nudges `colour` toward white (for dark surfaces) or black until it reaches `minimum` contrast against
 * `surface`. Lets users pick any accent while focus rings and text accents stay legible.
 */
export function ensureContrast(colour: Rgb, surface: Rgb, minimum = 3): Rgb {
  const target: Rgb = luminance(surface) < 0.4 ? [255, 255, 255] : [0, 0, 0];
  let result = colour;
  for (let t = 0; contrast(result, surface) < minimum && t < 1; ) {
    t = Math.min(1, t + 0.05);
    result = mix(colour, target, t);
  }
  return result;
}
