import { useEffect, useRef } from "react";
import { flatten } from "../engine/obsidian";
import type { Waves } from "../engine/taskbar";
import type { PlayerMaterial } from "./cover";
import { along, pacer } from "../engine/frames";
import { taskbarCall } from "./useTaskbar";

/**
 * 0.3.0-beta.3 · The edge of NexDock (and of the player widget) moves like water to the rhythm of what plays.
 * Approved mockups: docs/reports/mockups-reproductor/olas-v2.html and reproductor-v3.html (2026-12-12).
 *
 * Each moving edge is a row of simulated water (wave equation with a spring, friction and sponges at the round ends).
 * The song drives it through NexCore: the bass kicks the water under the player (big waves that split and spread,
 * wider and lower the further they go), the highs ripple the surface and throw drops, and the mids and the overall
 * loudness decide how much it swells between beats. The readings are the peak meter of the playing program plus three
 * bands of the mix (bass, mids, highs) that NexCore analyses in memory; nothing is recorded or sent anywhere.
 *
 * «Tormenta» lets the troughs dip into the glass and moves the opposite edge too. In Ónix and Diamante the same water
 * reacts to the mouse (`liquid`): the edge stretches towards the pointer, sinks under a press and trembles on release,
 * and the icons near the pointer grow a little, as if seen through a drop. That replaces the light that follows it.
 *
 * Everything outward lives in the transparent room the window already has (10 px), so the window does not grow and
 * nothing new blocks the mouse: the canvas never takes pointer events. Troughs are cut out of the glass with a
 * clip-path on the bar, only while they exist. When the song stops the water calms down in about a second; then
 * nothing is drawn or computed until the next song or the next movement of the mouse.
 */

type Rgb = [number, number, number];
interface Sim {
  /** Wave speed (px/s), restoring spring, friction, beat push, beat width (× half the player), steady push. */
  c: number; K: number; D: number; kick: number; sig: number; drive: number;
  /** Gentle swell between beats: height, wave length and speed. */
  amb: number; len: number; sp: number;
}
interface Look {
  /** Glass of the water body (top → edge) and how much of the song's colour it carries. */
  body: [string, string];
  tint: number;
  /** Light in the crests and how it is added; the wave behind; drops of foam; light the bar's glass takes. */
  lit: number;
  add: GlobalCompositeOperation;
  back: number;
  spray: boolean;
  glow: number;
  /** Light theme: the light is white. */
  white?: boolean;
  sim: Sim;
  /** mockups-estilos-logo · colour of the light in the crests (default: the song's), how far from the player it reaches
   *  (px, default everywhere), the kind of drops and whether the water takes the accent colour (Ágata). */
  light?: "song" | "white" | "warm" | "spectral" | "accent";
  near?: number;
  drops?: "foam" | "dew" | "spark" | "ink";
  accent?: boolean;
}
const LOOKS: Record<PlayerMaterial, Look> = {
  electric: { body: ["rgba(24,26,62,.9)", "rgba(12,14,36,.95)"], tint: 0.4, lit: 1, add: "lighter", back: 0.85, spray: true, glow: 1,
    sim: { c: 330, K: 16, D: 1, kick: 300, sig: 0.28, drive: 16, amb: 1.4, len: 150, sp: 1.1 } },
  aurora: { body: ["rgba(10,36,42,.9)", "rgba(6,22,28,.95)"], tint: 0.36, lit: 0.9, add: "lighter", back: 0.85, spray: true, glow: 1,
    sim: { c: 240, K: 9, D: 0.8, kick: 240, sig: 0.42, drive: 13, amb: 2, len: 210, sp: 0.8 } },
  clear: { body: ["rgba(246,249,255,.94)", "rgba(226,234,248,.94)"], tint: 0.22, lit: 0.95, add: "source-over", back: 0.8, spray: true, glow: 0.7, white: true,
    sim: { c: 280, K: 13, D: 0.95, kick: 260, sig: 0.34, drive: 15, amb: 1.6, len: 180, sp: 0.95 } },
  onyx: { body: ["rgba(32,34,40,.93)", "rgba(20,22,27,.96)"], tint: 0.08, lit: 0.28, add: "lighter", back: 0.5, spray: false, glow: 0.4,
    sim: { c: 170, K: 7, D: 1.4, kick: 150, sig: 0.5, drive: 9, amb: 1.1, len: 240, sp: 0.6 } },
  plain: { body: ["rgba(26,30,48,.9)", "rgba(16,19,32,.94)"], tint: 0.3, lit: 0.75, add: "lighter", back: 0.75, spray: true, glow: 0.8,
    sim: { c: 280, K: 13, D: 1, kick: 250, sig: 0.34, drive: 14, amb: 1.5, len: 190, sp: 0.9 } },
};
/**
 * mockups-estilos-logo (approved 2026-12-16) · the four minimal finishes have their own water instead of Ónix's grey one:
 * Cuarzo clear water with drops of dew, Ónix black and heavy with amber light only near the player (the moon on the
 * water), Ópalo light that changes colour with the height of the crest, Ágata water in the colour of «Colores y tema».
 */
