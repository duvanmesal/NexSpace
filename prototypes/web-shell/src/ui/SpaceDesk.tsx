import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AppWindow, Clock, Eye, EyeOff, Grid2x2, LayoutGrid, Music, Undo2, Wand2 } from "lucide-react";
import { native, request, type Fields, type Manifest } from "../bridge";
import { CELL_NAMES, CELL_SIZES, CONTAINER_MIN, CONTAINER_STANDARD, FREE_MODES, firstFree, whereIs, type Cells, type FreeMode, type GridLook, type PieceKind } from "../engine/grid";
import { DESK_KINDS, DESK_WIDGETS, listDeskWidgets, setDeskWidget, type DeskKind } from "../widgets/desk";
import { applyCells, KIND_WORDS, layoutOf, readDesktop, saveGrid, UNDO_GRID_KEY, type Desktop, type Layout } from "./desktop";
import type { useShell } from "./primitives";
import { templateTab, type TemplateId } from "../engine/organizer";
import { TemplatePicker } from "../organizer/Sheets";

/**
 * ADR-032 · Mi espacio › Escritorio y Piezas. Escritorio es la pantalla vista desde arriba: la cuadrícula, la zona
 * libre del fondo, las celdas reservadas a los iconos de Windows y cada pieza en su sitio; debajo, los cuatro ajustes.
 * Piezas reúne en una lista contenedores, organizadores, widgets y el reproductor, con su tamaño en celdas.
 */
type Shell = ReturnType<typeof useShell>;
type Act = (op: string, fields?: Fields & { category?: boolean }) => Promise<void>;
const FREE_TEXT: Record<FreeMode, { name: string; text: string }> = {
  auto: { name: "Automática", text: "NexSpace mira tu fondo de pantalla y deja libre su parte más luminosa." },
  manual: { name: "A mano", text: "Tú eliges qué columnas quedan libres." },
  none: { name: "Ninguna", text: "Toda la pantalla está disponible para las piezas." },
};
const KIND_ICON: Record<PieceKind, React.ReactNode> = { container: <AppWindow />, organizer: <Grid2x2 />, widget: <Clock />, player: <Music /> };

