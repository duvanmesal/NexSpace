import { reportSqueezed } from "./squeezed";
import { reportError } from "../ui/report";
import { invoke } from "@tauri-apps/api/core";
/** The NexSpace mark (the app icon), bundled with the page. */
const nexspaceLogo = new URL("../assets/nexspace-logo.png", import.meta.url).href;
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BatteryCharging, BatteryFull, ImagePlus, CircleAlert, BatteryLow, BatteryMedium, BatteryWarning, ChevronLeft, ChevronRight, ChevronUp, Cpu, Globe, House, LayoutGrid, MemoryStick, Music,
  Network, Pause, Play, Search, Settings2, SkipBack, SkipForward, Volume1, Volume2, VolumeX, Wifi, WifiOff,
} from "lucide-react";
import { native, type Manifest } from "../bridge";
import { openOrganizer } from "../Dock";
import {
  MODULES, type MediaArt, effectiveModules, appPitch, LOGO_EXTRA_MAX, logoSize, batteryView, clickAction, clockParts, groupWindows, keepOrder, nextTick, placeModule, planDock, PLAYER_EXTRA_MAX, PLAYER_SHRINK_MAX, WIDGET_KINDS,
  type AppEntry, type ModuleId, type TaskbarConfig, type Variant,
} from "../engine/taskbar";
import { ObsidianSkin, useCoverTone, type ObsidianTone } from "./Obsidian";
import { coverPaint, materialFromPage, useCoverInfo, type PlayerMaterial } from "./cover";
import { BarWaves, waveColors, type Edge } from "./Waves";
import { useWallColors } from "./wallColors";
import { defaultWidgetAt, playerWidget, widgetNear, widgetSize, type WidgetRect } from "./widget";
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
export function Taskbar({ data, config, run, sample, tone = "neon", neon = false, finish, material, onPlacePlayer, onPlayerExtra, onPlayer, onLogo }: { data: Manifest; config: TaskbarConfig; run: Run; /** Which Neon glass. */ tone?: ObsidianTone; /** The style chosen in «Estilos y materiales» is Neon. */ neon?: boolean; /** The style is a minimal finish (its lit edge). */ finish?: GlassId; /** Material the player's cover is seen through (from the active look). */ material?: PlayerMaterial; /** Saves the player's new place (before that module; null = at the end). */ onPlacePlayer?: (before: ModuleId | null) => void; /** Saves the extra width the player was given by dragging its edge. */ onPlayerExtra?: (px: number) => void; /** Saves where the player lives (bar or widget) and where the widget is. */ onPlayer?: (patch: Partial<TaskbarConfig>) => void; /** mockups-estilos-logo · saves the logo's place, width and picture. */ onLogo?: (patch: Partial<TaskbarConfig>) => void; /** Preview in the welcome: the same bar with example data; it talks to nobody. */ sample?: TaskbarData }) {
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
  const mat = material ?? materialFromPage();
  // 0.3.0-beta.3 · the player is widened by holding one of its edges and dragging (or Shift+arrows); the width is saved.
  const playing = live.media.state === "session";
  const playerRoom = useRef(PLAYER_EXTRA_MAX);
  const playerShrink = useRef(PLAYER_SHRINK_MAX);
  const resize = usePlayerResize(config.playerExtra, playerRoom, playerShrink, hug ? 2 : 1, sample || vertical || !onPlayerExtra ? undefined : onPlayerExtra);
  // mockups-estilos-logo · the logo is widened like the player (only wider: it is already its smallest).
  const logoRoom = useRef(LOGO_EXTRA_MAX);
  const noShrink = useRef(0);
  const logoResize = usePlayerResize(config.logoExtra, logoRoom, noShrink, hug ? 2 : 1, sample || vertical || !onLogo ? undefined : (px) => onLogo({ logoExtra: px }), LOGO_TEXT);
  // reproductor-v3 · the player may live in its own widget: then the bar has no player module (the setting is kept).
  const [detaching, setDetaching] = useState(false);
  useEffect(() => {
    if (!detaching) return;
    const t = setTimeout(() => setDetaching(false), 3000);
    return () => clearTimeout(t);
  }, [detaching]);
  useEffect(() => setDetaching(false), [config.playerPlace]);
  const widgetMode = !sample && !!onPlayer && config.playerPlace === "widget";
  const effective = { ...config, modules: effectiveModules(config).map((m) => (m.id === "media" && widgetMode ? { ...m, enabled: false } : m)) };
  // A bar that hugs its content may grow past its «Ancho» for a widened player, up to the whole screen.
  const grow = hug && !vertical && !sample ? Math.max(0, Math.round(screen.availWidth) - 16 - 20 - 28 - length) : 0;
  const plan = planDock({ ...effective, logoExtra: logoResize.extra }, length, { vertical, categories: data.categories.length, apps: entries.length, extra: playing ? resize.extra : 0, grow });
  playerRoom.current = plan.playerRoom;
  // Modules shown smaller or hidden for lack of room: told to the settings and to the log (only when it changes).
  const squeezeKey = plan.squeezed.join() + "|" + plan.dropped.join();
  useEffect(() => {
    if (sample || vertical) return;
    reportSqueezed({ squeezed: plan.squeezed, dropped: plan.dropped }, { length, grown: plan.grown, apps: entries.length });
  }, [squeezeKey, sample, vertical]);
  logoRoom.current = plan.logoRoom;
  playerShrink.current = plan.playerShrink;
  // reproductor-v4 · negative = narrower than «Completo» (down to PLAYER_MIN).
  const shownExtra = !playing ? 0 : resize.extra >= 0 ? Math.min(resize.extra, plan.playerRoom) : Math.max(resize.extra, -plan.playerShrink);
  const edge: Edge = vertical ? "right" : config.position === "top" ? "bottom" : "top";
  const attract = useRef<{ at: number; height: number } | null>(null);
  const liquid = useLiquidPointer() && !sample;
  // reproductor-v4 · each form of the widget has its own size.
  const wsize = useRef(widgetSize(config.widgetKind, config.lyrics));
  wsize.current = widgetSize(config.widgetKind, config.lyrics);
  const pull = usePullOut(edge, attract, !sample && !!onPlayer && config.playerPull, (patch) => onPlayer?.(patch), setDetaching, wsize);
  const move = usePlayerMove(plan.modules.map((m) => m.id), config.modules, vertical, sample || !onPlacePlayer ? undefined : onPlacePlayer, pull);
  const logoMove = usePlayerMove(plan.modules.map((m) => m.id), config.modules, vertical, sample || !onLogo ? undefined : (before) => onLogo({ modules: placeModule(config, "logo", before).modules }), undefined, LOGO_TEXT);
  const moving = move.order ?? logoMove.order;
  const modules = moving ? moving.map((id) => plan.modules.find((m) => m.id === id)!).filter(Boolean) : plan.modules;
  // «Mover» in the logo's menu: the dock has the focus back and the logo is lifted for the keyboard.
  useEffect(() => {
    if (sample || !onLogo) return;
    const on = () => {
      const el = bar.current?.querySelector<HTMLElement>(".nx-tb-module[data-module='logo']");
      if (!el) return;
      el.focus();
      logoMove.liftKeyboard(el);
    };
    addEventListener("nx-logo-move", on);
    return () => removeEventListener("nx-logo-move", on);
  });
  const shown = new Set(data.groups.filter((g) => g.shown).map((g) => g.id));

  // Natural length = padding + every module at its content size + gaps, with the apps strip unclipped. Reported
  // to the host after each render; it only re-places the window when the value really changes.
  const bar = useRef<HTMLElement>(null);
  const logoDrop = useLogoDrop(bar, !sample && !!onLogo && plan.modules.some((m) => m.id === "logo"), (name) => onLogo?.({ logoImage: name }));
  const sent = useRef("");
  useLayoutEffect(() => {
    const nav = bar.current;
    if (sample || !hug || !nav) return;
    const cs = getComputedStyle(nav);
    const pad = vertical
      ? parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)
      : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
    const kids = Array.from(nav.children).filter((k) => !k.matches(".nx-ob, .nx-ob-probe, .nx-lq, .nx-tb-wglow")); // the drawing is not content
    if (!kids.length) return;
    // Span of the content as laid out (gaps and separator margins included) plus what the apps strip clips. The
    // visual order can differ from the DOM order (flex `order`), so the ends are measured, not taken by position.
    const rects = kids.map((k) => k.getBoundingClientRect());
    const span = vertical
      ? Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top))
      : Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
    const strip = nav.querySelector<HTMLElement>(".nx-tb-strip");
    const hidden = strip ? (vertical ? strip.scrollHeight - strip.clientHeight : strip.scrollWidth - strip.clientWidth) : 0;
    // Natural = without scroll arrows (they only exist because the bar is too short).
    const natural = Math.ceil(pad + span + (hidden > 0 ? hidden - arrowRoom(nav.querySelector(".nx-tb-apps"), vertical) : 0) + 2);
    // How far the bar may go past its maximum: for a widened player, and to keep a «Completo» player.
    const past = hug && !vertical ? Math.max(0, shownExtra) + plan.grown : 0;
    const key = `${Math.round(natural / 2)}|${past}`;
    if (key === sent.current) return;
    sent.current = key;
    taskbarCall("fit", { value: natural, action: String(past) }).catch(() => (sent.current = ""));
  });

  // mockups-estilos-logo · where the player is along the bar (%), for the light that follows it (Ónix, Ágata).
  useLayoutEffect(() => {
    const nav = bar.current;
    if (!nav || vertical) return;
    const pl = nav.querySelector(".nx-tb-module[data-module='media']")?.getBoundingClientRect();
    const r = nav.getBoundingClientRect();
    const v = pl && r.width ? (((pl.left + pl.width / 2 - r.left) / r.width) * 100).toFixed(1) + "%" : "";
    if (nav.style.getPropertyValue("--nx-media-x") !== v) nav.style.setProperty("--nx-media-x", v);
  });

  // reproductor-v4 · the way back: the player's gap opens where the widget was let go and the widget shrinks into
  // it; the player shows up there only when the widget has gone (`arriving`), with a splash of the water.
  const [arriving, setArriving] = useState(false);
  const arrivingRef = useRef(false);
  arrivingRef.current = arriving;
  const before = useRef<Map<string, DOMRect> | null>(null);
  const [arrived, setArrived] = useState(0);
  useEffect(() => {
    if (!arriving) return;
    const t = setTimeout(() => setArriving(false), 1600); // the widget never answered: show the player anyway
    return () => clearTimeout(t);
  }, [arriving]);
  const absorbed = useRef(false);
  useLayoutEffect(() => {
    const nav = bar.current;
    if (!arriving || widgetMode || !nav || absorbed.current) return;
    const el = nav.querySelector<HTMLElement>(".nx-tb-module[data-module='media']");
    if (!el) return;
    absorbed.current = true;
    // The other modules slide aside to open the gap (FLIP: they start where they were and glide to their place).
    const old = before.current;
    before.current = null;
    const nr = nav.getBoundingClientRect();
    if (old && !reducedMotion())
      for (const sec of Array.from(nav.querySelectorAll<HTMLElement>(".nx-tb-module:not([data-module='media'])"))) {
        const was = old.get(sec.dataset.module ?? "");
        if (!was) continue;
        const r = sec.getBoundingClientRect();
        const dx = was.left - (r.left - nr.left), dy = was.top - (r.top - nr.top);
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        sec.style.transition = "none";
        sec.style.transform = `translate(${dx}px, ${dy}px)`;
        void sec.offsetWidth;
        sec.style.transition = "transform 340ms cubic-bezier(.2,.9,.3,1)";
        sec.style.transform = "";
        setTimeout(() => (sec.style.transition = ""), 380);
      }
    // The gap on the screen, once the host has given the window its new size (a short moment, not frames: a
    // hidden window gets no frames, and the widget must still be told where to go).
    setTimeout(() => {
      const r = el.getBoundingClientRect();
      void playerWidget("absorb", { x: Math.round(screenX + r.left), y: Math.round(screenY + r.top) }, { w: Math.max(40, Math.round(r.width)), h: Math.max(40, Math.round(r.height)) }).catch(() => setArriving(false));
    }, 60);
  });
  useEffect(() => {
    if (!arriving) absorbed.current = false;
  }, [arriving]);
  /** Dock the player: in the gap nearest to where the widget is (or where it was, from the button). */
  const dockPlayer = useRef<(rect: WidgetRect | null) => void>(() => {});
  dockPlayer.current = (rect) => {
    const nav = bar.current;
    if (!nav || !onPlayer) return;
    const nr = nav.getBoundingClientRect();
    const map = new Map<string, DOMRect>();
    const secs = Array.from(nav.querySelectorAll<HTMLElement>(".nx-tb-module")).map((sec) => ({ id: sec.dataset.module as ModuleId, r: sec.getBoundingClientRect() }));
    for (const { id, r } of secs) map.set(id, new DOMRect(r.left - nr.left, r.top - nr.top, r.width, r.height));
    let next: ModuleId | null = null;
    const mid = rect ? (vertical ? rect.y + rect.h / 2 - screenY : rect.x + rect.w / 2 - screenX) : null;
    if (mid != null) {
      secs.sort((a, b) => (vertical ? a.r.top - b.r.top : a.r.left - b.r.left));
      next = secs.find((x) => (vertical ? x.r.top + x.r.height / 2 : x.r.left + x.r.width / 2) > mid)?.id ?? null;
    }
    before.current = map;
    setArriving(true);
    const placed = mid != null ? placeModule(config, "media", next) : config;
    onPlayer(placed !== config ? { playerPlace: "bar", modules: placed.modules } : { playerPlace: "bar" });
  };
  useEffect(() => {
    if (sample || !onPlayer) return;
    const on = (e: Event) => {
      if ((e as CustomEvent).detail?.t !== "player-arrived") return;
      setArriving(false);
      setArrived((n) => n + 1);
      dispatchEvent(new Event("nx-splash"));
    };
    addEventListener("nx-taskbar", on);
    return () => removeEventListener("nx-taskbar", on);
  }, [sample, !!onPlayer]);

  // The widget window follows the setting: shown where it was left (or above the bar), hidden otherwise.
  const widgetAt = useRef<WidgetRect | null>(null);
  useEffect(() => {
    if (sample || !onPlayer || detaching) return;
    if (!widgetMode) return void (arrivingRef.current || playerWidget("hide").catch(() => {}));
    const nav = bar.current;
    const r = nav?.getBoundingClientRect();
    const size = wsize.current;
    const at = config.playerWidget ?? (r ? defaultWidgetAt(edge, r, size) : { x: screenX + 40, y: screenY - size.h });
    widgetAt.current = { ...at, ...size };
    void playerWidget("show", at, size).catch(() => {});
  }, [widgetMode, detaching, config.playerWidget?.x, config.playerWidget?.y, config.widgetKind, config.lyrics]);
  useEffect(() => () => void (onPlayer && !sample && playerWidget("hide").catch(() => {})), []);
  // The widget reports where it goes: near the bar the edge stretches towards it; let go close to it, it docks.
  // (Through a ref: the saving function changes with every saved setting, the listener stays.)
  const savePlayer = useRef(onPlayer);
  const configRef = useRef(config);
  configRef.current = config;
  savePlayer.current = onPlayer;
  useEffect(() => {
    if (sample || !onPlayer) return;
    const onPlayerNow = (patch: Partial<TaskbarConfig>) => savePlayer.current?.(patch);
    const on = (e: Event) => {
      const m = (e as CustomEvent).detail;
      if (m?.t === "player-dock") return void dockPlayer.current(widgetAt.current);
      // reproductor-v4 · a click on the widget: the next form, keeping its centre where it was.
      if (m?.t === "player-kind") {
        const cfg = configRef.current;
        // widgets-v2 · its menu asks for a given form («to»); a click, for the next one.
        const next = Number.isInteger(m.to) && WIDGET_KINDS[m.to] ? WIDGET_KINDS[m.to] : WIDGET_KINDS[(WIDGET_KINDS.indexOf(cfg.widgetKind) + 1) % WIDGET_KINDS.length];
        const was = widgetAt.current, size = widgetSize(next, cfg.lyrics);
        const at = was ? { x: Math.round(was.x + (was.w - size.w) / 2), y: Math.round(was.y + (was.h - size.h) / 2) } : cfg.playerWidget;
        return void onPlayerNow({ widgetKind: next, ...(at ? { playerWidget: at } : {}) });
      }
      // ADR-032 · the organize mode put the player somewhere: save it there.
      if (m?.t === "player-place") return void onPlayerNow({ playerPlace: "widget", playerWidget: { x: Math.round(m.x), y: Math.round(m.y) } });
      if (m?.t !== "player-widget" || !bar.current) return;
      const rect: WidgetRect = { x: m.x, y: m.y, ...wsize.current };
      widgetAt.current = rect;
      const near = widgetNear(edge, bar.current.getBoundingClientRect(), rect);
      attract.current = near && near.dist < 90 && m.phase !== "end" ? { at: near.at, height: 8 * Math.exp(-Math.max(0, near.dist) / 26) } : null;
      if (m.phase === "end") {
        if (near && near.dist < 40) dockPlayer.current(rect);
        // ADR-032 · saved where the grid put it (sx, sy), not where it was let go.
        else onPlayerNow({ playerPlace: "widget", playerWidget: { x: Math.round(m.sx ?? m.x), y: Math.round(m.sy ?? m.y) } });
      }
    };
    addEventListener("nx-taskbar", on);
    return () => removeEventListener("nx-taskbar", on);
  }, [edge, !!onPlayer, sample]);
  // Where the water is pushed from: the player, or the point of the bar under the widget (more gently).
  const source = () => {
    const nav = bar.current;
    if (!nav) return null;
    const br = nav.getBoundingClientRect();
    const pl = nav.querySelector(".nx-tb-module[data-module='media']")?.getBoundingClientRect();
    if (pl && !widgetMode) return vertical ? { at: pl.top + pl.height / 2 - br.top, half: pl.height / 2 } : { at: pl.left + pl.width / 2 - br.left, half: pl.width / 2 };
    const w = widgetAt.current;
    if (!w) return null;
    const along = vertical ? w.y + w.h / 2 - (screenY + br.top) : w.x + w.w / 2 - (screenX + br.left);
    const len = vertical ? br.height : br.width;
    return { at: Math.min(len - 40, Math.max(40, along)), half: 90, weight: 0.55 };
  };

  const render = (id: ModuleId, variant: Variant) => {
    switch (id) {
      case "logo":
        return <LogoModule config={config} run={run} drop={logoDrop.state} note={logoDrop.alert} wide={logoResize.extra >= 60} sample={!!sample} />;
      case "start":
        return <StartModule config={config} variant={variant} vertical={vertical} run={run} />;
      case "categories":
        return <CategoriesModule data={data} shown={shown} vertical={vertical} run={run} />;
      case "apps":
        return <AppsModule entries={entries} live={live} config={config} vertical={vertical} run={run} />;
      case "media":
        return <MediaModule media={live.media} images={live.images} art={config.mediaArt} variant={variant} vertical={vertical} run={run} material={mat} expanded={shownExtra >= 60} />;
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
  const coverTone = useCoverTone(cover);
  const wallColors = useWallColors();
  return (
    <>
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
      data-material={mat}
      data-moving={moving ? "true" : undefined}
      aria-label="NexDock"
      // 0.3.0-beta.3 · the bar's own menu (Personalizar NexDock…, Apariencia…). An app button answers first with its own.
      onContextMenu={(ev) => {
        if (ev.defaultPrevented || sample) return;
        ev.preventDefault();
        const at = ev.target instanceof Element ? (ev.target.closest(".nx-tb-module") ?? ev.currentTarget) : ev.currentTarget;
        run(() => openPanel({ kind: "menu", app: "" }, vertical ? ev.clientY : ev.clientX || anchorOf(at, vertical)));
      }}
      style={{
        ["--tb-h" as string]: config.height + "px",
        ["--tb-gap" as string]: config.gap + "px",
        ["--tb-icon" as string]: config.icon + "px",
        ["--tb-pitch" as string]: appPitch(config.icon) + "px",
        ...(config.radius != null ? { ["--tb-radius" as string]: config.radius + "px" } : {}),
      }}
    >
      {/* The DOM keeps the planned order and the flex `order` shows the moved one: moving the dragged section in the
          DOM would drop its pointer capture and end the drag (React moves the node when it goes to the right). */}
      {plan.modules.map((m) => {
        const vi = Math.max(0, modules.findIndex((x) => x.id === m.id));
        return (
        <React.Fragment key={m.id}>
          {vi > 0 && config.separators && <i className="nx-tb-sep" aria-hidden="true" style={{ order: 2 * vi - 1 }} />}
          <section
            className="nx-tb-module"
            data-module={m.id}
            data-variant={m.variant}
            aria-label={MODULES[m.id].name}
            {...(m.id === "media" && !sample ? move.handlers((step) => resize.nudge(step)) : {})}
            {...(m.id === "logo" && !sample ? logoMove.handlers((step) => logoResize.nudge(step)) : {})}
            {...(m.id === "logo" && !sample && onLogo
              ? {
                  onContextMenu: (ev: React.MouseEvent<HTMLElement>) => {
                    ev.preventDefault();
                    run(() => openPanel({ kind: "logo" }, anchorOf(ev.currentTarget, vertical)));
                  },
                }
              : {})}
            data-lifted={(m.id === "media" && move.order) || (m.id === "logo" && logoMove.order) ? "true" : undefined}
            data-drop={m.id === "logo" ? logoDrop.state ?? undefined : undefined}
            data-resizing={(m.id === "logo" && logoResize.dragging) || (m.id === "media" && resize.dragging) ? "true" : undefined}
            data-expanded={m.id === "media" && shownExtra >= 60 ? "true" : undefined}
            data-narrow={m.id === "media" && shownExtra < 0 ? (m.size < 300 ? "tight" : "true") : undefined}
            data-arriving={m.id === "media" && arriving ? "true" : undefined}
            data-arrived={m.id === "media" && arrived ? (arrived % 2 ? "a" : "b") : undefined}
            style={{
              order: 2 * vi,
              ...(m.id === "apps"
                ? { flex: hug ? "0 1 auto" : "1 1 auto", minWidth: 0, minHeight: 0 }
                : m.id === "media" && live.media.state === "session" && !vertical
                  ? { flex: `0 0 ${m.size}px` }
                  : m.id === "logo" && !vertical
                    ? { flex: `0 0 ${m.size}px` }
                    : { flex: "none" }),
            }}
          >
            <ModuleBoundary id={m.id}>{render(m.id, m.variant)}</ModuleBoundary>
            {m.id === "media" && playing && m.variant === "full" && !vertical && resize.grips}
            {m.id === "logo" && !vertical && logoResize.grips}
          </section>
        </React.Fragment>
        );
      })}
      {(obsidian || neon) && <ObsidianSkin neon={neon} finish={finish} sculpted={obsidian} tone={tone} cover={cover} vertical={vertical} modules={modules.map((m) => m.id + m.variant).join()} wall={wallColors} />}
      {/* After the skin: it lies on the bar's glass, under the content. */}
      {config.waves !== "off" && !vertical && !sample && !widgetMode && <i className="nx-tb-wglow" aria-hidden="true" />}
    </nav>
    {/* Outside the bar: inside it would count in the bar's natural length. */}
    {!sample && <span className="nx-sr" role="status" aria-live="polite">{move.said}</span>}
    {!sample && <span className="nx-sr" role="status" aria-live="polite">{resize.said}</span>}
    {!sample && <span className="nx-sr" role="status" aria-live="polite">{logoMove.said || logoResize.said}</span>}
    {!sample && <span className="nx-sr" role="status" aria-live="polite">{logoDrop.note}</span>}
    <BarWaves
      bar={bar}
      level={plan.modules.some((m) => m.id === "media") || widgetMode ? config.waves : "off"}
      material={mat}
      colors={wallColors?.accent ? [coverTone ?? wallColors.accent, wallColors.accent2 ?? wallColors.accent] : waveColors(mat, coverTone)}
      playing={live.media.state === "session" && live.media.status === "playing"}
      edge={edge}
      source={source}
      liquid={liquid}
      lens=".nx-tb-module button, .nx-tb-module .nx-tb-app"
      attract={attract}
      off={!!sample}
    />
    </>
  );
}

/** Windows «Efectos de animación» off (or NexSpace set to reduced motion), unless NexSpace forces full motion. */
const reducedMotion = () =>
  document.documentElement.dataset.motion === "reduced" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches && document.documentElement.dataset.motion !== "full");

