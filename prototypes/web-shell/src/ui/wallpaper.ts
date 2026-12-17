/**
 * mockups-gif-adaptativo · the wallpaper palette of the monitor this window is on. Asked from the host only when
 * the mode is on and: the window opens, Windows says the wallpaper changed (`nx-wallpaper`), the window moved to
 * another place, or a slideshow's photo is due. The host keeps each picture's sample, so asking again is cheap.
 */
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { MIN_CHANGE_MS, paletteFrom, samePalette, slideshowSource, type WallPalette, type WallpaperLook } from "../engine/wallpaper";

/** Where the colours come from: the Windows wallpaper, Wallpaper Engine's wallpaper, or a solid colour. */
export type WallSource = "windows" | "wallpaper-engine" | "solid";
type Sample = { pixels: number[] | null; carousel: number[] | null; slideshow: { on: boolean; tickMs: number }; source?: WallSource };

/** Last palette of this window (survives a remount, so the glass does not flash back to the style's own colour). */
let last: WallPalette | null = null;
/** What the last sample said about a slideshow, for Appearance. */
let lastSlideshow: { on: boolean; tickMs: number; source: "follow" | "carousel" } | null = null;
let lastSource: WallSource | null = null;
export const wallpaperState = () => ({ palette: last, slideshow: lastSlideshow, source: lastSource });

/** True while the person is dragging or typing in this window: colours never change under their hands. */
let pressed = false;
if (typeof window !== "undefined") {
  addEventListener("pointerdown", () => (pressed = true), true);
  addEventListener("pointerup", () => (pressed = false), true);
  addEventListener("pointercancel", () => (pressed = false), true);
}
const busy = () => {
  const a = document.activeElement as HTMLElement | null;
  return pressed || !!(a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable));
};

export function useWallpaperPalette(cfg: WallpaperLook | null): WallPalette | null {
  const [palette, setPalette] = useState<WallPalette | null>(() => (cfg?.on ? cfg.fixed ?? last : null));
  const shown = useRef<{ at: number; palette: WallPalette | null }>({ at: 0, palette });
  const mode = cfg?.on && !cfg.fixed ? cfg.slideshow : null;
  useEffect(() => {
    if (!cfg?.on) {
      shown.current = { at: 0, palette: null };
      return setPalette(null);
    }
    if (cfg.fixed) {
      shown.current = { at: Date.now(), palette: cfg.fixed };
      return setPalette(cfg.fixed);
    }
    let live = true;
    let pending: ReturnType<typeof setTimeout> | undefined;
    let due: ReturnType<typeof setTimeout> | undefined;
    let asking = false;
    const show = (next: WallPalette, follow: boolean) => {
      clearTimeout(pending);
      if (samePalette(next, shown.current.palette)) return;
      // «Seguir cada foto»: at most one change every 30 s; never while dragging or typing.
      const wait = follow && shown.current.palette ? Math.max(0, shown.current.at + MIN_CHANGE_MS - Date.now()) : 0;
      if (wait > 0 || busy()) {
        pending = setTimeout(() => live && show(next, follow), Math.max(wait, 1000));
        return;
      }
      shown.current = { at: Date.now(), palette: next };
      last = next;
      setPalette(next);
    };
    const ask = async () => {
      if (asking || !live) return;
      asking = true;
      try {
        const wantCarousel = mode !== "follow";
        const s = await invoke<Sample>("wallpaper_sample", { carousel: wantCarousel });
        if (!live) return;
        const source = slideshowSource(mode ?? "auto", s.slideshow);
        lastSlideshow = { ...s.slideshow, source };
        lastSource = s.source ?? "windows";
        const pixels = source === "carousel" && s.carousel?.length ? s.carousel : s.pixels;
        const next = pixels ? paletteFrom(pixels) : null;
        // The 30 s pace is for a slideshow followed photo by photo; a wallpaper the person changed shows at once.
        if (next) show(next, s.slideshow.on && source === "follow");
        // A slideshow in «follow»: look again when its next photo is due (Windows may not announce it).
        clearTimeout(due);
        if (s.slideshow.on && source === "follow" && s.slideshow.tickMs >= 10_000) due = setTimeout(() => void ask(), s.slideshow.tickMs + 1500);
      } catch {
        /* no wallpaper service: the style keeps its own colours */
      } finally {
        asking = false;
      }
    };
    void ask();
    const changed = () => void ask();
    addEventListener("nx-wallpaper", changed);
    // Moved to another monitor (containers): look again once it stops moving.
    let at = [screenX, screenY];
    const moved = setInterval(() => {
      if (Math.abs(screenX - at[0]) + Math.abs(screenY - at[1]) < 40) return;
      at = [screenX, screenY];
      void ask();
    }, 4000);
    return () => {
      live = false;
      clearTimeout(pending);
      clearTimeout(due);
      clearInterval(moved);
      removeEventListener("nx-wallpaper", changed);
    };
  }, [cfg?.on, cfg?.fixed ? JSON.stringify(cfg.fixed) : "", mode]);
  return cfg?.on ? palette : null;
}
