/**
 * Espacio de trabajo › Registros (plan R2, docs/phase-4/PLAN_REGISTROS_Y_REPORTES.md). Lists the common log of
 * NexSpace, newest first, with filters, live mode, pause and the details of one line. It only reads: the host keeps the
 * file, removes paths and e-mail addresses, and nothing leaves the computer.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Copy, FolderOpen, MessageSquareWarning, Pause, Play, Search, X } from "lucide-react";
import {
  LEVELS,
  PARTS,
  clock,
  filterLines,
  lineKey,
  lineText,
  mergeLines,
  parseLines,
  partOf,
  type LogLevel,
  type LogLine,
  type LogPart,
} from "../engine/logs";
import type { useShell } from "./primitives";
import type { Look } from "../engine/look";
import type { UiFacts } from "../engine/diagnostics";
import { ReportPanel } from "./ReportPanel";

type Read = { lines: string[]; last: number; gap: boolean; now: number; verboseUntil: number | "always"; folder: boolean };
type Shell = ReturnType<typeof useShell>;

const ROW = 30;
const POLL_MS = 1000;
const PART_NAME = Object.fromEntries(PARTS.map((p) => [p.id, p.name])) as Record<LogPart, string>;
const LEVEL_NAME = Object.fromEntries(LEVELS.map((l) => [l.id, l.short])) as Record<LogLevel, string>;

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

export function LogsTab({ sh, look, ui }: { sh: Shell; look: Look; ui: UiFacts }) {
  const [reporting, setReporting] = useState(false);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [levels, setLevels] = useState<Set<LogLevel>>(() => new Set(["error", "warn", "info", "debug"]));
  const [parts, setParts] = useState<Set<LogPart>>(() => new Set(PARTS.map((p) => p.id)));
  const [text, setText] = useState("");
  const [paused, setPaused] = useState(false);
  const [pending, setPending] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [verbose, setVerbose] = useState<number | "always">(0);
  const [now, setNow] = useState(Date.now());
  const [folder, setFolder] = useState(false);
  const [reload, setReload] = useState(0);
  const pausedRef = useRef(false);
  const held = useRef<LogLine[]>([]);

  // First the end of the files, then every second the new lines of this run (only while the window is visible).
  useEffect(() => {
    let live = true;
    let last = 0;
    let timer = 0;
    const status = (r: Read) => {
      setVerbose(r.verboseUntil);
      setNow(r.now);
      setFolder(r.folder);
    };
    const load = async () => {
      const r = await invoke<Read>("logs_read", { after: null });
      if (!live) return;
      last = r.last;
      held.current = [];
      setPending(0);
      setLines(parseLines(r.lines));
      status(r);
      setLoaded(true);
      setFailed(false);
    };
    const poll = async () => {
      if (!live) return;
      if (!document.hidden) {
        try {
          const r = await invoke<Read>("logs_read", { after: last });
          if (!live) return;
          if (r.gap) await load();
          else {
            last = r.last;
            status(r);
            const fresh = parseLines(r.lines);
            if (fresh.length && pausedRef.current) {
              held.current = mergeLines(held.current, fresh);
              setPending(held.current.length);
            } else if (fresh.length) setLines((have) => mergeLines(have, fresh));
          }
        } catch {
          /* the next tick tries again */
        }
      }
      if (live) timer = window.setTimeout(poll, POLL_MS);
    };
    load()
      .catch(() => live && setFailed(true))
      .finally(() => {
        if (live) timer = window.setTimeout(poll, POLL_MS);
      });
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [reload]);

  const togglePause = () => {
    const next = !paused;
    pausedRef.current = next;
    setPaused(next);
    if (!next && held.current.length) {
      const add = held.current;
      held.current = [];
      setPending(0);
      setLines((have) => mergeLines(have, add));
    }
  };

  const base = useMemo(() => filterLines(lines, { levels: new Set(LEVELS.map((l) => l.id)), parts, text }), [lines, parts, text]);
  const counts = useMemo(() => {
    const c: Record<LogLevel, number> = { error: 0, warn: 0, info: 0, debug: 0 };
    for (const l of base) c[l.lvl]++;
    return c;
  }, [base]);
  // Newest first.
  const view = useMemo(() => base.filter((l) => levels.has(l.lvl)).reverse(), [base, levels]);
  const index = selected === undefined ? -1 : view.findIndex((l) => lineKey(l) === selected);
  const current = index >= 0 ? view[index] : undefined;

  // ── Virtual list ──
  const list = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(320);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight || 320));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded]);
  // Reading older lines while new ones arrive on top: the list keeps what is under the eyes where it was.
  const top = view[0] ? lineKey(view[0]) : "";
  const before = useRef({ top, length: view.length });
  useLayoutEffect(() => {
    const el = list.current;
    const was = before.current;
    before.current = { top, length: view.length };
    if (!el || !was.top || was.top === top || el.scrollTop <= 0) return;
    const shift = view.findIndex((l) => lineKey(l) === was.top);
    if (shift > 0) {
      el.scrollTop += shift * ROW;
      setScroll(el.scrollTop);
    }
  }, [top, view]);

  const visible = Math.ceil(height / ROW);
  const first = Math.max(0, Math.floor(scroll / ROW) - 6);
  const lastRow = Math.min(view.length, first + visible + 12);

  const select = (i: number) => {
    if (!view.length) return;
    const at = Math.max(0, Math.min(view.length - 1, i));
    setSelected(lineKey(view[at]));
    const el = list.current;
    if (!el) return;
    if (at * ROW < el.scrollTop) el.scrollTop = at * ROW;
    else if ((at + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (at + 1) * ROW - el.clientHeight;
  };

  const copy = (what: LogLine[], label: string) =>
    sh.run(async () => {
      await copyText(what.map(lineText).join("\r\n"));
      sh.toast(label);
    });

  const onKey = (e: React.KeyboardEvent) => {
    const page = Math.max(1, visible - 1);
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, PageDown: index + page, PageUp: index - page, Home: 0, End: view.length - 1 };
    if (e.key in moves) {
      e.preventDefault();
      select(index < 0 && (e.key === "ArrowDown" || e.key === "ArrowUp") ? 0 : moves[e.key]);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && current) {
      e.preventDefault();
      copy([current], "Línea copiada");
    } else if (e.key === "Escape" && current) {
      setSelected(undefined);
    }
  };

  const toggle = <T,>(set: Set<T>, value: T, apply: (s: Set<T>) => void) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    apply(next);
  };

  const verboseOn = verbose === "always" || verbose > now;
  const setDetail = (minutes: number) =>
    sh.run(async () => {
      const until = await invoke<number | "always">("logs_verbose", { minutes });
      setVerbose(until);
      setNow(Date.now());
    });
  const until = typeof verbose === "number" && verbose > now ? new Intl.DateTimeFormat("es", { timeStyle: "short" }).format(new Date(verbose)) : "";

  if (reporting)
    return (
      <div className="nx-logs">
        <ReportPanel sh={sh} look={look} ui={ui} onClose={() => setReporting(false)} />
      </div>
    );

  return (
    <div className="nx-logs">
      <div className="nx-logs-bar">
        <div className="nx-search" role="search" style={{ animation: "none", height: 38 }}>
          <Search aria-hidden="true" />
          <input
            value={text}
            maxLength={128}
            aria-label="Filtrar registros"
            placeholder="Filtrar por texto, evento o parte"
            onChange={(e) => setText(e.target.value)}
          />
          {text && (
            <button type="button" className="nx-tool" aria-label="Borrar filtro" onClick={() => setText("")}>
              <X />
            </button>
          )}
        </div>
        <button type="button" className="nx-btn" id="nx-logs-pause" aria-pressed={paused} onClick={togglePause}>
          {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          {paused ? (pending ? `Reanudar (${pending} nuevas)` : "Reanudar") : "Pausar"}
        </button>
        <button type="button" className="nx-btn" disabled={!view.length} onClick={() => copy(view.slice(0, 2000).reverse(), `Copiadas ${Math.min(view.length, 2000)} líneas`)}>
          <Copy aria-hidden="true" />
          Copiar lo visible
        </button>
        <button type="button" className="nx-btn" disabled={!folder} onClick={() => sh.run(() => invoke("logs_folder"))}>
          <FolderOpen aria-hidden="true" />
          Abrir carpeta
        </button>
        <button type="button" className="nx-btn primary" id="nx-logs-report" onClick={() => setReporting(true)}>
          <MessageSquareWarning aria-hidden="true" />
          Informar de un problema
        </button>
      </div>

      <div className="nx-logs-filters">
        <div className="nx-logs-chips" role="group" aria-label="Niveles">
          {LEVELS.map((l) => (
            <button key={l.id} type="button" className="nx-logs-chip" data-lvl={l.id} aria-pressed={levels.has(l.id)} onClick={() => toggle(levels, l.id, setLevels)}>
              <span className="nx-logs-dot" aria-hidden="true" />
              {l.name}
              <span className="nx-logs-count">{counts[l.id]}</span>
            </button>
          ))}
        </div>
        <div className="nx-logs-chips" role="group" aria-label="Partes de NexSpace">
          {PARTS.map((p) => (
            <button key={p.id} type="button" className="nx-logs-chip" aria-pressed={parts.has(p.id)} onClick={() => toggle(parts, p.id, setParts)}>
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {failed && (
        <p className="nx-note nx-warn" role="alert">
          No se pudieron leer los registros.{" "}
          <button type="button" className="nx-btn" onClick={() => setReload((n) => n + 1)}>
            Reintentar
          </button>
        </p>
      )}
      {!loaded && !failed && <p role="status">Leyendo registros…</p>}

      {loaded && (
        <div className="nx-logs-main">
          <div
            ref={list}
            className="nx-logs-list"
            role="listbox"
            tabIndex={0}
            aria-label="Registros, de lo más reciente a lo más antiguo"
            aria-activedescendant={index >= 0 ? `nx-log-${index}` : undefined}
            onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
            onKeyDown={onKey}
          >
            {view.length === 0 ? (
              <p className="nx-logs-empty">{lines.length ? "Ninguna línea coincide con los filtros." : "Todavía no hay nada registrado."}</p>
            ) : (
              <div className="nx-logs-space" style={{ height: view.length * ROW }}>
                {view.slice(first, lastRow).map((l, k) => {
                  const i = first + k;
                  return (
                    <div
                      key={lineKey(l)}
                      id={`nx-log-${i}`}
                      role="option"
                      aria-selected={i === index}
                      aria-setsize={view.length}
                      aria-posinset={i + 1}
                      className="nx-logs-row"
                      data-lvl={l.lvl}
                      style={{ transform: `translateY(${i * ROW}px)` }}
                      onClick={() => select(i)}
                    >
                      <time className="nx-logs-time" dateTime={l.t}>{clock(l.t)}</time>
                      <span className="nx-logs-lvl">{LEVEL_NAME[l.lvl]}</span>
                      <span className="nx-logs-part">{PART_NAME[partOf(l.src)]}</span>
                      <span className="nx-logs-ev">{l.ev}</span>
                      <span className="nx-logs-msg">{l.msg}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <section className="nx-logs-detail" aria-label="Detalle de la línea">
            {current ? (
              <>
                <dl>
                  <dt>Hora</dt>
                  <dd>{new Intl.DateTimeFormat("es", { dateStyle: "medium" }).format(new Date(current.t))} · {clock(current.t)}</dd>
                  <dt>Nivel</dt>
                  <dd data-lvl={current.lvl}>{LEVEL_NAME[current.lvl]}</dd>
                  <dt>Parte</dt>
                  <dd>{PART_NAME[partOf(current.src)]} ({current.src})</dd>
                  <dt>Evento</dt>
                  <dd>{current.ev}</dd>
                  {current.msg && (
                    <>
                      <dt>Mensaje</dt>
                      <dd>{current.msg}</dd>
                    </>
                  )}
                  {current.lost ? (
                    <>
                      <dt>Perdidas</dt>
                      <dd>Antes de esta línea se perdieron {current.lost} (la cola estaba llena).</dd>
                    </>
                  ) : null}
                </dl>
                {current.data !== undefined && <pre className="nx-logs-data">{JSON.stringify(current.data, null, 2)}</pre>}
                <button type="button" className="nx-btn" onClick={() => copy([current], "Línea copiada")}>
                  <Copy aria-hidden="true" />
                  Copiar línea
                </button>
              </>
            ) : (
              <p className="nx-note">Elige una línea para ver todos sus datos. Con el teclado: flechas para moverte y Ctrl+C para copiarla.</p>
            )}
          </section>
        </div>
      )}

      <div className="nx-logs-foot">
        <span className="nx-note" id="nx-logs-status">
          {view.length} de {lines.length} líneas · {paused ? `En pausa${pending ? `, ${pending} nuevas esperando` : ""}` : "En vivo"}
        </span>
        <span className="nx-logs-verbose">
          <span className="nx-note">
            {verbose === "always"
              ? "Registro detallado activo (NEXSPACE_LOG=debug)."
              : verboseOn
                ? `Registro detallado activo hasta las ${until}.`
                : "Registro detallado desactivado: no se guardan las líneas de Detalle."}
          </span>
          {verbose !== "always" && (
            <button type="button" className="nx-btn" id="nx-logs-verbose" onClick={() => setDetail(verboseOn ? 0 : 30)}>
              {verboseOn ? "Desactivar" : "Activar 30 min"}
            </button>
          )}
        </span>
      </div>
      <p className="nx-note nx-logs-privacy">
        Los registros se guardan solo en este equipo, 7 días como máximo, y no se envían a ningún sitio. NexSpace no escribe en ellos el
        contenido de tus archivos; si un error menciona una ruta o un correo, se sustituyen por &lt;ruta&gt; y &lt;correo&gt; antes de guardarlo.
      </p>
    </div>
  );
}
