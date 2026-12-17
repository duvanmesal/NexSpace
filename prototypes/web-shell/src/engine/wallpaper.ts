/**
 * mockups-gif-adaptativo (approved 2026-12-16) · «Colores del fondo de pantalla». The host reduces the wallpaper of a
 * monitor to a few pixels (48 × 27, read only, never copied or kept); here they become five colours: the tint of the
 * glass, a second tint, the accent and a second accent for edges and light. Only those colours are stored.
 */

export type Rgb = [number, number, number];

export interface WallPalette {
  /** Glass tint, dark theme (white text keeps 4.5:1 over it at the lowest opacity of the styles). */
  tint: string;
  tint2: string;
  /** Glass tint, light theme (dark text). */
  light: string;
  /** The most vivid colour; null when the wallpaper is grey (the style keeps its own accent). */
  accent: string | null;
  accent2: string | null;
  /** The five groups, most common first (shown as chips in Appearance). */
  swatches: { hex: string; share: number }[];
}

/** «Seguir cada foto», «Paleta del carrusel», or the app chooses (carousel when it changes in under 10 minutes). */
export type SlideshowMode = "auto" | "follow" | "carousel";

export interface WallpaperLook {
  on: boolean;
  /** How much of the wallpaper's colour the glass takes, 0..100. */
  strength: number;
  slideshow: SlideshowMode;
  /** «Fijar estos colores»: a frozen palette; while set, the wallpaper is not read. */
  fixed: WallPalette | null;
  /** The frozen palette came from a picture the person chose («Tomar colores de una imagen…»), not the wallpaper. */
  from: "image" | null;
}

export const DEFAULT_WALLPAPER: WallpaperLook = { on: false, strength: 60, slideshow: "auto", fixed: null, from: null };

/** Slideshows that change faster than this use one palette for the whole folder when the mode is «auto». */
export const FAST_SLIDESHOW_MS = 10 * 60 * 1000;
/** «Seguir cada foto» changes the colours at most once in this time. */
export const MIN_CHANGE_MS = 30 * 1000;

const HEX = /^#[0-9a-f]{6}$/i;
const hexOr = (v: unknown, fallback: string | null) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);

function normalizePalette(raw: unknown): WallPalette | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const tint = hexOr(r.tint, null), tint2 = hexOr(r.tint2, null), light = hexOr(r.light, null);
  if (!tint || !tint2 || !light) return null;
  const swatches = Array.isArray(r.swatches)
    ? r.swatches
        .slice(0, 5)
        .map((s) => (s && typeof s === "object" ? (s as Record<string, unknown>) : {}))
        .filter((s) => typeof s.hex === "string" && HEX.test(s.hex))
        .map((s) => ({ hex: (s.hex as string).toLowerCase(), share: typeof s.share === "number" ? Math.max(0, Math.min(1, s.share)) : 0 }))
    : [];
  return { tint, tint2, light, accent: hexOr(r.accent, null), accent2: hexOr(r.accent2, null), swatches };
}

export function normalizeWallpaper(raw: unknown): WallpaperLook {
  const d = DEFAULT_WALLPAPER;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  const strength = typeof r.strength === "number" && Number.isFinite(r.strength) ? Math.round(Math.max(0, Math.min(100, r.strength))) : d.strength;
  const slideshow = r.slideshow === "follow" || r.slideshow === "carousel" || r.slideshow === "auto" ? r.slideshow : d.slideshow;
  const fixed = normalizePalette(r.fixed);
  return { on: r.on === true, strength, slideshow, fixed, from: fixed && r.from === "image" ? "image" : null };
}

/** Which palette a slideshow uses: the photo on screen, or one for the whole folder. */
export function slideshowSource(mode: SlideshowMode, slideshow: { on: boolean; tickMs: number } | null): "follow" | "carousel" {
  if (!slideshow?.on) return "follow";
  if (mode !== "auto") return mode;
  return slideshow.tickMs > 0 && slideshow.tickMs < FAST_SLIDESHOW_MS ? "carousel" : "follow";
}

/* ───────── Colour maths ───────── */

const toHex = (c: readonly number[]) => "#" + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export const parseRgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

function hsl([r, g, b]: readonly number[]): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (mx !== mn) h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255].map(Math.round) as Rgb;
}

