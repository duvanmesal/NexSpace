import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, BatteryWarning, CalendarDays, ChevronLeft, ChevronRight, ChevronUp, Cpu, Globe, House, LayoutGrid, MemoryStick, Music,
  Network, Pause, Play, Search, Settings2, SkipBack, SkipForward, Volume1, Volume2, VolumeX, Wifi, WifiOff,
} from "lucide-react";
import { native, type Manifest } from "../bridge";
import { openOrganizer } from "../Dock";
import {
  MODULES, type MediaArt, effectiveModules, appPitch, batteryView, clickAction, clockParts, groupWindows, keepOrder, nextTick, planDock,
  type AppEntry, type ModuleId, type TaskbarConfig, type Variant,
} from "../engine/taskbar";
import { ObsidianSkin, useCoverTone, type ObsidianTone } from "./Obsidian";
import type { GlassId } from "../engine/look";
import { openPanel, taskbarCall, useTaskbar, type MediaState, type StatsState, type SystemState, type TaskbarData } from "./useTaskbar";

type Run = (fn: () => Promise<unknown>) => void;

/** Centre of an element along the bar, in logical px from the window's left (or top when vertical). */
const anchorOf = (el: Element, vertical: boolean) => {
  const r = el.getBoundingClientRect();
  return vertical ? r.y + r.height / 2 : r.x + r.width / 2;
};

/**
 * NexDock Taskbar 1.0 · companion bar. One continuous glass pill with independent modules (start & search,
 * NexSpace categories, open apps, now playing, system, date & time) laid out by `planDock` for the room the
 * window has. Every value shown comes from the system through the native agent; when a provider is missing the
 * module says so instead of inventing data.
 */
