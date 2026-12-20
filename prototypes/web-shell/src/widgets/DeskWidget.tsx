import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowUpFromLine, FolderOpen, LayoutGrid, Move, X } from "lucide-react";
import { DEFAULT_UI, request, type Manifest } from "../bridge";
import { useAppearance } from "../ui/appearance";
import { useShell } from "../ui/primitives";
import { Back, Item, Sub, Surface, menuKeys, onContext, useWidgetMenu } from "./menu";
import { DESK_WIDGETS, INSIDE_KINDS, deskWidget, deskWidgetSize, listOrganizers, organizerCall, type DeskKind } from "./desk";
import { Clock, FocusTimer, Links, Note, Stats, type Box } from "./faces";

/**
 * widgets-v2 (aprobado 2026-12-17) · Un widget del escritorio: el mismo vidrio sereno que el reproductor y, con
 * «Colores del fondo de pantalla», el tinte del fondo. Se mueve arrastrándolo o con las flechas; su menú de clic derecho
 * tiene sus opciones, «Mover con el teclado» y «Quitar del escritorio». Lee solo lo suyo: nada de aquí cambia la
 * biblioteca, y Accesos solo abre (con un clic) las referencias del contenedor que muestra.
 */
export function DeskWidget({ kind }: { kind: DeskKind }) {
  const sh = useShell();
  const [data, setData] = useState<Manifest>();
  useEffect(() => {
    let live = true;
    request<Manifest>("manifest", {})
      .then((m) => live && setData(m))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sh.tick, sh.retry]);
  // Como los contenedores: el estilo global (Ónix, Neón, Cuarzo…) y, si está encendido, el color del fondo.
  useAppearance(data?.ui ?? DEFAULT_UI, undefined, undefined, true);
  return <WidgetBody kind={kind} data={data} sh={sh} />;
}

/** ADR-032 · un widget dentro de un organizador: el panel lo dibuja y decide su tamaño en celdas interiores. */
export type Embedded = { cells: [number, number]; sizes: [number, number][]; onSize: (cells: [number, number]) => void; onRelease: () => void; onRemove: () => void };

