import React, { useEffect, useRef, useState } from "react";
import { Check, FileText, Folder, FolderOpen, Globe, ListChecks, Pin, Play, Plus, X } from "lucide-react";
import { describe, request, type Row } from "../bridge";
import { ago, badge, newId, opens, webAddress, type AppsSection, type FolderSection, type LinksSection, type OpenSection, type Section, type TodoSection, type WidgetSection } from "../engine/organizer";
import { DESK_SIZES } from "../engine/grid";
import { organizerCall } from "../widgets/desk";
import { WidgetBody } from "../widgets/DeskWidget";
import { nameOf, type Org } from "./useOrganizer";

/** El dibujo de un acceso: su icono de Windows o, si no hay, uno de su tipo. */
export function ItemArt({ o, row }: { o: Org; row: Row }) {
  const art = o.page?.art[row.key];
  return art ? <img src={"data:image/png;base64," + art} alt="" draggable={false} /> : row.kind === "Folder" ? <Folder aria-hidden="true" /> : <FileText aria-hidden="true" />;
}
export type ItemMenu = (row: Row, trigger: HTMLButtonElement, point?: { x: number; y: number }) => void;

// ───────── Abrir todo ─────────
export function OpenAll({ o, s }: { o: Org; s: OpenSection }) {
  const list = s.items.map((i) => o.rows.get(i)).filter((r): r is Row => !!r);
  if (!list.length || o.editing)
    return (
      <div className="nx-os-open">
        <button type="button" className="nx-btn" onClick={() => o.setSheet({ pick: s.id })}>
          <ListChecks size={15} /> Elegir qué abre
        </button>
        <p>{list.length ? opens(o.info.filter((i) => s.items.includes(i.id))) : "Elige tus apps y carpetas, y ábrelas con un botón."}</p>
      </div>
    );
  return (
    <div className="nx-os-open">
      <button type="button" className="nx-os-go" disabled={o.busy} onClick={() => void o.openAll(s)}>
        <Play aria-hidden="true" /> {s.name}
      </button>
      <span className="nx-os-stack" aria-hidden="true">
        {list.slice(0, 5).map((r) => <span key={r.id} className="nx-os-mini"><ItemArt o={o} row={r} /></span>)}
      </span>
      <p>{opens(o.info.filter((i) => s.items.includes(i.id)))}</p>
    </div>
  );
}

// ───────── Accesos ─────────
export type ItemDrag = { item: string; x: number; y: number; to: string | null; before: string | null };
export function Apps({ o, s, menu, drag, onDrag }: { o: Org; s: AppsSection; menu: ItemMenu; drag: ItemDrag | null; onDrag: (e: React.PointerEvent, row: Row) => void }) {
  const rows = s.items.map((i) => o.rows.get(i)).filter((r): r is Row => !!r);
  return (
    <div className={s.rows ? "nx-os-rows" : "nx-os-apps"} data-items={s.id} data-drop-end={(drag?.to === s.id && drag.before === null) || undefined}>
      {rows.map((row) => {
        const label = nameOf(row);
        const dragged = drag?.item === row.id;
        return (
          <button
            key={row.id}
            type="button"
            className={s.rows ? "nx-os-row" : "nx-os-app"}
            data-item={row.id}
            data-missing={row.status !== "available" || undefined}
            data-drag={dragged || undefined}
            data-drop={(drag?.to === s.id && drag.before === row.id) || undefined}
            style={dragged ? { transform: `translate(${drag.x}px, ${drag.y}px)` } : undefined}
            title={o.editing ? `${label} · arrástralo a otro sitio` : label}
            aria-label={o.editing ? `${label}, mover` : `Abrir ${label}`}
            onPointerDown={(e) => onDrag(e, row)}
            onClick={() => !o.editing && !o.sort && o.open(row)}
            onContextMenu={(e) => {
              e.preventDefault();
              menu(row, e.currentTarget, { x: e.clientX, y: e.clientY });
            }}
            onKeyDown={(e) => {
              if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                e.preventDefault();
                menu(row, e.currentTarget);
              }
            }}
          >
            <span className="nx-os-ico"><ItemArt o={o} row={row} /></span>
            <span className="nx-os-name">{label}</span>
          </button>
        );
      })}
      {!o.sort && (
        <button type="button" className={(s.rows ? "nx-os-row" : "nx-os-app") + " nx-os-add"} onClick={() => o.pick(s.id)} aria-label={`Añadir a ${s.name || "Accesos"}`}>
          <span className="nx-os-ico"><Plus aria-hidden="true" /></span>
          <span className="nx-os-name">Añadir</span>
        </button>
      )}
    </div>
  );
}

