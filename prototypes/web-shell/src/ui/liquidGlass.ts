/**
 * reproductor-v3 (approved 2026-12-12) · Ónix Eclipse and Diamante Nítido: the glass of the containers reacts to the
 * mouse like a liquid, instead of the light that follows it (ui/liquid.ts hides that light for these two styles).
 *
 * A container's window edge is the container's edge (ADR-021, no outer margin) and with the native material Windows
 * draws the blurred backdrop over the whole window, so the outline itself cannot leave the window. What moves is the
 * rim of the glass: each side is a row of simulated water that bends inwards towards the pointer, sinks further under
 * a press and trembles when it is released; the band it leaves behind is drawn as thicker glass (a meniscus). The
 * tiles near the pointer grow a little, as if seen through a drop (only `scale`, nothing moves in the layout).
 *
 * Only while the pointer moves over the window or the water still does, at 60 frames a second at most (ADR-035); with reduced motion or high contrast, nothing.
 */

import { pacer } from "../engine/frames";

const DX = 3;
const DEEP = 9;
const CARDS = ".nx-card.glass";
const LENS = ".nx-grid > *";

type Side = { name: "top" | "right" | "bottom" | "left"; h: Float32Array; v: Float32Array; f: { u: number; A: number; wd: number }[] };

const on = () => document.documentElement.dataset.pointer === "liquid";
const still = () =>
  document.documentElement.dataset.motion === "reduced" ||
  (matchMedia("(prefers-reduced-motion: reduce)").matches && document.documentElement.dataset.motion !== "full") ||
  matchMedia("(forced-colors: active)").matches;

/** The window's main glass card (not the miniatures inside Apariencia, not the bar). */
function card(): HTMLElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLElement>(CARDS)).find(
      (c) => !c.parentElement?.closest(CARDS) && !c.classList.contains("nx-taskbar") && !c.closest(".nx-preview-scope, .nx-shape-view, .nx-welcome-sample"),
    ) ?? null
  );
}

