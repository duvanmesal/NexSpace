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
 * Anchors a menu of natural `size` to `anchor` inside `bounds`.
 * Prefers below the anchor, flips above when it fits better, otherwise uses the larger side and scrolls.
 * Horizontally the menu is right-aligned to the anchor and clamped to the window.
 */
export function placeMenu(anchor: Box, bounds: Box, size: { width: number; height: number }, margin = MENU_MARGIN, gap = MENU_GAP): Placement {
  const maxWidth = Math.max(0, bounds.width - margin * 2);
  const width = Math.min(size.width, maxWidth);
  const below = bounds.y + bounds.height - margin - (anchor.y + anchor.height + gap);
  const above = anchor.y - gap - (bounds.y + margin);
  const side: Placement["side"] = size.height <= below || below >= above ? "below" : "above";
  const room = Math.max(0, side === "below" ? below : above);
  const height = Math.min(size.height, room);
  const top = side === "below" ? anchor.y + anchor.height + gap : anchor.y - gap - height;
  const wanted = anchor.x + anchor.width - width;
  const left = Math.min(Math.max(wanted, bounds.x + margin), bounds.x + bounds.width - margin - width);
  return { left, top, maxHeight: room, maxWidth, side };
}