export function Taskbar({ data, config, run, sample, tone = "neon", neon = false, finish }: { data: Manifest; config: TaskbarConfig; run: Run; /** Which Neon glass. */ tone?: ObsidianTone; /** The style chosen in «Estilos y materiales» is Neon. */ neon?: boolean; /** The style is a minimal finish (its lit edge). */ finish?: GlassId; /** Preview in the welcome: the same bar with example data; it talks to nobody. */ sample?: TaskbarData }) {
  const agent = useTaskbar(!sample);
  const live = sample ?? agent;
  const vertical = !!data.vertical;
  // «centered» and «compact» hug their content: modules are planned for the largest bar allowed (width % of the
  // screen) and the host sizes the window to the natural length reported below. «extended» fills the window.
  const hug = config.layout !== "extended";
  const room = () => (vertical ? innerHeight : innerWidth) - 28;
  const maxRoom = () => Math.round((vertical ? screen.availHeight : screen.availWidth) * config.width / 100) - 20 - 28;
  const [length, setLength] = useState(() => (hug ? maxRoom() : room()));
  useLayoutEffect(() => {
    const measure = () => setLength(hug ? maxRoom() : room());
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [vertical, hug, config.width]);
  const order = useRef<string[]>([]);
  const entries = useMemo(() => {
    const next = keepOrder(groupWindows(live.windows, config.pinned, config.grouping), order.current);
    order.current = next.map((e) => e.key);
    return next;
  }, [live.windows, config.pinned, config.grouping]);
  // 0.3.0-beta.2 · pinned programs without an open window: ask the agent once for their own icon (no letter tile).
  const askedIcons = useRef(new Set<string>());
  useEffect(() => {
    if (sample || live.agent !== "running") return;
    for (const e of entries) {
      if (!e.pinned || !e.path || !e.icon || live.images["icon:" + e.icon] || askedIcons.current.has(e.icon)) continue;
      askedIcons.current.add(e.icon);
      void taskbarCall("icon", { path: e.path }).catch(() => {});
    }
  }, [entries, live.agent, live.images]);
  const effective = { ...config, modules: effectiveModules(config) };
  const plan = planDock(effective, length, { vertical, categories: data.categories.length, apps: entries.length });
  const shown = new Set(data.groups.filter((g) => g.shown).map((g) => g.id));

  // Natural length = padding + every module at its content size + gaps, with the apps strip unclipped. Reported
  // to the host after each render; it only re-places the window when the value really changes.
  const bar = useRef<HTMLElement>(null);
  const sent = useRef(0);
  useLayoutEffect(() => {
    const nav = bar.current;
    if (sample || !hug || !nav) return;
    const cs = getComputedStyle(nav);
    const pad = vertical
      ? parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)
      : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
    const kids = Array.from(nav.children).filter((k) => !k.matches(".nx-ob, .nx-ob-probe, .nx-lq")); // the drawing is not content
    if (!kids.length) return;
    const first = kids[0].getBoundingClientRect();
    const last = kids[kids.length - 1].getBoundingClientRect();
    // Span of the content as laid out (gaps and separator margins included) plus what the apps strip clips.
    const span = vertical ? last.bottom - first.top : last.right - first.left;
    const strip = nav.querySelector<HTMLElement>(".nx-tb-strip");
    const hidden = strip ? (vertical ? strip.scrollHeight - strip.clientHeight : strip.scrollWidth - strip.clientWidth) : 0;
    // Natural = without scroll arrows (they only exist because the bar is too short).
    const natural = Math.ceil(pad + span + (hidden > 0 ? hidden - arrowRoom(nav.querySelector(".nx-tb-apps"), vertical) : 0) + 2);
    if (Math.abs(natural - sent.current) < 2) return;
    sent.current = natural;
    taskbarCall("fit", { value: natural }).catch(() => (sent.current = 0));
  });

  const render = (id: ModuleId, variant: Variant) => {
    switch (id) {
      case "start":
        return <StartModule config={config} variant={variant} vertical={vertical} run={run} />;
      case "categories":
        return <CategoriesModule data={data} shown={shown} vertical={vertical} run={run} />;
      case "apps":
        return <AppsModule entries={entries} live={live} config={config} vertical={vertical} run={run} />;
      case "media":
        return <MediaModule media={live.media} images={live.images} art={config.mediaArt} variant={variant} vertical={vertical} run={run} />;
      case "stats":
        return <StatsModule stats={live.stats} running={!sample && live.agent === "running"} variant={variant} vertical={vertical} />;
      case "system":
        return <SystemModule system={live.system} agent={live.agent} variant={variant} vertical={vertical} run={run} />;
      case "clock":
        return <ClockModule config={config} variant={variant} vertical={vertical} epoch={live.clockEpoch} />;
    }
  };

  // Form and style are independent: the shape is chosen here and the style in «Estilos y materiales».
  const obsidian = config.shape === "obsidian";
  const cover = live.media.state === "session" && live.media.art ? live.images["art:" + live.media.art] : undefined;
  return (
    <nav
      ref={bar}
      className="nx-card glass nx-dock nx-taskbar"
      data-orientation={vertical ? "vertical" : "horizontal"}
      data-shape={config.shape}
      data-skin={neon ? "neon" : undefined}
      data-tone={neon ? tone : undefined}
      data-layout={config.layout}
      data-position={config.position}
      data-agent={live.agent}
      aria-label="NexDock"
      style={{
        ["--tb-h" as string]: config.height + "px",
        ["--tb-gap" as string]: config.gap + "px",
        ["--tb-icon" as string]: config.icon + "px",
        ["--tb-pitch" as string]: appPitch(config.icon) + "px",
        ...(config.radius != null ? { ["--tb-radius" as string]: config.radius + "px" } : {}),
      }}
    >
      {plan.modules.map((m, i) => (
        <React.Fragment key={m.id}>
          {i > 0 && config.separators && <i className="nx-tb-sep" aria-hidden="true" />}
          <section
            className="nx-tb-module"
            data-module={m.id}
            data-variant={m.variant}
            aria-label={MODULES[m.id].name}
            style={
              m.id === "apps"
                ? { flex: hug ? "0 1 auto" : "1 1 auto", minWidth: 0, minHeight: 0 }
                : m.id === "media" && live.media.state === "session" && !vertical
                  ? { flex: `0 0 ${m.size}px` }
                  : { flex: "none" }
            }
          >
            <ModuleBoundary id={m.id}>{render(m.id, m.variant)}</ModuleBoundary>
          </section>
        </React.Fragment>
      ))}
      {(obsidian || neon) && <ObsidianSkin neon={neon} finish={finish} sculpted={obsidian} tone={tone} cover={cover} vertical={vertical} modules={plan.modules.map((m) => m.id + m.variant).join()} />}
    </nav>
  );
}

/** A module that throws shows a small error state; the rest of the bar keeps working. */
class ModuleBoundary extends React.Component<{ id: ModuleId; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <span className="nx-tb-empty" role="status" title={`«${MODULES[this.props.id].name}» no está disponible`}>
        No disponible
      </span>
    ) : (
      this.props.children
    );
  }
}

// ───────── Start & search ─────────