const MIN_LOOKS: Record<string, Look> = {
  dew: { body: ["rgba(14,18,28,.55)", "rgba(6,9,16,.86)"], tint: 0, lit: 0.95, add: "lighter", back: 0.35, spray: true, glow: 0.5, light: "white", drops: "dew",
    sim: { c: 300, K: 12, D: 1.1, kick: 280, sig: 0.3, drive: 15, amb: 1.4, len: 170, sp: 1 } },
  onyx: { body: ["rgba(16,15,16,.9)", "rgba(8,8,10,.96)"], tint: 0, lit: 0.9, add: "lighter", back: 0, spray: false, glow: 0.45, light: "warm", near: 260,
    sim: { c: 190, K: 6, D: 1.5, kick: 210, sig: 0.55, drive: 10, amb: 1.2, len: 260, sp: 0.55 } },
  opal: { body: ["rgba(16,18,34,.7)", "rgba(8,10,22,.88)"], tint: 0, lit: 1, add: "lighter", back: 0.6, spray: true, glow: 0.8, light: "spectral", drops: "spark",
    sim: { c: 280, K: 11, D: 1, kick: 280, sig: 0.34, drive: 15, amb: 1.6, len: 190, sp: 0.95 } },
  agate: { body: ["rgba(0,0,0,0)", "rgba(0,0,0,0)"], tint: 0, lit: 0.85, add: "source-over", back: 0.55, spray: true, glow: 0.6, light: "accent", drops: "ink", accent: true,
    sim: { c: 240, K: 9, D: 1.1, kick: 250, sig: 0.42, drive: 13, amb: 1.6, len: 210, sp: 0.8 } },
};
/** The water of the style on screen: a minimal finish has its own; the others follow the player's material. */
const lookOf = (m: PlayerMaterial): Look => MIN_LOOKS[document.documentElement.dataset.min ?? ""] ?? LOOKS[m];
const SPECTRUM: Rgb[] = [[127, 220, 255], [169, 155, 255], [255, 158, 196], [255, 217, 160]];
/** Ópalo: cyan low, violet and pink higher, amber at the top. */
const spectral = (u: number): Rgb => {
  const v = Math.min(0.999, Math.max(0, u)) * (SPECTRUM.length - 1), i = Math.floor(v);
  return mix(SPECTRUM[i], SPECTRUM[i + 1], v - i);
};
const WARM: Rgb = [255, 214, 160];

/** How much each level lets the sea move: scale, beat push, swell, ripples of the highs; drops; troughs and the other edge. */
const LEVELS: Record<Waves, { sc: number; kick: number; drive: number; hi: number; spray?: boolean; signed?: boolean; inner?: number }> = {
  off: { sc: 0, kick: 0, drive: 0, hi: 0 },
  subtle: { sc: 0.62, kick: 0.85, drive: 0.8, hi: 0.35 },
  vivid: { sc: 1, kick: 1, drive: 1, hi: 0.8, spray: true },
  storm: { sc: 1.35, kick: 1.4, drive: 1.6, hi: 1.5, spray: true, signed: true, inner: 0.7 },
};
/** Room the window leaves around the bar (taskbar.css: #root padding). The crests never go past it. */
const ROOM = 10;
const CAP = ROOM - 1;
/** Deepest trough into the glass («Tormenta», a press in Ónix and Diamante). */
const IN = 7;
/** Width of a column of water (px). */
const DX = 3;
/** Frames a second: the sea of a song, and what answers the hand, a new song or «Tormenta» (ADR-035). */
const CALM = 30, BRISK = 60;
const ACCENTS = [1, 0.6, 0.88, 0.6];
const crest = (th: number) => ((Math.sin(th) + 1) / 2) ** 1.7;
const gauss = (u: number) => Math.exp(-u * u);
const smooth = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
/** Height approaches the room little by little: crests stay round, never flat against the limit. */
const soft = (u: number) => CAP * Math.tanh(Math.log1p(Math.exp(u * 1.6)) / 1.6 / CAP);
/** Same, in both directions: crests outwards, troughs into the glass. */
const signed = (u: number) => (u >= 0 ? CAP * Math.tanh(u / CAP) : -IN * Math.tanh(-u / IN));

/** Colours of the light in the crests: the cover's tone when there is one, and the style's second colour. */
const PAIRS: Record<PlayerMaterial, [string, string]> = {
  electric: ["#3fc3ff", "#c77dff"],
  aurora: ["#33e6c9", "#8f6bff"],
  clear: ["#9cc0ff", "#c9b8ff"],
  onyx: ["#7a808c", "#a0a6b2"],
  plain: ["#8fb4ff", "#a89bff"],
};
export const waveColors = (m: PlayerMaterial, tone?: string): [string, string] => [tone ?? PAIRS[m][0], PAIRS[m][1]];

