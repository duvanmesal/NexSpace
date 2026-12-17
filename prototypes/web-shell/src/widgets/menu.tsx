import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CONTROLS, describeMenu, ownLook, type MenuEvent } from "../ui/menuMirror";

/**
 * widgets-v2 (aprobado 2026-12-17) · El menú de clic derecho de un widget (el reproductor y los del escritorio).
 * Un widget es una ventana pequeña: su menú se dibuja en la ventana de menús compartida («menu»), como el de los
 * contenedores. El widget sigue siendo el dueño: pinta su menú oculto, manda una descripción y ejecuta lo que se
 * elige (por su posición). Sin la ventana de menús no hay menú, y todo sigue al alcance: arrastrar, Intro y flechas.
 */
let serials = 0;

export type WidgetMenu = ReturnType<typeof useWidgetMenu>;

export function useWidgetMenu(label: string) {
  const [state, setState] = useState<{ x: number; y: number; view: string } | null>(null);
  const surface = useRef<HTMLElement>(null);
  const sent = useRef<{ serial: number; text: string } | null>(null);

  // Una descripción por cambio; el mismo número mientras sea el mismo menú (también al entrar en un submenú).
  useLayoutEffect(() => {
    const el = surface.current;
    if (!state || !el) {
      const was = sent.current;
      sent.current = null;
      if (was) void invoke("menu", { op: "hide", serial: was.serial, payload: null }).catch(() => {});
      return;
    }
    const body = { label, look: ownLook(), nodes: describeMenu(el) };
    const text = JSON.stringify(body);
    if (sent.current?.text === text) return;
    const serial = sent.current?.serial ?? ++serials;
    sent.current = { serial, text };
    invoke("menu", { op: "show", serial, payload: { ...body, anchor: { x: state.x, y: state.y, width: 0, height: 0 } } }).catch(() => {
      if (sent.current?.serial === serial) {
        sent.current = null;
        setState(null);
      }
    });
  });
  useEffect(() => {
    const heard = (e: Event) => {
      const d = (e as CustomEvent<MenuEvent>).detail;
      if (!sent.current || d.serial !== sent.current.serial) return;
      const control = d.n === undefined ? undefined : surface.current?.querySelectorAll<HTMLElement>(CONTROLS)[d.n];
      if (d.type === "click") control?.click();
      else if (d.type === "back") setState((s) => (s && s.view !== "main" ? { ...s, view: "main" } : s));
      else if (d.type === "escape" || d.type === "closed") {
        if (d.type === "closed") sent.current = null;
        setState(null);
      }
    };
    addEventListener("menu-event", heard);
    return () => {
      removeEventListener("menu-event", heard);
      const was = sent.current;
      if (was) void invoke("menu", { op: "hide", serial: was.serial, payload: null }).catch(() => {});
    };
  }, []);

  return {
    view: state?.view ?? null,
    surface,
    /** En el punto del clic derecho (px de la ventana), o junto al widget si se abrió con el teclado. */
    open: (x: number, y: number) => setState({ x, y, view: "main" }),
    go: (view: string) => setState((s) => s && { ...s, view }),
    close: () => setState(null),
  };
}

/** Clic derecho, la tecla de menú o Mayús+F10: abre el menú del widget. */
export function menuKeys(menu: WidgetMenu, e: React.KeyboardEvent<HTMLElement>) {
  if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    menu.open(Math.round(r.left + 16), Math.round(r.top + 16));
    return true;
  }
  return false;
}
export function onContext(menu: WidgetMenu) {
  return (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    menu.open(Math.round(e.clientX), Math.round(e.clientY));
  };
}

/** Las piezas del menú: las mismas clases y papeles que el menú de los contenedores. */
export function Item({ icon, text, hint, checked, danger, disabled, keep, onClick, menu }: {
  icon: React.ReactNode; text: string; hint?: string; checked?: boolean; danger?: boolean; disabled?: boolean; keep?: boolean;
  onClick: () => void; menu: WidgetMenu;
}) {
  return (
    <button type="button" role={checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={checked} className={danger ? "danger" : ""}
      disabled={disabled} data-keep-open={keep ? "" : undefined}
      onClick={() => {
        onClick();
        if (!keep) menu.close();
      }}>
      {icon}
      <span>{text}</span>
      {hint && <span className="hint">{hint}</span>}
    </button>
  );
}
export function Sub({ icon, text, hint, view, menu }: { icon: React.ReactNode; text: string; hint?: string; view: string; menu: WidgetMenu }) {
  return (
    <button type="button" data-keep-open="" data-submenu="" role="menuitem" aria-haspopup="menu" onClick={() => menu.go(view)}>
      {icon}
      <span>{text}</span>
      {hint && <span className="hint">{hint}</span>}
      <ChevronRight className="hint" />
    </button>
  );
}
export function Back({ text, menu }: { text: string; menu: WidgetMenu }) {
  return (
    <button type="button" data-keep-open="" role="menuitem" onClick={() => menu.go("main")}>
      <ChevronLeft />
      <span>{text}</span>
    </button>
  );
}
export function Surface({ menu, label, children }: { menu: WidgetMenu; label: string; children: React.ReactNode }) {
  return (
    <aside className="choices nx-wmenu" role="menu" aria-label={label} ref={menu.surface} hidden>
      {menu.view && children}
    </aside>
  );
}
