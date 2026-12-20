import { invoke } from "@tauri-apps/api/core";
import type { Edge } from "./Waves";
import type { WidgetKind } from "../engine/taskbar";

/**
 * reproductor-v3 (approved 2026-12-12) · The player as its own floating widget. One small FLOATING window («player»)
 * that the host creates on first use and then only shows, moves and hides. NexDock decides where it is and saves it:
 * the widget only reports where it is dragged, and NexDock docks it when it is let go close to the bar.
 */

/** Window of the widget, logical px: the glass (372 × 104) plus the 10 px of room its waves move in. */
export const WIDGET_W = 392;
export const WIDGET_H = 124;
export const ROOM = 10;

/** reproductor-v4 · glass of each form of the widget (logical px); its window adds ROOM on every side. */
export const WIDGET_GLASS: Record<WidgetKind, { w: number; h: number; r: number }> = {
  // widgets-v2 · calmer corners (and «Portada», ex «Disco», is square now).
  // ADR-032 · each form is a span of grid cells (zona 7 del mock aprobado): Actual 4 × 2, Píldora 3 × 1,
  // Tarjeta 2 × 3, Letra 4 × 3, Portada 2 × 2, Columna 1 × 4. Píldora and Actual stay shorter than their span.
  actual: { w: 400, h: 148, r: 18 },
  pill: { w: 296, h: 60, r: 30 },
  card: { w: 192, h: 296, r: 22 },
  lyrics: { w: 400, h: 296, r: 22 },
  disc: { w: 192, h: 192, r: 26 },
  column: { w: 88, h: 400, r: 22 },
};
export const widgetSize = (kind: WidgetKind, lyrics = true) => {
  const g = WIDGET_GLASS[kind];
  // Without lyrics the current form keeps its old height (the line under the controls goes away).
  const h = kind === "actual" && !lyrics ? 104 : g.h;
  return { w: g.w + 2 * ROOM, h: h + 2 * ROOM };
};

export type WidgetRect = { x: number; y: number; w: number; h: number };

/**
 * show / move / hide / absorb (NexDock); move / end / dock / glide / absorbed (the widget itself). Positions: logical
 * screen px, top-left. «show» carries the window size of the form; «absorb» the gap of the bar it shrinks into.
 */
export const playerWidget = (op: "show" | "move" | "end" | "hide" | "dock" | "absorb" | "glide" | "absorbed" | "kind", at?: { x: number; y: number }, size?: { w: number; h: number }) =>
  invoke("player_widget", { op, x: at?.x ?? null, y: at?.y ?? null, w: size?.w ?? null, h: size?.h ?? null });

/**
 * How far the widget's glass is from the bar's outer edge (logical px; negative = over it) and where along the bar
 * it is. Null when it is not beside the bar at all. `bar` is the bar's rectangle in its own window.
 */
export function widgetNear(edge: Edge, bar: DOMRect, w: WidgetRect): { dist: number; at: number } | null {
  const bx = screenX + bar.left, by = screenY + bar.top;
  const gx = w.x + ROOM, gy = w.y + ROOM, gw = w.w - 2 * ROOM, gh = w.h - 2 * ROOM;
  const horizontal = edge === "top" || edge === "bottom";
  const at = horizontal ? gx + gw / 2 - bx : gy + gh / 2 - by;
  if (at < -gw / 3 || at > (horizontal ? bar.width : bar.height) + gw / 3) return null;
  const dist = edge === "top" ? by - (gy + gh) : edge === "bottom" ? gy - (by + bar.height) : edge === "right" ? gx - (bx + bar.width) : bx - (gx + gw);
  return { dist, at };
}

/** First place of the widget: over the middle of the bar, on the desktop side, with a little air. */
export function defaultWidgetAt(edge: Edge, bar: DOMRect, size = { w: WIDGET_W, h: WIDGET_H }): { x: number; y: number } {
  const bx = screenX + bar.left, by = screenY + bar.top;
  const WIDGET_W = size.w, WIDGET_H = size.h;
  switch (edge) {
    case "top":
      return { x: Math.round(bx + bar.width / 2 - WIDGET_W / 2), y: Math.round(by - WIDGET_H - 14) };
    case "bottom":
      return { x: Math.round(bx + bar.width / 2 - WIDGET_W / 2), y: Math.round(by + bar.height + 14) };
    case "right":
      return { x: Math.round(bx + bar.width + 14), y: Math.round(by + bar.height / 2 - WIDGET_H / 2) };
    case "left":
      return { x: Math.round(bx - WIDGET_W - 14), y: Math.round(by + bar.height / 2 - WIDGET_H / 2) };
  }
}