/** Where the player sits, said in words (screen readers, and the hint while it is moved). */
const placeText = (order: ModuleId[], id: ModuleId = "media") => {
  const i = order.indexOf(id);
  const next = order[i + 1];
  return next ? `antes de «${MODULES[next].name}»` : `al final, después de «${MODULES[order[i - 1]]?.name ?? ""}»`;
};

/**
 * 0.3.0-beta.3 · Moving the player along the bar: hold it 0.4 s and drag it to any gap between modules, or focus it
 * and press Space, the arrows and Space again (Escape cancels). The other modules slide aside (only transform, with
 * the motion tokens). The new place is saved by the dock; until the saved settings come back the bar keeps it.
 */
/** reproductor-v3 · Pulling the player out of the bar (perpendicular to it) turns it into the widget. */
interface Pull {
  /** How far outwards from the bar's outer edge the pointer is (px; negative = inside). */
  out(e: { clientX: number; clientY: number }, bar: DOMRect): number;
  /** The player is being pulled (0..1), or let go (null). */
  stretch(amount: number | null, el: HTMLElement): void;
  detach(sx: number, sy: number, el: HTMLElement): void;
  drag(sx: number, sy: number, el: HTMLElement): void;
  drop(sx: number, sy: number, el: HTMLElement): void;
}

