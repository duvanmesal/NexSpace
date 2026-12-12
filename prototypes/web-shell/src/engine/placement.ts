/** Menu placement inside a fixed-size floating window. Pure geometry; coordinates share one origin. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Placement {
  left: number;
  top: number;
  /** Space the menu may use; taller content scrolls inside the menu. */
  maxHeight: number;
  maxWidth: number;
  side: "below" | "above";
}

export const MENU_MARGIN = 8;
export const MENU_GAP = 4;

/**
 * Anchors a menu of natural `size` to `anchor` inside `bounds`: below the anchor, above it when it only fits there,
 * and otherwise slid over the anchor so it can use the whole height of the window (0.3.0-beta.2: a context menu is
 * moved before it is cut). It only scrolls when it is taller than the window itself.
 * Horizontally: right-aligned to a button; next to the pointer (a zero-width anchor) and clamped to the window.
 */
export function placeMenu(anchor: Box, bounds: Box, size: { width: number; height: number }, margin = MENU_MARGIN, gap = MENU_GAP): Placement {
  const maxWidth = Math.max(0, bounds.width - margin * 2);
  const width = Math.min(size.width, maxWidth);
  const below = bounds.y + bounds.height - margin - (anchor.y + anchor.height + gap);
  const above = anchor.y - gap - (bounds.y + margin);
  const side: Placement["side"] = size.height <= below || below >= above ? "below" : "above";
  const full = Math.max(0, bounds.height - margin * 2);
  const side_room = Math.max(0, side === "below" ? below : above);
  const slides = size.height > side_room;
  const room = slides ? full : side_room;
  const height = Math.min(size.height, room);
  const top = slides
    ? side === "below" ? bounds.y + bounds.height - margin - height : bounds.y + margin
    : side === "below" ? anchor.y + anchor.height + gap : anchor.y - gap - height;
  const pointer = anchor.width === 0;
  const wanted = pointer ? anchor.x : anchor.x + anchor.width - width;
  const left = Math.min(Math.max(wanted, bounds.x + margin), bounds.x + bounds.width - margin - width);
  return { left, top, maxHeight: room, maxWidth, side };
}
