import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { dropIndex } from "../engine/layout";
import type { Row } from "../bridge";

const THRESHOLD = 6;
const DWELL = 550;

export type DropMark = { index: number; after: boolean } | null;

/**
 * Pointer-based reordering. HTML5 drag-and-drop is intercepted by the native file-drop hook of the host window,
 * so the gesture is built from pointer events, which also works with touch and pen.
 *
 * Dragging over the page arrows or dots for half a second flips the page, which is how an item travels
 * from page 1 to page 3 without losing the grip. Dropping is a pure reorder of references.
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
  const dwell = useRef<number>(0);
  const dwellKey = useRef<string | null>(null);
  const blockClickUntil = useRef(0);
  const last = useRef({ x: 0, y: 0 });
  const latest = useRef({ goPage, commit });
  latest.current = { goPage, commit };

  const clearDwell = () => {
    window.clearTimeout(dwell.current);
    dwellKey.current = null;
  };
  const armDwell = (key: string, to: "prev" | "next" | number) => {
    if (dwellKey.current === key) return;
    clearDwell();
    dwellKey.current = key;
    const fire = () => {
      latest.current.goPage(to);
      dwell.current = window.setTimeout(fire, DWELL + 250);
    };
    dwell.current = window.setTimeout(fire, DWELL);
  };

  const finish = useCallback(() => {
    clearDwell();
    state.current = null;
    markRef.current = null;
    setDragging(null);
    setMark(null);
    setOverPager(null);
  }, []);

  useEffect(() => () => window.clearTimeout(dwell.current), []);
  useLayoutEffect(() => {
    if (dragging && ghost.current) ghost.current.style.transform = `translate(${last.current.x + 12}px, ${last.current.y + 10}px)`;
  }, [dragging]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>, row: Row) => {
      if (!enabled || event.button !== 0 || event.pointerType === "mouse" && event.buttons !== 1) return;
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
          armDwell(key, key === "prev" || key === "next" ? key : Number(key));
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
          const last = tiles[tiles.length - 1];
          if (last) next = { index: Number(last.dataset.index), after: true };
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
        window.removeEventListener("pointercancel", up);
        window.removeEventListener("keydown", key, true);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      window.addEventListener("keydown", key, true);
    },
    [enabled, finish],
  );

  /** True when the click that follows a drag must be ignored (it would open the item). */
  const swallowClick = () => performance.now() < blockClickUntil.current;

  const ghostView = dragging ? (
    <div className="nx-ghost" ref={ghost} aria-hidden="true">
      {art[dragging.key] ? <img className="nx-art" alt="" src={"data:image/png;base64," + art[dragging.key]} /> : null}
      <span>{dragging.name}</span>
    </div>
  ) : null;

  return { dragging, mark, overPager, onPointerDown, swallowClick, ghostView };
}