/** Ónix and Diamante with «Vidrio líquido»: the page root says so (appearance paints `data-pointer`). */
function useLiquidPointer() {
  const read = () => document.documentElement.dataset.pointer === "liquid";
  const [on, setOn] = useState(read);
  useEffect(() => {
    const watch = new MutationObserver(() => setOn(read()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-pointer"] });
    return () => watch.disconnect();
  }, []);
  return on;
}

function usePullOut(edge: Edge, attract: React.MutableRefObject<{ at: number; height: number } | null>, on: boolean, save: (patch: Partial<TaskbarConfig>) => void, setDetaching: (on: boolean) => void, size: React.MutableRefObject<{ w: number; h: number }>): Pull | undefined {
  const at = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  if (!on) return undefined;
  const place = (sx: number, sy: number) => (at.current = { x: Math.round(sx - size.current.w / 2), y: Math.round(sy - size.current.h / 2) });
  const barOf = (el: HTMLElement) => el.closest("nav")!.getBoundingClientRect();
  const along = (el: HTMLElement) => {
    const q = el.getBoundingClientRect(), b = barOf(el);
    return edge === "top" || edge === "bottom" ? q.left + q.width / 2 - b.left : q.top + q.height / 2 - b.top;
  };
  return {
    out: (e, b) => (edge === "top" ? b.top - e.clientY : edge === "bottom" ? e.clientY - b.bottom : edge === "right" ? e.clientX - b.right : b.left - e.clientX),
    stretch: (amount, el) => {
      if (amount == null) {
        el.style.translate = "";
        attract.current = null;
        return;
      }
      const d = amount * 6;
      el.style.translate = edge === "top" ? `0 ${-d}px` : edge === "bottom" ? `0 ${d}px` : edge === "right" ? `${d}px 0` : `${-d}px 0`;
      attract.current = { at: along(el), height: amount * 9 };
    },
    detach: (sx, sy, el) => {
      el.style.translate = "";
      el.style.opacity = "0";
      attract.current = null;
      setDetaching(true);
      void playerWidget("show", place(sx, sy), size.current).catch(() => {});
    },
    drag: (sx, sy, el) => {
      place(sx, sy);
      const near = widgetNear(edge, barOf(el), { ...at.current, ...size.current });
      attract.current = near && near.dist < 90 ? { at: near.at, height: 8 * Math.exp(-Math.max(0, near.dist) / 26) } : null;
      if (!frame.current)
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          void playerWidget("move", at.current).catch(() => {});
        });
    },
    drop: (sx, sy, el) => {
      place(sx, sy);
      attract.current = null;
      const near = widgetNear(edge, barOf(el), { ...at.current, ...size.current });
      if (near && near.dist < 40) {
        // Let go over the bar again: it stays where it was.
        void playerWidget("hide").catch(() => {});
        el.style.opacity = "";
        setDetaching(false);
        return;
      }
      void playerWidget("move", at.current).catch(() => {});
      save({ playerPlace: "widget", playerWidget: { ...at.current } });
      // If the setting does not come back (an error), the player shows up again in the bar.
      setTimeout(() => el.isConnected && (el.style.opacity = ""), 3500);
    },
  };
}

