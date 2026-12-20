import React, { useEffect, useRef, useState } from "react";
import { Music } from "lucide-react";
import { lineAt, lineEnd, positionAt, songKey, wordsLit, type LyricsState, type Timeline } from "../engine/lyrics";
import type { MediaState } from "./useTaskbar";

/**
 * reproductor-v4 (approved 2026-12-13) · The lyrics of the song in the player widget: the line being sung, its
 * words lighting up as they are sung, and (in the taller forms) the lines around it moving up on their own.
 * Not announced line by line (a screen reader would hear a stream of noise): the current line is readable text,
 * and the whole lyrics stay in the tooltip. With reduced motion the lines change without sliding.
 */
export type LyricsMode = "strip" | "one" | "three" | "stage" | "column" | "arc";

type Props = {
  mode: LyricsMode;
  enabled: boolean;
  lyrics: LyricsState | null;
  media: MediaState;
  timeline: Timeline | null;
  /** What to say when nothing was found: it depends on where the lyrics were looked for (see PlayerWidget). */
  none?: string;
  /** Text of the one-line forms when there is nothing to sing (default: title · artist). */
  fallback?: string;
};

/** Which line and how many of its words: re-rendered only when one of them changes (not every frame). */
function useSung(lines: [number, string][] | null, timeline: Timeline | null, length: number) {
  const [at, setAt] = useState({ i: -1, n: 0, p: 0 });
  const live = useRef({ lines, timeline, length });
  live.current = { lines, timeline, length };
  useEffect(() => {
    let timer = 0, last = "";
    const tick = () => {
      const { lines: L, timeline: t, length: len } = live.current;
      const p = positionAt(t, Date.now());
      const i = L ? lineAt(L, p) : -1;
      const n = L && i >= 0 ? wordsLit(L[i][1], L[i][0], lineEnd(L, i, len), p) : 0;
      const key = `${i}|${n}|${Math.floor(p)}`;
      if (key !== last) {
        last = key;
        setAt({ i, n, p });
      }
      // Its own clock, not the screen's: a word lights at most 50 ms late, and the bar only needs the seconds.
      timer = t?.playing ? window.setTimeout(tick, L ? 50 : 250) : 0;
    };
    tick();
    // Paused: one reading is enough; a new report from Windows (play, seek) starts it again.
    return () => clearTimeout(timer);
  }, [lines, timeline]);
  return at;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Progress of the song (bar and times), moved on by the same clock as the lyrics. */
export function SongProgress({ timeline, times = false }: { timeline: Timeline | null; times?: boolean }) {
  const { p } = useSung(null, timeline, timeline?.length ?? 0);
  const len = timeline?.length ?? 0;
  return (
    <span className="nx-ly-prog" aria-hidden="true">
      <span className="nx-ly-track">
        <i style={{ width: len > 0 ? `${Math.min(100, (p / len) * 100).toFixed(2)}%` : "0%" }} />
      </span>
      {times && (
        <span className="nx-ly-times">
          <span>{fmt(p)}</span>
          <span>{len > 0 ? fmt(len) : "--:--"}</span>
        </span>
      )}
    </span>
  );
}

function Words({ text, lit }: { text: string; lit: number }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <>
      {words.map((w, j) => (
        <React.Fragment key={j}>
          {j > 0 && " "}
          <span className="nx-ly-w" data-on={j < lit ? "true" : undefined}>
            {w}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

const Instrumental = () => (
  <span className="nx-ly-inst">
    <Music aria-hidden="true" />
    Instrumental
  </span>
);

export function Lyrics({ mode, enabled, lyrics, media, timeline, none = "No hay letra para esta canción.", fallback }: Props) {
  const session = media.state === "session" ? media : null;
  const key = session ? songKey(session.title, session.artist) : "";
  const mine = lyrics && lyrics.key === key ? lyrics : null;
  const lines = enabled && mine?.state === "synced" ? mine.lines : null;
  const sung = useSung(lines, timeline, timeline?.length ?? 0);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const multi = mode === "three" || mode === "stage" || mode === "column";
  // The current line sits at the same height of the box; the list slides under it.
  React.useLayoutEffect(() => {
    if (!multi || !lines || !list.current || !box.current) return;
    const row = list.current.children[Math.max(0, sung.i)] as HTMLElement | undefined;
    if (!row) return;
    const anchor = box.current.clientHeight * (mode === "stage" ? 0.5 : mode === "three" ? 0.44 : 0.36);
    setShift(Math.round(anchor - row.offsetTop - row.offsetHeight / 2));
  }, [sung.i, lines, multi, mode]);

  // Without lyrics: each form says why in its own space (or shows the song, where there is no room for a sentence).
  if (!lines) {
    const why = !enabled
      ? null
      : !session
        ? null
        : !mine || mine.state === "loading"
          ? "Buscando la letra…"
          : mine.state === "instrumental"
            ? "instrumental"
            : mine.state === "error"
              ? "No se pudo consultar la letra en línea."
              : mine.state === "plain"
                ? "Esta letra no tiene tiempos para seguirla."
                : none;
    const title = fallback ?? (session ? `${session.title || "Sin título"}${session.artist ? " · " + session.artist : ""}` : "Sin reproducción");
    if (mode === "one" || mode === "arc" || why == null)
      return (
        <div className="nx-ly" data-mode={mode} data-empty="true">
          {mode === "arc" ? <Arc text={why === "instrumental" ? "· instrumental ·" : title} lit={0} muted /> : <p className="nx-ly-c">{why === "instrumental" ? <Instrumental /> : title}</p>}
        </div>
      );
    return (
      <div className="nx-ly" data-mode={mode} data-empty="true" role="note">
        <p className="nx-ly-none">{why === "instrumental" ? <Instrumental /> : why}</p>
      </div>
    );
  }

  const i = sung.i;
  const current = i >= 0 ? lines[i][1] : "";
  const next = lines[i + 1]?.[1];
  const label = current || "Instrumental";
  if (mode === "strip" || mode === "one" || mode === "arc")
    return (
      <div className="nx-ly" data-mode={mode} title={lines.map((l) => l[1]).filter(Boolean).join("\n")}>
        {mode === "arc" ? (
          <Arc text={current || "· instrumental ·"} lit={current ? sung.n : 0} muted={!current} />
        ) : (
          <p className="nx-ly-c" key={i} aria-label={label}>
            <span className="nx-ly-mq" aria-hidden="true">{current ? <Words text={current} lit={sung.n} /> : <Instrumental />}</span>
          </p>
        )}
        {mode === "strip" && (
          <p className="nx-ly-n" key={"n" + i} aria-hidden="true">
            {next === undefined ? "" : next || "Instrumental"}
          </p>
        )}
      </div>
    );
  return (
    <div className="nx-ly" data-mode={mode} ref={box} title={lines.map((l) => l[1]).filter(Boolean).join("\n")}>
      <span className="nx-sr">{label}</span>
      <div className="nx-ly-list" ref={list} aria-hidden="true" style={{ transform: `translateY(${shift}px)` }}>
        {lines.map(([, text], j) => (
          <p key={j} className="nx-ly-ln" data-at={j === i ? "now" : j < i ? "past" : undefined}>
            {text ? j === i ? <Words text={text} lit={sung.n} /> : text : <Instrumental />}
          </p>
        ))}
      </div>
    </div>
  );
}

let arcs = 0;
/** The line around the top of the disc (an SVG text on an arc). */
function Arc({ text, lit, muted }: { text: string; lit: number; muted?: boolean }) {
  const id = useRef("nx-arc-" + ++arcs).current;
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <svg className="nx-ly-arc" viewBox="0 0 240 240" aria-label={text} role="img">
      <defs>
        <path id={id} d="M 30 130 A 90 90 0 0 1 210 130" />
      </defs>
      <text>
        <textPath href={"#" + id} startOffset="50%" textAnchor="middle">
          {muted ? (
            <tspan className="nx-ly-t">{text}</tspan>
          ) : (
            words.map((w, j) => (
              <tspan key={j} className="nx-ly-w" data-on={j < lit ? "true" : undefined}>
                {(j ? " " : "") + w}
              </tspan>
            ))
          )}
        </textPath>
      </text>
    </svg>
  );
}
