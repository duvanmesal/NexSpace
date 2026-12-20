import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDownToLine, LayoutGrid, Move, Music, Pause, Play, Shapes, SkipBack, SkipForward } from "lucide-react";
import { DEFAULT_UI, request, type Manifest } from "../bridge";
import { systemDark, useAppearance } from "../ui/appearance";
import { useShell } from "../ui/primitives";
import { normalizeLook } from "../engine/look";
import { songKey } from "../engine/lyrics";
import { WIDGET_KINDS, type WidgetKind } from "../engine/taskbar";
import { playerMaterial } from "./cover";
import { useCoverTone } from "./Obsidian";
import { Lyrics, SongProgress } from "./Lyrics";
import { taskbarCall, useTaskbar, type MediaState } from "./useTaskbar";
import { BarWaves, waveColors } from "./Waves";
import { playerWidget, WIDGET_GLASS } from "./widget";
import { Back, Item, Sub, Surface, menuKeys, onContext, useWidgetMenu } from "../widgets/menu";

/**
 * reproductor-v3 (approved 2026-12-12) · The player as its own widget, in a piece of glass of its own whose two long
 * edges move with the song. Dragging it moves the window; let go close to NexDock, it goes back into the bar. The
 * arrow keys move it too (Mayús: further), and closing it docks it.
 *
 * reproductor-v4 (approved 2026-12-13) · six forms, all with the synced lyrics of the song, and the way back: NexDock
 * opens a gap where it will go and the widget shrinks into it (its window glides there), then hides in the same moment
 * the player appears in the bar.
 *
 * widgets-v2 (approved 2026-12-17) · calm: one tinted plane (the wallpaper's colours when they are on), controls only
 * on hover or keyboard focus, the progress as a hairline at the bottom edge, no blurred cover behind, no spinning disc
 * and no return button. It goes back to the bar by dragging it there or from its right-click menu (Forma, Devolver a
 * la barra, Mover con el teclado). «Disco» is now «Portada»: the whole cover with the title over a shade.
 */