/** Words of a movable module (the player, the logo). */
interface MoveText {
  id: ModuleId;
  noun: string;
  role: string;
  title: string;
  grip: string;
  normal: string;
  wider: (px: number) => string;
  narrower: (px: number) => string;
}
const PLAYER_TEXT: MoveText = {
  id: "media",
  noun: "Reproductor",
  role: "reproductor movible",
  title: "Arrástralo para moverlo por la barra · arrastra un borde para ensancharlo (Espacio y Mayús+flechas con el teclado)",
  grip: "Arrastra para ensanchar o estrechar el reproductor · doble clic: ancho normal",
  normal: "Reproductor con su ancho normal",
  wider: (px) => `Reproductor ${px} px más ancho`,
  narrower: (px) => `Reproductor ${px} px más estrecho`,
};
const LOGO_TEXT: MoveText = {
  id: "logo",
  noun: "Logo",
  role: "logo movible",
  title: "Clic: Espacio de trabajo · mantenlo pulsado o arrástralo para moverlo · arrastra un borde para alargarlo · suelta encima una imagen o un GIF para usarlo",
  grip: "Arrastra para alargar el logo · doble clic: tamaño normal",
  normal: "Logo con su tamaño normal",
  wider: (px) => `Logo ${px} px más largo`,
  narrower: (px) => `Logo ${px} px más corto`,
};