export function startLiquidGlass(): () => void {
  let cv: HTMLCanvasElement | null = null;
  let host: HTMLElement | null = null;
  let sides: Side[] = [];
  let key = "";
  let ptr: { x: number; y: number } | null = null;
  let press = false;
  let release: { x: number; y: number } | null = null;
  const pace = pacer();
  let last = performance.now();
  let moved = 0;
  let lensed: HTMLElement[] = [];

  const unlens = () => {
    for (const el of lensed) el.style.scale = "";
    lensed = [];
  };
  const detach = () => {
    cv?.remove();
    cv = null;
    host = null;
    unlens();
  };
  const wake = () => {
    if (pace.waiting) return;
    last = performance.now();
    pace.next(frame, 60);
  };
  const frame = (ms: number) => {
    if (!on() || still()) return detach();
    const c = card();
    if (!c) return detach();
    if (host !== c || !cv?.isConnected) {
      detach();
      host = c;
      cv = document.createElement("canvas");
      cv.className = "nx-lg";
      cv.setAttribute("aria-hidden", "true");
      c.append(cv);
    }
    const r = c.getBoundingClientRect();
    const w = r.width, h = r.height;
    const rad = Math.min(w / 2, h / 2, parseFloat(getComputedStyle(c).borderTopLeftRadius) || 16);
    const k = `${Math.round(w)}x${Math.round(h)}`;
    if (k !== key) {
      key = k;
      const len = (name: Side["name"]) => Math.max(0, (name === "top" || name === "bottom" ? w : h) - 2 * rad);
      sides = (["top", "right", "bottom", "left"] as const).map((name) => {
        const n = Math.ceil(len(name) / DX) + 1;
        return { name, h: new Float32Array(n), v: new Float32Array(n), f: [] };
      });
    }
    const dt = Math.min(1 / 30, Math.max(0, (ms - last) / 1000));
    last = ms;
    // Each side: x along it (from its start corner, clockwise), y = how far inside the glass the pointer is.
    const along = (s: Side, X: number, Y: number) =>
      s.name === "top" ? [X - r.left - rad, Y - r.top] : s.name === "right" ? [Y - r.top - rad, r.right - X] : s.name === "bottom" ? [r.right - rad - X, r.bottom - Y] : [r.bottom - rad - Y, X - r.left];
    for (const s of sides) {
      s.f.length = 0;
      if (ptr) {
        const [u, nn] = along(s, ptr.x, ptr.y);
        if (nn >= -4 && nn < 48 && u > -40 && u < s.h.length * DX + 40) s.f.push({ u, A: (press ? 7.5 : 3.4) * Math.exp(-Math.max(0, nn) / 15), wd: press ? 16 : 22 });
      }
      if (release) {
        const [u, nn] = along(s, release.x, release.y);
        if (nn > -4 && nn < 40) for (let i = 0; i < s.h.length; i++) s.v[i] += 200 * Math.exp(-(((i * DX - u) / 16) ** 2));
      }
    }
    release = null;
    let energy = 0, speed = 0;
    // A hand at rest: the water calms down in about a second instead of seven, and then nothing needs drawing.
    const calm = ptr && !press && ms - moved > 400 ? 6 : 1.6;
    const c2 = (210 * 210) / (DX * DX), sub = 4, h2 = dt / sub;
    for (const s of sides) {
      const H = s.h, V = s.v, n = H.length;
      for (let q = 0; q < sub; q++) {
        for (let i = 0; i < n; i++) {
          const l = H[i > 0 ? i - 1 : 0], rr = H[i < n - 1 ? i + 1 : n - 1];
          const ends = 10 * (1 - Math.min(1, Math.min(i, n - 1 - i) / 6));
          let f = c2 * (l + rr - 2 * H[i]) - 9 * H[i] - (calm + ends) * V[i];
          for (const p of s.f) {
            const g = Math.exp(-(((i * DX - p.u) / p.wd) ** 2));
            if (g > 0.01) f += 260 * g * (p.A - H[i]) - 18 * g * V[i];
          }
          V[i] += f * h2;
        }
        for (let i = 0; i < n; i++) H[i] = Math.min(DEEP, Math.max(-1, H[i] + V[i] * h2));
      }
      for (let i = 0; i < n; i++) {
        energy = Math.max(energy, Math.abs(H[i]), Math.abs(V[i]) / 40);
        speed = Math.max(speed, Math.abs(V[i]));
      }
    }

    // ── Draw: the bent rim and the thicker glass it leaves at the edge.
    const d = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) {
      cv.width = Math.round(w * d);
      cv.height = Math.round(h * d);
    }
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (energy > 0.05) {
      const light = document.documentElement.dataset.theme === "light";
      const pt = (s: Side, u: number, dv: number): [number, number] =>
        s.name === "top" ? [rad + u, dv] : s.name === "right" ? [w - dv, rad + u] : s.name === "bottom" ? [w - rad - u, h - dv] : [dv, h - rad - u];
      for (const s of sides) {
        const n = s.h.length;
        let any = false;
        for (let i = 0; i < n; i++) if (s.h[i] > 0.15) any = true;
        if (!any) continue;
        const ease = (i: number) => Math.min(1, Math.min(i, n - 1 - i) / 5);
        // The meniscus: from the true edge to the bent rim.
        ctx.beginPath();
        let [x, y] = pt(s, 0, 0);
        ctx.moveTo(x, y);
        for (let i = 0; i < n; i++) {
          [x, y] = pt(s, i * DX, Math.max(0, s.h[i]) * ease(i));
          ctx.lineTo(x, y);
        }
        [x, y] = pt(s, (n - 1) * DX, 0);
        ctx.lineTo(x, y);
        ctx.closePath();
        ctx.fillStyle = light ? "rgba(255,255,255,.55)" : "rgba(8,9,12,.42)";
        ctx.fill();
        // The rim itself, brighter where it bends most.
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          [x, y] = pt(s, i * DX, Math.max(0, s.h[i]) * ease(i));
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = light ? "rgba(255,255,255,.95)" : "rgba(255,255,255,.34)";
        ctx.stroke();
      }
    }
    // ── Lens on the tiles near the pointer.
    if (ptr && !press) {
      const els = Array.from(c.querySelectorAll<HTMLElement>(LENS));
      for (const el of lensed) if (!els.includes(el)) el.style.scale = "";
      lensed = els;
      for (const el of els) {
        const q = el.getBoundingClientRect();
        const d2 = (ptr.x - (q.left + q.width / 2)) ** 2 + (ptr.y - (q.top + q.height / 2)) ** 2;
        const sc = 1 + 0.06 * Math.exp(-d2 / (2 * 34 * 34));
        el.style.scale = sc > 1.003 ? sc.toFixed(3) : "";
      }
    } else unlens();
    // With the pointer at rest the glass settles in a shape: it stays drawn and the loop stops until the next move.
    if (ptr ? speed > 1.2 || press || ms - moved < 400 : energy > 0.05) pace.next(frame, 60);
  };

  const move = (e: PointerEvent) => {
    if (!on()) return;
    ptr = { x: e.clientX, y: e.clientY };
    moved = performance.now();
    wake();
  };
  const down = (e: PointerEvent) => {
    if (!on() || e.button) return;
    press = true;
    move(e);
  };
  const up = (e: PointerEvent) => {
    if (!on()) return;
    if (press) release = { x: e.clientX, y: e.clientY };
    press = false;
    wake();
  };
  const leave = () => {
    ptr = null;
    press = false;
    wake();
  };
  addEventListener("pointermove", move, { passive: true });
  addEventListener("pointerdown", down, { passive: true });
  addEventListener("pointerup", up, { passive: true });
  addEventListener("pointercancel", up, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
  addEventListener("blur", leave);
  return () => {
    pace.cancel();
    removeEventListener("pointermove", move);
    removeEventListener("pointerdown", down);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    document.documentElement.removeEventListener("pointerleave", leave);
    removeEventListener("blur", leave);
    detach();
  };
}