function StartModule({ config, variant, vertical, run }: { config: TaskbarConfig; variant: Variant; vertical: boolean; run: Run }) {
  const start = (e: React.MouseEvent) => {
    if (config.startAction === "windows") run(() => taskbarCall("start"));
    else if (config.startAction === "search") run(() => openPanel({ kind: "search" }, anchorOf(e.currentTarget, vertical)));
    else {
      openOrganizer("containers");
      run(() => native("organize"));
    }
  };
  const startName = config.startAction === "windows" ? "Inicio de Windows" : config.startAction === "search" ? "Inicio: búsqueda de NexSpace" : "Inicio: lanzador de NexSpace";
  const search = (e: React.MouseEvent) => run(() => openPanel({ kind: "search" }, anchorOf(e.currentTarget, vertical)));
  return (
    <div className="nx-tb-row">
      <button type="button" className="nx-tb-btn nx-tb-start" aria-label={startName} title={startName} onClick={start}>
        {config.startAction === "windows" ? <LayoutGrid /> : <House />}
      </button>
      {variant === "full" && !vertical ? (
        <button type="button" className="nx-tb-search" aria-label="Buscar en NexSpace y en las ventanas abiertas" onClick={search}>
          <Search />
          <span>Buscar</span>
        </button>
      ) : (
        <button type="button" className="nx-tb-btn" aria-label="Buscar" title="Buscar" onClick={search}>
          <Search />
        </button>
      )}
      {variant === "full" && !vertical && (
        <button type="button" className="nx-tb-btn" aria-label="Organizar espacio y perfiles" title="Organizar espacio y perfiles" onClick={() => run(() => native("organize"))}>
          <Settings2 />
        </button>
      )}
    </div>
  );
}

// ───────── NexSpace categories (the classic dock buttons) ─────────

function CategoriesModule({ data, shown, vertical, run }: { data: Manifest; shown: Set<string>; vertical: boolean; run: Run }) {
  if (!data.categories.length) return <span className="nx-tb-empty">Sin categorías</span>;
  return (
    <div className="nx-tb-row categories" data-zone="pinned">
      {data.categories.map((c) => {
        const selected = c.id === data.selected;
        const open = !!c.containerId && shown.has(c.containerId);
        return (
          <button
            key={c.id}
            type="button"
            className={"nx-tb-btn" + (selected ? " selected" : "") + (open ? " is-open" : "")}
            data-category={c.id}
            title={c.name + (open ? " · visible en el escritorio" : "")}
            aria-label={c.name}
            aria-pressed={selected}
            onClick={(e) => {
              const a = anchorOf(e.currentTarget, vertical);
              run(() => native("category", { profile: data.profile, category: c.id, anchor: a }));
            }}
          >
            <span className="glyph">{c.glyph}</span>
          </button>
        );
      })}
    </div>
  );
}

// ───────── Open apps ─────────

const stateText = (e: AppEntry) =>
  e.windows.length === 0
    ? "fijada, sin abrir"
    : [e.active ? "activa" : e.minimized ? "minimizada" : "abierta", e.windows.length > 1 ? `${e.windows.length} ventanas` : "", e.pinned ? "fijada" : ""].filter(Boolean).join(", ");

/** Room taken by the scroll arrows of the apps strip (buttons plus the 2 px gaps). */
const arrowRoom = (apps: Element | null, vertical: boolean) =>
  Array.from(apps?.querySelectorAll<HTMLElement>(":scope > .nx-tb-scroll") ?? []).reduce((n, b) => n + (vertical ? b.offsetHeight : b.offsetWidth) + 2, 0);