/** Lee el escritorio y lo vuelve a leer cuando cambian piezas o ajustes. */
function useDesktop(tick: unknown, wall: boolean | "auto") {
  const [d, setD] = useState<Desktop | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    readDesktop(wall)
      .then((next) => live && (setD(next), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [tick, again]);
  useEffect(() => {
    const read = () => setAgain((n) => n + 1);
    for (const e of ["nx-widgets", "nx-organizers", "focus"]) addEventListener(e, read);
    return () => {
      for (const e of ["nx-widgets", "nx-organizers", "focus"]) removeEventListener(e, read);
    };
  }, []);
  return { d, failed, reload: () => setAgain((n) => n + 1) };
}

/** La pantalla en miniatura: celdas, zona libre (dorada), celdas reservadas (rayadas) y las piezas. */
function ScreenMap({ l, label }: { l: Layout; label: string }) {
  const { m } = l;
  const cell = 10, gap = 2, pitch = cell + gap;
  const w = m.cols * pitch - gap, h = m.rows * pitch - gap;
  const reserved = new Set(l.blocked.reserved.map(([c, r]) => c + ":" + r));
  const free = l.blocked.free;
  const box = ([c, r, cw, ch]: Cells) => ({ x: c * pitch, y: r * pitch, width: cw * pitch - gap, height: ch * pitch - gap });
  return (
    <svg className="nx-desk-map" viewBox={`-4 -4 ${w + 8} ${h + 8}`} role="img" aria-label={label}>
      <defs>
        <pattern id="nx-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="4" className="hatch" />
        </pattern>
      </defs>
      {Array.from({ length: m.rows }, (_, r) =>
        Array.from({ length: m.cols }, (_, c) => {
          const isFree = !!free && c >= free[0] && c <= free[1];
          const isReserved = reserved.has(c + ":" + r);
          return <rect key={c + ":" + r} x={c * pitch} y={r * pitch} width={cell} height={cell} rx={2} className={isReserved ? "cell reserved" : isFree ? "cell free" : "cell"} />;
        }),
      )}
      {l.pieces.map((p) => {
        const b = box(p.at);
        const meta = l.meta[p.id];
        return (
          <g key={p.id} className={"piece " + meta.kind}>
            <rect {...b} rx={3} />
            {b.width > 30 && b.height > 9 && (
              <text x={b.x + 4} y={b.y + 8} fontSize={6}>
                {meta.name.length > b.width / 3.4 ? meta.name.slice(0, Math.max(1, Math.floor(b.width / 3.4) - 1)) + "…" : meta.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function DeskTab({ sh, tick }: { sh: Shell; tick: unknown }) {
  const { d, failed, reload } = useDesktop(tick, "auto");
  const [screen, setScreen] = useState<string | null>(null);
  const l = useMemo(() => (d ? layoutOf(d, screen) : null), [d, screen]);
  const [undo, setUndo] = useState(() => localStorage.getItem(UNDO_GRID_KEY));
  useEffect(() => {
    const read = () => setUndo(localStorage.getItem(UNDO_GRID_KEY));
    addEventListener("storage", read);
    addEventListener("focus", read);
    return () => {
      removeEventListener("storage", read);
      removeEventListener("focus", read);
    };
  }, []);
  if (failed) return <p className="nx-note" role="alert">No se pudo leer el escritorio. Vuelve a abrir esta pestaña.</p>;
  if (!d || !l) return <p role="status">Leyendo el escritorio…</p>;
  const g = d.grid;
  const save = (patch: Partial<GridLook>, said: string) =>
    sh.run(async () => {
      await saveGrid(d, patch);
      reload();
      sh.toast(said);
    });
  const restore = () =>
    sh.run(async () => {
      const raw = JSON.parse(localStorage.getItem(UNDO_GRID_KEY) ?? "null") as { screen: string; at: Record<string, Cells> } | null;
      if (!raw) return;
      const now = layoutOf(await readDesktop(false), raw.screen);
      await applyCells(now, raw.at);
      localStorage.removeItem(UNDO_GRID_KEY);
      setUndo(null);
      reload();
      sh.toast("Tus piezas vuelven a donde estaban.");
    });
  const screens = d.geo.monitors;
  const firstCol = l.blocked.reserved.length > 0;
  const freeCols = g.freeCols[l.screen.key] ?? [Math.floor(l.m.cols / 2) - 2, Math.floor(l.m.cols / 2) + 1];
  const setFree = (from: number, to: number) => save({ freeCols: { ...g.freeCols, [l.screen.key]: [Math.min(from, to), Math.max(from, to)] } }, "Zona libre guardada.");
  const label = `Pantalla ${screens.length > 1 ? (l.screen.primary ? "principal" : l.screen.key) + " " : ""}de ${l.m.cols} × ${l.m.rows} celdas con ${l.pieces.length} piezas`;
  return (
    <>
      <section className="nx-group nx-desk" aria-labelledby="nx-h-grid">
        <div className="nx-desk-head">
          <h3 id="nx-h-grid">Tu escritorio en cuadrícula</h3>
          {screens.length > 1 && (
            <span className="nx-seg small" role="tablist" aria-label="Pantalla">
              {screens.map((s, i) => (
                <button key={s.key} type="button" role="tab" aria-selected={s.key === l.screen.key} onClick={() => setScreen(s.key)}>
                  {s.primary ? "Principal" : `Pantalla ${i + 1}`}
                </button>
              ))}
            </span>
          )}
        </div>
        <ScreenMap l={l} label={label} />
        <p className="nx-desk-legend" aria-hidden="true">
          <span className="free">Zona libre del fondo</span>
          <span className="reserved">Iconos de Windows</span>
          <span className="piece">Tus piezas</span>
        </p>
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn primary" onClick={() => sh.run(() => native("arrange", { payload: "screen:" + l.screen.key }))}>
            <LayoutGrid size={15} /> Organizar el escritorio
          </button>
          <button type="button" className="nx-btn" onClick={() => sh.run(() => native("arrange", { payload: "suggest" }))}>
            <Wand2 size={15} /> Acomodar por mí
          </button>
          <button type="button" className="nx-btn" disabled={!undo} title={undo ? "Devuelve las piezas a donde estaban antes del último «Listo»" : "Aún no hay nada que deshacer"} onClick={restore}>
            <Undo2 size={15} /> Deshacer
          </button>
        </div>
      </section>

      <section className="nx-group nx-immediate" aria-label="Ajustes de la cuadrícula">
        <div className="nx-line setting">
          <span className="grow">
            <b>Encajar en la cuadrícula</b>
            <small className="nx-note">Al soltar una pieza ocupa celdas enteras. Mantén Alt al soltar para dejarla exactamente donde está.</small>
          </span>
          <button type="button" role="switch" className="nx-switch" aria-label="Encajar en la cuadrícula" aria-checked={g.snap}
            onClick={() => save({ snap: !g.snap }, g.snap ? "Las piezas ya no encajan solas." : "Las piezas encajan en la cuadrícula.")} />
        </div>

        <div className="nx-line setting nx-stack">
          <span className="grow" id="nx-h-free"><b>Zona libre</b><small className="nx-note">{FREE_TEXT[g.free].text}</small></span>
          <span className="nx-seg small" role="radiogroup" aria-labelledby="nx-h-free">
            {FREE_MODES.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={g.free === f} onClick={() => g.free !== f && save({ free: f }, "Zona libre: " + FREE_TEXT[f].name.toLowerCase() + ".")}>
                {FREE_TEXT[f].name}
              </button>
            ))}
          </span>
          {g.free === "manual" && (
            <span className="nx-free-cols">
              <label>
                Desde la columna
                <select value={freeCols[0] + 1} onChange={(e) => setFree(Number(e.target.value) - 1, freeCols[1])}>
                  {Array.from({ length: l.m.cols }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
              </label>
              <label>
                hasta la
                <select value={freeCols[1] + 1} onChange={(e) => setFree(freeCols[0], Number(e.target.value) - 1)}>
                  {Array.from({ length: l.m.cols }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
              </label>
            </span>
          )}
          {g.free === "auto" && !l.blocked.free && <small className="nx-note">Tu fondo no tiene un centro claro: no se reserva ninguna franja.</small>}
        </div>

        <div className="nx-line setting">
          <span className="grow">
            <b>Celdas para los iconos de Windows</b>
            <small className="nx-note">Deja libre la primera columna. NexSpace nunca mueve ni toca los iconos del escritorio.</small>
          </span>
          <button type="button" role="switch" className="nx-switch" aria-label="Reservar la primera columna para los iconos de Windows" aria-checked={firstCol}
            onClick={() => save({ reserved: { ...g.reserved, [l.screen.key]: firstCol ? [] : Array.from({ length: l.m.rows }, (_, r) => [0, r] as [number, number]) } }, firstCol ? "La primera columna queda disponible." : "La primera columna queda para los iconos.")} />
        </div>

        <div className="nx-line setting nx-stack">
          <span className="grow" id="nx-h-cell"><b>Tamaño de celda</b><small className="nx-note">Celdas más pequeñas caben más piezas; las piezas conservan sus celdas.</small></span>
          <span className="nx-seg small" role="radiogroup" aria-labelledby="nx-h-cell">
            {CELL_SIZES.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={g.cell === c} onClick={() => g.cell !== c && save({ cell: c }, "Celdas " + CELL_NAMES[c].toLowerCase() + ".")}>
                {CELL_NAMES[c]}
              </button>
            ))}
          </span>
        </div>

        <div>
          <button type="button" className="nx-cl-link" onClick={() => sh.run(async () => { await saveGrid(d, { guide: false }); await native("arrange", { payload: "screen:" + l.screen.key }); })}>
            Ver la guía otra vez
          </button>
        </div>
      </section>
    </>
  );
}

type Filter = "all" | PieceKind;
const FILTERS: { id: Filter; name: string }[] = [
  { id: "all", name: "Todo" },
  { id: "container", name: "Contenedores" },
  { id: "organizer", name: "Organizadores" },
  { id: "widget", name: "Widgets" },
];

export function PiecesTab({ data, act, sh, tick, start = "all" }: { data: Manifest; act: Act; sh: Shell; tick: unknown; start?: Filter }) {
  // Piezas solo necesita dónde está cada pieza: no lee el fondo de pantalla.
  const { d, reload } = useDesktop(tick, false);
  const [filter, setFilter] = useState<Filter>(start);
  useEffect(() => setFilter(start), [start]);
  const [widgets, setWidgets] = useState<{ on: DeskKind[]; inside: Partial<Record<DeskKind, string>> } | null>(null);
  useEffect(() => {
    const read = () =>
      void listDeskWidgets()
        .then((r) => setWidgets({ on: r.on, inside: (r as { inside?: Partial<Record<DeskKind, string>> }).inside ?? {} }))
        .catch(() => setWidgets({ on: [], inside: {} }));
    read();
    addEventListener("nx-widgets", read);
    addEventListener("nx-organizers", read);
    return () => {
      removeEventListener("nx-widgets", read);
      removeEventListener("nx-organizers", read);
    };
  }, [tick]);
  const [creating, setCreating] = useState(false);
  // Dónde está cada pieza visible, en la pantalla en que está.
  const where = useMemo(() => {
    const out: Record<string, string> = {};
    if (!d) return out;
    for (const s of d.geo.monitors) {
      const l = layoutOf(d, s.key);
      for (const p of l.pieces) {
        const own = d.geo.monitors.length > 1 ? (s.primary ? "pantalla principal, " : "otra pantalla, ") : "";
        out[p.id] = `${p.at[2]} × ${p.at[3]} celdas · ${own}${whereIs(l.m, p.at)}`;
      }
    }
    return out;
  }, [d]);
  const orgs = new Set(d?.organizers ?? []);
  const nameOf = (id: string) => data.groups.find((g) => g.id === id)?.name ?? "un organizador";
  type Row = { id: string; kind: PieceKind; name: string; where: string; control?: React.ReactNode; hidden?: boolean };
  const rows: Row[] = [
    ...data.groups.map((g): Row => ({
      id: "g:" + g.id,
      kind: orgs.has(g.id) ? "organizer" : "container",
      name: g.name,
      hidden: !g.shown,
      where: g.shown ? where["g:" + g.id] ?? "" : "Oculto",
      control: (
        <button type="button" className="nx-cl-vis" aria-pressed={g.shown} aria-label={(g.shown ? "Ocultar " : "Mostrar ") + g.name}
          title={g.shown ? "Visible en el escritorio · pulsa para ocultarlo" : "Oculto · pulsa para mostrarlo"} onClick={() => sh.run(() => act("show", { target: g.id, flag: !g.shown }))}>
          {g.shown ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
          <span>{g.shown ? "Visible" : "Oculto"}</span>
        </button>
      ),
    })),
    ...DESK_KINDS.map((k): Row => {
      const on = !!widgets?.on.includes(k);
      const home = widgets?.inside[k];
      return {
        id: "w:" + k,
        kind: "widget",
        name: DESK_WIDGETS[k].name,
        hidden: !on && !home,
        where: home ? `Dentro de «${nameOf(home)}»` : on ? where["w:" + k] ?? "" : "Sin colocar",
        control: (
          <button type="button" role="switch" className="nx-switch" aria-label={"Poner " + DESK_WIDGETS[k].name + " en el escritorio"} aria-checked={on} disabled={!widgets}
            title={home ? "Está dentro de un organizador: al encenderlo vuelve al escritorio" : undefined}
            onClick={() => sh.run(async () => { const r = await setDeskWidget(k, !on); setWidgets((w) => ({ inside: w?.inside ?? {}, on: r.on })); reload(); })} />
        ),
      };
    }),
    ...(where["p"] ? [{ id: "p", kind: "player" as const, name: "Reproductor", where: where["p"] }] : []),
  ];
  const shown = rows.filter((r) => filter === "all" || r.kind === filter);
  // En «Contenedores» y en «Organizadores» se crea justo eso; la elección solo aparece donde se ven ambos.
  const only = filter === "container" || filter === "organizer" ? filter : undefined;
  return (
    <section className="nx-group nx-cl nx-pieces" aria-labelledby="nx-h-pieces">
      <div className="nx-cl-head">
        <h3 id="nx-h-pieces">Piezas</h3>
        <span className="nx-seg small" role="radiogroup" aria-label="Mostrar">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.name}
            </button>
          ))}
        </span>
      </div>
      <ul className="nx-cl-list" aria-label="Piezas del escritorio" data-many={shown.length > 8 || undefined}>
        {shown.map((r) => (
          <li key={r.id} id={r.id.startsWith("w:") ? "widget-row-" + r.id.slice(2) : undefined} className="nx-cl-row nx-piece-row" data-hidden={r.hidden || undefined}>
            <span className="nx-ws-ico" aria-hidden="true">{KIND_ICON[r.kind]}</span>
            <span className="nx-ws-tx">
              <b>{r.name}</b>
              <small>{KIND_WORDS[r.kind]}{r.where ? " · " + r.where : ""}</small>
            </span>
            {r.control}
          </li>
        ))}
        {shown.length === 0 && <li className="nx-note">Nada de este tipo todavía.</li>}
      </ul>
      <div>
        <button type="button" className="nx-btn" aria-expanded={creating} onClick={() => setCreating(true)}>
          ＋ {only ? `Crear ${CREATE_WORDS[only]}…` : "Crear…"}
        </button>
      </div>
      {creating && d && <CreateSheet key={only ?? "any"} only={only} d={d} act={act} sh={sh} close={() => setCreating(false)} done={reload} />}
    </section>
  );
}

const SIZES: Record<"container" | "organizer", [number, number][]> = {
  container: [CONTAINER_MIN, CONTAINER_STANDARD, [5, 4], [6, 4]],
  organizer: [[4, 3], [4, 6], [5, 6], [6, 6]],
};

const CREATE_WORDS = { container: "contenedor", organizer: "organizador" } as const;

/** «Crear…»: contenedor u organizador (o solo `only`, desde su apartado), con su tamaño en celdas y el primer hueco libre marcado. */
function CreateSheet({ only, d, act, sh, close, done }: { only?: "container" | "organizer"; d: Desktop; act: Act; sh: Shell; close: () => void; done: () => void }) {
  const [kind, setKind] = useState<"container" | "organizer">(only ?? "container");
  const [name, setName] = useState("");
  const [tpl, setTpl] = useState<TemplateId>("work");
  const [size, setSize] = useState<[number, number]>(only === "organizer" ? SIZES.organizer[3] : CONTAINER_STANDARD);
  const l = layoutOf(d);
  const at = firstFree(l.m, l.pieces, l.blocked, size);
  const preview: Layout = at ? { ...l, pieces: [...l.pieces, { id: "new", kind, name: name || "Nuevo", at }], meta: { ...l.meta, new: { kind, name: name || "Nuevo", ref: "new" } } } : l;
  const create = () =>
    sh.run(async () => {
      const before = new Set(d.manifest.groups.map((g) => g.id));
      await act("createGroup", { name: name.trim() });
      const now = await request<Manifest>("manifest", {});
      const made = now.groups.find((g) => !before.has(g.id));
      if (made && kind === "organizer") {
        const tab = templateTab(tpl);
        await invoke("organizer", { op: "set", target: made.id, data: { on: true, tab: tab.id, tabs: [tab] } });
      }
      if (made && at) {
        // The new container goes to the gap shown, with the cells chosen.
        const fresh = layoutOf(await readDesktop(false), l.screen.key);
        if (fresh.pieces.some((p) => p.id === "g:" + made.id)) await applyCells(fresh, { ["g:" + made.id]: at }, true);
      }
      close();
      done();
      sh.toast(kind === "organizer" ? `Organizador «${name.trim()}» creado. Añádele tus apps, y pulsa «Editar» para cambiar sus secciones.` : `Contenedor «${name.trim()}» creado.`);
    });
  return (
    <div className="nx-create" role="group" aria-labelledby="nx-h-create">
      <h3 id="nx-h-create">{only ? `Crear ${CREATE_WORDS[only]}` : "Crear"}</h3>
      {!only && <span className="nx-seg" role="radiogroup" aria-label="Qué crear">
        <button type="button" role="radio" aria-checked={kind === "container"} onClick={() => { setKind("container"); setSize(CONTAINER_STANDARD); }}>Contenedor</button>
        <button type="button" role="radio" aria-checked={kind === "organizer"} onClick={() => { setKind("organizer"); setSize(SIZES.organizer[3]); }}>Organizador</button>
      </span>}
      <p className="nx-note" style={{ margin: 0 }}>
        {kind === "container" ? "Una lista de accesos a archivos, carpetas y programas. Los originales no se mueven." : "Reúne todo lo de una actividad: un botón que abre tus apps, los archivos recientes de una carpeta, pendientes y enlaces."}
      </p>
      {kind === "organizer" && <TemplatePicker value={tpl} onChange={setTpl} />}
      <label className="nx-create-name">
        Nombre
        <input value={name} maxLength={64} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && create()} />
      </label>
      <span className="nx-seg small" role="radiogroup" aria-label="Tamaño en celdas">
        {SIZES[kind].map(([w, h]) => (
          <button key={w + "x" + h} type="button" role="radio" aria-checked={size[0] === w && size[1] === h} onClick={() => setSize([w, h])}>
            {w} × {h}
          </button>
        ))}
      </span>
      <ScreenMap l={preview} label={at ? `Irá ${whereIs(l.m, at)}` : "No hay un hueco de ese tamaño"} />
      <p className="nx-note" aria-live="polite" style={{ margin: 0 }}>
        {at ? `Irá ${whereIs(l.m, at)}, en el primer hueco libre. Luego puedes moverlo.` : "No hay hueco de ese tamaño: se creará encima y podrás moverlo."}
      </p>
      <div className="nx-actions">
        <button type="button" className="nx-btn" onClick={close}>Cancelar</button>
        <button type="button" className="nx-btn primary" disabled={!name.trim()} onClick={create}>Crear</button>
      </div>
    </div>
  );
}