export function PlayerWidget() {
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
  const ui = data?.ui ?? DEFAULT_UI;
  // widgets-v2 · the widget takes the wallpaper's colours too when «Colores del fondo de pantalla» is on.
  useAppearance(data?.ui, { kind: "dock" }, undefined, true);
  const look = normalizeLook(ui.look, ui);
  const config = look.taskbar;
  const kind: WidgetKind = config.widgetKind;
  const mat = playerMaterial(look, systemDark());
  const live = useTaskbar();
  const glass = useRef<HTMLElement>(null);
  const media = live.media;
  const cover = media.state === "session" && media.art ? live.images["art:" + media.art] : undefined;
  const tone = useCoverTone(cover);
  const liquid = useRootPointer();
  const menu = useWidgetMenu("Reproductor");

  // The lyrics of each new song (NexCore reads the song from the session itself).
  const key = media.state === "session" ? songKey(media.title, media.artist) : "";
  useEffect(() => {
    if (!key || !config.lyrics) return;
    const t = setTimeout(() => void taskbarCall("lyrics", { path: config.lyricsFolder ?? undefined, action: config.lyricsSource }).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [key, config.lyrics, config.lyricsFolder, config.lyricsSource]);

  // «Mover con el teclado» (from the menu): the widget takes the keyboard and says how, until Intro, Esc or a while.
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!moving) return;
    glass.current?.focus();
    const t = setTimeout(() => setMoving(false), 9000);
    return () => clearTimeout(t);
  }, [moving]);

  // Dragging: the window follows the pointer in screen coordinates (the window moves under it).
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean; frame: number; at: { x: number; y: number } } | null>(null);
  const absorbing = useRef(false);
  const absorbedAt = useRef(0);
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || absorbing.current || (e.target as Element).closest("button")) return;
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
        void playerWidget("move", d.at).catch(() => {});
      });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) {
      cancelAnimationFrame(d.frame);
      void playerWidget("end", d.at).catch(() => {});
    } else if (d) void playerWidget("kind").catch(() => {}); // a click (not a drag): the next form
  };
  // Keyboard: arrows move it; it is saved (or docked) a moment after the last step.
  const keyEnd = useRef(0);
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (menuKeys(menu, e)) return;
    if (moving && (e.key === "Enter" || e.key === "Escape")) {
      e.preventDefault();
      return setMoving(false);
    }
    if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
      e.preventDefault();
      return void playerWidget("kind").catch(() => {});
    }
    // ADR-032 · one cell of the grid per press (it snaps to it a moment later); Shift, four cells.
    const step = e.shiftKey ? 416 : 104;
    const v = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!v || e.target !== e.currentTarget) return;
    e.preventDefault();
    const at = { x: screenX + v[0], y: screenY + v[1] };
    void playerWidget("move", at).catch(() => {});
    clearTimeout(keyEnd.current);
    keyEnd.current = window.setTimeout(() => void playerWidget("end", { x: screenX, y: screenY }).catch(() => {}), 600);
  };

  // reproductor-v4 · back into the bar: shrink towards the gap NexDock opened, gliding the window there.
  useEffect(() => {
    const on = (e: Event) => {
      const m = (e as CustomEvent).detail;
      if (m?.t !== "absorb" || absorbing.current || !glass.current) return;
      absorbing.current = true;
      absorbedAt.current = Date.now();
      drag.current = null;
      void absorb(glass.current, { x: m.x, y: m.y, w: m.w, h: m.h }).finally(() => (absorbing.current = false));
    };
    addEventListener("nx-player", on);
    return () => removeEventListener("nx-player", on);
  }, []);

  // «Devolver a la barra»: NexDock answers with «absorb»; if it does not (reloading), the widget docks without the animation.
  const dock = () => {
    void playerWidget("dock").catch(() => {});
    const asked = Date.now();
    setTimeout(() => void (absorbedAt.current >= asked || playerWidget("absorbed").catch(() => {})), 2000);
  };
  // A form from the menu: NexDock saves it (the widget cannot save settings).
  const pickKind = (to: WidgetKind) => void playerWidget("kind", { x: WIDGET_KINDS.indexOf(to), y: 0 }).catch(() => {});

  const playing = media.state === "session" && media.status === "playing";
  const g = WIDGET_GLASS[kind];
  // Nothing found: say where it was looked for, and what would find it (the widget cannot change settings itself).
  const none =
    config.lyricsSource === "web"
      ? config.lyricsFolder
        ? "No hay letra sincronizada de esta canción ni en tu carpeta de letras ni en LRCLIB."
        : "No hay letra sincronizada de esta canción en LRCLIB. Puedes añadir un archivo .lrc en una carpeta de letras."
      : config.lyricsFolder
        ? "No hay un archivo .lrc de esta canción en tu carpeta de letras. Para buscarla también en internet, elige «Automático» en Ajustes › NexDock."
        : "Con «Solo archivos .lrc» hace falta una carpeta de letras. Elígela o cambia a «Automático» en Ajustes › NexDock.";
  return (
    <>
      <nav
        ref={glass}
        className="nx-calm nx-pw nx-card glass"
        data-kind={kind}
        data-lyrics={config.lyrics ? "true" : undefined}
        data-material={mat}
        data-agent={live.agent}
        data-playing={playing ? "true" : undefined}
        data-moving={moving ? "true" : undefined}
        aria-label={`Reproductor, forma ${KIND_NAMES[kind]}`}
        aria-roledescription="widget"
        title="Clic: cambiar de forma · clic derecho: más opciones · arrástralo para moverlo · acércalo a NexDock para devolverlo a la barra"
        tabIndex={0}
        style={{ ["--cw-r" as string]: g.r + "px" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          if (drag.current && !drag.current.moved) drag.current = null; // a cancelled press is not a click
          onPointerUp();
        }}
        onKeyDown={onKeyDown}
        onContextMenu={onContext(menu)}
      >
        <Body kind={kind} media={media} cover={cover} run={sh.run} lyricsOn={config.lyrics} live={live} none={none} />
        {moving && (
          <span className="nx-cw-tip" role="status">
            Flechas: de celda en celda · Mayús: más lejos · Intro: listo
          </span>
        )}
      </nav>
      <Surface menu={menu} label="Reproductor">
        {menu.view === "form" ? (
          <>
            <Back text="Forma" menu={menu} />
            <div className="nx-sep" />
            {WIDGET_KINDS.map((k) => (
              <Item key={k} menu={menu} icon={<Shapes />} text={KIND_NAMES[k]} checked={k === kind} onClick={() => k !== kind && pickKind(k)} />
            ))}
          </>
        ) : (
          <>
            <Sub menu={menu} icon={<Shapes />} text="Forma" hint={KIND_NAMES[kind]} view="form" />
            <Item menu={menu} icon={<ArrowDownToLine />} text="Devolver a la barra" onClick={dock} />
            <Item menu={menu} icon={<LayoutGrid />} text="Organizar el escritorio…" onClick={() => void invoke("surface", { op: "arrange", profile: null, category: null, anchor: null, payload: null }).catch(() => {})} />
            <Item menu={menu} icon={<Move />} text="Mover con el teclado" onClick={() => setMoving(true)} />
          </>
        )}
      </Surface>
      <BarWaves
        bar={glass}
        level={config.waves}
        material={mat}
        colors={waveColors(mat, tone)}
        playing={playing}
        edge="top"
        inner={0.75}
        source={() => {
          const r = glass.current?.getBoundingClientRect();
          return r ? { at: r.width / 2, half: Math.min(130, r.width / 2.6) } : null;
        }}
        liquid={liquid}
        lens=".nx-pw button"
      />
    </>
  );
}