const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
export const luminance = (c: readonly number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrastRatio = (a: readonly number[], b: readonly number[]) => {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
export const mixRgb = (a: readonly number[], b: readonly number[], t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

/** Lowest opacity of a glass body among the styles: the tint must keep white text at 4.5:1 even over a white wallpaper. */
export const LOWEST_BODY = 0.62;

/** Darkens a dark tint until white text over it (at `alpha`, over white) keeps 4.5:1. */
export function readableTint(c: Rgb, alpha = LOWEST_BODY): Rgb {
  const [h, s, l] = hsl(c);
  for (let x = l; x >= 0; x -= 0.01) {
    const t = fromHsl(h, s, x);
    if (contrastRatio(mixRgb([255, 255, 255], t, alpha), [255, 255, 255]) >= 4.6) return t;
  }
  return [0, 0, 0];
}

/**
 * Five colours from wallpaper pixels (BGRA from the host, or RGBA). Plain k-means with a fixed start, so the same
 * picture always gives the same colours. The tint is the darkest group covering at least 15 % (steadier and better
 * glass than the most common one); the accent is the most vivid group, raised until it reads over the tint.
 */
export function paletteFrom(pixels: ArrayLike<number>, order: "bgra" | "rgba" = "bgra"): WallPalette | null {
  const px: Rgb[] = [];
  const [ri, bi] = order === "bgra" ? [2, 0] : [0, 2];
  for (let i = 0; i + 3 < pixels.length; i += 4) if (pixels[i + 3] > 8) px.push([pixels[i + ri], pixels[i + 1], pixels[i + bi]]);
  if (px.length < 8) return null;
  let cs: number[][] = [0, 0.23, 0.54, 0.77, 0.99].map((f) => [...px[Math.floor(f * (px.length - 1))], 0]);
  for (let it = 0; it < 10; it++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < cs.length; j++) {
        const q = cs[j], d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
        if (d < bd) [bd, best] = [d, j];
      }
      const s = sum[best];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    cs = sum.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3]] : [cs[j][0], cs[j][1], cs[j][2], 0]));
  }
  const n = px.length;
  const groups = cs.map((q) => ({ rgb: q.slice(0, 3) as Rgb, n: q[3], hsl: hsl(q) })).filter((g) => g.n > 0).sort((a, b) => b.n - a.n);
  const main = [...groups].filter((g) => g.n >= n * 0.15).sort((a, b) => a.hsl[2] - b.hsl[2])[0] ?? groups[0];
  const vividness = (g: (typeof groups)[number]) => g.hsl[1] * (1 - Math.abs(g.hsl[2] - 0.55));
  const vivid = [...groups].filter((g) => g.n > n * 0.03).sort((a, b) => vividness(b) - vividness(a))[0] ?? groups[0];
  const grey = vivid.hsl[1] < 0.14 || vividness(vivid) < 0.06;
  const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const other = groups.find((g) => g.n > n * 0.02 && g !== vivid && hueGap(g.hsl[0], vivid.hsl[0]) > 25 && g.hsl[1] > 0.2);
  const [mh, ms] = main.hsl;
  // A grey wallpaper gives a neutral, slightly cool glass; a coloured one keeps its hue, never oversaturated.
  const sat = main.hsl[1] < 0.08 ? 0.08 : Math.min(0.6, ms + 0.1);
  const tint = readableTint(fromHsl(mh, sat, 0.16));
  const tint2 = readableTint(fromHsl(mh, Math.min(0.55, sat), 0.21));
  const light = fromHsl(mh, Math.min(0.35, sat * 0.6), 0.94);
  const accent = grey ? null : fromHsl(vivid.hsl[0], Math.max(0.55, Math.min(0.85, vivid.hsl[1])), Math.max(0.6, Math.min(0.72, vivid.hsl[2])));
  const otherHsl = other?.hsl ?? [(vivid.hsl[0] + 40) % 360, vivid.hsl[1], vivid.hsl[2]];
  const accent2 = grey ? null : fromHsl(otherHsl[0], Math.max(0.5, Math.min(0.85, otherHsl[1])), 0.68);
  return {
    tint: toHex(tint),
    tint2: toHex(tint2),
    light: toHex(light),
    accent: accent && toHex(accent),
    accent2: accent2 && toHex(accent2),
    swatches: groups.map((g) => ({ hex: toHex(g.rgb), share: +(g.n / n).toFixed(2) })),
  };
}

/** Same palette, same colours (to skip a repaint when a slideshow comes back to a photo). */
export const samePalette = (a: WallPalette | null, b: WallPalette | null) =>
  a === b || (!!a && !!b && a.tint === b.tint && a.tint2 === b.tint2 && a.accent === b.accent && a.accent2 === b.accent2 && a.light === b.light);

/**
 * The variables the adaptive layer paints (ui/adaptive.css). `strength` 0..100 moves the glass from the style's own
 * near-black towards the wallpaper's tint; the accents only change when the wallpaper has colour.
 */
export function adaptiveVars(p: WallPalette, strength: number): Record<string, string> {
  const k = Math.max(0, Math.min(1, strength / 100));
  const neutral: Rgb = [7, 9, 16];
  const tint = readableTint(mixRgb(neutral, parseRgb(p.tint), k));
  const tint2 = readableTint(mixRgb(neutral, parseRgb(p.tint2), k));
  const vars: Record<string, string> = {
    "--ad-tint": toHex(tint),
    "--ad-tint2": toHex(tint2),
    "--ad-k": String(+k.toFixed(2)),
  };
  if (p.accent) vars["--ad-accent"] = p.accent;
  if (p.accent2) vars["--ad-accent2"] = p.accent2;
  return vars;
}