export function WidgetBody({ kind, data, sh, embedded }: { kind: DeskKind; data?: Manifest; sh: ReturnType<typeof useShell>; embedded?: Embedded }) {
  const menu = useWidgetMenu(DESK_WIDGETS[kind].name);
  const root = useRef<HTMLElement>(null);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!moving) return;
    root.current?.focus();
    const t = setTimeout(() => setMoving(false), 9000);
    return () => clearTimeout(t);
  }, [moving]);

  // ADR-032 · su tamaño en celdas (lo cambia «Tamaño», aquí o en el modo organizar).
  const [own_size, setSize] = useState<{ cells: [number, number]; sizes: [number, number][] } | null>(null);
  const size = embedded ? { cells: embedded.cells, sizes: embedded.sizes } : own_size;
  const via = embedded ? { kind } : {};
  useEffect(() => {
    if (embedded) return;
    const read = () => void deskWidgetSize().then(setSize).catch(() => {});
    read();
    addEventListener("nx-widget-size", read);
    return () => removeEventListener("nx-widget-size", read);
  }, []);
  // Las caras dibujan con la medida real del vidrio: cambia con el tamaño de las celdas y dentro de un organizador.
  const [box, setBox] = useState<Box>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const cells = size?.cells ?? [4, kind === "clock" || kind === "timer" ? 1 : 2];
  const shape = `${cells[0]}x${cells[1]}`;

  // Lo que el widget recuerda (su nota, su duración, su contenedor): se lee una vez y se guarda cuando cambia.
  const [own, setOwn] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    void deskWidget("read", via)
      .then((v) => setOwn(v && typeof v === "object" ? (v as Record<string, unknown>) : {}))
      .catch(() => setOwn({}));
  }, []);
  const kept = useRef<Record<string, unknown>>({});
  kept.current = own ?? {};
  const save = (patch: Record<string, unknown>) => {
    const next = (kept.current = { ...kept.current, ...patch });
    setOwn(next);
    void deskWidget("save", { data: next, ...via }).catch(() => setNote("No se pudo guardar. Se intentará otra vez con el próximo cambio."));
  };

  const tap = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  // Arrastrar: la ventana sigue al puntero en coordenadas de pantalla; se guarda al soltar.
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean; frame: number; at: { x: number; y: number } } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button, textarea, input, a")) return;
    dragged.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { sx: e.screenX, sy: e.screenY, x: screenX, y: screenY, moved: false, frame: 0, at: { x: screenX, y: screenY } };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.screenX - d.sx, dy = e.screenY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    d.at = { x: Math.round(d.x + dx), y: Math.round(d.y + dy) };
    if (!d.frame)
      d.frame = requestAnimationFrame(() => {
        d.frame = 0;
        void deskWidget("move", { at: d.at }).catch(() => {});
      });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) {
      dragged.current = true;
      cancelAnimationFrame(d.frame);
      void deskWidget("end", { at: d.at }).catch(() => {});
    }
  };
  const keyEnd = useRef(0);
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (menuKeys(menu, e)) return;
    if (moving && (e.key === "Enter" || e.key === "Escape")) {
      e.preventDefault();
      return setMoving(false);
    }
    // ADR-032 · una celda por pulsación (encaja al terminar); Mayús, cuatro.
    const step = e.shiftKey ? 416 : 104;
    const v = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!v || e.target !== e.currentTarget) return;
    e.preventDefault();
    void deskWidget("move", { at: { x: screenX + v[0], y: screenY + v[1] } }).catch(() => {});
    clearTimeout(keyEnd.current);
    keyEnd.current = window.setTimeout(() => void deskWidget("end", { at: { x: screenX, y: screenY } }).catch(() => {}), 600);
  };

  const sizes = size?.sizes ?? [];
  // ADR-032 · «Llevar a un organizador»: los organizadores que hay (se leen al abrir el submenú).
  const [orgs, setOrgs] = useState<string[]>([]);
  useEffect(() => {
    if (menu.view === "org") void listOrganizers().then((r) => setOrgs(r.ids)).catch(() => setOrgs([]));
  }, [menu.view]);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 7000);
    return () => clearTimeout(t);
  }, [note]);
  const take = (id: string, name: string) =>
    void organizerCall("take", { target: id }).catch((e) =>
      setNote(String(e).includes("no-room") ? `No hay hueco en «${name}». Hazlo más grande o quita algo.` : `No se pudo llevar a «${name}».`),
    );
  const common = embedded ? (
    <>
      {sizes.length > 1 && <Sub menu={menu} icon={<LayoutGrid />} text="Tamaño" hint={`${cells[0]} × ${cells[1]}`} view="size" />}
      <Item menu={menu} icon={<ArrowUpFromLine />} text="Devolver al escritorio" onClick={embedded.onRelease} />
      <div className="nx-sep" />
      <Item menu={menu} icon={<X />} text="Quitar del organizador" onClick={embedded.onRemove} />
    </>
  ) : (
    <>
      {sizes.length > 1 && <Sub menu={menu} icon={<LayoutGrid />} text="Tamaño" hint={`${cells[0]} × ${cells[1]}`} view="size" />}
      {INSIDE_KINDS.includes(kind) && <Sub menu={menu} icon={<FolderOpen />} text="Llevar a un organizador" view="org" />}
      <Item menu={menu} icon={<LayoutGrid />} text="Organizar el escritorio…" onClick={() => void invoke("surface", { op: "arrange", profile: null, category: null, anchor: null, payload: null }).catch(() => {})} />
      <Item menu={menu} icon={<Move />} text="Mover con el teclado" onClick={() => setMoving(true)} />
      <div className="nx-sep" />
      <Item menu={menu} icon={<X />} text="Quitar del escritorio" onClick={() => void deskWidget("close").catch(() => {})} />
    </>
  );
  // El submenú «Tamaño» es común a todos: se dibuja aquí, antes del menú propio del widget.
  const groupsNow = data?.groups ?? [];
  const sizeMenu = menu.view === "org" ? (
    <>
      <Back text="Llevar a un organizador" menu={menu} />
      <div className="nx-sep" />
      {orgs.length === 0 ? (
        <Item menu={menu} icon={<FolderOpen />} text="Aún no hay organizadores" onClick={() => setNote("Convierte un contenedor en organizador desde su menú › «Convertir en organizador».")} />
      ) : (
        orgs.map((id) => {
          const name = groupsNow.find((g) => g.id === id)?.name ?? "Organizador";
          return <Item key={id} menu={menu} icon={<FolderOpen />} text={name} onClick={() => take(id, name)} />;
        })
      )}
    </>
  ) : menu.view === "size" ? (
    <>
      <Back text="Tamaño" menu={menu} />
      <div className="nx-sep" />
      {sizes.map(([w, h]) => (
        <Item key={`${w}x${h}`} menu={menu} icon={<LayoutGrid />} text={`${w} × ${h} celdas`} checked={w === cells[0] && h === cells[1]} onClick={() =>
          embedded ? embedded.onSize([w, h]) : void deskWidgetSize([w, h]).then(setSize).catch(() => {})} />
      ))}
    </>
  ) : null;
  const menus = { menu, common, sizeMenu };
  const body = own === null ? null : kind === "clock" ? (
    <Clock shape={shape} box={box} />
  ) : kind === "timer" ? (
    <FocusTimer own={own} save={save} {...menus} shape={shape} box={box} />
  ) : kind === "stats" ? (
    <Stats embedded={!!embedded} shape={shape} box={box} />
  ) : kind === "links" ? (
    <Links own={own} save={save} data={data} sh={sh} {...menus} shape={shape} />
  ) : (
    <Note own={own} save={save} {...menus} tap={tap} />
  );
  const ownMenu = kind === "timer" || kind === "links" || kind === "note";
  return (
    <section
      ref={root}
      className={"nx-calm nx-dw nx-card glass" + (embedded ? " nx-dw-in" : "")}
      data-kind={kind}
      data-size={shape}
      data-moving={moving ? "true" : undefined}
      aria-label={DESK_WIDGETS[kind].name}
      aria-roledescription="widget"
      title={kind === "note" || embedded ? undefined : "Arrástralo para moverlo · clic derecho: más opciones"}
      tabIndex={0}
      onPointerDown={embedded ? undefined : onPointerDown}
      onPointerMove={embedded ? undefined : onPointerMove}
      onPointerUp={embedded ? undefined : onPointerUp}
      onPointerCancel={embedded ? undefined : onPointerUp}
      onKeyDown={embedded ? (e) => void menuKeys(menu, e) : onKeyDown}
      onClick={(e) => {
        // Un clic en la nota (no el final de un arrastre) la deja lista para escribir.
        if (!dragged.current && !(e.target as Element).closest("button, textarea, aside, [role=alert]")) tap.current?.();
      }}
      onContextMenu={(e) => {
        if ((e.target as Element).closest("textarea, input")) return; // al escribir, el menú de texto de Windows
        onContext(menu)(e);
      }}
    >
      {body}
      {kind === "note" && !embedded && <span className="nx-dw-grip" aria-hidden="true" />}
      {moving && (
        <span className="nx-cw-tip" role="status">
          Flechas: de celda en celda · Mayús: más lejos · Intro: listo
        </span>
      )}
      {(sh.error || note) && (
        <span className="nx-cw-tip" role="alert" onClick={() => setNote("")}>
          {sh.error || note}
        </span>
      )}
      {!ownMenu && (
        <Surface menu={menu} label={DESK_WIDGETS[kind].name}>
          {sizeMenu ?? common}
        </Surface>
      )}
    </section>
  );
}