export const KIND_NAMES: Record<WidgetKind, string> = { actual: "Actual", pill: "Píldora", card: "Tarjeta", lyrics: "Letra", disc: "Portada", column: "Columna" };

/** The six forms (mock v2): the same session, controls and cover, laid out for their size. */
function Body({ kind, media, cover, run, lyricsOn, live, none }: {
  kind: WidgetKind; media: MediaState; cover?: string; run: (f: () => Promise<unknown>) => void; lyricsOn: boolean;
  live: ReturnType<typeof useTaskbar>; none: string;
}) {
  const session = media.state === "session" ? media : null;
  const title = session?.title || (media.state === "session" ? "Sin título" : "Sin reproducción");
  const artist = session?.artist || session?.source || "";
  const full = session ? `${title}${artist ? " — " + artist : ""}` : undefined;
  const art = <span className="nx-cw-cov">{cover ? <img src={cover} alt="" draggable={false} /> : <Music aria-hidden="true" />}</span>;
  const meta = (
    <span className="nx-cw-t" title={full}>
      <b className="nx-cw-ell">{title}</b>
      {artist && <span className="nx-cw-dim nx-cw-ell">{artist}</span>}
    </span>
  );
  const lyrics = (mode: "strip" | "one" | "stage" | "column", fallback?: string) => (
    <Lyrics mode={mode} enabled={lyricsOn} lyrics={live.lyrics} media={media} timeline={live.timeline} none={none} fallback={fallback} />
  );
  const ctl = (only = false) => <Controls media={media} run={run} only={only} />;
  const progress = <SongProgress timeline={live.timeline} times={kind === "lyrics"} />;
  const label = session ? `Reproducción: ${title}${artist ? ", de " + artist : ""}` : "Sin reproducción";
  const group = (children: React.ReactNode) => (
    <div role="group" aria-label={label} style={{ display: "contents" }}>
      {children}
    </div>
  );
  switch (kind) {
    case "actual":
      return group(
        <>
          {art}
          <div className="nx-pw-col">
            <div className="nx-pw-top">
              {meta}
              {ctl()}
            </div>
            {lyricsOn && lyrics("strip")}
          </div>
          {progress}
        </>,
      );
    case "pill":
      return group(
        <>
          {art}
          {/* The song's name on top; the line being sung, small, under it (the artist when there are no lyrics). */}
          <span className="nx-cw-t" title={full}>
            <b className="nx-cw-ell">{title}</b>
            {lyrics("one", session ? artist : "")}
          </span>
          {ctl(true)}
          {progress}
        </>,
      );
    case "card":
      return group(
        <>
          <div className="nx-pw-art">
            {art}
            {ctl()}
          </div>
          {meta}
          {lyricsOn && lyrics("strip")}
          {progress}
        </>,
      );
    case "lyrics":
      return group(
        <>
          <header className="nx-pw-head">
            {art}
            <span className="nx-cw-t nx-cw-dim nx-cw-ell" title={full}>
              <b>{title}</b>
              {artist ? "  " + artist : ""}
            </span>
            {ctl()}
          </header>
          {lyrics("stage")}
          {progress}
        </>,
      );
    case "disc":
      return group(
        <>
          {art}
          <div className="nx-pw-scrim" title={full}>
            <b className="nx-cw-ell">{title}</b>
            {lyrics("one", session ? artist : "")}
          </div>
          {ctl()}
          {progress}
        </>,
      );
    case "column":
      return group(
        <>
          {art}
          {meta}
          {ctl()}
          {lyrics("column")}
          {progress}
        </>,
      );
  }
}

