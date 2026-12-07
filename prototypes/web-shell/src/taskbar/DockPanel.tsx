import React, { useEffect, useMemo, useRef, useState } from "react";
import { AppWindow, ChevronLeft, ChevronRight, Folder, LayoutGrid, Pin, PinOff, Rocket, Search, Shapes, X } from "lucide-react";
import { DEFAULT_UI, native, request, type GlobalResult, type Manifest } from "../bridge";
import { normalizeLook, serializeLook } from "../engine/look";
import { presentName } from "../engine/labels";
import { baseName, clockParts, groupWindows, monthGrid, samePath, type AppEntry } from "../engine/taskbar";
import { useAppearance } from "../ui/appearance";
import { useShell } from "../ui/primitives";
import { PANEL_KEY, taskbarCall, useTaskbar, type PanelPayload } from "./useTaskbar";

const close = () => void native("dismiss").catch(() => {});

// The host fills the reused panel through window.__nxPanel. The panel component may be unmounted at that moment
// (the same popup window was showing a category), so payloads are delivered through this small mailbox.
let deliver: ((payload: PanelPayload | null) => void) | null = null;
let pending: { payload: PanelPayload | null } | null = null;
export function deliverPanel(payload: PanelPayload | null) {
  if (deliver) deliver(payload);
  else pending = { payload };
}
if (typeof window !== "undefined") window.__nxPanel = deliverPanel;

declare global {
  interface Window {
    /** 0.3.0-beta.2 · The host fills the reused (pre-created) panel through this hook; null empties it on hide. */
    __nxPanel?: (payload: PanelPayload | null) => void;
    /** Click time of the request on screen and time of its first painted frame (latency measurement). */
    __nxPanelShown?: { at: number; paint: number };
    __nxPanelVisible?: number;
  }
}

/**
 * NexDock Taskbar 1.0 · the one light-dismiss panel the bar opens: calendar, the windows of an application,
 * an application's menu (pin, new window, close) and the grouped search. It closes on Escape and when it
 * loses the focus. 0.3.0-beta.2: the window is created once (hidden) and reused; each request remounts the
 * content, so the calendar opens on the current month and the search starts empty, as before.
 */
export function DockPanel() {
  const sh = useShell();
  const [manifest, setManifest] = useState<Manifest>();
  const [payload, setPayload] = useState<(PanelPayload & { at?: number }) | null>(() => read());
  const live = useTaskbar(true);
  useEffect(() => {
    request<Manifest>("manifest", {}).then(setManifest).catch(sh.fail);
    deliver = (p) => {
      sh.setError("");
      setPayload(p);
      // Pinned apps and appearance may have changed while the panel was hidden (cheap: one NexCore read).
      if (p) request<Manifest>("manifest", {}).then(setManifest).catch(() => {});
    };
    if (pending) {
      const waiting = pending;
      pending = null;
      deliver(waiting.payload);
    }
    const storage = (e: StorageEvent) => e.key === PANEL_KEY && setPayload(read());
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    // Time the (reused) window became visible again, when WebView2 reports it (latency measurements only).
    const seen = () => document.visibilityState === "visible" && (window.__nxPanelVisible = Date.now());
    document.addEventListener("visibilitychange", seen);
    addEventListener("storage", storage);
    addEventListener("keydown", esc);
    return () => {
      deliver = null;
      document.removeEventListener("visibilitychange", seen);
      removeEventListener("storage", storage);
      removeEventListener("keydown", esc);
    };
  }, []);
  useEffect(() => {
    const at = payload?.at;
    if (typeof at !== "number") return;
    // First frame painted with this content (requestAnimationFrame only runs once the window is visible).
    const frame = requestAnimationFrame(() => (window.__nxPanelShown = { at, paint: Date.now() }));
    return () => cancelAnimationFrame(frame);
  }, [payload]);
  useAppearance(manifest?.ui, { kind: "dock" });
  const ui = manifest?.ui ?? DEFAULT_UI;
  const look = normalizeLook(ui.look, ui);
  const entries = useMemo(() => groupWindows(live.windows, look.taskbar.pinned, look.taskbar.grouping), [live.windows, ui.look]);
  const run = (fn: () => Promise<unknown>, then = true) => sh.run(async () => { await fn(); if (then) close(); });
  const setPinned = (next: typeof look.taskbar.pinned) =>
    run(() => request("setUi", { ui: { ...ui, look: serializeLook({ ...look, taskbar: { ...look.taskbar, pinned: next } }) } }));

  let body: React.ReactNode = null;
  if (payload?.kind === "calendar") body = <Calendar />;
  else if (payload?.kind === "search") body = <SearchPanel entries={entries} live={live} manifest={manifest} run={run} extensions={look.extensions} />;
  else if (payload?.kind === "windows" || payload?.kind === "menu") {
    const e = entries.find((x) => x.key === payload.app);
    body = !e ? (
      <p className="nx-tb-empty" role="status">La aplicación ya no está abierta.</p>
    ) : payload.kind === "windows" ? (
      <WindowList entry={e} images={live.images} run={run} />
    ) : (
      <AppMenu entry={e} images={live.images} pinned={look.taskbar.pinned} setPinned={setPinned} run={run} />
    );
  }
  return (
    <main className="nx-card glass nx-dockpanel" data-kind={payload?.kind}>
      <React.Fragment key={payload?.at ?? 0}>{body}</React.Fragment>
      {sh.error && <output role="alert" className="nx-note nx-warn">{sh.error}</output>}
    </main>
  );
}