// ───────── Carpeta en vivo ─────────
type Live = { name: string; entries: { name: string; folder: boolean; modified: number }[]; total: number };
export function LiveFolder({ o, s }: { o: Org; s: FolderSection }) {
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState("");
  const has = !!s.item && o.rows.has(s.item);
  const fields = { profile: o.profile, target: o.target, category: false, item: s.item ?? undefined };
  // Solo mientras se ve: al volver a la ventana, al pasar el ratón y cada 20 segundos.
  const read = useRef(() => {});
  useEffect(() => {
    if (!has) return setLive(null);
    let on = true;
    read.current = () => {
      if (document.visibilityState === "hidden") return;
      request<Live>("liveList", { ...fields, limit: s.show })
        .then((r) => on && (setLive(r), setError("")))
        .catch((e) => on && setError(String(e)));
    };
    read.current();
    const again = () => read.current();
    const t = setInterval(again, 20_000);
    for (const e of ["focus", "visibilitychange"]) addEventListener(e, again);
    return () => {
      on = false;
      clearInterval(t);
      for (const e of ["focus", "visibilitychange"]) removeEventListener(e, again);
    };
  }, [has, s.item, s.show, o.target]);

  if (!has)
    return (
      <div className="nx-os-ask">
        <p>Enseña lo último que llega o cambia en una carpeta. Solo lee sus nombres y fechas.</p>
        <button type="button" className="nx-btn" onClick={() => o.pickLive(s.id)}><FolderOpen size={15} /> Elegir carpeta…</button>
      </div>
    );
  if (error)
    return (
      <div className="nx-os-ask" role="status">
        <p>{describe(error)}</p>
        <button type="button" className="nx-btn" onClick={() => o.pickLive(s.id)}><FolderOpen size={15} /> Elegir otra…</button>
      </div>
    );
  const now = Date.now();
  const newest = live?.entries[0]?.modified ?? 0;
  const act = (op: "liveOpen" | "liveReveal" | "livePin", name: string) =>
    o.sh.run(async () => {
      await request(op, { ...fields, name });
      if (op === "livePin") o.sh.toast(`«${name}» queda fijado en tus accesos.`);
    });
  return (
    <div
      className="nx-os-rows"
      onPointerEnter={() => read.current()}
      onPointerLeave={() => newest > s.seen && !o.sort && o.edit(s.id, (x) => (x.type === "folder" ? { ...x, seen: Math.max(newest, x.seen) } : x))}
    >
      {live?.entries.map((f) => {
        const b = badge(f.name);
        return (
          <div key={f.name} className="nx-os-file">
            <button type="button" className="nx-os-row" title={f.name} aria-label={`Abrir ${f.name}`} onClick={() => act("liveOpen", f.name)}>
              {f.folder ? <span className="nx-os-badge" data-kind="folder"><Folder aria-hidden="true" /></span> : <span className="nx-os-badge" data-kind={b.kind} aria-hidden="true">{b.text}</span>}
              <span className="nx-os-name">{f.name}</span>
              {f.modified > s.seen && <span className="nx-os-new" role="img" aria-label="Nuevo" />}
              <span className="nx-os-when">{ago(f.modified, now)}</span>
            </button>
            <span className="nx-os-acts">
              <button type="button" onClick={() => act("liveReveal", f.name)}>Ver en carpeta</button>
              <button type="button" aria-label={`Fijar ${f.name} en tus accesos`} onClick={() => act("livePin", f.name)}><Pin aria-hidden="true" />Fijar</button>
            </span>
          </div>
        );
      })}
      {live && live.entries.length === 0 && <p className="nx-os-note">La carpeta está vacía.</p>}
    </div>
  );
}