let probe: CanvasRenderingContext2D | null = null;
const rgbCache = new Map<string, Rgb>();
/** Any CSS colour as RGB (the canvas normalises it), so song colours can be mixed while a new one travels. */
function toRgb(css: string): Rgb {
  const hit = rgbCache.get(css);
  if (hit) return hit;
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  let out: Rgb = [120, 160, 255];
  if (probe) {
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = "#000";
    probe.fillStyle = css;
    probe.fillRect(0, 0, 1, 1);
    const d = probe.getImageData(0, 0, 1, 1).data;
    out = [d[0], d[1], d[2]];
  }
  rgbCache.set(css, out);
  return out;
}
/** Ágata's colour («Colores y tema»), as the page has it. */
let accentKey = "";
let accentVal: Rgb = [63, 182, 168];
const accentRgb = (): Rgb => {
  const css = getComputedStyle(document.documentElement).getPropertyValue("--m-c").trim();
  if (css && css !== accentKey) {
    accentKey = css;
    accentVal = toRgb(css);
  }
  return accentVal;
};
const mix = (a: Rgb, b: Rgb, u: number): Rgb => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const lift = (c: Rgb, u: number) => mix(c, [255, 255, 255], u);
const rgba = (c: Rgb, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/** Side of the element the waves rise from (the one that faces the desktop). */
export type Edge = "top" | "bottom" | "left" | "right";
type M = [number, number, number, number, number, number];
/**
 * Frame of an edge: x along it, y into the element from it (outwards is negative). `w` is its length and `hh` the
 * thickness of the element; `m` maps (x, y) to the page.
 */
function frameOf(edge: Edge, r: DOMRect): { w: number; hh: number; m: M } {
  switch (edge) {
    case "top":
      return { w: r.width, hh: r.height, m: [1, 0, 0, 1, r.left, r.top] };
    case "bottom":
      return { w: r.width, hh: r.height, m: [1, 0, 0, -1, r.left, r.bottom] };
    case "right":
      return { w: r.height, hh: r.width, m: [0, 1, -1, 0, r.right, r.top] };
    case "left":
      return { w: r.height, hh: r.width, m: [0, 1, 1, 0, r.left, r.top] };
  }
}
const apply = (m: M, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const;
/** Page point → (along, into) the edge. */
function local(edge: Edge, r: DOMRect, X: number, Y: number) {
  switch (edge) {
    case "top":
      return { x: X - r.left, y: Y - r.top };
    case "bottom":
      return { x: X - r.left, y: r.bottom - Y };
    case "right":
      return { x: Y - r.top, y: r.right - X };
    case "left":
      return { x: Y - r.top, y: X - r.left };
  }
}

/** One moving side: simulated water (h, v), what it shows, and how strongly the song moves it. */
interface Side {
  h: Float32Array;
  v: Float32Array;
  top: Float32Array;
  back: Float32Array;
  lit: Float32Array;
  ws: number;
  forces: { u: number; A: number; wd: number; k: number }[];
}
const side = (n: number): Side => ({ h: new Float32Array(n), v: new Float32Array(n), top: new Float32Array(n), back: new Float32Array(n), lit: new Float32Array(n), ws: 0, forces: [] });

export interface WavesProps {
  bar: React.RefObject<HTMLElement | null>;
  level: Waves;
  material: PlayerMaterial;
  /** Song colours for the light in the crests (cover tone and the style's accent). */
  colors: [string, string];
  /** A song is playing (paused or stopped = the water calms down and the edge is straight). */
  playing: boolean;
  /** Side the waves rise from. */
  edge: Edge;
  /** Where the water is pushed from, along the edge (px from its start) and half its width; null = the middle. */
  source?: () => { at: number; half: number; weight?: number } | null;
  /** How much the song moves the opposite side (the widget: both of its long sides). */
  inner?: number;
  /** Ónix and Diamante: the glass reacts to the mouse like a liquid. */
  liquid?: boolean;
  /** Elements that grow a little near the pointer (liquid only). */
  lens?: string;
  /** A widget near the bar: the edge stretches towards it (along, px; height, px). */
  attract?: React.MutableRefObject<{ at: number; height: number } | null>;
  /** Preview or nothing to draw. */
  off?: boolean;
}

export function BarWaves({ bar, level, material, colors, playing, edge, source, inner = 0, liquid = false, lens, attract, off }: WavesProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const music = !off && level !== "off" && !reduced;
  const mouse = !off && liquid && !reduced;
  const enabled = music || mouse;
  const listening = music && playing;
  // Live values read by the animation loop (no React render per reading).
  const live = useRef({ material, colors, level, edge, playing, source, inner, mouse, lens, attract });
  live.current = { material, colors, level, edge, playing, source, inner, mouse, lens, attract };
  const wake = useRef<() => void>(() => {});
  const heard = useRef(0);

  // Ask NexCore for readings only while a song plays. The first request can arrive while NexCore is still starting (or it
  // may restart): while no reading comes, ask again every 3 s. NexCore ignores the request when it is already measuring.
  useEffect(() => {
    if (!listening) return;
    const ask = () => void taskbarCall("levels", { value: 1 }).catch(() => {});
    ask();
    wake.current();
    const again = setInterval(() => performance.now() - heard.current > 2000 && ask(), 3000);
    return () => {
      clearInterval(again);
      void taskbarCall("levels", { value: 0 }).catch(() => {});
    };
  }, [listening]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    const off = document.createElement("canvas");
    const o = off.getContext("2d");
    if (!cv || !ctx || !o) return;
    const glowEl = () => bar.current?.querySelector<HTMLElement>(".nx-tb-wglow") ?? null;
    let clipped = false;
    const unclip = () => {
      if (clipped && bar.current) bar.current.style.clipPath = "";
      clipped = false;
    };
    let lensed: HTMLElement[] = [];
    const unlens = () => {
      for (const el of lensed) el.style.scale = "";
      lensed = [];
    };
    const clear = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const g = glowEl();
      if (g) g.style.opacity = "0";
      unclip();
      unlens();
    };
    if (!enabled) {
      clear();
      return;
    }
    const s = {
      // Song: loudness (peak meter) and bands, each with its own automatic gain.
      p: { loud: 0, bass: 0, mid: 0, high: 0 }, top: { loud: 0.2, bass: 0.12, mid: 0.12, high: 0.08 }, bands: false,
      at: -9, slow: 0.05, slowB: 0.1, slowH: 0.1, last: -9, lastH: -9, beats: 0, rush: -9,
      swell: 0, loud: 0, high: 0, bass: 0,
      xp: NaN, half: 100, sides: [side(0), side(0)] as [Side, Side],
      spray: [] as { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number }[],
      key: "", col: { from: [toRgb(PAIRS.electric[0]), toRgb(PAIRS.electric[1])], to: [] as Rgb[], t0: -99 },
      pending: [] as [number, number][],
      // Pointer (page px), pressed, and a release to ripple from.
      ptr: null as { x: number; y: number } | null, press: false, release: null as { x: number; y: number } | null, moved: -9,
    };
    s.col.to = s.col.from;
    const LV = () => LEVELS[live.current.level];
    // A beat pushes the water under the player up (a bigger push when a new song arrives).
    const kick = (a: number) => {
      const [out, inn] = s.sides;
      if (!out.h.length || Number.isNaN(s.xp)) return void s.pending.push([0, a]);
      const L = lookOf(live.current.material), lv = LV(), sig = s.half * L.sim.sig;
      for (const sd of [out, inn]) {
        if (!sd.ws) continue;
        for (let i = 0; i < sd.h.length; i++) sd.v[i] += L.sim.kick * a * lv.sc * lv.kick * sd.ws * gauss((i * DX - s.xp) / sig);
      }
      if (lv.spray && L.spray && a > 0.6) {
        const n = 4 + Math.round(Math.random() * 3);
        for (let j = 0; j < n; j++) {
          const dir = Math.random() < 0.5 ? -1 : 1;
          s.spray.push({ x: s.xp + dir * s.half * (0.35 + Math.random() * 0.6), y: -2, vx: dir * (10 + Math.random() * 24), vy: -(34 + Math.random() * 30) * (live.current.level === "storm" ? 1.25 : 1), life: 0, max: 0.45 + Math.random() * 0.25, r: 0.9 + Math.random() * 0.8 });
        }
      }
    };
    // A hit of the highs: short ripples around the player (and a drop in «Tormenta»).
    const tick = (a: number) => {
      const [out, inn] = s.sides;
      if (!out.h.length || Number.isNaN(s.xp)) return;
      const lv = LV(), L = lookOf(live.current.material);
      for (const sd of [out, inn]) {
        if (!sd.ws) continue;
        for (let j = 0; j < 2; j++) {
          const xr = s.xp + (Math.random() * 2 - 1) * s.half * 1.6;
          for (let i = 0; i < sd.h.length; i++) sd.v[i] += 70 * a * lv.hi * sd.ws * gauss((i * DX - xr) / 7);
        }
      }
      if (lv.signed && L.spray && a > 0.7)
        for (let j = 0; j < 2; j++) {
          const dir = Math.random() < 0.5 ? -1 : 1;
          s.spray.push({ x: s.xp + dir * s.half * Math.random(), y: -2, vx: dir * (8 + Math.random() * 16), vy: -(30 + Math.random() * 20), life: 0, max: 0.35 + Math.random() * 0.2, r: 0.8 + Math.random() * 0.6 });
        }
    };
    const gain = (k: "loud" | "bass" | "mid" | "high", raw: number, floor: number) => {
      // Automatic gain: the meter follows each program's own volume, so a quiet player would barely move the sea.
      s.top[k] = Math.max(raw, s.top[k] * 0.995, floor);
      return Math.min(1, (raw / s.top[k]) * 0.88);
    };
    const onLevel = (e: Event) => {
      const m = (e as CustomEvent).detail;
      if (m?.t !== "levels" || typeof m.peak !== "number") return;
      heard.current = performance.now();
      const now = heard.current / 1000;
      s.p.loud = gain("loud", Math.min(1, Math.max(0, m.peak)), 0.12);
      s.bands = typeof m.bass === "number";
      if (s.bands) {
        s.p.bass = gain("bass", m.bass, 0.08);
        s.p.mid = gain("mid", m.mid ?? 0, 0.06);
        s.p.high = gain("high", m.high ?? 0, 0.05);
      } else s.p.bass = s.p.mid = s.p.high = 0;
      s.at = now;
      const beat = s.bands ? s.p.bass : s.p.loud, slow = s.bands ? s.slowB : s.slow;
      // A beat: a reading clearly above the recent average, at most ~5 a second.
      if (beat > (s.bands ? 0.28 : 0.1) && beat > slow * (s.bands ? 1.35 : 1.28) && now - s.last > (s.bands ? 0.2 : 0.24)) {
        const a = ACCENTS[s.beats++ % 4] * Math.min(1, (s.bands ? 0.35 : 0.45) + (beat - slow) / (slow + 0.08));
        s.last = now;
        s.bass = Math.max(s.bass, a);
        kick(a);
      }
      if (s.bands && s.p.high > 0.34 && s.p.high > s.slowH * 1.4 && now - s.lastH > 0.09) {
        s.lastH = now;
        tick(s.p.high);
      }
      s.slow = s.slow * 0.9 + s.p.loud * 0.1;
      s.slowB = s.slowB * 0.9 + s.p.bass * 0.1;
      s.slowH = s.slowH * 0.85 + s.p.high * 0.15;
      wake.current();
    };
    addEventListener("nx-taskbar", onLevel);
    // reproductor-v4 · the player lands in the bar (back from its widget): one big wave from where it came in.
    const onSplash = () => {
      s.pending.push([0, 1.25]);
      s.rush = performance.now() / 1000;
      wake.current();
    };
    addEventListener("nx-splash", onSplash);
    // The pointer, for the liquid glass of Ónix and Diamante.
    const pmove = (e: PointerEvent) => {
      if (!live.current.mouse) return;
      s.ptr = { x: e.clientX, y: e.clientY };
      s.moved = performance.now() / 1000;
      wake.current();
    };
    const pdown = (e: PointerEvent) => {
      if (!live.current.mouse || e.button) return;
      s.press = true;
      pmove(e);
    };
    const pup = (e: PointerEvent) => {
      if (!live.current.mouse) return;
      if (s.press) s.release = { x: e.clientX, y: e.clientY };
      s.press = false;
      wake.current();
    };
    const pleave = () => {
      s.ptr = null;
      s.press = false;
      wake.current();
    };
    addEventListener("pointermove", pmove, { passive: true });
    addEventListener("pointerdown", pdown, { passive: true });
    addEventListener("pointerup", pup, { passive: true });
    addEventListener("pointercancel", pup, { passive: true });
    document.documentElement.addEventListener("pointerleave", pleave);
    addEventListener("blur", pleave);

    // mockups-estilos-logo · NexDock Obsidian is slimmer between Inicio and the player: the water rides on its real outline
    // (sampled from the skin's SVG, only when the outline changes), so it never floats above the desktop.
    const dip = { key: "", out: new Float32Array(0), inn: new Float32Array(0) };
    // The outline is the bar's own clip path (`--ob-path`, in the bar's coordinates), parsed here: asking the SVG for
    // points along it (getPointAtLength) took ≈ 0.5 s for one outline, enough to freeze the bar while it settles.
    const dips = (nav: HTMLElement, br: DOMRect, edge: Edge, n: number, hh: number) => {
      const css = nav.dataset.shape === "obsidian" ? nav.style.getPropertyValue("--ob-path") : "";
      const key = `${css}|${n}|${edge}|${Math.round(br.width)}x${Math.round(br.height)}`;
      if (key === dip.key) return;
      dip.key = key;
      dip.out = new Float32Array(n);
      dip.inn = new Float32Array(n);
      const pts = css ? flatten(css.replace(/^path\("|"\)$/g, "")) : [];
      if (pts.length < 3) return;
      const lo = new Float32Array(n).fill(Infinity), hi = new Float32Array(n).fill(Infinity);
      const mark = (x: number, y: number) => {
        const q = local(edge, br, br.left + x, br.top + y), i = Math.round(q.x / DX);
        if (i < 0 || i >= n) return;
        lo[i] = Math.min(lo[i], q.y);
        hi[i] = Math.min(hi[i], hh - q.y);
      };
      for (let j = 1; j < pts.length; j++) {
        const [x0, y0] = pts[j - 1], [x1, y1] = pts[j], steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 1.5));
        for (let k = 0; k <= steps; k++) mark(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps);
      }
      for (const [src, dst] of [[lo, dip.out], [hi, dip.inn]] as const)
        for (let i = 0; i < n; i++) {
          let v = 0, c = 0;
          for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) if (Number.isFinite(src[j])) { v += src[j]; c++; }
          dst[i] = c ? Math.min(hh / 2, Math.max(0, v / c)) : 0;
        }
    };
    const pace = pacer();
    let last = performance.now();
    let glowing = "";
    const frame = (ms: number) => {
      const nav = bar.current;
      const t = ms / 1000;
      const dt = Math.min(1 / 20, Math.max(0, (ms - last) / 1000));
      last = ms;
      const { material: mt, colors, playing, edge, mouse, level } = live.current;
      const L = lookOf(mt), sim = L.sim, lv = LV();
      // Ágata: the water is ink of the chosen colour (its light a lighter tone of it).
      const acc = L.accent ? accentRgb() : null;
      const body: [string, string] = acc ? [rgba(mix(acc, [10, 20, 22], 0.35), 0.85), rgba(mix(acc, [3, 16, 18], 0.55), 0.95)] : L.body;
      const sgn = !!lv.signed || mouse;
      // A new song (new colours): its colours travel outwards with a bigger wave.
      const key = colors.join();
      if (key !== s.key) {
        const to = colors.map(toRgb);
        if (s.key && playing && music) {
          s.col = { from: s.col.to, to, t0: t };
          kick(1.15);
          s.rush = t;
        } else s.col = { from: to, to, t0: -99 };
        s.key = key;
      }
      const quiet = !music || t - s.at > 0.45;
      const ease = (k: "loud" | "high", v: number, up: number, down: number) => (s[k] += (v - s[k]) * along(v > s[k] ? up : down, dt));
      ease("loud", quiet ? 0 : s.p.loud, 0.35, 0.08);
      ease("high", quiet || !s.bands ? 0 : s.p.high, 0.5, 0.2);
      const swellTarget = quiet ? 0 : s.bands ? 0.5 * s.p.mid + 0.5 * s.p.loud : s.p.loud;
      s.swell += (swellTarget - s.swell) * along(swellTarget > s.swell ? 0.35 : 0.08, dt);
      s.bass *= Math.exp(-dt * 5);
      const gate = Math.min(1, s.loud * 5);

      const d = devicePixelRatio || 1, W = innerWidth, Hh = innerHeight;
      if (cv.width !== Math.round(W * d) || cv.height !== Math.round(Hh * d)) {
        off.width = cv.width = Math.round(W * d);
        off.height = cv.height = Math.round(Hh * d);
      }
      for (const c of [ctx, o]) {
        c.setTransform(d, 0, 0, d, 0, 0);
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = 1;
        c.clearRect(0, 0, W, Hh);
      }
      if (!nav) return pace.next(frame, CALM);
      const br = nav.getBoundingClientRect();
      const { w, hh, m: fm } = frameOf(edge, br);
      const src = live.current.source?.() ?? null;
      const goal = src ? src.at : w / 2;
      s.xp = Number.isNaN(s.xp) ? goal : s.xp + (goal - s.xp) * along(0.25, dt); // follows the player, also while it is dragged
      s.half = src?.half ?? 100;
      const x0 = s.xp, half = s.half;
      const r = Math.min(hh / 2, parseFloat(getComputedStyle(nav).borderTopLeftRadius) || hh / 2);

      // ── The water of each long side.
      const n = Math.ceil(w / DX) + 1;
      dips(nav, br, edge, n, hh);
      const dOut = dip.out, dIn = dip.inn;
      if (s.sides[0].h.length !== n) s.sides = [side(n), side(n)];
      const [out, inn] = s.sides;
      out.ws = music ? (src?.weight ?? 1) : 0;
      inn.ws = music ? Math.max(live.current.inner, lv.inner ?? 0) * (src?.weight ?? 1) : 0;
      for (const [, a] of s.pending.splice(0)) kick(a);
      // Forces: the pointer (liquid glass) and a widget that comes close.
      out.forces.length = inn.forces.length = 0;
      let pointerNear = false;
      if (mouse && s.ptr) {
        const p = local(edge, br, s.ptr.x, s.ptr.y);
        const insideAlong = p.x > -30 && p.x < w + 30;
        if (insideAlong) {
          for (const [sd, nn] of [[out, -p.y], [inn, p.y - hh]] as const) {
            // nn: distance outwards from this side (negative = inside the glass).
            if (nn > 0 && nn < 44) sd.forces.push({ u: p.x, A: Math.min(CAP, 7.5 * Math.exp(-nn / 15)), wd: 18 + nn * 0.6, k: 260 });
            else if (nn <= 0 && nn > -26) sd.forces.push({ u: p.x, A: s.press ? -4.5 : 2.6 * Math.exp(nn / 12), wd: 22, k: 300 });
            pointerNear ||= nn > -26 && nn < 44;
          }
        }
      }
      if (s.release) {
        const p = local(edge, br, s.release.x, s.release.y);
        for (const [sd, nn] of [[out, -p.y], [inn, p.y - hh]] as const)
          if (nn > -30 && nn < 30) for (let i = 0; i < n; i++) sd.v[i] += 240 * gauss((i * DX - p.x) / 16);
        s.release = null;
      }
      const near = live.current.attract?.current;
      if (near) out.forces.push({ u: near.at, A: Math.min(CAP, near.height), wd: 34, k: 200 });
      const D0 = sim.D + (quiet ? 4 : 0), c2 = (sim.c * sim.c) / (DX * DX), sub = Math.max(4, Math.ceil(dt * 120)), h2 = dt / sub;
      let energy = 0, speed = 0;
      for (const sd of s.sides) {
        const H = sd.h, V = sd.v, F = sd.forces;
        const D = D0 + (sd.ws ? 0 : 2.5);
        const drive = sd.ws && !quiet ? sim.drive * lv.sc * lv.drive * sd.ws * (0.4 * (s.bands ? s.p.mid : s.loud) + 0.6 * s.loud) * Math.sin(2 * Math.PI * 1.6 * t) : 0;
        for (let k = 0; k < sub; k++) {
          for (let i = 0; i < n; i++) {
            const x = i * DX, l = H[i > 0 ? i - 1 : 0], rr = H[i < n - 1 ? i + 1 : n - 1];
            const sponge = 14 * (1 - smooth(0, r * 1.4, Math.min(x, w - x)));
            let f = c2 * (l + rr - 2 * H[i]) - sim.K * H[i] - (D + sponge) * V[i];
            if (drive) f += drive * gauss((x - x0) / (half * 0.55));
            for (const q of F) {
              const g = gauss((x - q.u) / q.wd);
              if (g > 0.01) f += q.k * g * (q.A - H[i]) - 18 * g * V[i];
            }
            V[i] += f * h2;
          }
          for (let i = 0; i < n; i++) H[i] += V[i] * h2;
        }
        for (let i = 0; i < n; i++) {
          energy = Math.max(energy, Math.abs(H[i]));
          speed = Math.max(speed, Math.abs(V[i]));
        }
      }
      for (const p of s.spray) {
        p.life += dt;
        p.vy += 140 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      s.spray = s.spray.filter((p) => p.life < p.max && p.y < 1 && p.y > -ROOM + 3);
      const glow = glowEl();
      // Calm: nothing to draw. In silence (and with the pointer away) the loop stops until a reading or the pointer wakes it.
      const pointerLive = mouse && (pointerNear || s.press || t - s.moved < 0.3);
      if (gate < 0.01 && s.bass < 0.01 && energy < 0.3 && !s.spray.length && !pointerLive && !near) {
        if (glow) glow.style.opacity = "0";
        glowing = "";
        unclip();
        unlens();
        s.xp = NaN; // it starts again from where the player is then
        return;
      }
      const fade = mouse ? 1 : Math.min(1, gate * 3 + energy / 2);

      // ── Shape: the wave spreads as it goes — wider (the average of a longer stretch) and lower.
      const gainAt = (x: number) => 0.3 + 0.7 * Math.exp(-Math.max(0, Math.abs(x - x0) - half * 0.35) / 230);
      const env = (x: number) => Math.min(1, Math.max(0, (x - r * 0.9) / (r * 1.6)), Math.max(0, (w - r * 0.9 - x) / (r * 1.6)));
      const nearSrc = (x: number) => 0.38 + 0.62 * Math.exp(-Math.abs(x - x0) / 420);
      const kk = (2 * Math.PI) / sim.len, wv = sim.sp * 2 * Math.PI;
      let deepest = 0;
      for (const sd of s.sides) {
        const H = sd.h, V = sd.v, PS = new Float32Array(n + 1);
        for (let i = 0; i < n; i++) PS[i + 1] = PS[i] + H[i];
        const spread = (i: number, x: number) => {
          const rad = Math.min(14, Math.floor(Math.max(0, Math.abs(x - x0) - half * 0.4) * 0.02));
          const a = Math.max(0, i - rad), b = Math.min(n - 1, i + rad);
          return (PS[b + 1] - PS[a]) / (b - a + 1);
        };
        const sc = lv.sc * sd.ws;
        for (let i = 0; i < n; i++) {
          const x = i * DX, en = env(x), dd = Math.sqrt((x - x0) ** 2 + 900), gn = gainAt(x), hs = spread(i, x), nr = nearSrc(x);
          let dv: number;
          if (sd.ws && !quiet) {
            const sw = 0.7 * crest(kk * dd - wv * t) + 0.3 * crest(1.9 * kk * dd - 1.35 * wv * t + 1.1);
            const amb = sim.amb * sc * s.swell * nr * (lv.signed ? (sw - 0.42) * 2.2 : sw);
            const hiw = Math.sin((2 * Math.PI * dd) / 26 - 2 * Math.PI * 3.2 * t + 0.6 * Math.sin(x / 37));
            const hi = lv.hi * sd.ws * s.high * nr * (lv.signed ? hiw : 0.5 * (1 + hiw));
            const base = 1.1 * gate * sc;
            const val = 0.95 * gn * hs + amb * (0.6 + 0.4 * gn) + hi;
            dv = en * fade * (sgn ? signed(val + base * 0.5) : soft(val + base - 0.6));
            const j = Math.min(n - 1, Math.max(0, i + Math.sign(x - x0) * 4)); // the wave behind goes a little later
            const amb2 = sim.amb * sc * s.swell * nr * crest(0.78 * kk * dd - 0.62 * wv * t + 2.1);
            sd.back[i] = Math.max(dv, en * fade * soft(0.9 * gn * spread(j, j * DX) + amb2 * 1.3 + base + 0.4));
          } else {
            dv = en * (sgn ? signed(0.95 * hs) : Math.max(0, CAP * Math.tanh(hs / CAP)));
            // Without a song the other side of a bar still rocks a little with the music (≤ 3 px).
            sd.back[i] = dv;
          }
          sd.top[i] = dv;
          deepest = Math.min(deepest, dv);
          sd.lit[i] = dv > 0 ? Math.min(1, (Math.min(1, (dv / CAP) ** 0.6 * 1.35) + (Math.max(0, V[i]) / 60) * 0.6) * (0.62 + 0.38 * Math.exp(-Math.abs(x - x0) / 360))) : 0;
        }
      }
      // The other side of a bar rocks about 3 px with the song when it is not part of the sea.
      if (music && !inn.ws && !quiet) {
        for (let i = 0; i < n; i++) {
          const x = i * DX, dd = Math.sqrt((x - x0) ** 2 + 900);
          inn.top[i] = Math.max(inn.top[i], Math.min(3, env(x) * Math.max(0, 0.3 * gainAt(x) * out.h[i] + 0.9 * gate * lv.sc * nearSrc(x) * Math.max(0, Math.sin(0.6 * kk * dd - 0.45 * wv * t + 0.7)))));
        }
      }

      // ── Colours: near the player the song's colour, the style's towards the ends; a new song travels with its wave.
      const R = (t - s.col.t0) * sim.c, cf = s.col.from, ct = s.col.to;
      const colAt = (x: number) => {
        const dd = Math.abs(x - x0), inside = smooth(R, R - 40, dd), u = Math.exp(-dd / 380);
        return mix(mix(cf[1], cf[0], u), mix(ct[1], ct[0], u), inside);
      };
      const across = (c: CanvasRenderingContext2D, f: (c: Rgb) => Rgb = (c) => c) => {
        const g = c.createLinearGradient(0, 0, w, 0);
        for (let q = 0; q <= 12; q++) g.addColorStop(q / 12, rgba(f(colAt((q / 12) * w))));
        return g;
      };
      // Outline of the water above a side: forward along the crests, back along the glass (or the trough).
      const path = (c: CanvasRenderingContext2D, arr: Float32Array, D: Float32Array) => {
        const a = r * 0.9, z = w - r * 0.9, i0 = Math.ceil(a / DX), i1 = Math.floor(z / DX);
        c.beginPath();
        c.moveTo(a, D[i0] + 1.5);
        for (let i = i0; i <= i1; i++) c.lineTo(i * DX, D[i] - arr[i]);
        c.lineTo(z, D[i1] + 1.5);
        for (let i = i1; i >= i0; i--) c.lineTo(i * DX, D[i] + Math.max(1.5, -arr[i] + 0.01));
        c.closePath();
      };
      const deep = Math.max(0, ...Array.from(dOut.length ? dOut : [0]));
      const blit = (al: number, op: GlobalCompositeOperation) => {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = al;
        ctx.globalCompositeOperation = op;
        ctx.drawImage(off, 0, 0);
        ctx.restore();
        o.save();
        o.setTransform(1, 0, 0, 1, 0, 0);
        o.clearRect(0, 0, off.width, off.height);
        o.restore();
      };
      const drawSide = (sd: Side, flip: boolean, full: boolean, D: Float32Array) => {
        const tall = ROOM + 6 + deep;
        // Light along the edge: weaker on the steep shoulders of Obsidian (no vertical streak), only near the player in Ónix.
        const litAt = (i: number) => {
          const sl = D.length > 4 ? Math.abs(D[Math.min(n - 1, i + 2)] - D[Math.max(0, i - 2)]) / (4 * DX) : 0;
          return (sd.lit[i] * (L.near ? Math.exp(-Math.abs(i * DX - x0) / L.near) : 1)) / (1 + sl * sl * 30);
        };
        const lightFill = (c: CanvasRenderingContext2D) => {
          switch (L.light) {
            case "white": return "#ffffff";
            case "warm": return rgba(WARM);
            case "accent": return rgba(lift(acc ?? [120, 200, 190], 0.45));
            case "spectral": {
              const g = c.createLinearGradient(0, 0, w, 0);
              for (let i = 0; i < n; i += 3) g.addColorStop(Math.min(1, (i * DX) / w), rgba(spectral(0.15 + 0.85 * Math.min(1, sd.top[i] / CAP))));
              return g;
            }
            default: return L.white ? "#ffffff" : across(c, (cc) => lift(cc, 0.45));
          }
        };
        for (const c of [ctx, o]) {
          c.save();
          c.transform(...fm);
          if (flip) c.transform(1, 0, 0, -1, 0, hh);
        }
        if (full && L.back > 0) {
          // 1 · the wave behind, in the song's colours (or the style's)
          path(o, sd.back, D);
          const fadeUp = o.createLinearGradient(0, -CAP, 0, 2);
          fadeUp.addColorStop(0, "rgba(255,255,255,1)");
          fadeUp.addColorStop(1, "rgba(255,255,255,.05)");
          o.fillStyle = fadeUp;
          o.fill();
          o.globalCompositeOperation = "source-in";
          o.fillStyle = L.light === "white" ? "rgba(255,255,255,.5)" : L.light === "spectral" ? lightFill(o) : acc ? rgba(mix(acc, [0, 0, 0], 0.5)) : across(o, L.white ? (c) => lift(c, 0.35) : undefined);
          o.fillRect(-2, -ROOM - 2, w + 4, tall);
          o.globalCompositeOperation = "source-over";
          blit(L.back, "source-over");
        }
        // 2 · the glass body, with a veil of the song's colour at the top
        path(ctx, sd.top, D);
        const bodyG = ctx.createLinearGradient(0, -CAP, 0, 2 + deep);
        bodyG.addColorStop(0, body[0]);
        bodyG.addColorStop(1, body[1]);
        ctx.fillStyle = bodyG;
        ctx.fill();
        if (full && L.tint > 0) {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = across(ctx);
          ctx.globalAlpha = L.tint * (0.6 + 0.4 * gate);
          ctx.fillRect(-2, -ROOM - 2, w + 4, ROOM - 4);
          ctx.restore();
        }
        // 3 · light inside the water: strongest near the top, measured stretch by stretch; never a line
        o.save();
        path(o, sd.top, D);
        o.clip();
        const depth = o.createLinearGradient(0, -CAP, 0, 2 + deep);
        depth.addColorStop(0, "rgba(255,255,255,.3)");
        depth.addColorStop(0.28, "rgba(255,255,255,.95)");
        depth.addColorStop(1, "rgba(255,255,255,0)");
        o.fillStyle = depth;
        o.fillRect(-2, -ROOM - 2, w + 4, tall);
        o.restore();
        const along = o.createLinearGradient(0, 0, w, 0);
        for (let i = 0; i < n; i += 2) along.addColorStop(Math.min(1, (i * DX) / w), `rgba(0,0,0,${litAt(i).toFixed(3)})`);
        o.globalCompositeOperation = "destination-in";
        o.fillStyle = along;
        o.fillRect(-2, -ROOM - 2, w + 4, tall);
        o.globalCompositeOperation = "source-in";
        o.fillStyle = lightFill(o);
        o.fillRect(-2, -ROOM - 2, w + 4, tall);
        o.globalCompositeOperation = "source-over";
        blit((full ? L.lit : L.lit * 0.7) * (0.8 + 0.2 * Math.min(1, s.bass)), L.add);
        // 4 · drops of foam
        if (full && s.spray.length) {
          ctx.globalCompositeOperation = L.add;
          for (const p of s.spray) {
            const u = p.life / p.max, al = (1 - u) ** 1.4 * 0.9, y = p.y + D[Math.min(n - 1, Math.max(0, Math.round(p.x / DX)))];
            if (L.drops === "dew") {
              // A pearl of dew: a clear drop with a bright point.
              ctx.globalCompositeOperation = "source-over";
              ctx.fillStyle = rgba([210, 225, 255], 0.35 * al);
              ctx.beginPath();
              ctx.arc(p.x, y, p.r * 1.2, 0, 7);
              ctx.fill();
              ctx.fillStyle = rgba([255, 255, 255], 0.95 * al);
              ctx.beginPath();
              ctx.arc(p.x - p.r * 0.35, y - p.r * 0.35, p.r * 0.5, 0, 7);
              ctx.fill();
              continue;
            }
            if (L.drops === "ink") {
              ctx.globalCompositeOperation = "source-over";
              ctx.fillStyle = rgba(lift(acc ?? [120, 200, 190], 0.45), 0.7 * al);
              ctx.beginPath();
              ctx.ellipse(p.x, y, p.r * 0.8, p.r * 1.2, 0, 0, 7);
              ctx.fill();
              continue;
            }
            const c: Rgb = L.drops === "spark" ? spectral((p.x * 7.3) % 1) : L.white ? [255, 255, 255] : lift(colAt(p.x), 0.55);
            const g = ctx.createRadialGradient(p.x, y, 0, p.x, y, p.r * 2.4);
            g.addColorStop(0, rgba(c, al));
            g.addColorStop(1, rgba(c, 0));
            ctx.fillStyle = g;
            ctx.fillRect(p.x - p.r * 2.5, y - p.r * 2.5, p.r * 5, p.r * 5);
          }
          ctx.globalCompositeOperation = "source-over";
        }
        ctx.restore();
        o.restore();
      };
      drawSide(out, false, !!out.ws && !quiet, dOut);
      drawSide(inn, true, !!inn.ws && !quiet, dIn);

      // ── Troughs: cut out of the glass with a clip-path on the element (only while there are any).
      if (sgn && deepest < -0.3) {
        const pts: string[] = [];
        const push = (x: number, y: number) => {
          const [X, Y] = apply(fm, x, y);
          pts.push(`${(X - br.left).toFixed(1)}px ${(Y - br.top).toFixed(1)}px`);
        };
        const edgeY = (dv: number, en: number) => (dv < 0 ? -dv : -Math.min(ROOM + 2, dv * 6 + (1 - en) * 12));
        push(-(ROOM + 2), -(ROOM + 2));
        for (let i = 0; i < n; i += 2) push(i * DX, dOut[i] + edgeY(out.top[i], env(i * DX)));
        push(w + ROOM + 2, -(ROOM + 2));
        push(w + ROOM + 2, hh + ROOM + 2);
        for (let i = n - 1 - ((n - 1) % 2); i >= 0; i -= 2) push(i * DX, hh - dIn[i] - edgeY(inn.top[i], env(i * DX)));
        push(-(ROOM + 2), hh + ROOM + 2);
        nav.style.clipPath = `polygon(${pts.join(",")})`;
        clipped = true;
      } else unclip();

      // ── Lens: the icons near the pointer grow a little (only `scale`, nothing moves in the layout).
      if (mouse && live.current.lens && s.ptr && !s.press) {
        const els = Array.from(nav.querySelectorAll<HTMLElement>(live.current.lens));
        for (const el of lensed) if (!els.includes(el)) el.style.scale = "";
        lensed = els;
        for (const el of els) {
          const q = el.getBoundingClientRect();
          const d2 = (s.ptr.x - (q.left + q.width / 2)) ** 2 + (s.ptr.y - (q.top + q.height / 2)) ** 2;
          const sc = 1 + 0.085 * Math.exp(-d2 / (2 * 26 * 26));
          el.style.scale = sc > 1.003 ? sc.toFixed(3) : "";
        }
      } else unlens();

      // The bar's glass takes a faint reflection of the water above the player (under the content).
      if (glow) {
        glow.style.opacity = quiet ? "0" : ((0.1 + 0.22 * gate + 0.3 * Math.min(1, s.bass) * (lv.sc >= 1 ? 1 : 0.6)) * L.glow * fade).toFixed(2);
        // Its place and colour repaint it; the opacity alone does not (it has its own layer).
        const now = `${Math.round(x0)}px ${rgba(colAt(x0), 0.55)}`;
        if (now !== glowing) {
          glowing = now;
          glow.style.setProperty("--wg-x", `${Math.round(x0)}px`);
          glow.style.setProperty("--wg-c", rgba(colAt(x0), 0.55));
        }
      }
      // The pointer rests on the glass: the water has taken its shape, which stays drawn until something moves.
      if (quiet && gate < 0.01 && speed < 0.4 && !s.press && !near && !s.spray.length && t - s.moved > 0.3) return;
      const brisk = level === "storm" || pointerLive || !!near || t - s.rush < 1.5;
      pace.next(frame, brisk ? BRISK : CALM);
    };
    wake.current = () => {
      if (pace.waiting) return;
      last = performance.now();
      pace.next(frame, BRISK);
    };
    wake.current();
    return () => {
      pace.cancel();
      wake.current = () => {};
      removeEventListener("nx-taskbar", onLevel);
      removeEventListener("nx-splash", onSplash);
      removeEventListener("pointermove", pmove);
      removeEventListener("pointerdown", pdown);
      removeEventListener("pointerup", pup);
      removeEventListener("pointercancel", pup);
      document.documentElement.removeEventListener("pointerleave", pleave);
      removeEventListener("blur", pleave);
      clear();
    };
  }, [enabled, music, bar]);

  if (!enabled) return null;
  return <canvas ref={canvas} className="nx-tb-waves" aria-hidden="true" />;
}

/** Windows «Animation effects» off (or Animaciones › Reducidas) keeps the edge straight. */
function useReducedMotion() {
  const read = () =>
    document.documentElement.dataset.motion === "reduced" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches && document.documentElement.dataset.motion !== "full");
  const ref = useRef(read());
  ref.current = read();
  return ref.current;
}
