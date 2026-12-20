import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, ImagePlus, Move, MoveHorizontal, RotateCcw, EyeOff, AppWindow, BatteryMedium, Bell, ChevronLeft, ChevronRight, File, Folder, FolderOpen, LayoutGrid, Link2, Network, Palette, PanelTop, Pin, PinOff, Rocket, Search, Settings, Shapes, SlidersHorizontal, Volume2, VolumeX, X } from "lucide-react";
import { DEFAULT_UI, native, request, type GlobalResult, type Manifest } from "../bridge";
import { normalizeLook, serializeLook } from "../engine/look";
import { presentName } from "../engine/labels";
import { baseName, batteryView, clockParts, groupWindows, monthGrid, samePath, type AppEntry, type LogoAnimate, type LogoFocus, type TaskbarConfig } from "../engine/taskbar";
import { useAppearance } from "../ui/appearance";
import { useShell } from "../ui/primitives";
import { openOrganizer } from "../Dock";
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
  // A material chosen while the panel waits hidden is already applied when it opens (no flash of the old one).
  useEffect(() => {
    if (sh.tick) request<Manifest>("manifest", {}).then(setManifest).catch(() => {});
  }, [sh.tick]);
  useAppearance(manifest?.ui, { kind: "dock" });
  const ui = manifest?.ui ?? DEFAULT_UI;
  const look = normalizeLook(ui.look, ui);
  const entries = useMemo(() => groupWindows(live.windows, look.taskbar.pinned, look.taskbar.grouping), [live.windows, ui.look]);
  const run = (fn: () => Promise<unknown>, then = true) => sh.run(async () => { await fn(); if (then) close(); });
  const setPinned = (next: typeof look.taskbar.pinned) =>
    run(() => request("setUi", { profile: manifest?.profile, ui: { ...ui, look: serializeLook({ ...look, taskbar: { ...look.taskbar, pinned: next } }) } }));

  let body: React.ReactNode = null;
  if (payload?.kind === "calendar") body = <Calendar />;
  else if (payload?.kind === "system") body = <SystemPanel system={live.system} run={run} />;
  else if (payload?.kind === "search") body = <SearchPanel entries={entries} live={live} manifest={manifest} run={run} extensions={look.extensions} />;
  else if (payload?.kind === "logo")
    body = <LogoMenu config={look.taskbar} run={run} save={(patch) => request("setUi", { profile: manifest?.profile, ui: { ...ui, look: serializeLook({ ...look, taskbar: { ...look.taskbar, ...patch } }) } })} />;
  else if (payload?.kind === "menu" && !payload.app) body = <BarMenu run={run} />;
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

/**
 * More about the system: volume, network and battery as the agent reports them, and the doors to Windows' own panels
 * (through their documented shortcuts). The tray icons of other applications stay in Windows: there is no supported
 * way for another program to show them.
 */
