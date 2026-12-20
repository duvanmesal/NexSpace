import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpen, BriefcaseBusiness, Check, Columns2, Download, Folder, Gamepad2, GripVertical, LayoutGrid, List, Pencil, Play, Plus, RectangleHorizontal, Trash2, X } from "lucide-react";
import type { Row } from "../bridge";
import { MAX_TABS, makeSection, moveItem, moveSection, rowsOf, shapeOf, templateTab, widgetSection, type Section, type SectionType, type TabIcon } from "../engine/organizer";
import { listOrganizers, type DeskKind } from "../widgets/desk";
import { Apps, ItemArt, Links, LiveFolder, OpenAll, Todos, Widget, type ItemDrag, type ItemMenu } from "./Sections";
import { AddSection, NewTab, PickItems, widgetSize } from "./Sheets";
import { nameOf, type Org } from "./useOrganizer";

/**
 * ADR-033 (aprobado 2026-12-18) · Un organizador reúne todo lo de una actividad: un botón que lo abre, sus accesos, lo
 * último de una carpeta, sus pendientes y sus enlaces. Títulos y aire en lugar de cajas dentro de cajas. Con espacio,
 * dos columnas; estrecho, una; bajo, una sección a la vez. Varios organizadores comparten sitio en pestañas.
 */
export const TAB_ICON: Record<TabIcon, React.ReactNode> = { work: <BriefcaseBusiness />, study: <BookOpen />, play: <Gamepad2 />, download: <Download />, grid: <LayoutGrid /> };

/** Las pestañas, en el sitio del nombre. Con una sola no hay pestañas: sale el nombre del contenedor. */
export function OrganizerTabs({ o, name }: { o: Org; name: string }) {
  return (
    <div className="nx-os-tabs" role="tablist" aria-label={`Pestañas de ${name}`}>
      {o.org.tabs.map((t, i) => (
        <button key={t.id} type="button" role="tab" aria-selected={t.id === o.saved.id} tabIndex={t.id === o.saved.id ? 0 : -1} title={t.name || name}
          onClick={() => o.go(t.id)}
          onKeyDown={(e) => {
            const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (!d) return;
            e.preventDefault();
            const at = (i + d + o.org.tabs.length) % o.org.tabs.length;
            o.go(o.org.tabs[at].id);
            (e.currentTarget.parentElement!.children[at] as HTMLElement).focus();
          }}>
          {TAB_ICON[t.icon]}<span>{t.name || name}</span>
        </button>
      ))}
    </div>
  );
}

/** Contraído sigue sirviendo: las apps y «Empezar», a un clic. */
export function OrganizerStrip({ o }: { o: Org }) {
  const room = Math.max(0, Math.min(6, Math.floor((window.innerWidth - 210) / 36)));
  return (
    <div className="nx-os-strip">
      {o.strip.slice(0, room).map((r: Row) => (
        <button key={r.id} type="button" className="nx-os-mini" title={nameOf(r)} aria-label={`Abrir ${nameOf(r)}`} onClick={() => o.open(r)}><ItemArt o={o} row={r} /></button>
      ))}
      {o.starter && (
        <button type="button" className="nx-os-mini nx-os-play" title={o.starter.name} aria-label={o.starter.name} disabled={o.busy} onClick={() => void o.openAll(o.starter!)}><Play aria-hidden="true" /></button>
      )}
    </div>
  );
}

const SORTS = [["type", "Por tipo"], ["use", "Por uso"], ["name", "Por nombre"]] as const;
const COUNTS = [3, 5, 8, 12, 20];

