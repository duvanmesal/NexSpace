/**
 * mockups-gif-adaptativo · the wallpaper colours the appearance painted on this window (ui/appearance.ts: `data-wall`
 * and `--ad-*` on the root), for what NexDock draws itself (the Neon drawing of the bar, the waves). Updates only
 * when those colours change.
 */
import { useEffect, useState } from "react";

export type WallColors = { tint: string; tint2: string; accent: string | null; accent2: string | null } | null;

function read(): WallColors {
  const root = document.documentElement;
  if (!root.dataset.wall) return null;
  const v = (k: string) => root.style.getPropertyValue(k).trim();
  const tint = v("--ad-tint"), tint2 = v("--ad-tint2");
  if (!tint || !tint2) return null;
  return { tint, tint2, accent: v("--ad-accent") || null, accent2: v("--ad-accent2") || v("--ad-accent") || null };
}

export function useWallColors(): WallColors {
  const [colors, setColors] = useState<WallColors>(read);
  useEffect(() => {
    let key = JSON.stringify(colors);
    const check = () => {
      const next = read(), k = JSON.stringify(next);
      if (k !== key) {
        key = k;
        setColors(next);
      }
    };
    check();
    const watch = new MutationObserver(check);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-wall", "style"] });
    return () => watch.disconnect();
  }, []);
  return colors;
}

/** Mix of two #rrggbb colours (0 = a, 1 = b). */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