function AppsModule({ entries, live, config, vertical, run }: { entries: AppEntry[]; live: TaskbarData; config: TaskbarConfig; vertical: boolean; run: Run }) {
  const strip = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ before: false, after: false });
  const check = () => {
    const s = strip.current;
    if (!s) return;
    const [pos, size, total] = vertical ? [s.scrollTop, s.clientHeight, s.scrollHeight] : [s.scrollLeft, s.clientWidth, s.scrollWidth];
    // The arrows take room themselves: if everything fits once they are gone, drop them.
    if (total <= size + arrowRoom(s.parentElement, vertical) + 2) return setOverflow({ before: false, after: false });
    setOverflow({ before: pos > 2, after: pos + size < total - 2 });
  };
  useLayoutEffect(check, [entries.length, vertical]);
  useEffect(() => {
    addEventListener("resize", check);
    return () => removeEventListener("resize", check);
  });
  // The active application is always brought into view.
  const activeKey = entries.find((e) => e.active)?.key;
  useEffect(() => {
    if (activeKey) strip.current?.querySelector(`[data-key="${CSS.escape(activeKey)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeKey]);
  const scroll = (dir: number) => {
    const s = strip.current;
    if (!s) return;
    const step = appPitch(config.icon) * 3 * dir;
    s.scrollBy(vertical ? { top: step, behavior: "smooth" } : { left: step, behavior: "smooth" });
  };

  if (live.agent === "stopped" && entries.length === 0)
    return <span className="nx-tb-empty" role="status">Lista de ventanas no disponible</span>;

  const onClick = (e: AppEntry, el: HTMLElement) => {
    const action = clickAction(e, config.minimizeActive);
    if (action.op === "launch") run(() => taskbarCall("launch", { path: action.path }));
    else if (action.op === "activate" || action.op === "minimize") run(() => taskbarCall(action.op, { id: action.id }));
    else if (action.op === "list") run(() => openPanel({ kind: "windows", app: e.key }, anchorOf(el, vertical)));
  };
  const menu = (e: AppEntry, el: HTMLElement) => run(() => openPanel({ kind: "menu", app: e.key }, anchorOf(el, vertical)));
  const keys = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(strip.current?.querySelectorAll<HTMLButtonElement>(".nx-tb-app") ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
    if (next && i >= 0) {
      ev.preventDefault();
      items[(i + next + items.length) % items.length]?.focus();
    } else if (ev.key === "Home" || ev.key === "End") {
      ev.preventDefault();
      items[ev.key === "Home" ? 0 : items.length - 1]?.focus();
    }
  };

  return (
    <div className="nx-tb-apps" data-zone="tasks">
      {overflow.before && (
        <button type="button" className="nx-tb-btn nx-tb-scroll" aria-label="Aplicaciones anteriores" onClick={() => scroll(-1)}>
          <ChevronLeft />
        </button>
      )}
      <div className="nx-tb-strip" ref={strip} onScroll={check} onKeyDown={keys} role="toolbar" aria-label="Aplicaciones abiertas y fijadas" aria-orientation={vertical ? "vertical" : "horizontal"}>
        {entries.length === 0 && <span className="nx-tb-empty" role="status">{live.agent === "starting" ? "Buscando ventanas…" : "Sin aplicaciones abiertas"}</span>}
        {entries.map((e, i) => {
          const icon = e.icon ? live.images["icon:" + e.icon] : undefined;
          const label = `${e.name}, ${stateText(e)}`;
          return (
            <React.Fragment key={e.key}>
            {config.separators && i > 0 && !e.pinned && entries[i - 1].pinned && <i className="nx-tb-sep" aria-hidden="true" />}
            <button
              type="button"
              data-key={e.key}
              className="nx-tb-app"
              data-state={e.windows.length === 0 ? "pinned" : e.active ? "active" : e.minimized ? "minimized" : "open"}
              data-count={Math.min(e.windows.length, 3)}
              aria-label={label}
              aria-pressed={e.active}
              aria-haspopup={e.windows.length > 1 ? "menu" : undefined}
              title={e.windows.length === 1 ? `${e.name} — ${e.windows[0].title}` : label}
              tabIndex={i === 0 ? 0 : -1}
              onClick={(ev) => onClick(e, ev.currentTarget)}
              onAuxClick={(ev) => ev.button === 1 && e.path && run(() => taskbarCall("launch", { path: e.path! }))}
              onContextMenu={(ev) => {
                ev.preventDefault();
                menu(e, ev.currentTarget);
              }}
              onKeyDown={(ev) => {
                if ((ev.shiftKey && ev.key === "F10") || ev.key === "ContextMenu") {
                  ev.preventDefault();
                  menu(e, ev.currentTarget);
                }
              }}
            >
              <span className="nx-tb-plate">{icon ? <img src={icon} alt="" draggable={false} /> : <span className="nx-tb-letter">{e.name.slice(0, 1).toUpperCase()}</span>}</span>
              {config.labels && !vertical && <span className="nx-tb-applabel">{e.name}</span>}
              <span className="nx-tb-ind" aria-hidden="true" />
            </button>
            </React.Fragment>
          );
        })}
      </div>
      {overflow.after && (
        <button type="button" className="nx-tb-btn nx-tb-scroll" aria-label="Más aplicaciones" onClick={() => scroll(1)}>
          <ChevronRight />
        </button>
      )}
    </div>
  );
}

// ───────── Now playing ─────────

/**
 * «thumbnail»: square cover, text and controls in line. «cover»: the cover fills the module behind a dark veil, with
 * light text and controls on it. Without a cover both use a plain panel with a note icon; long titles end in an
 * ellipsis and keep the whole text in the tooltip and the accessible name.
 */
export function MediaModule({ media, images, art: mode, variant, vertical, run }: { media: MediaState; images: Record<string, string>; art: MediaArt; variant: Variant; vertical: boolean; run: Run }) {
  const art = media.state === "session" && media.art ? images["art:" + media.art] : undefined;
  // The track is tinted with the colour of its cover, mixed with the style's own colours (ui/liquid.css).
  const tone = useCoverTone(art);
  if (media.state !== "session")
    return (
      <div className="nx-tb-row nx-tb-media" data-empty="true" role="status" title={media.state === "unavailable" ? "Las sesiones multimedia de Windows no están disponibles" : "No hay ninguna reproducción activa"}>
        <span className="nx-tb-art empty"><Music /></span>
        {variant === "full" && !vertical && <span className="nx-tb-meta"><b>{media.state === "unavailable" ? "Multimedia no disponible" : media.state === "loading" ? "Multimedia…" : "Sin reproducción"}</b></span>}
      </div>
    );
  const cover = mode === "cover" && !vertical;
  const full = `${media.title || "Sin título"}${media.artist ? " — " + media.artist : ""} (${media.source})`;
  const playing = media.status === "playing";
  const canToggle = media.can.toggle || (playing ? media.can.pause : media.can.play);
  return (
    <div className="nx-tb-row nx-tb-media" data-status={media.status} data-art={cover ? "cover" : "thumbnail"} data-image={!!art} data-tone={tone ? "cover" : "style"} style={tone ? ({ ["--tb-tone" as string]: tone } as React.CSSProperties) : undefined} role="group" aria-label={"Reproducción: " + full}>
      {cover && art ? (
        <span className="nx-tb-cover" aria-hidden="true"><img key={media.art} src={art} alt="" draggable={false} /></span>
      ) : (
        <span className="nx-tb-art" title={media.source}>{art ? <img key={media.art} src={art} alt="" draggable={false} /> : <Music />}</span>
      )}
      {variant === "full" && !vertical && (
        <span className="nx-tb-meta" title={full}>
          <b>{media.title || "Sin título"}</b>
          <small>{media.artist || media.source}</small>
        </span>
      )}
      {variant === "full" && !vertical && (
        <button type="button" className="nx-tb-btn" aria-label="Anterior" title="Anterior" disabled={!media.can.previous} onClick={() => run(() => taskbarCall("media", { action: "previous" }))}>
          <SkipBack />
        </button>
      )}
      <button
        type="button"
        className="nx-tb-btn nx-tb-play"
        aria-label={playing ? "Pausar" : "Reproducir"}
        title={playing ? "Pausar" : "Reproducir"}
        disabled={!canToggle}
        onClick={() => run(() => taskbarCall("media", { action: "toggle" }))}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      {!vertical && (
        <button type="button" className="nx-tb-btn" aria-label="Siguiente" title="Siguiente" disabled={!media.can.next} onClick={() => run(() => taskbarCall("media", { action: "next" }))}>
          <SkipForward />
        </button>
      )}
    </div>
  );
}

// ───────── System ─────────

function SystemModule({ system, agent, variant, vertical, run }: { system: SystemState | null; agent: TaskbarData["agent"]; variant: Variant; vertical: boolean; run: Run }) {
  if (!system) return <span className="nx-tb-empty" role="status">{agent === "stopped" ? "Estado no disponible" : "Sistema…"}</span>;
  const { battery: b, network: n, volume: v } = system;
  const netName =
    n.state === "disconnected" ? "Sin conexión" : n.state === "unknown" ? "Red desconocida" : `${n.kind === "wifi" ? "Wi-Fi" : n.kind === "cellular" ? "Red móvil" : "Ethernet"}: ${n.state === "internet" ? "con acceso a Internet" : n.state === "constrained" ? "acceso limitado" : "solo red local"}`;
  const NetIcon = n.state === "disconnected" ? WifiOff : n.kind === "wifi" ? Wifi : n.kind === "cellular" ? Globe : Network;
  const bat = batteryView(b);
  const BatIcon = bat.kind !== "battery" ? BatteryWarning : bat.charging ? BatteryCharging : bat.level === "low" ? BatteryLow : bat.level === "medium" ? BatteryMedium : BatteryFull;
  const VolIcon = !v.available ? VolumeX : v.muted || v.level === 0 ? VolumeX : v.level < 50 ? Volume1 : Volume2;
  const volName = !v.available ? "Sonido no disponible" : v.muted ? "Sonido silenciado" : `Volumen ${v.level} %`;
  const full = variant === "full" && !vertical;
  return (
    <div className="nx-tb-row nx-tb-system">
      {bat.kind !== "hidden" && (
        <button type="button" className="nx-tb-btn nx-tb-stat" aria-label={bat.label} title={bat.label} data-state={bat.kind} onClick={() => run(() => taskbarCall("settings", { action: "power" }))}>
          <BatIcon />
          {bat.kind === "battery" && full && <span>{bat.percent} %</span>}
        </button>
      )}
      <button type="button" className="nx-tb-btn nx-tb-stat" aria-label={netName} title={netName} data-state={n.state} onClick={() => run(() => taskbarCall("settings", { action: "network" }))}>
        <NetIcon />
      </button>
      <button
        type="button"
        className="nx-tb-btn nx-tb-stat"
        aria-label={volName + (v.available ? ". Pulsa para silenciar o activar; rueda para ajustar" : "")}
        title={volName}
        disabled={!v.available}
        onClick={() => run(() => taskbarCall("volume", { action: "mute" }))}
        onWheel={(e) => v.available && run(() => taskbarCall("volume", { action: "set", value: Math.max(0, Math.min(100, v.level + (e.deltaY < 0 ? 2 : -2))) }))}
      >
        <VolIcon />
        {full && v.available && <span>{v.muted ? "—" : v.level + " %"}</span>}
      </button>
      <button type="button" className="nx-tb-btn nx-tb-more" aria-label="Más controles del sistema: volumen, ajustes rápidos, notificaciones y bandeja" title="Más controles del sistema" aria-haspopup="dialog" onClick={(e) => { const a = anchorOf(e.currentTarget, vertical); run(() => openPanel({ kind: "system" }, a)); }}>
        <ChevronUp />
      </button>
    </div>
  );
}

// ───────── Widget: use of the computer ─────────

function StatsModule({ stats, running, variant, vertical }: { stats: StatsState | null; running: boolean; variant: Variant; vertical: boolean }) {
  // The agent measures only while this widget is on the bar.
  useEffect(() => {
    if (!running) return;
    void taskbarCall("stats", { value: 1 }).catch(() => {});
    return () => void taskbarCall("stats", { value: 0 }).catch(() => {});
  }, [running]);
  if (!stats) return <span className="nx-tb-empty" role="status">Equipo…</span>;
  const label = `Procesador ${stats.cpu} %, memoria ${stats.memory} % (${stats.usedGb} de ${stats.totalGb} GB)`;
  const named = variant === "full" && !vertical;
  return (
    <div className="nx-tb-row nx-tb-stats" role="img" aria-label={label} title={label}>
      <span><Cpu />{named && <small>CPU</small>}<b>{stats.cpu} %</b></span>
      <span><MemoryStick />{named && <small>RAM</small>}<b>{stats.memory} %</b></span>
    </div>
  );
}

// ───────── Date & time ─────────

/** Only this component re-renders on each tick (minute, or second when seconds are shown). */
const ClockModule = memo(function ClockModule({ config, variant, vertical, epoch }: { config: TaskbarConfig; variant: Variant; vertical: boolean; epoch: number }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const d = new Date();
      setNow(d);
      timer = window.setTimeout(tick, nextTick(d, config.clock.seconds));
    };
    timer = window.setTimeout(tick, nextTick(new Date(), config.clock.seconds));
    const wake = () => setNow(new Date());
    addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearTimeout(timer);
      removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [config.clock.seconds, epoch]);
  const parts = clockParts(now, config.clock);
  const showDate = config.clock.date && variant === "full";
  return (
    <button
      type="button"
      className="nx-tb-clock"
      data-variant={variant}
      aria-label={`${parts.time}, ${parts.long}. Abrir calendario`}
      title={parts.long}
      onClick={(e) => void openPanel({ kind: "calendar" }, anchorOf(e.currentTarget, vertical)).catch(() => {})}
    >
      <time dateTime={now.toISOString()} className="nx-tb-time">{parts.time}</time>
      {showDate && !vertical && <span className="nx-tb-date">{parts.date}</span>}
      {vertical && <CalendarDays aria-hidden="true" className="nx-tb-calicon" />}
    </button>
  );
});