// ───────── Pendientes ─────────
export function Todos({ o, s }: { o: Org; s: TodoSection }) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const set = (f: (t: TodoSection["todos"]) => TodoSection["todos"]) => o.edit(s.id, (x) => (x.type === "todo" ? { ...x, todos: f(x.todos) } : x));
  const add = () => {
    const words = text.trim();
    if (!words) return;
    set((t) => [...t.filter((x) => !x.done), { id: newId(), text: words, done: false }, ...t.filter((x) => x.done)]);
    setText("");
  };
  return (
    <ul className="nx-os-todo">
      {s.todos.map((t) => (
        <li key={t.id} data-done={t.done || undefined}>
          <button type="button" role="checkbox" aria-checked={t.done} aria-label={t.text} className="nx-os-check" onClick={() => set((all) => all.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}>
            {t.done && <Check aria-hidden="true" />}
          </button>
          {editing === t.id ? (
            <input
              autoFocus
              defaultValue={t.text}
              maxLength={200}
              aria-label="Cambiar pendiente"
              onBlur={(e) => {
                const words = e.target.value.trim();
                setEditing(null);
                if (words && words !== t.text) set((all) => all.map((x) => (x.id === t.id ? { ...x, text: words } : x)));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") { e.stopPropagation(); setEditing(null); }
              }}
            />
          ) : (
            <span title="Doble clic para cambiarlo" onDoubleClick={() => setEditing(t.id)}>{t.text}</span>
          )}
          <button type="button" className="nx-os-x" aria-label={`Quitar «${t.text}»`} onClick={() => set((all) => all.filter((x) => x.id !== t.id))}><X aria-hidden="true" /></button>
        </li>
      ))}
      <li className="nx-os-newtodo">
        <Plus aria-hidden="true" />
        <input value={text} maxLength={200} placeholder="Añadir pendiente" aria-label={`Añadir a ${s.name || "Pendientes"}`} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} onBlur={add} />
      </li>
    </ul>
  );
}

// ───────── Enlaces ─────────
export function Links({ o, s }: { o: Org; s: LinksSection }) {
  const [form, setForm] = useState<{ url: string; name: string; bad: boolean } | null>(null);
  const set = (f: (l: LinksSection["links"]) => LinksSection["links"]) => o.edit(s.id, (x) => (x.type === "links" ? { ...x, links: f(x.links) } : x));
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const at = webAddress(form!.url);
    if (!at) return setForm({ ...form!, bad: true });
    set((l) => [...l, { id: newId(), name: form!.name.trim() || at.name, url: at.url }]);
    setForm(null);
  };
  return (
    <div className="nx-os-links">
      {s.links.map((l) => (
        <span key={l.id} className="nx-os-link">
          <button type="button" title={l.url} onClick={() => !o.editing && o.sh.run(() => organizerCall("link", { target: l.id }))}><Globe aria-hidden="true" /><span>{l.name || l.url}</span></button>
          {o.editing && <button type="button" className="nx-os-x" aria-label={`Quitar ${l.name}`} onClick={() => set((all) => all.filter((x) => x.id !== l.id))}><X aria-hidden="true" /></button>}
        </span>
      ))}
      {form ? (
        <form className="nx-os-linkform" onSubmit={add} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setForm(null); } }}>
          <input autoFocus value={form.url} placeholder="Dirección: ejemplo.com" aria-label="Dirección web" aria-invalid={form.bad} maxLength={2000} onChange={(e) => setForm({ ...form, url: e.target.value, bad: false })} />
          <input value={form.name} placeholder="Nombre (opcional)" aria-label="Nombre del enlace" maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <button type="submit" className="nx-btn primary">Añadir</button>
          <button type="button" className="nx-btn" onClick={() => setForm(null)}>Cancelar</button>
          {form.bad && <p role="alert">Escribe una página web, como ejemplo.com.</p>}
        </form>
      ) : (
        <button type="button" className="nx-os-addlink" aria-label={s.links.length ? "Añadir enlace" : undefined} onClick={() => setForm({ url: "", name: "", bad: false })}><Plus aria-hidden="true" />{!s.links.length && "Añadir enlace"}</button>
      )}
    </div>
  );
}

// ───────── Widget ─────────
export function Widget({ o, s }: { o: Org; s: WidgetSection }) {
  return (
    <div className="nx-org-w" style={{ height: s.size[1] * 84 + (s.size[1] - 1) * 12 }}>
      <WidgetBody
        kind={s.kind}
        sh={o.sh}
        embedded={{
          cells: s.size,
          sizes: DESK_SIZES[s.kind],
          onSize: (size) => o.edit(s.id, (x) => ({ ...x, size, half: size[0] <= 2 }) as Section),
          onRelease: () => o.sh.run(() => organizerCall("release", { data: { kind: s.kind } })),
          onRemove: () => o.removeSection(s),
        }}
      />
    </div>
  );
}