function usePlayerMove(ids: ModuleId[], saved: TaskbarConfig["modules"], vertical: boolean, save?: (before: ModuleId | null) => void, pull?: Pull, text: MoveText = PLAYER_TEXT) {
  const me = text.id;
  const [order, setOrder] = useState<ModuleId[] | null>(null);
  const [held, setHeld] = useState<ModuleId[] | null>(null);
  const [said, setSaid] = useState("");
  const press = useRef<{ timer: number; start: number; grab: number; active: boolean; pointer: number; dir: number; turn: number; el: HTMLElement; lift: () => void; cross: number; pulling: boolean; detached: boolean; sx: number; sy: number } | null>(null);
  const swallow = useRef(false);
  const before = useRef(new Map<string, number>());
  const savedKey = saved.map((m) => m.id).join();
  useEffect(() => setHeld(null), [savedKey]);
  useEffect(() => {
    if (!held) return;
    const t = setTimeout(() => setHeld(null), 4000);
    return () => clearTimeout(t);
  }, [held]);
  const current = order ?? (held && held.length === ids.length && held.every((id) => ids.includes(id)) ? held : null);
  const axis = (e: { clientX: number; clientY: number }) => (vertical ? e.clientY : e.clientX);
  const start = (r: DOMRect) => (vertical ? r.top : r.left);
  const sections = (el: Element | null) => Array.from(el?.closest("nav")?.querySelectorAll<HTMLElement>(":scope > .nx-tb-module") ?? []);
  // FLIP: where every module was before the change, so it can slide from there.
  const remember = (el: Element | null) => {
    before.current.clear();
    for (const s of sections(el)) before.current.set(s.dataset.module!, start(s.getBoundingClientRect()) - (parseFloat(s.dataset.shift ?? "0") || 0));
  };
  const navRef = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!before.current.size) return;
    for (const s of sections(navRef.current)) {
      const id = s.dataset.module!;
      if (id === me && press.current?.active) continue;
      const was = before.current.get(id);
      const dx = was == null ? 0 : was - start(s.getBoundingClientRect());
      if (Math.abs(dx) < 1) continue;
      s.style.transition = "none";
      s.style.transform = vertical ? `translateY(${dx}px)` : `translateX(${dx}px)`;
      requestAnimationFrame(() => {
        s.style.transition = "transform var(--nx-dur, 180ms) cubic-bezier(.2,.8,.2,1)";
        s.style.transform = "";
      });
    }
    before.current.clear();
    // Keep the dragged player under the pointer after the others moved.
    const p = press.current;
    if (p?.active) follow(p.el, p.pointer);
  }, [current?.join()]);
  const follow = (el: HTMLElement, pointer: number) => {
    const p = press.current!;
    const shift = parseFloat(el.dataset.shift ?? "0") || 0;
    const laid = start(el.getBoundingClientRect()) - shift;
    const next = pointer - p.grab - laid;
    el.dataset.shift = String(next);
    el.style.transition = "none";
    el.style.transform = vertical ? `translateY(${next}px) scale(.975)` : `translateX(${next}px) scale(.975)`;
  };
  const reorder = (el: Element | null, next: ModuleId[]) => {
    remember(el);
    navRef.current = el;
    setOrder(next);
  };
  const finish = (el: HTMLElement | null, commit: boolean, quiet = false) => {
    const final = order;
    setOrder(null);
    if (el) {
      el.style.transform = "";
      el.style.transition = "";
      delete el.dataset.shift;
    }
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
    if (!final || quiet) return;
    if (commit && final.join() !== ids.join()) {
      setHeld(final);
      const i = final.indexOf(me);
      save?.(final[i + 1] ?? null);
      setSaid(`${text.noun} ${placeText(final, me)}`);
    } else setSaid(commit ? `${text.noun} ${placeText(ids, me)}` : "Movimiento cancelado");
  };
  const lift = (el: HTMLElement, via: string) => {
    navRef.current = el;
    setOrder(current ?? ids);
    setSaid(via === "keyboard" ? `${text.noun} levantado. Flechas para moverlo, Espacio para soltarlo, Escape para cancelar.` : `Arrastra el ${text.noun.toLowerCase()} y suéltalo donde quieras`);
  };
  const handlers = (nudge: (step: number) => void) =>
    !save
      ? {}
      : {
          tabIndex: 0,
          title: pull
            ? "Arrástralo para moverlo por la barra o sácalo fuera para tenerlo como widget · arrastra un borde para ensancharlo (Espacio y Mayús+flechas con el teclado)"
            : text.title,
          "aria-roledescription": text.role,
          // Capture phase: the click that ends a drag never reaches what is inside (the logo's lens opens the Workspace).
          onClickCapture: (e: React.MouseEvent) => {
            if (swallow.current) {
              swallow.current = false;
              e.stopPropagation();
              e.preventDefault();
            }
          },
          onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
            // Buttons inside (play, next…) keep their click; the logo's lens is the logo itself, so it is held and moved.
            if (e.button !== 0 || (e.target as Element).closest("button:not(.nx-tb-logo), .nx-tb-grip")) return;
            const el = e.currentTarget;
            const at = axis(e);
            const pointerId = e.pointerId;
            // Lifted by holding it still 0.4 s, or at once when it is dragged (a mouse user presses and moves).
            const grab = () => {
              const p = press.current;
              if (!p || p.active) return;
              clearTimeout(p.timer);
              p.active = true;
              p.grab = at - start(el.getBoundingClientRect());
              try {
                el.setPointerCapture(pointerId);
              } catch {
                /* the pointer is already gone */
              }
              lift(el, "pointer");
              follow(el, p.pointer);
            };
            const timer = window.setTimeout(grab, 400);
            // Captured at once: a quick pull straight out of the bar leaves the player before it is lifted.
            if (pull)
              try {
                el.setPointerCapture(pointerId);
              } catch {
                /* the pointer is already gone */
              }
            press.current = { timer, start: at, grab: 0, active: false, pointer: at, dir: 0, turn: at, el, lift: grab, cross: vertical ? e.clientX : e.clientY, pulling: false, detached: false, sx: e.screenX, sy: e.screenY };
          },
          onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
            const p = press.current;
            if (!p) return;
            p.pointer = axis(e);
            // Direction with a little hysteresis, so a trembling hand does not flip the gap back and forth.
            if (Math.abs(p.pointer - p.turn) > 4) {
              p.dir = Math.sign(p.pointer - p.turn);
              p.turn = p.pointer;
            }
            p.sx = e.screenX;
            p.sy = e.screenY;
            if (!p.active) {
              // A drag along the bar lifts it at once (no need to hold it still first); so does pulling it out.
              if (Math.abs(p.pointer - p.start) > 6 || (pull && Math.abs((vertical ? e.clientX : e.clientY) - p.cross) > 6)) p.lift();
              if (!p.active) return;
            }
            if (pull) {
              const el = e.currentTarget;
              if (p.detached) return void pull.drag(e.screenX, e.screenY, el);
              const out = pull.out(e, el.closest("nav")!.getBoundingClientRect());
              if (out > 8) {
                p.pulling = true;
                if (out > 56) {
                  p.detached = true;
                  pull.detach(e.screenX, e.screenY, el);
                  setSaid("Reproductor fuera de la barra: suéltalo donde quieras el widget");
                } else pull.stretch(Math.min(1, (out - 8) / 48), el);
                return;
              }
              if (p.pulling) {
                p.pulling = false;
                pull.stretch(null, el);
              }
            }
            follow(e.currentTarget, p.pointer);
            // The gap is chosen by the player's leading edge (the side it moves towards) against the centres of the
            // others: the player is wide, so its centre would never pass the first or the last module.
            const r = e.currentTarget.getBoundingClientRect();
            const centre = p.dir < 0 ? (vertical ? r.top : r.left) : p.dir > 0 ? (vertical ? r.bottom : r.right) : vertical ? r.top + r.height / 2 : r.left + r.width / 2;
            const others = sections(e.currentTarget).filter((s) => s.dataset.module !== me);
            const slot = others.filter((s) => {
              const q = s.getBoundingClientRect();
              return (vertical ? q.top + q.height / 2 : q.left + q.width / 2) < centre;
            }).length;
            const rest = (order ?? ids).filter((id) => id !== me);
            const next = [...rest.slice(0, slot), me, ...rest.slice(slot)];
            if (next.join() !== (order ?? ids).join()) reorder(e.currentTarget, next);
          },
          onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
            const p = press.current;
            if (!p) return;
            clearTimeout(p.timer);
            if (!p.active) return void (press.current = null);
            swallow.current = true;
            if (pull && p.detached) {
              pull.drop(e.screenX, e.screenY, e.currentTarget);
              setSaid("El reproductor es ahora un widget. Acércalo a la barra para devolverlo.");
              return finish(e.currentTarget, false, true);
            }
            if (pull && p.pulling) pull.stretch(null, e.currentTarget);
            finish(e.currentTarget, true);
          },
          onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
            const p = press.current;
            if (!p) return;
            if (pull && p.detached) {
              pull.drop(p.sx, p.sy, e.currentTarget);
              return finish(e.currentTarget, false, true);
            }
            if (pull && p.pulling) pull.stretch(null, e.currentTarget);
            finish(e.currentTarget, false);
          },
          onLostPointerCapture: (e: React.PointerEvent<HTMLElement>) => {
            const p = press.current;
            if (!p?.active) return;
            if (pull && p.detached) {
              pull.drop(p.sx, p.sy, e.currentTarget);
              return finish(e.currentTarget, false, true);
            }
            if (pull && p.pulling) pull.stretch(null, e.currentTarget);
            finish(e.currentTarget, true);
          },
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.target !== e.currentTarget) return;
            const el = e.currentTarget;
            const now = order;
            if (e.key === " ") {
              e.preventDefault();
              if (now) finish(el, true);
              else lift(el, "keyboard");
            } else if (!now && e.shiftKey && !vertical && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
              e.preventDefault();
              nudge(e.key === "ArrowRight" ? 1 : -1);
            } else if (e.key === "Escape" && now) {
              e.preventDefault();
              finish(el, false);
            } else if (now && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
              const i = now.indexOf(me);
              const j = Math.min(now.length - 1, Math.max(0, i + step));
              if (i === j) return;
              const next = [...now];
              [next[i], next[j]] = [next[j], next[i]];
              reorder(el, next);
              setSaid(`${text.noun} ${placeText(next, me)}`);
            }
          },
          onBlur: (e: React.FocusEvent<HTMLElement>) => {
            if (order && !press.current && !e.currentTarget.contains(e.relatedTarget as Node)) finish(e.currentTarget, false);
          },
        };
  return { order: current, said, handlers, liftKeyboard: (el: HTMLElement) => save && lift(el, "keyboard") };
}