function Controls({ media, run, only }: { media: MediaState; run: (f: () => Promise<unknown>) => void; only: boolean }) {
  const s = media.state === "session" ? media : null;
  const playing = s?.status === "playing";
  const canToggle = !!s && (s.can.toggle || (playing ? s.can.pause : s.can.play));
  const call = (action: string) => run(() => taskbarCall("media", { action }));
  return (
    <span className="nx-cw-ctl">
      {!only && (
        <button type="button" aria-label="Anterior" title="Anterior" disabled={!s?.can.previous} onClick={() => call("previous")}>
          <SkipBack />
        </button>
      )}
      <button type="button" className="nx-cw-play" aria-label={playing ? "Pausar" : "Reproducir"} title={playing ? "Pausar" : "Reproducir"} disabled={!canToggle} onClick={() => call("toggle")}>
        {playing ? <Pause /> : <Play />}
      </button>
      <button type="button" aria-label="Siguiente" title="Siguiente" disabled={!s?.can.next} onClick={() => call("next")}>
        <SkipForward />
      </button>
    </span>
  );
}

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const reducedMotion = () => document.documentElement.dataset.motion === "reduced" || (document.documentElement.dataset.motion !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);

/**
 * The way back (mock v4, «Se traga»): the content fades in 150 ms; the glass shrinks to the size of the player's gap
 * (only `transform`) while the window glides so that its centre reaches the gap's centre, in 440 ms. Then the window
 * hides and NexDock shows the player there. With reduced motion it only fades (120 ms).
 */
async function absorb(nav: HTMLElement, to: { x: number; y: number; w: number; h: number }) {
  const root = document.documentElement;
  const r = nav.getBoundingClientRect();
  const win0 = { x: screenX, y: screenY };
  const c0 = { x: win0.x + r.left + r.width / 2, y: win0.y + r.top + r.height / 2 };
  const c1 = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  root.dataset.absorbing = "true";
  const done = () => {
    void playerWidget("absorbed").catch(() => {});
    // The window is hidden now: back to normal for the next time it is shown.
    setTimeout(() => {
      nav.style.transform = nav.style.opacity = nav.style.transition = "";
      delete root.dataset.absorbing;
    }, 250);
  };
  if (reducedMotion()) {
    nav.style.transition = "opacity 120ms linear";
    nav.style.opacity = "0";
    await new Promise((ok) => setTimeout(ok, 130));
    return done();
  }
  const sx1 = Math.max(0.05, to.w / r.width), sy1 = Math.max(0.05, to.h / r.height);
  const t0 = performance.now();
  await new Promise<void>((ok) => {
    let last = "";
    const frame = () => {
      const e = performance.now() - t0;
      const s = ease(clamp01((e - 60) / 320)), m = ease(clamp01((e - 60) / 380));
      nav.style.transform = `scale(${1 + (sx1 - 1) * s}, ${1 + (sy1 - 1) * s})`;
      const at = { x: Math.round(c0.x + (c1.x - c0.x) * m - (c0.x - win0.x)), y: Math.round(c0.y + (c1.y - c0.y) * m - (c0.y - win0.y)) };
      const k = at.x + "," + at.y;
      if (k !== last) {
        last = k;
        void playerWidget("glide", at).catch(() => {});
      }
      if (e >= 440) return ok();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  done();
}

function useRootPointer() {
  const read = () => document.documentElement.dataset.pointer === "liquid";
  const [on, setOn] = useState(read);
  useEffect(() => {
    const watch = new MutationObserver(() => setOn(read()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-pointer"] });
    return () => watch.disconnect();
  }, []);
  return on;
}