function read(): PanelPayload | null {
  try {
    return JSON.parse(localStorage.getItem(PANEL_KEY) ?? "null");
  } catch {
    return null;
  }
}

function Calendar() {
  const today = new Date();
  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const title = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(view.y, view.m, 1));
  const days = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(undefined, { weekday: "narrow" }).format(new Date(2024, 0, 1 + i)));
  const shift = (d: number) => setView(({ y, m }) => ({ y: y + Math.floor((m + d) / 12), m: (((m + d) % 12) + 12) % 12 }));
  const parts = clockParts(today, { hour12: "auto", seconds: false, date: true });
  return (
    <section className="nx-cal" aria-label="Calendario">
      <header>
        <div>
          <strong className="nx-cal-time">{parts.time}</strong>
          <span className="nx-cal-long">{parts.long}</span>
        </div>
      </header>
      <div className="nx-cal-nav">
        <button type="button" className="nx-tb-btn" aria-label="Mes anterior" onClick={() => shift(-1)}><ChevronLeft /></button>
        <strong aria-live="polite">{title}</strong>
        <button type="button" className="nx-tb-btn" aria-label="Mes siguiente" onClick={() => shift(1)}><ChevronRight /></button>
      </div>
      <table className="nx-cal-grid" role="grid" aria-label={title}>
        <thead><tr>{days.map((d, i) => <th key={i} scope="col">{d}</th>)}</tr></thead>
        <tbody>
          {monthGrid(view.y, view.m).map((week, w) => (
            <tr key={w}>
              {week.map((d, i) => {
                const isToday = d === today.getDate() && view.m === today.getMonth() && view.y === today.getFullYear();
                return <td key={i} aria-current={isToday ? "date" : undefined} className={isToday ? "today" : ""}>{d ?? ""}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="nx-link" onClick={() => void taskbarCall("settings", { action: "datetime" }).then(close, () => {})}>
        Configuración de fecha y hora de Windows
      </button>
    </section>
  );
}

function AppIcon({ entry, images }: { entry: AppEntry; images: Record<string, string> }) {
  const src = entry.icon ? images["icon:" + entry.icon] : undefined;
  return <span className="nx-tb-plate small">{src ? <img src={src} alt="" /> : <span className="nx-tb-letter">{entry.name.slice(0, 1)}</span>}</span>;
}

function WindowList({ entry, images, run }: { entry: AppEntry; images: Record<string, string>; run: (fn: () => Promise<unknown>, then?: boolean) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <section aria-label={`Ventanas de ${entry.name}`}>
      <h2 className="nx-dp-title"><AppIcon entry={entry} images={images} />{entry.name}</h2>
      <ul className="nx-dp-list" role="menu">
        {entry.windows.map((w, i) => (
          <li key={w.id} role="none" className={w.active ? "active" : ""}>
            <button ref={i === 0 ? first : undefined} type="button" role="menuitem" className="nx-dp-item" onClick={() => run(() => taskbarCall("activate", { id: w.id }))}>
              <AppWindow aria-hidden="true" />
              <span className="nx-dp-text">{w.title}</span>
              <small>{w.active ? "activa" : w.minimized ? "minimizada" : ""}</small>
            </button>
            <button type="button" className="nx-tb-btn" aria-label={`Cerrar «${w.title}»`} title="Cerrar ventana" onClick={() => run(() => taskbarCall("close", { id: w.id }), false)}>
              <X />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AppMenu({ entry, images, pinned, setPinned, run }: {
  entry: AppEntry; images: Record<string, string>; pinned: { path: string; name: string }[];
  setPinned: (p: { path: string; name: string }[]) => void; run: (fn: () => Promise<unknown>, then?: boolean) => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const path = entry.path;
  const isPinned = !!path && pinned.some((p) => samePath(p.path, path));
  return (
    <section aria-label={entry.name}>
      <h2 className="nx-dp-title"><AppIcon entry={entry} images={images} />{entry.name}</h2>
      <ul className="nx-dp-list" role="menu">
        {path && (
          <li role="none">
            <button ref={first} type="button" role="menuitem" className="nx-dp-item" onClick={() => run(() => taskbarCall("launch", { path }))}>
              <Rocket aria-hidden="true" /><span className="nx-dp-text">{entry.windows.length ? "Abrir otra ventana" : "Abrir"}</span>
            </button>
          </li>
        )}
        {path ? (
          <li role="none">
            <button
              ref={path ? undefined : first}
              type="button"
              role="menuitem"
              className="nx-dp-item"
              onClick={() => setPinned(isPinned ? pinned.filter((p) => !samePath(p.path, path)) : [...pinned, { path: path.replace(/^([a-z]):/, (m) => m.toUpperCase()), name: entry.name || baseName(path) }])}
            >
              {isPinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
              <span className="nx-dp-text">{isPinned ? "Desfijar de NexDock" : "Fijar en NexDock"}</span>
            </button>
          </li>
        ) : (
          <li role="none" className="nx-dp-note">Las aplicaciones empaquetadas no se pueden fijar todavía.</li>
        )}
        {entry.windows.length > 0 && (
          <li role="none">
            <button type="button" role="menuitem" className="nx-dp-item" onClick={() => run(async () => { for (const w of entry.windows) await taskbarCall("close", { id: w.id }); })}>
              <X aria-hidden="true" /><span className="nx-dp-text">{entry.windows.length > 1 ? `Cerrar ${entry.windows.length} ventanas` : "Cerrar ventana"}</span>
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

function SearchPanel({ entries, live, manifest, run, extensions }: {
  entries: AppEntry[]; live: ReturnType<typeof useTaskbar>; manifest?: Manifest; run: (fn: () => Promise<unknown>, then?: boolean) => void;
  extensions: "hide-links" | "show";
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<GlobalResult>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const q = query.trim().toLowerCase();
  useEffect(() => {
    if (!q) return setFound(undefined);
    const t = setTimeout(() => request<GlobalResult>("searchAll", { query: q, limit: 30 }).then(setFound).catch(() => setFound(undefined)), 180);
    return () => clearTimeout(t);
  }, [q]);
  const has = (s: string) => s.toLowerCase().includes(q);
  const windows = q ? live.windows.filter((w) => has(w.title) || has(w.name)).slice(0, 8) : live.windows.slice(0, 6);
  const pinned = q ? entries.filter((e) => e.pinned && has(e.name)) : [];
  const containers = q ? (manifest?.groups ?? []).filter((g) => has(g.name)) : [];
  const categories = q ? (manifest?.categories ?? []).filter((c) => has(c.name)) : [];
  const items = found?.rows.slice(0, 12) ?? [];
  const empty = q && !windows.length && !pinned.length && !containers.length && !categories.length && !items.length;
  return (
    <section className="nx-dp-search" aria-label="Buscar">
      <label className="nx-dp-field">
        <Search aria-hidden="true" />
        <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar aplicaciones, ventanas, archivos y contenedores" aria-label="Buscar" />
      </label>
      <div className="nx-dp-results" role="list">
        {empty && <p className="nx-tb-empty" role="status">Sin resultados para «{query}».</p>}
        <Group title={q ? "Ventanas abiertas" : "Ventanas recientes"} show={windows.length > 0}>
          {windows.map((w) => (
            <Hit key={w.id} icon={w.icon ? live.images["icon:" + w.icon] : undefined} title={w.title} sub={w.name} onClick={() => run(() => taskbarCall("activate", { id: w.id }))} />
          ))}
        </Group>
        <Group title="Aplicaciones fijadas" show={pinned.length > 0}>
          {pinned.map((e) => (
            <Hit key={e.key} icon={e.icon ? live.images["icon:" + e.icon] : undefined} title={e.name} sub="Fijada en NexDock" onClick={() => run(() => taskbarCall("launch", { path: e.path! }))} />
          ))}
        </Group>
        <Group title="Contenedores" show={containers.length > 0}>
          {containers.map((g) => <Hit key={g.id} glyph={<LayoutGrid />} title={g.name} sub={g.shown ? "Visible" : "Oculto"} onClick={() => run(() => native("organize"))} />)}
        </Group>
        <Group title="Categorías" show={categories.length > 0}>
          {categories.map((c) => <Hit key={c.id} glyph={<Shapes />} title={c.name} sub="Categoría de NexSpace" onClick={() => run(() => native("organize"))} />)}
        </Group>
        <Group title="Elementos de NexSpace" show={items.length > 0}>
          {items.map((h) => (
            <Hit key={h.ownerId + h.row.id} icon={found?.art[h.row.key] ?? undefined} glyph={<Folder />} title={presentName(h.row, extensions).text} sub={h.owner}
              onClick={() => run(() => request("open", { target: h.ownerId, category: h.isCategory, item: h.row.id }))} />
          ))}
        </Group>
      </div>
    </section>
  );
}

function Group({ title, show, children }: { title: string; show: boolean; children: React.ReactNode }) {
  if (!show) return null;
  return (
    <div role="group" aria-label={title} className="nx-dp-group">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
function Hit({ icon, glyph, title, sub, onClick }: { icon?: string | null; glyph?: React.ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" role="listitem" className="nx-dp-item" onClick={onClick}>
      <span className="nx-tb-plate small">{icon ? <img src={icon} alt="" /> : glyph}</span>
      <span className="nx-dp-text">{title}</span>
      <small>{sub}</small>
    </button>
  );
}