/**
 * 0.3.0-beta.3 · Widening the player: hold one of its edges and drag (outwards = wider). It follows the pointer at
 * once, with no wait, so it never competes with the long press that moves the player. A bar that hugs its content
 * stays centred, so it grows on both sides: the player widens twice the drag and its edge stays under the pointer.
 * Screen coordinates, because the window itself is re-placed while the bar grows. Double click on an edge
 * goes back to the normal size. With the keyboard: Shift+Right/Left in steps of 40 px. The width is saved; until
 * the saved settings come back the bar keeps the dragged one.
 */
function usePlayerResize(saved: number, room: React.RefObject<number>, shrink: React.RefObject<number>, factor: number, save?: (px: number) => void, text: MoveText = PLAYER_TEXT) {
  const most = text.id === "logo" ? LOGO_EXTRA_MAX : PLAYER_EXTRA_MAX;
  const [live, setLive] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  const drag = useRef<{ x: number; from: number; sign: number; moved: boolean } | null>(null);
  useEffect(() => {
    if (live != null && !drag.current && live === saved) setLive(null);
  }, [saved, live]);
  useEffect(() => {
    if (live == null || drag.current) return;
    const t = setTimeout(() => setLive(null), 4000);
    return () => clearTimeout(t);
  }, [live]);
  const extra = live ?? saved;
  // Never past the room the bar has now: dragging further would do nothing visible. reproductor-v4: dragging an
  // edge inwards makes it narrower than its normal size, down to the smallest player that still has its controls.
  const fit = (px: number) =>
    Math.round(Math.min(most, room.current ?? most, Math.max(-Math.min(PLAYER_SHRINK_MAX, shrink.current ?? PLAYER_SHRINK_MAX), px)));
  const tell = (px: number) => setSaid(px === 0 ? text.normal : px > 0 ? text.wider(px) : text.narrower(-px));
  const commit = (px: number) => {
    setLive(px);
    if (px !== saved) save?.(px);
    tell(px);
  };
  const nudge = (step: number) => save && commit(fit(fit(extra) + step * 40));
  const grip = (side: "start" | "end") => (
    <i
      key={side}
      className="nx-tb-grip"
      data-side={side}
      aria-hidden="true"
      title={text.grip}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* the pointer is already gone */
        }
        const from = fit(extra);
        drag.current = { x: e.screenX, from, sign: (side === "end" ? 1 : -1) * factor, moved: false };
        setLive(from);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = (e.screenX - d.x) * d.sign;
        if (Math.abs(dx) > 2) d.moved = true;
        setLive(fit(d.from + dx));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d) return;
        drag.current = null;
        commit(fit(d.from + (e.screenX - d.x) * d.sign));
      }}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        if (d) setLive(d.from);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        commit(0);
      }}
    />
  );
  return { extra, said, nudge, dragging: live != null && drag.current != null, grips: save ? [grip("start"), grip("end")] : null };
}

