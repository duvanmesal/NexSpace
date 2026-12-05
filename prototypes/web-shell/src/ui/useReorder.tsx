import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { dropIndex } from "../engine/layout";
import { DwellGate } from "../engine/dwell";
import type { Row } from "../bridge";

const THRESHOLD = 6;

export type DropMark = { index: number; after: boolean } | null;

/**
 * Pointer-based reordering.
 *
 * The gesture is built from pointer events instead of HTML5 drag-and-drop because the host window owns the
 * native file-drop hook. For the same reason the browser must never start its *own* drag on a tile:
 * a native `dragstart` cancels the pointer stream (`pointercancel`) and the reorder dies silently.
 * Tiles and images are therefore non-draggable and `dragstart` is cancelled (see `blockNativeDrag`).
 *
 * Dragging over a page arrow or dot for `DwellGate.delay` ms changes the page exactly once per entry;
 * a pointercancel aborts the gesture without committing anything.
 */
export function useReorder({
  enabled,
  goPage,
  commit,
  art,
}: {
  enabled: boolean;
  /** "prev" | "next" | absolute page number. */
  goPage: (to: "prev" | "next" | number) => void;
  commit: (row: Row, finalIndex: number) => void;
  art: Record<string, string | null>;
}) {
  const [dragging, setDragging] = useState<Row | null>(null);
  const [mark, setMark] = useState<DropMark>(null);
  const [overPager, setOverPager] = useState<string | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const state = useRef<{ row: Row; x: number; y: number; started: boolean; pointer: number } | null>(null);
  const markRef = useRef<DropMark>(null);
  const gate = useRef(new DwellGate());
  const timer = useRef(0);
  const blockClickUntil = useRef(0);
  const last = useRef({ x: 0, y: 0 });
  const latest = useRef({ goPage, commit });
  latest.current = { goPage, commit };

  const clearDwell = () => {
    window.clearTimeout(timer.current);
    gate.current.leave();
  };
  const armDwell = (key: string) => {
    const now = performance.now();
    gate.current.enter(key, now);
    const wait = gate.current.remaining(now);
    if (wait === null) return; // already activated for this entry: only a new entry re-arms it
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const due = gate.current.poll(performance.now());
      if (due === null) return;
      latest.current.goPage(due === "prev" || due === "next" ? due : Number(due));
    }, wait + 4);
  };

  const finish = useCallback(() => {
    clearDwell();
    state.current = null;
    markRef.current = null;
    setDragging(null);
    setMark(null);
    setOverPager(null);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (dragging && ghost.current) ghost.current.style.transform = `translate(${last.current.x + 12}px, ${last.current.y + 10}px)`;
  }, [dragging]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>, row: Row) => {
      if (!enabled || event.button !== 0 || (event.pointerType === "mouse" && event.buttons !== 1)) return;
      state.current = { row, x: event.clientX, y: event.clientY, started: false, pointer: event.pointerId };

      const move = (e: PointerEvent) => {
        const s = state.current;
        if (!s || e.pointerId !== s.pointer) return;
        if (!s.started) {
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < THRESHOLD) return;
          s.started = true;
          setDragging(s.row);
        }
        last.current = { x: e.clientX, y: e.clientY };
        if (ghost.current) ghost.current.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 10}px)`;
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const pager = el?.closest<HTMLElement>("[data-pager-go]");
        if (pager) {
          const key = pager.dataset.pagerGo!;
          setOverPager(key);
          setMark(null);
          markRef.current = null;
          armDwell(key);
          return;
        }
        clearDwell();
        setOverPager(null);
        const tile = el?.closest<HTMLElement>("[data-tile]");
        let next: DropMark = null;
        if (tile) {
          const box = tile.getBoundingClientRect();
          const list = tile.dataset.layout === "list";
          const after = list ? e.clientY > box.top + box.height / 2 : e.clientX > box.left + box.width / 2;
          next = { index: Number(tile.dataset.index), after };
        } else if (el?.closest(".nx-items")) {
          const tiles = document.querySelectorAll<HTMLElement>("[data-tile]");
          const lastTile = tiles[tiles.length - 1];
          if (lastTile) next = { index: Number(lastTile.dataset.index), after: true };
        }
        if (next?.index !== markRef.current?.index || next?.after !== markRef.current?.after) {
          markRef.current = next;
          setMark(next);
        }
      };
      const up = (e: PointerEvent) => {
        const s = state.current;
        if (!s || e.pointerId !== s.pointer) return;
        remove();
        if (s.started) {
          blockClickUntil.current = performance.now() + 250;
          const target = markRef.current;
          if (target) {
            const final = dropIndex(s.row.index, target.index, target.after);
            if (final !== s.row.index) latest.current.commit(s.row, final);
          }
        }
        finish();
      };
      const cancel = (e: PointerEvent) => {
        const s = state.current;
        if (!s || e.pointerId !== s.pointer) return;
        remove();
        if (s.started) blockClickUntil.current = performance.now() + 250;
        finish();
      };
      const key = (e: KeyboardEvent) => {
        if (e.key === "Escape" && state.current?.started) {
          e.stopPropagation();
          remove();
          finish();
        }
      };
      const remove = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", key, true);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", key, true);
    },
    [enabled, finish],
  );

  /** True when the click that follows a drag must be ignored (it would open the item). */
  const swallowClick = () => performance.now() < blockClickUntil.current;

  const ghostView = dragging ? (
    <div className="nx-ghost" ref={ghost} aria-hidden="true">
      {art[dragging.key] ? <img className="nx-art" alt="" draggable={false} src={"data:image/png;base64," + art[dragging.key]} /> : null}
      <span>{dragging.name}</span>
    </div>
  ) : null;

  return { dragging, mark, overPager, onPointerDown, swallowClick, ghostView };
}

/**
 * Cancels every browser-initiated drag inside the window except text selections dragged within form fields.
 * Installed once per window. Without it WebView2 fires `dragstart` on the tile button/img and the pointer
 * stream used by `useReorder` is replaced by `pointercancel`.
 */
export function blockNativeDrag(target: Window = window): () => void {
  const handler = (e: DragEvent) => {
    const node = e.target;
    if (node instanceof Element && node.closest("input, textarea, [contenteditable='true']")) return;
    e.preventDefault();
  };
  target.addEventListener("dragstart", handler, true);
  return () => target.removeEventListener("dragstart", handler, true);
}
