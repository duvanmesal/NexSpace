import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CONTROLS, buildMenu, type MenuPayload } from "./menuMirror";

declare global {
  interface Window {
    /** Host → page: draw this menu (or empty the window). */
    __nxMenu?: (payload: MenuPayload | null) => void;
  }
}

/** Transparent room around the menu for its shadow (the host knows the same number: `MENU_PAD`). */
const PAD = 8;

/** The shared menu window. It draws what the owner described and tells it what the user chose. */
export function MenuWindow() {
  const surface = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = surface.current!;
    let shown: MenuPayload | undefined;
    const send = (op: string, payload: object = {}) => {
      if (shown) void invoke("menu", { op, serial: shown.serial, payload }).catch(() => {});
    };
    const event = (type: string, extra: object = {}) => send("pick", { type, ...extra });
    const controls = () => Array.from(el.querySelectorAll<HTMLElement>(CONTROLS));
    const items = () => controls().filter((c) => !(c as HTMLButtonElement).disabled);
    const overflow = () => {
      el.dataset.scrolls = String(el.scrollHeight > el.clientHeight + 1);
    };
    window.__nxMenu = (payload) => {
      if (!payload) {
        shown = undefined;
        el.replaceChildren();
        return;
      }
      const same = shown?.serial === payload.serial && shown.label === payload.label;
      const at = same ? items().indexOf(document.activeElement as HTMLElement) : 0;
      shown = payload;
      const root = document.documentElement;
      for (const key of Object.keys(root.dataset)) delete root.dataset[key];
      root.setAttribute("style", payload.look.style);
      Object.assign(root.dataset, payload.look.data);
      el.setAttribute("aria-label", payload.label);
      el.replaceChildren(...buildMenu(payload.nodes));
      const list = items();
      list[Math.min(Math.max(at, 0), list.length - 1)]?.focus({ preventScroll: true });
      el.style.maxHeight = "none";
      const size = { width: el.offsetWidth + PAD * 2 + 1, height: el.offsetHeight + PAD * 2 };
      el.style.maxHeight = "";
      overflow();
      send("size", size);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        event("escape");
        return;
      }
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      const step = (by: number) => {
        e.preventDefault();
        list[(at + by + list.length) % list.length]?.focus();
      };
      if (e.key === "Tab") return step(e.shiftKey ? -1 : 1);
      if (e.target instanceof HTMLSelectElement) return; // the arrows choose the value
      if (e.key === "ArrowDown") step(1);
      else if (e.key === "ArrowUp") step(at < 0 ? 0 : -1);
      else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        list[e.key === "Home" ? 0 : list.length - 1]?.focus();
      } else if (e.key === "ArrowRight" && list[at]?.dataset.submenu !== undefined) {
        e.preventDefault();
        list[at].click();
      } else if (e.key === "ArrowLeft" || e.key === "Backspace") {
        e.preventDefault();
        event("back");
      }
    };
    const click = (e: MouseEvent) => {
      const button = (e.target as Element).closest<HTMLButtonElement>("button");
      if (button && el.contains(button)) event("click", { n: controls().indexOf(button), keep: !!button.closest("[data-keep-open]") });
      else if (!el.contains(e.target as Node)) send("close");
    };
    const change = (e: Event) => {
      if (e.target instanceof HTMLSelectElement) event("change", { n: controls().indexOf(e.target), value: e.target.value });
    };
    const noMenu = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", key);
    window.addEventListener("click", click);
    window.addEventListener("contextmenu", noMenu);
    window.addEventListener("resize", overflow);
    el.addEventListener("change", change);
    // A window created on demand loads after the host stored the menu: ask for it.
    void invoke("menu", { op: "ready", serial: 0, payload: null }).catch(() => {});
    return () => {
      delete window.__nxMenu;
      window.removeEventListener("keydown", key);
      window.removeEventListener("click", click);
      window.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("resize", overflow);
      el.removeEventListener("change", change);
    };
  }, []);
  return <aside className="choices" role="menu" ref={surface} />;
}