/** A module that throws shows a small error state; the rest of the bar keeps working. */
class ModuleBoundary extends React.Component<{ id: ModuleId; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    reportError("ui.module", error, { module: this.props.id });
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

// ───────── mockups-estilos-logo · the NexSpace logo (or the user's picture or GIF) ─────────

const LOGO_ERRORS: Record<string, string> = {
  "logo-format": "Formato no admitido: usa PNG, JPG, WebP o GIF",
  "logo-too-big": "La imagen pasa de 20 MB",
  "logo-many": "Suelta una sola imagen",
  "logo-missing": "No se encontró el archivo",
};
type DropState = "over" | "bad" | "busy" | null;

/**
 * Files dragged over NexDock: the host says where they are and whether it is one picture; the logo lights up when
 * they are over it («Suelta para usarla»). Let go there, NexSpace keeps a copy (the original is not touched).
 */
function useLogoDrop(bar: React.RefObject<HTMLElement | null>, on: boolean, save: (name: string) => void) {
  const [state, setState] = useState<DropState>(null);
  const [note, setNote] = useState("");
  const [bad, setBad] = useState(false);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => (setNote(""), setBad(false)), 4000);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    if (!on) return;
    const over = (x: number, y: number) => {
      const r = bar.current?.querySelector(".nx-tb-module[data-module='logo']")?.getBoundingClientRect();
      return !!r && x >= r.left - 10 && x <= r.right + 10 && y >= r.top - 14 && y <= r.bottom + 14;
    };
    const handle = (e: Event) => {
      const d = (e as CustomEvent).detail as { phase: string; x: number | null; y: number | null; ok: boolean; token: number };
      if (d.phase === "leave" || d.x == null || d.y == null) return setState(null);
      const hit = over(d.x, d.y);
      if (d.phase === "over") return setState(hit ? (d.ok ? "over" : "bad") : null);
      if (!hit) {
        setState(null);
        setBad(true);
        return setNote("Suelta la imagen encima del logo");
      }
      setState("busy");
      invoke<string>("logo_take", { token: d.token })
        .then((name) => {
          saveRef.current(name);
          setBad(false);
          setNote("Imagen propia en el logo");
        })
        .catch((err) => (setBad(true), setNote(LOGO_ERRORS[String(err)] ?? "No se pudo usar la imagen")))
        .finally(() => setState(null));
    };
    // «Elegir imagen o GIF…» in the logo's menu: the host says how it went.
    const picked = (e: Event) => {
      const d = (e as CustomEvent).detail as { name?: string; error?: string };
      if (d.name) {
        saveRef.current(d.name);
        setBad(false);
        setNote("Imagen propia en el logo");
      } else if (d.error) {
        setBad(true);
        setNote(LOGO_ERRORS[d.error] ?? "No se pudo usar la imagen");
      }
    };
    addEventListener("nx-logo-drag", handle);
    addEventListener("nx-logo-picked", picked);
    return () => {
      removeEventListener("nx-logo-drag", handle);
      removeEventListener("nx-logo-picked", picked);
    };
  }, [on]);
  /** `alert`: a problem, shown on the lens too (a success is only said, it must not hide the new picture). */
  return { state, note, alert: bad ? note : "" };
}

/** The user's picture, read once from NexSpace's copy (a data URL). */
const logoCache = new Map<string, string>();
function useLogoImage(name: string | null, sample: boolean) {
  const [url, setUrl] = useState<string | null>(() => (name ? logoCache.get(name) ?? null : null));
  useEffect(() => {
    if (!name || sample) return setUrl(null);
    const hit = logoCache.get(name);
    if (hit) return setUrl(hit);
    let live = true;
    invoke<string>("logo_read", { name })
      .then((u) => {
        logoCache.clear();
        logoCache.set(name, u);
        if (live) setUrl(u);
      })
      .catch(() => live && setUrl(null));
    return () => void (live = false);
  }, [name, sample]);
  return url;
}

/** «Animación» of a GIF: still (first frame) unless always, or under the pointer; reduced motion keeps it still. */
function StillFrame({ src, focus }: { src: string; focus: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const c = cv.current;
      if (!c) return;
      const r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
      c.width = Math.max(1, Math.round(r.width * d));
      c.height = Math.max(1, Math.round(r.height * d));
      const g = c.getContext("2d");
      if (!g) return;
      // object-fit: cover, with the chosen framing.
      const k = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      const fx = focus === "left" ? 0 : focus === "right" ? 1 : 0.5, fy = focus === "top" ? 0 : focus === "bottom" ? 1 : 0.5;
      g.drawImage(img, (c.width - w) * fx, (c.height - h) * fy, w, h);
    };
    img.src = src;
  }, [src, focus]);
  return <canvas ref={cv} className="nx-tb-logo-img" aria-hidden="true" />;
}

/**
 * mockups-gif-adaptativo · «Automático»: a picture whose edges are dark (a GIF on black) shows only its light; a light
 * one keeps its colours with faded edges. Read once per picture from the first frame (a 40 × 12 copy).
 */
const edgeCache = new Map<string, "light" | "fade">();
function useAutoBlend(url: string | null, blend: TaskbarConfig["logoBlend"]) {
  const [found, setFound] = useState<"light" | "fade" | null>(() => (url ? edgeCache.get(url) ?? null : null));
  useEffect(() => {
    if (!url || blend !== "auto") return;
    const hit = edgeCache.get(url);
    if (hit) return setFound(hit);
    let live = true;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = 40;
      c.height = 12;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return;
      g.drawImage(img, 0, 0, 40, 12);
      const d = g.getImageData(0, 0, 40, 12).data;
      let sum = 0, n = 0;
      for (let y = 0; y < 12; y++)
        for (let x = 0; x < 40; x++) {
          if (y > 1 && y < 10 && x > 3 && x < 36) continue; // only the outer ring
          const i = (y * 40 + x) * 4;
          sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          n++;
        }
      const v = sum / n < 0.3 ? "light" : "fade";
      edgeCache.set(url, v);
      if (edgeCache.size > 8) edgeCache.delete(edgeCache.keys().next().value!);
      if (live) setFound(v);
    };
    img.src = url;
    return () => void (live = false);
  }, [url, blend]);
  if (!url) return undefined;
  return blend === "auto" ? found ?? "fade" : blend;
}

/**
 * The «Aura»: the picture's light spills into the glass around it. Not a blur of every frame: three colours (left,
 * middle, right, weighted by how bright each pixel is) a few times per second for a moving GIF, once when it is still.
 */