export function OrganizerBoard({ o, name, menu }: { o: Org; name: string; menu: ItemMenu }) {
  const { tab, editing, sh } = o;
  const body = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(() => shapeOf(window.innerWidth, window.innerHeight));
  useLayoutEffect(() => {
    const read = () => setSize((s) => { const n = shapeOf(window.innerWidth, window.innerHeight); return n.columns === s.columns && n.single === s.single ? s : n; });
    addEventListener("resize", read);
    return () => removeEventListener("resize", read);
  }, []);
  const single = size.single && !editing && !o.sort;
  const starter = tab.sections.find((s) => s.type === "open");
  const choices = tab.sections.filter((s) => s.type !== "open");
  const [shown, setShown] = useState("");
  const one = choices.find((s) => s.id === shown) ?? choices[0];

  const [homes, setHomes] = useState<Partial<Record<DeskKind, string>>>({});
  useEffect(() => {
    if (o.sheet === "section") void listOrganizers().then((r) => setHomes(r.widgets)).catch(() => {});
  }, [o.sheet]);
  const append = (s: Section) => {
    o.editTab((t) => ({ ...t, sections: [...t.sections, s] }));
    o.setSheet(null);
    requestAnimationFrame(() => requestAnimationFrame(() => body.current?.querySelector(`[data-sec="${s.id}"]`)?.scrollIntoView({ block: "nearest" })));
  };

  // ── Arrastrar un acceso (editando): se ilumina dónde caerá y solo cambia de sección. ──
  type Drag = ItemDrag & { sx: number; sy: number };
  // Lo último del arrastre se lee al soltar: si se suelta muy rápido, React aún no ha pintado el movimiento final.
  const held = useRef<{ drag: Drag | null; moving: { id: string; to: number } | null }>({ drag: null, moving: null });
  const [drag, paintDrag] = useState<Drag | null>(null);
  const setDrag = (d: Drag | null) => paintDrag((held.current.drag = d));
  const onItemDown = (e: React.PointerEvent, row: Row) => {
    if (!editing || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ item: row.id, x: 0, y: 0, to: null, before: null, sx: e.clientX, sy: e.clientY });
  };
  // ── Arrastrar una sección por su tirador. ──
  const [moving, paintMoving] = useState<{ id: string; to: number } | null>(null);
  const setMoving = (m: { id: string; to: number } | null) => paintMoving((held.current.moving = m));
  const spot = (x: number, y: number, id: string) => {
    let to = 0;
    for (const el of Array.from(body.current?.querySelectorAll<HTMLElement>("[data-sec]") ?? [])) {
      if (el.dataset.sec === id) continue;
      const r = el.getBoundingClientRect();
      const narrow = r.width < (body.current!.clientWidth * 2) / 3;
      if (y > r.bottom || (y > r.top && (narrow ? x > r.left + r.width / 2 : y > r.top + r.height / 2))) to++;
    }
    return to;
  };
  const onMove = (e: React.PointerEvent) => {
    const { drag, moving } = held.current;
    if (moving) return setMoving({ ...moving, to: spot(e.clientX, e.clientY, moving.id) });
    if (!drag) return;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const list = under?.closest<HTMLElement>("[data-items]") ?? under?.closest<HTMLElement>("[data-sec]")?.querySelector<HTMLElement>("[data-items]") ?? null;
    const hit = under?.closest<HTMLElement>("[data-item]");
    let before: string | null = null;
    if (hit) {
      const r = hit.getBoundingClientRect();
      const late = hit.classList.contains("nx-os-row") ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
      before = ((late ? hit.nextElementSibling : hit) as HTMLElement | null)?.dataset.item ?? null;
    }
    setDrag({ ...drag, x: e.clientX - drag.sx, y: e.clientY - drag.sy, to: list?.dataset.items ?? null, before });
  };
  const onUp = () => {
    const { drag, moving } = held.current;
    if (moving) {
      const { id, to } = moving;
      setMoving(null);
      if (to !== tab.sections.findIndex((s) => s.id === id)) o.editTab((t) => moveSection(t, id, to));
    }
    if (drag) {
      const d = drag;
      setDrag(null);
      if (d.to && Math.hypot(d.x, d.y) > 5 && d.before !== d.item) void o.save(moveItem(o.org, d.item, d.to, d.before));
    }
  };

  const heading = (s: Section) => {
    const left = s.type === "todo" ? s.todos.filter((t) => !t.done).length : 0;
    const folder = s.type === "folder" && s.item ? o.rows.get(s.item) : undefined;
    return (
      <header>
        <h3>{s.name}</h3>
        {s.type === "todo" && s.todos.length > 0 && <small>{left ? `${left} por hacer` : "todo hecho"}</small>}
        {o.sort && s.type === "apps" && <small>{s.items.length}</small>}
        {folder && <button type="button" className="nx-os-folder" title="Abrir la carpeta" onClick={() => o.open(folder)}><Folder aria-hidden="true" />{nameOf(folder)}</button>}
      </header>
    );
  };
  const tools = (s: Section, i: number) => (
    <header className="nx-os-tools">
      <button type="button" className="nx-os-grip" aria-label={`Mover la sección ${s.name || "widget"}: arrástrala o usa las flechas`} title="Arrástrala para moverla"
        onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); setMoving({ id: s.id, to: i }); } }}
        onKeyDown={(e) => {
          const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (!d) return;
          e.preventDefault();
          o.editTab((t) => moveSection(t, s.id, i + d));
        }}><GripVertical aria-hidden="true" /></button>
      {s.type === "widget" ? <h3>Widget</h3> : (
        <input key={s.name} defaultValue={s.name} maxLength={60} aria-label="Nombre de la sección" onBlur={(e) => e.target.value.trim() !== s.name && o.edit(s.id, (x) => ({ ...x, name: e.target.value.trim() }))} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      )}
      {s.type === "folder" && (
        <select aria-label="Cuántos archivos enseña" title="Cuántos archivos enseña" value={s.show} onChange={(e) => o.edit(s.id, (x) => (x.type === "folder" ? { ...x, show: Number(e.target.value) } : x))}>
          {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      )}
      {s.type === "apps" && (
        <button type="button" aria-label={s.rows ? "Mostrar como iconos" : "Mostrar como lista"} title={s.rows ? "Mostrar como iconos" : "Mostrar como lista"} onClick={() => o.edit(s.id, (x) => (x.type === "apps" ? { ...x, rows: !x.rows } : x))}>{s.rows ? <LayoutGrid aria-hidden="true" /> : <List aria-hidden="true" />}</button>
      )}
      {size.columns === 2 && (
        <button type="button" aria-label={s.half ? "Todo el ancho" : "Media anchura"} title={s.half ? "Todo el ancho" : "Media anchura"} onClick={() => o.edit(s.id, (x) => ({ ...x, half: !x.half }))}>{s.half ? <RectangleHorizontal aria-hidden="true" /> : <Columns2 aria-hidden="true" />}</button>
      )}
      <button type="button" aria-label={`Quitar la sección ${s.name}`} title="Quitar la sección" onClick={() => o.removeSection(s)}><X aria-hidden="true" /></button>
    </header>
  );
  const content = (s: Section) => {
    switch (s.type) {
      case "open": return <OpenAll o={o} s={s} />;
      case "apps": return <Apps o={o} s={s} menu={menu} drag={drag} onDrag={onItemDown} />;
      case "folder": return <LiveFolder o={o} s={s} />;
      case "todo": return <Todos o={o} s={s} />;
      case "links": return <Links o={o} s={s} />;
      case "widget": return <Widget o={o} s={s} />;
    }
  };
  const others = tab.sections.filter((s) => s.id !== moving?.id);
  const dropAt = (s: Section) => {
    if (!moving || moving.id === s.id) return undefined;
    if (others[moving.to]?.id === s.id) return "before";
    return moving.to >= others.length && others[others.length - 1]?.id === s.id ? "after" : undefined;
  };
  const section = (s: Section) => (
    <section key={s.id} className="nx-os-sec" data-sec={s.id} data-type={s.type} data-moving={moving?.id === s.id || undefined} data-drop={dropAt(s)} aria-label={s.name || undefined}>
      {editing ? tools(s, tab.sections.indexOf(s)) : s.type !== "open" && s.type !== "widget" && !single && heading(s)}
      {content(s)}
    </section>
  );
  const pickId = o.sheet && typeof o.sheet === "object" ? o.sheet.pick : "";
  const picking = pickId ? o.org.tabs.flatMap((t) => t.sections).find((x) => x.id === pickId) : undefined;

  return (
    <section className="nx-org" data-editing={editing || undefined} data-single={single || undefined} data-sorting={!!o.sort || undefined} aria-label={`Organizador ${tab.name || name}`} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { setDrag(null); setMoving(null); }}>
      {editing && (
        <div className="nx-os-edit">
          <input key={tab.id + tab.name} defaultValue={tab.name || name} maxLength={40} aria-label="Nombre de la pestaña" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== (tab.name || name)) o.editTab((t) => ({ ...t, name: v })); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          {o.org.tabs.length < MAX_TABS && <button type="button" className="nx-btn" onClick={() => o.setSheet("tab")}><Plus size={14} /> Pestaña</button>}
          {o.org.tabs.length > 1 && (
            <button type="button" className="nx-btn" aria-label="Quitar esta pestaña" title="Quitar esta pestaña" onClick={() =>
              sh.ask({
                title: `¿Quitar la pestaña «${tab.name || name}»?`,
                text: "Se quitan sus secciones, sus pendientes y sus enlaces. Sus accesos pasan a otra pestaña, y tus archivos no se tocan.",
                confirm: "Quitar",
                apply: async () => {
                  const tabs = o.org.tabs.filter((t) => t.id !== tab.id);
                  await o.save({ ...o.org, tabs, tab: tabs[0].id });
                },
              })}><Trash2 size={14} /></button>
          )}
          <button type="button" className="nx-btn primary" onClick={() => o.setEditing(false)}><Check size={14} /> Listo</button>
        </div>
      )}
      {single && choices.length > 0 && (
        <div className="nx-os-one">
          <div className="nx-os-tabs" role="tablist" aria-label="Secciones">
            {choices.map((s) => <button key={s.id} type="button" role="tab" aria-selected={s.id === one?.id} onClick={() => setShown(s.id)}><span>{s.name || "Widget"}</span></button>)}
          </div>
          {o.starter && <button type="button" className="nx-os-mini nx-os-play" title={o.starter.name} aria-label={o.starter.name} disabled={o.busy} onClick={() => void o.openAll(o.starter!)}><Play aria-hidden="true" /></button>}
        </div>
      )}
      <div className="nx-os-body" ref={body}>
        {single ? (
          <div className="nx-os-line">{one ? section(one) : starter && section(starter)}</div>
        ) : (
          rowsOf(tab.sections, size.columns).map((line) => <div key={line[0].id} className="nx-os-line" data-two={line.length === 2 || undefined}>{line.map(section)}</div>)
        )}
        {tab.sections.length === 0 && !editing && <p className="nx-os-note">Esta pestaña está vacía.</p>}
        {o.loose.length > 0 && !single && (
          <button type="button" className="nx-os-loose" onClick={o.placeLoose}>{o.loose.length === 1 ? "1 acceso sin colocar" : `${o.loose.length} accesos sin colocar`}: ponerlos aquí</button>
        )}
        {editing ? (
          <button type="button" className="nx-os-plus" onClick={() => o.setSheet("section")}><Plus aria-hidden="true" /> Añadir una sección</button>
        ) : (
          !o.sort && !single && <button type="button" className="nx-os-editlink" onClick={() => o.setEditing(true)}><Pencil aria-hidden="true" /> Editar</button>
        )}
      </div>
      {o.sort && (
        <div className="nx-os-sort" role="group" aria-label="Ordenar por mí">
          <p role="status">Así quedaría. Nada cambia hasta que lo apliques.</p>
          <span className="nx-seg small" role="radiogroup" aria-label="Orden">
            {SORTS.map(([m, word]) => <button key={m} type="button" role="radio" aria-checked={o.sort!.mode === m} onClick={() => o.trySort(m)}>{word}</button>)}
          </span>
          <button type="button" className="nx-btn" onClick={o.cancelSort}>Cancelar</button>
          <button type="button" className="nx-btn primary" onClick={o.applySort}><Check size={14} /> Aplicar</button>
        </div>
      )}
      {o.sheet === "section" && <AddSection o={o} homes={homes} add={(t: SectionType) => append(makeSection(t))} addWidget={(k) => append(widgetSection(k, widgetSize(k)))} />}
      {o.sheet === "tab" && (
        <NewTab o={o} add={(id, label) => {
          const made = templateTab(id, label);
          // La primera pestaña no tenía nombre propio (salía el del contenedor): al haber dos, se queda con él.
          const tabs = o.org.tabs.map((t) => (t.name ? t : { ...t, name }));
          void o.save({ ...o.org, tabs: [...tabs, made], tab: made.id });
          o.setEditing(false);
        }} />
      )}
      {picking?.type === "open" && <PickItems key={picking.id} o={o} s={picking} />}
    </section>
  );
}