function SystemPanel({ system, run }: { system: ReturnType<typeof useTaskbar>["system"]; run: (fn: () => Promise<unknown>, then?: boolean) => void }) {
  const v = system?.volume;
  const [level, setLevel] = useState<number>();
  const timer = useRef(0);
  const known = v?.available ? v.level : 0;
  useEffect(() => setLevel(undefined), [known]);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  if (!system) return <p className="nx-tb-empty" role="status">Estado del sistema no disponible.</p>;
  const set = (n: number) => {
    setLevel(n);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => run(() => taskbarCall("volume", { action: "set", value: n }), false), 60);
  };
  const n = system.network;
  const bat = batteryView(system.battery);
  const net = n.state === "disconnected" ? "Sin conexión" : n.state === "unknown" ? "Desconocida" : `${n.kind === "wifi" ? "Wi-Fi" : n.kind === "cellular" ? "Red móvil" : "Ethernet"} · ${n.state === "internet" ? "con Internet" : n.state === "constrained" ? "limitada" : "solo red local"}`;
  const item = (icon: React.ReactNode, text: string, sub: string, call: () => Promise<unknown>) => (
    <li>
      <button type="button" className="nx-dp-item" onClick={() => run(call)}>{icon}<span className="nx-dp-text">{text}</span><small>{sub}</small></button>
    </li>
  );
  return (
    <section className="nx-dp-system" aria-label="Sistema">
      <h2 className="nx-dp-title">Sistema</h2>
      {v?.available ? (
        <div className="nx-dp-volume">
          <button type="button" className="nx-tb-btn" aria-label={v.muted ? "Activar sonido" : "Silenciar"} aria-pressed={v.muted} onClick={() => run(() => taskbarCall("volume", { action: "mute" }), false)}>{v.muted ? <VolumeX /> : <Volume2 />}</button>
          <input ref={first} type="range" min={0} max={100} step={1} value={level ?? v.level} aria-label="Volumen" aria-valuetext={`${level ?? v.level} %`} style={{ ["--v" as string]: (level ?? v.level) + "%" }} onChange={(e) => set(Number(e.target.value))} />
          <output>{level ?? v.level} %</output>
        </div>
      ) : (
        <p className="nx-tb-empty">Sonido no disponible.</p>
      )}
      <ul className="nx-dp-list">
        {item(<Network aria-hidden="true" />, "Red", net, () => taskbarCall("settings", { action: "network" }))}
        {bat.kind !== "hidden" && item(<BatteryMedium aria-hidden="true" />, "Batería", bat.kind === "battery" ? bat.percent + " %" : "Desconocida", () => taskbarCall("settings", { action: "power" }))}
        {item(<Volume2 aria-hidden="true" />, "Volumen por aplicación", "Configuración", () => taskbarCall("settings", { action: "volume" }))}
      </ul>
      <h3 className="nx-dp-sub">De Windows</h3>
      <ul className="nx-dp-list">
        {item(<SlidersHorizontal aria-hidden="true" />, "Ajustes rápidos", "Win + A", () => taskbarCall("shell", { action: "quick" }))}
        {item(<Bell aria-hidden="true" />, "Notificaciones", "Win + N", () => taskbarCall("shell", { action: "notifications" }))}
        {item(<PanelTop aria-hidden="true" />, "Iconos de la bandeja", "Win + B", () => taskbarCall("shell", { action: "tray" }))}
      </ul>
      <p className="nx-dp-note">Los iconos de la bandeja de otras aplicaciones siguen en la barra de Windows: Windows no permite mostrarlos en otra.</p>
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

/** 0.3.0-beta.3 · Right click on an empty part of the bar: ways into its settings. Nothing here changes a setting. */
function BarMenu({ run }: { run: (fn: () => Promise<unknown>, then?: boolean) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const open = (tab: string) => run(async () => { openOrganizer(tab); await native("organize"); });
  return (
    <section aria-label="NexDock">
      <h2 className="nx-dp-title">NexDock</h2>
      <ul className="nx-dp-list" role="menu">
        <li role="none">
          <button ref={first} type="button" role="menuitem" className="nx-dp-item" onClick={() => open("look:nexdock")}>
            <SlidersHorizontal aria-hidden="true" /><span className="nx-dp-text">Personalizar NexDock…</span>
          </button>
        </li>
        <li role="none">
          {/* ADR-032 · el modo organizar se abre también desde el clic derecho en NexDock. */}
          <button type="button" role="menuitem" className="nx-dp-item" onClick={() => run(() => native("arrange"))}>
            <LayoutGrid aria-hidden="true" /><span className="nx-dp-text">Organizar el escritorio…</span>
          </button>
        </li>
        <li role="none">
          <button type="button" role="menuitem" className="nx-dp-item" onClick={() => open("look:simple")}>
            <Palette aria-hidden="true" /><span className="nx-dp-text">Apariencia…</span>
          </button>
        </li>
        <li role="none">
          <button type="button" role="menuitem" className="nx-dp-item" onClick={() => open("settings")}>
            <Settings aria-hidden="true" /><span className="nx-dp-text">Configuración de NexSpace</span>
          </button>
        </li>
      </ul>
    </section>
  );
}

const ANIMATE: [LogoAnimate, string][] = [["always", "Siempre"], ["hover", "Al pasar el puntero"], ["never", "Nunca (primer fotograma)"]];
/** mockups-gif-adaptativo · How the picture sits in the glass. */
const BLEND: Array<[TaskbarConfig["logoBlend"], string]> = [
  ["auto", "Automático"],
  ["fade", "Fundido"],
  ["light", "Solo la luz"],
  ["oval", "Óvalo"],
  ["frame", "Con marco"],
];
const FOCUS: [LogoFocus, string, string][] = [["left", "Izquierda", "←"], ["top", "Arriba", "↑"], ["center", "Centro", "●"], ["bottom", "Abajo", "↓"], ["right", "Derecha", "→"]];

/**
 * mockups-estilos-logo · The logo's own menu: choose a picture or GIF (NexSpace keeps a copy; the original is not
 * touched), how a GIF moves, which part of the picture shows, back to NexSpace's logo, move it with the keyboard,
 * its normal length, and take it off the bar.
 */
function LogoMenu({ config, run, save }: { config: TaskbarConfig; run: (fn: () => Promise<unknown>, then?: boolean) => void; save: (patch: Partial<TaskbarConfig>) => Promise<unknown> }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  // The dialog takes the focus and this menu closes (light dismiss): the dialog belongs to NexDock, which saves the
  // picture or shows on the logo what was wrong with the file.
  const pick = () => {
    close();
    void invoke("logo_pick").catch(() => {});
  };
  const custom = !!config.logoImage;
  const item = (key: string, icon: React.ReactNode, text: string, act: () => void, ref?: React.Ref<HTMLButtonElement>) => (
    <li role="none" key={key}>
      <button ref={ref} type="button" role="menuitem" className="nx-dp-item" onClick={act}>{icon}<span className="nx-dp-text">{text}</span></button>
    </li>
  );
  const radio = <T extends string>(key: string, value: T, current: T, text: string, set: (v: T) => void) => (
    <li role="none" key={key + value}>
      <button type="button" role="menuitemradio" aria-checked={value === current} className="nx-dp-item" onClick={() => set(value)}>
        {value === current ? <Check aria-hidden="true" /> : <i className="nx-dp-blank" aria-hidden="true" />}
        <span className="nx-dp-text">{text}</span>
      </button>
    </li>
  );
  return (
    <section aria-label="Logo">
      <h2 className="nx-dp-title">Logo</h2>
      <ul className="nx-dp-list" role="menu">
        {item("pick", <ImagePlus aria-hidden="true" />, "Elegir imagen o GIF…", pick, first)}
        {custom && item("back", <RotateCcw aria-hidden="true" />, "Volver al logo de NexSpace", () => run(async () => { await invoke("logo_clear").catch(() => {}); await save({ logoImage: null }); }))}
        {item("move", <Move aria-hidden="true" />, "Mover con el teclado", () => run(() => invoke("logo_move")))}
        {config.logoExtra > 0 && item("size", <MoveHorizontal aria-hidden="true" />, "Tamaño normal", () => run(() => save({ logoExtra: 0 })))}
      </ul>
      {custom && (
        <>
          <h3 className="nx-dp-sub" id="nx-logo-blend">Integración en la barra</h3>
          <ul className="nx-dp-list" role="menu" aria-labelledby="nx-logo-blend">
            {BLEND.map(([v, t]) => radio("b", v, config.logoBlend, t, (x) => run(() => save({ logoBlend: x }))))}
            <li role="none">
              <button type="button" role="menuitemcheckbox" aria-checked={config.logoAura} className="nx-dp-item" title="Con imágenes oscuras: su luz ilumina el vidrio de alrededor" onClick={() => run(() => save({ logoAura: !config.logoAura }))}>
                {config.logoAura ? <Check aria-hidden="true" /> : <i className="nx-dp-blank" aria-hidden="true" />}
                <span className="nx-dp-text">Derramar su color en la barra</span>
              </button>
            </li>
          </ul>
          <h3 className="nx-dp-sub" id="nx-logo-anim">Animación del GIF</h3>
          <ul className="nx-dp-list" role="menu" aria-labelledby="nx-logo-anim">
            {ANIMATE.map(([v, t]) => radio("a", v, config.logoAnimate, t, (x) => run(() => save({ logoAnimate: x }))))}
          </ul>
          <h3 className="nx-dp-sub" id="nx-logo-focus">Encuadre</h3>
          {/* Five short choices: one row. */}
          <div className="nx-seg small nx-dp-focus" role="radiogroup" aria-labelledby="nx-logo-focus">
            {FOCUS.map(([v, t, glyph]) => (
              <button key={v} type="button" role="radio" aria-checked={config.logoFocus === v} aria-label={t} title={t} onClick={() => run(() => save({ logoFocus: v }))}>
                <span aria-hidden="true">{glyph}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <ul className="nx-dp-list" role="menu" aria-label="Más">
        {item("off", <EyeOff aria-hidden="true" />, "Quitar de la barra", () => run(() => save({ modules: config.modules.map((m) => (m.id === "logo" ? { ...m, enabled: false } : m)) })))}
        {item("custom", <SlidersHorizontal aria-hidden="true" />, "Personalizar NexDock…", () => run(async () => { openOrganizer("look:nexdock"); await native("organize"); }))}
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
          <li role="none" className="nx-dp-note">Esta aplicación no se puede fijar: Windows no dice cómo volver a abrirla.</li>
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
  const [system, setSystem] = useState<SystemResult & { for: string }>();
  const [systemError, setSystemError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    input.current?.focus();
    // Empty query: NexCore reads Start's application list meanwhile (first letters do not wait for it).
    void request("findSystem", { query: "" }).catch(() => undefined);
  }, []);
  const q = query.trim().toLowerCase();
  // NexCore answers only for the active profile: requests that read or change the library carry it.
  const profile = manifest?.profile;
  useEffect(() => {
    if (!q || !profile) return setFound(undefined);
    const t = setTimeout(() => request<GlobalResult>("searchAll", { profile, query: q, limit: 30 }).then(setFound).catch(() => setFound(undefined)), 180);
    return () => clearTimeout(t);
  }, [q, profile]);
  useEffect(() => {
    if (q.length < 2) return setSystem(undefined);
    let live = true;
    const t = setTimeout(
      () =>
        request<SystemResult>("findSystem", { query: q })
          .then((r) => live && (setSystem({ ...r, for: q }), setSystemError(false)))
          .catch(() => live && (setSystem(undefined), setSystemError(true))),
      220,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  // Real icons arrive after the results (NexCore reads them apart); a late answer of an older search is ignored.
  const [icons, setIcons] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!system) return;
    const hits = [...system.apps.slice(0, 5), ...system.files.slice(0, 8)];
    const known: Record<string, string | null> = {};
    for (const h of hits) if (h.icon) known[h.token] = h.icon;
    setIcons(known);
    let left = hits.filter((h) => !h.icon).map((h) => h.token);
    let live = true;
    let timer = 0;
    let tries = 0;
    const poll = () =>
      request<{ icons: Record<string, string | null>; pending: number }>("findIcons", { query: left.join(",") })
        .then((r) => {
          if (!live) return;
          if (Object.keys(r.icons).length) setIcons((c) => ({ ...c, ...r.icons }));
          left = left.filter((t) => !(t in r.icons));
          if (r.pending > 0 && left.length && ++tries < 40) timer = window.setTimeout(poll, 100);
        })
        .catch(() => undefined);
    if (left.length) void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [system]);
  const picture = (token: string) => (icons[token] ? "data:image/png;base64," + icons[token] : undefined);
  const apps = system?.for === q ? system.apps.slice(0, 5) : [];
  const files = system?.for === q ? system.files.slice(0, 8) : [];
  const searching = q.length >= 2 && system?.for !== q && !systemError;
  const open = (token: string, mode: "open" | "locate" = "open") => run(() => request("openFound", { name: token, mode }));
  /** ↓/↑ move between results; ↓ from the field goes to the first one; Esc in a result returns to the field. */
  function keys(e: React.KeyboardEvent) {
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("button.nx-dp-item") ?? []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? Math.min(items.length - 1, at + 1) : at - 1;
      if (next < 0) input.current?.focus();
      else items[next]?.focus();
    } else if (e.key === "Enter" && document.activeElement === input.current && items[0]) {
      e.preventDefault();
      items[0].click();
    } else if (e.key === "Escape" && at >= 0) {
      e.preventDefault();
      e.stopPropagation();
      input.current?.focus();
    }
  }
  const has = (s: string) => s.toLowerCase().includes(q);
  const windows = q ? live.windows.filter((w) => has(w.title) || has(w.name)).slice(0, 8) : live.windows.slice(0, 6);
  const pinned = q ? entries.filter((e) => e.pinned && has(e.name)) : [];
  const containers = q ? (manifest?.groups ?? []).filter((g) => has(g.name)) : [];
  const categories = q ? (manifest?.categories ?? []).filter((c) => has(c.name)) : [];
  const items = found?.rows.slice(0, 12) ?? [];
  const empty = q && !searching && !windows.length && !pinned.length && !containers.length && !categories.length && !items.length && !apps.length && !files.length;
  const kindName = (k: SystemHit["kind"]) => (k === "folder" ? "Carpeta" : k === "shortcut" ? "Acceso directo" : "Archivo");
  return (
    <section className="nx-dp-search" aria-label="Buscar" onKeyDown={keys}>
      <label className="nx-dp-field">
        <Search aria-hidden="true" />
        <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar aplicaciones, archivos, ventanas y contenedores" aria-label="Buscar" aria-describedby="nx-dp-search-note" />
      </label>
      <div className="nx-dp-results" role="list" ref={list}>
        {empty && <p className="nx-tb-empty" role="status">Sin resultados para «{query}».</p>}
        {searching && <p className="nx-tb-empty nx-dp-busy" role="status">Buscando en aplicaciones y archivos…</p>}
        <Group title="Aplicaciones" show={apps.length > 0}>
          {apps.map((a) => <Hit key={a.token} icon={picture(a.token)} glyph={<AppWindow />} title={a.name} sub="Aplicación" onClick={() => open(a.token)} />)}
        </Group>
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
        <Group title="Archivos y carpetas" show={files.length > 0}>
          {files.map((f) => (
            <div className="nx-dp-hitrow" role="none" key={f.token}>
              <Hit icon={picture(f.token)} glyph={f.kind === "folder" ? <Folder /> : f.kind === "shortcut" ? <Link2 /> : <File />} title={f.name} sub={`${kindName(f.kind)} · ${f.detail}`} onClick={() => open(f.token)} />
              {f.kind !== "shortcut" && (
                <button type="button" className="nx-dp-locate" aria-label={`Mostrar «${f.name}» en su carpeta`} title="Mostrar en su carpeta" onClick={() => open(f.token, "locate")}>
                  <FolderOpen aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </Group>
        <Group title="Elementos de NexSpace" show={items.length > 0}>
          {items.map((h) => (
            <Hit key={h.ownerId + h.row.id} icon={found?.art[h.row.key] ? "data:image/png;base64," + found.art[h.row.key] : undefined} glyph={<Folder />} title={presentName(h.row, extensions).text} sub={h.owner}
              onClick={() => run(() => request("open", { profile, target: h.ownerId, category: h.isCategory, item: h.row.id }))} />
          ))}
        </Group>
      </div>
      {q.length >= 2 && (
        <p className="nx-dp-search-note" id="nx-dp-search-note">
          {systemError
            ? "No se pudo buscar fuera de NexSpace en este momento."
            : system?.index === "unavailable"
              ? "El índice de búsqueda de Windows no está disponible: solo se buscó en Escritorio, Descargas y Documentos."
              : "Aplicaciones de Inicio · archivos del índice de Windows y de Escritorio, Descargas y Documentos."}
        </p>
      )}
    </section>
  );
}

interface SystemHit { token: string; kind: "file" | "folder" | "shortcut" | "app"; name: string; detail: string; path: string | null; source: "index" | "scan" | "start"; icon?: string | null }
interface SystemResult { query: string; apps: SystemHit[]; files: SystemHit[]; index: "ok" | "unavailable" | "skipped"; appsSource: string }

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