function useAura(box: React.RefObject<HTMLElement | null>, on: boolean, moving: boolean) {
  const aura = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!on) return;
    const c = document.createElement("canvas");
    c.width = 18;
    c.height = 6;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return;
    const sample = () => {
      const src = box.current?.querySelector<HTMLImageElement | HTMLCanvasElement>(".nx-tb-logo-img");
      const el = aura.current;
      if (!src || !el || document.visibilityState !== "visible") return;
      if (src instanceof HTMLImageElement && !src.complete) return;
      try {
        g.clearRect(0, 0, 18, 6);
        g.drawImage(src, 0, 0, 18, 6);
      } catch {
        return;
      }
      const d = g.getImageData(0, 0, 18, 6).data;
      for (let part = 0; part < 3; part++) {
        let r = 0, gr = 0, b = 0, w = 0;
        for (let y = 0; y < 6; y++)
          for (let x = part * 6; x < part * 6 + 6; x++) {
            const i = (y * 18 + x) * 4;
            const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
            const k = l * l; // the light counts, the black does not
            r += d[i] * k;
            gr += d[i + 1] * k;
            b += d[i + 2] * k;
            w += k;
          }
        const a = Math.min(0.85, w / 9);
        el.style.setProperty(`--a${part + 1}`, w > 0 ? `rgba(${Math.round(r / w)},${Math.round(gr / w)},${Math.round(b / w)},${a.toFixed(2)})` : "transparent");
      }
    };
    const first = setTimeout(sample, 120);
    const t = moving && !reducedMotion() ? setInterval(sample, 400) : undefined;
    return () => {
      clearTimeout(first);
      if (t) clearInterval(t);
    };
  }, [on, moving, box]);
  return aura;
}

function LogoModule({ config, run, drop, note, wide, sample }: { config: TaskbarConfig; run: Run; drop: DropState; note: string; wide: boolean; sample: boolean }) {
  const custom = useLogoImage(config.logoImage, sample);
  const [hover, setHover] = useState(false);
  const animate = !reducedMotion() && (config.logoAnimate === "always" || (config.logoAnimate === "hover" && hover));
  const blend = useAutoBlend(custom, config.logoBlend);
  const lens = useRef<HTMLButtonElement>(null);
  const aura = useAura(lens, !!custom && blend === "light" && config.logoAura, animate);
  const open = () => {
    openOrganizer("containers");
    run(() => native("organize"));
  };
  const label = custom ? "Tu imagen: abrir el Espacio de trabajo" : "NexSpace: abrir el Espacio de trabajo";
  return (
    <>
    {custom && blend === "light" && config.logoAura && <span ref={aura} className="nx-tb-logo-aura" aria-hidden="true" />}
    <button
      ref={lens}
      type="button"
      className="nx-tb-logo"
      data-custom={custom ? "true" : undefined}
      data-blend={blend}
      data-focus={config.logoFocus}
      aria-label={label}
      title={note || label}
      onClick={open}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      {custom && blend === "light" && (
        // Only the light: the brightness becomes the opacity (the black of a GIF turns into glass), on any style.
        <svg className="nx-tb-logo-fx" width="0" height="0" aria-hidden="true" focusable="false">
          <filter id="nx-logo-light" colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values="1.15 0 0 0 0  0 1.15 0 0 0  0 0 1.15 0 0  0.9 1.2 0.5 0 -0.04" />
          </filter>
        </svg>
      )}
      {custom ? (
        animate ? <img className="nx-tb-logo-img" src={custom} alt="" draggable={false} /> : <StillFrame src={custom} focus={config.logoFocus} />
      ) : (
        <>
          <img className="nx-tb-logo-mark" src={nexspaceLogo} alt="" draggable={false} />
          {wide && <span className="nx-tb-logo-word">NexSpace</span>}
        </>
      )}
      {drop && (
        <span className="nx-tb-logo-drop" aria-hidden="true">
          {drop === "bad" ? <CircleAlert /> : <ImagePlus />}
          <span>{drop === "bad" ? "Solo una imagen o GIF" : drop === "busy" ? "Guardando…" : "Suelta para usarla"}</span>
        </span>
      )}
      {note && !drop && (
        <span className="nx-tb-logo-note" aria-hidden="true">
          <span>{note}</span>
        </span>
      )}
    </button>
    </>
  );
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
      {variant === "full" && (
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
export function MediaModule({ media, images, art: mode, variant, vertical, run, material, expanded = false }: { media: MediaState; images: Record<string, string>; art: MediaArt; variant: Variant; vertical: boolean; run: Run; /** Material of the active style (default: read from the page). */ material?: PlayerMaterial; /** Widened enough to show the whole title and the album too. */ expanded?: boolean }) {
  const art = media.state === "session" && media.art ? images["art:" + media.art] : undefined;
  // The track is tinted with the colour of its cover, mixed with the style's own colours (ui/liquid.css).
  const tone = useCoverTone(art);
  const info = useCoverInfo(mode === "cover" && !vertical ? art : undefined);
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
  // 0.3.0-beta.3 · «Fondo»: the cover seen through the style's material (cropped where it has detail, faded into the
  // glass, tinted toward the style, a soft glow of its colour); the controls sit in a glass lens.
  const paint = cover && art ? coverPaint(info, material ?? materialFromPage()) : undefined;
  const vars: Record<string, string> = {};
  if (tone) vars["--tb-tone"] = tone;
  if (paint) Object.assign(vars, { "--pl-tint": String(paint.tint), "--pl-ring": paint.ring, "--pl-song": paint.song, "--pl-focus": paint.focus + "%", "--pl-keep": Math.round(paint.keep * 100) + "%" });
  const second = [media.artist, expanded ? media.album : ""].filter(Boolean).join(" · ") || media.source;
  return (
    <div className="nx-tb-row nx-tb-media" data-status={media.status} data-art={cover ? "cover" : "thumbnail"} data-image={!!art} data-tone={tone ? "cover" : "style"} data-material={paint ? (material ?? materialFromPage()) : undefined} style={vars as React.CSSProperties} role="group" aria-label={"Reproducción: " + full}>
      {paint && (
        <span className="nx-tb-cover" aria-hidden="true">
          <i className="nx-pl-glow" />
          <span className="nx-pl-img"><img key={media.art} src={art} alt="" draggable={false} /></span>
          <i className="nx-pl-grade" />
          <i className="nx-pl-scrim" />
          <i className="nx-pl-sheen" />
        </span>
      )}
      <span className="nx-tb-art" title={media.source}>{art ? <img key={media.art} src={art} alt="" draggable={false} /> : <Music />}</span>
      {variant === "full" && !vertical && (
        <span className="nx-tb-meta" title={full}>
          <b>{media.title || "Sin título"}</b>
          <small>{second}</small>
        </span>
      )}
      <span className="nx-tb-ctrl">
      {variant === "full" && (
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
      {(!vertical || variant === "full") && (
        <button type="button" className="nx-tb-btn" aria-label="Siguiente" title="Siguiente" disabled={!media.can.next} onClick={() => run(() => taskbarCall("media", { action: "next" }))}>
          <SkipForward />
        </button>
      )}
      </span>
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

/** «11:03 p. m.» → ["11:03", "p. m."]; a 24-hour time stays whole. */
export const splitTime = (time: string): [string, string] => {
  const m = /^(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?)\s*(.*)$/.exec(time.trim());
  return m ? [m[1], m[2]] : [time, ""];
};
/** «vie. 11» for the column; the full date stays in the tooltip and the accessible name. */
const shortDate = (d: Date) => d.toLocaleDateString("es", { weekday: "short", day: "numeric" }).replace(",", "");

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
      {vertical ? (
        // A column is narrow: the time on two lines (hour, then a. m./p. m.) and, if the date is on, a short date.
        <time dateTime={now.toISOString()} className="nx-tb-time">
          <b>{splitTime(parts.time)[0]}</b>
          {splitTime(parts.time)[1] && <small>{splitTime(parts.time)[1]}</small>}
        </time>
      ) : (
        <time dateTime={now.toISOString()} className="nx-tb-time">{parts.time}</time>
      )}
      {showDate && <span className="nx-tb-date">{vertical ? shortDate(now) : parts.date}</span>}
    </button>
  );
});
