import { useEffect, useState } from "react";

/**
 * 0.3.0-beta.3 · The cover as the player's background, seen through the active style's material (approved mockup
 * docs/reports/mockups-reproductor/integracion.html). The picture is never stretched: it is cropped where it has
 * detail, faded into the glass at both ends, and tinted toward the style by how far its colour is from the style's.
 * Everything here is pure (except the hook) so it can be tested without a browser.
 */
export type PlayerMaterial = "electric" | "aurora" | "clear" | "onyx" | "plain";

export interface CoverInfo {
  /** Mean hue weighted by saturation, 0–360. */
  hue: number;
  /** How much colour the picture has, 0 (grey) – ~0.6. */
  color: number;
  /** Row with the most detail, 0 (top) – 1 (bottom): where the crop is centred. */
  focusY: number;
  /** Mean lightness, 0 (black) – 1 (white). */
  light: number;
}

export interface CoverPaint {
  /** Strength of the style tint over the picture, 0–1. */
  tint: number;
  /** Colour of the play ring: the cover's when it agrees with the style, otherwise the style's accent. */
  ring: string;
  /** Soft glow of the song's colour behind the glass. */
  song: string;
  /** Vertical crop, %. */
  focus: number;
  /**
   * How much of the veil stays under the title where it would otherwise fade (0–0.8). A cover as light as the text
   * (white under white text, or dark under Diamante's dark text) keeps the veil so the title stays above 4.5:1.
   */
  keep: number;
}

/** Hue of each material (null = a minimal finish, almost without colour). */
export const MATERIAL_HUE: Record<PlayerMaterial, number | null> = { electric: 285, aurora: 190, clear: 255, onyx: null, plain: 230 };
const ACCENT: Record<PlayerMaterial, string> = { electric: "#62dcff", aurora: "#6dffbf", clear: "#2f72ff", onyx: "rgba(255,255,255,.6)", plain: "#8fb4ff" };

/** The material the player uses for the active look. */
export function playerMaterial(look: { preset: string; glass: string; theme: string }, dark: boolean): PlayerMaterial {
  const isDark = look.theme === "dark" || (look.theme === "system" && dark);
  if (!isDark) return "clear";
  if (look.preset === "liquid" && look.glass === "aurora") return "aurora";
  if (look.preset === "liquid" && look.glass === "neon") return "electric";
  if (look.preset === "liquid" && ["dew", "onyx", "opal", "agate"].includes(look.glass)) return "onyx";
  return "plain";
}

/** Same rule read from the page (the settings preview has no look at hand). */
export function materialFromPage(): PlayerMaterial {
  const d = typeof document === "undefined" ? undefined : document.documentElement.dataset;
  const dark = typeof matchMedia === "function" ? !matchMedia("(prefers-color-scheme: light)").matches : true;
  return playerMaterial({ preset: d?.preset ?? "", glass: d?.glass ?? "", theme: d?.theme ?? "system" }, dark);
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

/** Reads an n×n RGBA sample of the cover. */
export function readCover(d: ArrayLike<number>, n: number): CoverInfo {
  let sx = 0, sy = 0, sw = 0, sl = 0;
  const lum: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const [h, s, l] = toHsl(d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255);
    const w = s * (1 - Math.abs(2 * l - 1));
    sx += Math.cos((h * Math.PI) / 180) * w;
    sy += Math.sin((h * Math.PI) / 180) * w;
    sw += w;
    sl += l;
    lum.push(l);
  }
  const rows = new Array(n).fill(0);
  for (let y = 0; y < n; y++) for (let x = 1; x < n; x++) rows[y] += Math.abs(lum[y * n + x] - lum[y * n + x - 1]);
  const best = rows.reduce((b, v, i) => (v > rows[b] ? i : b), 0);
  return { hue: ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360, color: sw / (n * n), focusY: n > 1 ? best / (n - 1) : 0.5, light: sl / (n * n) };
}

const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * How the cover meets the material. Black-and-white covers take the style's colours (50 %); minimal finishes tint
 * 40 % (almost monochrome); otherwise 12–45 % by hue distance. The ring takes the cover's colour within 75° of the
 * style, the style's accent beyond.
 */
export function coverPaint(info: CoverInfo | undefined, m: PlayerMaterial): CoverPaint {
  const styleHue = MATERIAL_HUE[m];
  // Until the picture is read the veil stays whole: the title is never shown with less contrast.
  if (!info) return { tint: styleHue == null ? 0.4 : 0.3, ring: ACCENT[m], song: "transparent", focus: 42, keep: 0.8 };
  const mono = info.color < 0.06;
  const dist = styleHue == null ? 180 : hueDistance(info.hue, styleHue);
  const tint = mono ? 0.5 : styleHue == null ? 0.4 : Math.round((0.12 + 0.33 * Math.min(1, Math.max(0, (dist - 30) / 120))) * 100) / 100;
  const agrees = !mono && styleHue != null && dist <= 75;
  const h = Math.round(info.hue);
  const song = mono ? "transparent" : m === "clear" ? `hsl(${h} 75% 74% / .85)` : m === "onyx" ? `hsl(${h} 18% 26% / .6)` : `hsl(${h} 70% 34% / .9)`;
  // The crop stays inside the picture's middle band so a face at the very top is not cut in half.
  const focus = Math.round(Math.min(0.8, Math.max(0.2, info.focusY)) * 100);
  const against = m === "clear" ? (0.65 - info.light) / 0.4 : (info.light - 0.3) / 0.35;
  const keep = Math.round(Math.min(0.8, Math.max(0, against * 0.8)) * 100) / 100;
  return { tint, ring: agrees ? `hsl(${h} 75% 66%)` : ACCENT[m], song, focus, keep };
}

/** Reads a cover once per picture (a 32×32 sample). A picture that cannot be read gives no reading. */
export function useCoverInfo(src: string | undefined) {
  const [info, setInfo] = useState<CoverInfo>();
  useEffect(() => {
    setInfo(undefined);
    if (!src) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const n = 32;
      const c = document.createElement("canvas");
      c.width = c.height = n;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!live || !ctx) return;
      try {
        ctx.drawImage(img, 0, 0, n, n);
        setInfo(readCover(ctx.getImageData(0, 0, n, n).data, n));
      } catch {
        // Without a reading the style's own colours are used.
      }
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return info;
}
