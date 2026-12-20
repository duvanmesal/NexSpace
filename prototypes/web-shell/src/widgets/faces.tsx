import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, FileText, Folder, FolderOpen, Pause, Pencil, Play, Plus, RotateCcw, SkipForward, Timer, Trash2 } from "lucide-react";
import { request, type Manifest, type Page, type Row } from "../bridge";
import { useShell } from "../ui/primitives";
import { presentName } from "../engine/labels";
import { Back, Item, Sub, Surface, type WidgetMenu } from "./menu";
import { deskWidget } from "./desk";
import {
  CPU_SAMPLES, MAX_NOTE, MAX_NOTES, dayCurve, dayHours, formatClock, freeSide, gigabytes, health, lastOpened, monthCells, notesOf, openedAgo, readNote, readsLarge,
  roundsDone, savedAgo, smooth, strip, tankLevel, timerSkip, timerStep, toggleTask, type Load, type NotePage, type TimerState,
} from "./model";

/**
 * ADR-034 (aprobado 2026-12-18) · Las cinco caras de los widgets: «la luz es el dato». Lo único que brilla en cada uno
 * es su dato (`--luz`); el vidrio, el filo y la tinta siguen siendo los del estilo elegido.
 */
export type Box = { w: number; h: number };
type Own = { own: Record<string, unknown>; save: (p: Record<string, unknown>) => void };
type Menus = { menu: WidgetMenu; common: React.ReactNode; sizeMenu: React.ReactNode };

const useGradientId = () => "nx" + useId().replace(/[^a-zA-Z0-9]/g, "");
const Stop = ({ at, color, a }: { at: number; color: string; a: number }) => <stop offset={at} style={{ stopColor: `var(${color})`, stopOpacity: a }} />;
/** Se vuelve a dibujar cada minuto, justo al cambiar, y al volver al widget (huso u hora cambiados). */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t = 0;
    const again = () => setNow(new Date());
    const tick = () => {
      again();
      t = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
    };
    t = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
    addEventListener("focus", again);
    return () => {
      clearTimeout(t);
      removeEventListener("focus", again);
    };
  }, []);
  return now;
}

// ───────── Reloj: la curva es el día entero y el punto, la hora que es ─────────
export function Clock({ shape, box }: { shape: string; box: Box }) {
  const now = useMinute();
  const f = formatClock(now);
  if (shape === "2x2") return <Dial now={now} />;
  const time = (
    <div className="nx-dw-time" role="timer" aria-live="off">
      {f.time}
      {f.half && <small>{f.half}</small>}
    </div>
  );
  if (shape === "2x1") return <div className="nx-dw-stack">{time}<div className="nx-dw-date">{f.brief}</div></div>;
  if (shape === "4x1")
    return (
      <>
        <DayCurve now={now} box={box} small />
        <div className="nx-dw-stack">{time}<div className="nx-dw-date">{f.date}</div></div>
      </>
    );
  const head = (
    <div className="nx-dw-chead">
      {time}
      <div className="nx-dw-date"><span>{f.weekday}</span><span className="nx-sr">, </span><br />{f.day}</div>
    </div>
  );
  if (shape === "4x3") return <>{head}<Month now={now} /></>;
  return <><DayCurve now={now} box={box} />{head}</>;
}
function DayCurve({ now, box, small }: { now: Date; box: Box; small?: boolean }) {
  const id = useGradientId();
  const { w, h } = box;
  const x0 = small ? Math.max(200, w * 0.5) : 0, x1 = small ? w - 18 : w;
  if (!w || x1 - x0 < 80) return null;
  const top = h * (small ? 0.25 : 0.585), base = h * (small ? 0.75 : 0.94);
  const x = (t: number) => x0 + (t / 24) * (x1 - x0), y = (t: number) => base - dayCurve(t) * (base - top);
  const at = dayHours(now);
  const line = (end: number) => {
    const p: string[] = [];
    for (let t = 0; t < end; t += 0.25) p.push(`${x(t).toFixed(1)},${y(t).toFixed(1)}`);
    return [...p, `${x(end).toFixed(1)},${y(end).toFixed(1)}`].join(" L");
  };
  return (
    <svg className="nx-dw-fx" width={w} height={h} aria-hidden="true">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x0} x2={Math.max(x(at), x0 + 1)} y1="0" y2="0">
          <Stop at={0} color="--luz" a={small ? 0.15 : 0.5} />
          <Stop at={1} color="--luz" a={1} />
        </linearGradient>
        <linearGradient id={id + "f"} x1="0" y1="0" x2="0" y2="1">
          <Stop at={0} color="--luz" a={0.3} />
          <Stop at={1} color="--luz2" a={0.06} />
        </linearGradient>
      </defs>
      {!small && <path d={`M${x(0)},${h} L${line(at)} L${x(at)},${h}Z`} fill={`url(#${id}f)`} />}
      <path className="nx-dw-trail" d={"M" + line(24)} />
      <path className="nx-dw-line" d={"M" + line(at)} stroke={`url(#${id})`} />
      <circle className="nx-dw-halo" cx={x(at)} cy={y(at)} r="9" />
      <circle className="nx-dw-dot" cx={x(at)} cy={y(at)} r="4.5" />
    </svg>
  );
}
function Dial({ now }: { now: Date }) {
  const f = formatClock(now);
  const line = (r0: number, r1: number, deg: number) => {
    const s = Math.sin((deg * Math.PI) / 180), c = Math.cos((deg * Math.PI) / 180);
    return { x1: 96 + r0 * s, y1: 96 - r0 * c, x2: 96 + r1 * s, y2: 96 - r1 * c };
  };
  const side = ({ right: [114, 100, "start"], left: [78, 100, "end"], bottom: [96, 142, "middle"], top: [96, 58, "middle"] } as const)[freeSide(now)];
  return (
    <svg className="nx-dw-dial" viewBox="0 0 192 192" role="img" aria-label={`${f.time}${f.half ? " " + f.half : ""}, ${f.date}`}>
      {Array.from({ length: 12 }, (_, i) => <line key={i} className="nx-dw-mark" data-main={i % 3 === 0 || undefined} {...line(i % 3 ? 74 : 68, 78, i * 30)} />)}
      <text x={side[0]} y={side[1]} textAnchor={side[2]}>{f.short}</text>
      <line className="nx-dw-hour" {...line(0, 40, ((now.getHours() % 12) + now.getMinutes() / 60) * 30)} />
      <line className="nx-dw-minute" {...line(0, 60, now.getMinutes() * 6)} />
      <circle className="nx-dw-pin" cx="96" cy="96" r="4.5" />
    </svg>
  );
}
const WEEK = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
function Month({ now }: { now: Date }) {
  const cells = monthCells(now);
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => Array.from({ length: 7 }, (_, d) => cells[i * 7 + d] ?? null));
  return (
    <table className="nx-dw-month" aria-label={new Intl.DateTimeFormat("es", { month: "long", year: "numeric" }).format(now)}>
      <thead><tr>{WEEK.map((n) => <th key={n} scope="col" abbr={n}>{n.slice(0, 2)}</th>)}</tr></thead>
      <tbody>
        {weeks.map((w, i) => (
          <tr key={i}>{w.map((d, k) => <td key={k} data-weekend={k > 4 || undefined} aria-current={d === now.getDate() ? "date" : undefined}>{d && <span>{d}</span>}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

// ───────── Temporizador: el widget es el depósito. Enfocarse lo vacía; descansar lo vuelve a llenar ─────────
const MINUTES = [15, 25, 50] as const;
export function FocusTimer({ own, save, menu, common, sizeMenu, shape, box }: Own & Menus & { shape: string; box: Box }) {
  const minutes = MINUTES.includes(own.minutes as 25) ? (own.minutes as number) : 25;
  const [task, setTask] = useState(typeof own.task === "string" ? own.task.slice(0, 80) : "");
  const [t, setT] = useState<TimerState>(() => ({ phase: "work", round: 1, running: false, left: minutes * 60000, total: minutes * 60000, endsAt: 0 }));
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!t.running) return;
    const i = window.setInterval(() => {
      setT((s) => timerStep(s, Date.now(), minutes));
      redraw((n) => n + 1);
    }, 500);
    return () => clearInterval(i);
  }, [t.running, minutes]);
  const left = t.running ? Math.max(0, t.endsAt - Date.now()) : t.left;
  const toggle = () =>
    setT((s) => (s.running ? { ...s, running: false, left: Math.max(0, s.endsAt - Date.now()) } : { ...s, running: true, endsAt: Date.now() + s.left }));
  const reset = (m = minutes) => setT({ phase: "work", round: 1, running: false, left: m * 60000, total: m * 60000, endsAt: 0 });
  const skip = () => setT((s) => timerSkip(s, Date.now(), minutes));
  const choose = (m: number) => {
    save({ minutes: m });
    reset(m);
  };
  const keep = () => {
    if (task !== (own.task ?? "")) save({ task });
  };
  // Segundos hacia arriba: «25:00» dura un segundo entero y solo se lee 00:00 cuando de verdad ha terminado.
  const s = Math.ceil(left / 1000);
  const clock = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const fresh = !t.running && t.phase === "work" && left === t.total;
  const ready = fresh && t.round === 1;
  const what = t.phase === "work" ? `Enfoque, ronda ${t.round} de 4` : t.phase === "long" ? "Descanso largo" : "Descanso";
  const skipText = t.phase === "work" ? "Pasar al descanso" : "Terminar el descanso";
  const done = roundsDone(t);
  const rounds = (
    <div className="nx-dw-rounds" role="img" aria-label={`${done} de 4 rondas hechas`}>
      {[1, 2, 3, 4].map((n) => <i key={n} data-at={n <= done ? "done" : n === t.round && t.phase === "work" ? "now" : undefined} />)}
    </div>
  );
  const name = t.phase === "work" ? (
    <input
      className="nx-dw-task nx-cw-ell"
      value={task}
      maxLength={80}
      placeholder="¿En qué te enfocas?"
      aria-label="En qué te enfocas"
      spellCheck={false}
      onChange={(e) => setTask(e.target.value)}
      onBlur={keep}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        e.currentTarget.blur();
        if (e.key === "Enter" && fresh) toggle();
      }}
    />
  ) : (
    <span className="nx-dw-task">{what}</span>
  );
  const chooser = (
    <div className="nx-dw-choose" role="group" aria-label="Duración del enfoque">
      {MINUTES.map((m) => <button key={m} type="button" aria-pressed={m === minutes} aria-label={`${m} minutos`} onClick={() => choose(m)}>{m}</button>)}
    </div>
  );
  const go = (
    <button type="button" className="nx-dw-btn nx-dw-go" aria-label={t.running ? "Pausar el temporizador" : "Iniciar el temporizador"} onClick={toggle}>
      {t.running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
    </button>
  );
  const digits = <b className="nx-dw-count" role="timer" aria-live="off" data-paused={(!t.running && !fresh) || undefined}>{clock}</b>;
  return (
    <>
      <Tide level={tankLevel(t.phase, left, t.total)} tall={shape === "2x2"} flowing={t.running} box={box} />
      {shape === "2x2" ? (
        <>
          {name}
          {digits}
          <div className="nx-dw-low">
            {ready ? (
              <>{chooser}{go}</>
            ) : (
              <>
                {rounds}
                <div className="nx-dw-ctl">
                  <button type="button" className="nx-dw-btn" aria-label="Reiniciar" title="Reiniciar" onClick={() => reset()}><RotateCcw aria-hidden="true" /></button>
                  {go}
                  <button type="button" className="nx-dw-btn" aria-label={skipText} title={skipText} onClick={skip}><SkipForward aria-hidden="true" /></button>
                </div>
              </>
            )}
          </div>
        </>
      ) : shape === "2x1" ? (
        <><div className="nx-dw-stack">{digits}{rounds}</div>{go}</>
      ) : (
        <><div className="nx-dw-stack">{digits}{name}</div>{ready ? chooser : rounds}{go}</>
      )}
      <span className="nx-sr">{t.running ? what : fresh ? `Listo: ${what}` : `En pausa: ${what}`}</span>
      <Surface menu={menu} label="Temporizador de enfoque">
        {sizeMenu ?? (menu.view === "minutes" ? (
          <>
            <Back text="Duración del enfoque" menu={menu} />
            <div className="nx-sep" />
            {MINUTES.map((m) => <Item key={m} menu={menu} icon={<Timer />} text={`${m} minutos`} checked={m === minutes} onClick={() => choose(m)} />)}
          </>
        ) : (
          <>
            <Item menu={menu} icon={t.running ? <Pause /> : <Play />} text={t.running ? "Pausar" : "Iniciar"} onClick={toggle} />
            <Item menu={menu} icon={<SkipForward />} text={skipText} onClick={skip} />
            <Item menu={menu} icon={<RotateCcw />} text="Reiniciar" onClick={() => reset()} />
            <Sub menu={menu} icon={<Timer />} text="Duración del enfoque" hint={`${minutes} min`} view="minutes" />
            {common}
          </>
        ))}
      </Surface>
    </>
  );
}
/**
 * El agua. El nivel y la ola son solo `transform`: el dibujo se hace una vez por tamaño y no se repinta cada segundo.
 * Con `tall` sube y baja; si no, va de izquierda a derecha.
 */
const CREST = 6; // lo que sobresale la ola
/* Pasos de 1 px, 8 por segundo. Una animación CSS sigue a la pantalla: a 243 Hz gastaba el 33 % de un núcleo mientras
 * corría el temporizador; con este reloj, menos del 2 % (medido, ADR-034). */
const DRIFT = { fps: 8, front: 7.8, back: -5.2 };
const still = () => document.hidden || document.documentElement.dataset.motion === "reduced" || (document.documentElement.dataset.motion !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);
function Tide({ level, tall, flowing, box }: { level: number; tall: boolean; flowing: boolean; box: Box }) {
  const id = useGradientId();
  const { w, h } = box;
  const tide = useRef<HTMLDivElement>(null);
  const shape = useMemo(() => {
    if (!w || !h) return null;
    const period = tall ? 188 : 120, along = (tall ? w : h) + period, deep = (tall ? h : w) + 2 * CREST;
    const wave = (amp: number, phase: number) => {
      const p: string[] = [];
      for (let a = 0; a <= along + 3; a += 4) {
        const v = (tall ? CREST : deep - CREST) + Math.sin((a / period) * 2 * Math.PI + phase) * amp;
        p.push(tall ? `${a},${v.toFixed(1)}` : `${v.toFixed(1)},${a}`);
      }
      return p.join(" L");
    };
    return { period, along, deep, front: wave(4, 0), back: wave(5, 2.2) };
  }, [w, h, tall]);
  const span = shape?.period ?? 0;
  useEffect(() => {
    if (!flowing || !span) return;
    const layers = Array.from(tide.current?.querySelectorAll<SVGElement>(".nx-dw-wave") ?? []);
    const timer = window.setInterval(() => {
      if (still()) return;
      const t = Date.now() / 1000;
      layers.forEach((layer, i) => {
        const x = Math.round((((t * (i ? DRIFT.back : DRIFT.front)) % span) + span) % span);
        layer.style.transform = `translate${tall ? "X" : "Y"}(-${x}px)`;
      });
    }, 1000 / DRIFT.fps);
    return () => clearInterval(timer);
  }, [flowing, span, tall]);
  if (!shape) return null;
  const { along, deep } = shape;
  const layer = (line: string, back: boolean) => (
    <svg className="nx-dw-wave" data-back={back || undefined} width={tall ? along : deep} height={tall ? deep : along}>
      {!back && (
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2={tall ? 0 : 1} y2={tall ? 1 : 0}>
            <Stop at={0} color={tall ? "--luz" : "--luz2"} a={tall ? 0.4 : 0.18} />
            <Stop at={1} color={tall ? "--luz2" : "--luz"} a={tall ? 0.2 : 0.4} />
          </linearGradient>
        </defs>
      )}
      <path d={tall ? `M0,${deep} L${line} L${along + 4},${deep}Z` : `M0,0 L${line} L0,${along + 4}Z`} fill={`url(#${id})`} />
      {!back && <path className="nx-dw-crest" d={"M" + line} />}
    </svg>
  );
  // Lleno del todo, la cresta queda fuera; vacío, no queda ni gota.
  const move = tall ? `translateY(${(h - level * deep).toFixed(1)}px)` : `translateX(${(-(1 - level) * deep).toFixed(1)}px)`;
  return (
    <div className="nx-dw-tide" ref={tide} data-tall={tall || undefined} data-flowing={flowing || undefined} data-level={level.toFixed(2)} aria-hidden="true" style={{ transform: move }}>
      {layer(shape.front, false)}
      {layer(shape.back, true)}
    </div>
  );
}

// ───────── Equipo: primero la respuesta; debajo, los dos últimos minutos del procesador ─────────
/* Lo lee el host cada 2 s (funciona también con NexDock clásico) y solo mientras el widget está puesto. */
export function Stats({ embedded, shape, box }: { embedded: boolean; shape: string; box: Box }) {
  const [load, setLoad] = useState<Load | null>(null);
  const [cpu, setCpu] = useState<number[]>([]);
  const wide = shape === "4x2";
  useEffect(() => {
    let live = true;
    const read = () =>
      void deskWidget("load", { ...(embedded ? { kind: "stats" as const } : {}), data: { top: wide } })
        .then((d) => {
          if (!live) return;
          const next = d as Load;
          setLoad(next);
          if (next.cpu != null) setCpu((c) => [...c, next.cpu!].slice(-CPU_SAMPLES));
        })
        .catch(() => live && setLoad(null));
    read();
    const i = window.setInterval(read, 2000);
    return () => {
      live = false;
      clearInterval(i);
    };
  }, [wide]);
  const { memory, disk } = load ?? {};
  const state = health(load, cpu);
  const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : null);
  const used = { cpu: load?.cpu ?? null, memory: memory ? share(memory.used, memory.total) : null, disk: disk ? share(disk.total - disk.free, disk.total) : null };
  const free = (bytes: number) => <>{gigabytes(bytes)} <small>GB libres</small></>;
  const percent = (n: number | null) => (n == null ? "…" : `${n} %`);
  const cells = [
    { key: "cpu" as const, name: "Procesador", value: percent(used.cpu) },
    { key: "memory" as const, name: "Memoria", value: memory && wide ? free(memory.total - memory.used) : percent(used.memory) },
    { key: "disk" as const, name: disk ? `Disco ${disk.drive}` : "Disco", value: disk && wide ? free(disk.free) : percent(used.disk) },
  ];
  const warn = (key: "cpu" | "memory" | "disk") => state.about === key || undefined;
  if (shape === "2x2")
    return (
      <>
        <Pulse cpu={cpu} box={box} warn={!!state.about} />
        <div className="nx-dw-cpu">
          <div className="nx-dw-stack" data-warn={warn("cpu")}>
            <span className="nx-dw-num">{used.cpu ?? "…"}{used.cpu != null && <small>%</small>}</span>
            <span className="nx-dw-date">Procesador</span>
          </div>
          <dl>{cells.slice(1).map((c) => <div key={c.key} data-warn={warn(c.key)} title={`${c.name}, en uso`}><dt>{c.name}</dt><dd>{c.value}</dd></div>)}</dl>
        </div>
      </>
    );
  return (
    <>
      {wide && <Pulse cpu={cpu} box={box} warn={!!state.about} />}
      {wide && (
        <div className="nx-dw-state">
          <b role="status" data-warn={!!state.about || undefined}>{load ? state.text : "Mirando el equipo…"}</b>
          {load?.top && (!state.about || state.about === "memory") && (
            <span className="nx-cw-ell" title={`${load.top.name} es el programa que más memoria usa`}>{load.top.name} usa {gigabytes(load.top.bytes)} GB</span>
          )}
        </div>
      )}
      <dl className="nx-dw-trio">
        {cells.map((c) => (
          <div key={c.key} data-warn={warn(c.key)} title={wide ? undefined : `${c.name}, en uso`}>
            <dt>{c.name}</dt>
            <dd>{c.value}</dd>
            {!wide && <dd className="nx-dw-bar" aria-hidden="true"><i style={{ transform: `scaleX(${(used[c.key] ?? 0) / 100})` }} /></dd>}
          </div>
        ))}
      </dl>
    </>
  );
}
function Pulse({ cpu, box, warn }: { cpu: number[]; box: Box; warn: boolean }) {
  const id = useGradientId();
  const { w, h } = box;
  if (!w || !cpu.length) return null;
  const top = h * 0.54, base = h - 10, color = warn ? "--aviso" : "--luz";
  const step = (w - 18) / (CPU_SAMPLES - 1);
  const p = cpu.map((v, i): [number, number] => [w - 18 - (cpu.length - 1 - i) * step, base - (v / 100) * (base - top)]);
  const d = smooth(p), [x, y] = p[p.length - 1];
  return (
    <svg className="nx-dw-fx nx-dw-pulse" width={w} height={h} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop at={0} color={color} a={0.42} />
          <Stop at={1} color={warn ? color : "--luz2"} a={0.06} />
        </linearGradient>
      </defs>
      {p.length > 1 && <path d={`${d} L${w},${y} L${w},${h} L${p[0][0]},${h}Z`} fill={`url(#${id})`} />}
      <path className="nx-dw-line" d={d} stroke={`var(${color})`} />
      <circle cx={x} cy={y} r="4" fill={`var(${color})`} />
    </svg>
  );
}

// ───────── Accesos: primero, seguir donde estabas. Son referencias: nada se copia ni se mueve ─────────
export function Links({ own, save, data, sh, menu, common, sizeMenu, shape }: Own & Menus & { data?: Manifest; sh: ReturnType<typeof useShell>; shape: string }) {
  const groups = data?.groups ?? [];
  const chosen = typeof own.container === "string" && groups.some((g) => g.id === own.container) ? (own.container as string) : groups[0]?.id ?? null;
  const name = groups.find((g) => g.id === chosen)?.name ?? "";
  const [page, setPage] = useState<Page | null>(null);
  useEffect(() => {
    if (!data || !chosen) return setPage(null);
    let live = true;
    // Se miran más de los que se enseñan: lo último que se abrió puede estar más abajo en el contenedor.
    request<Page>("page", { profile: data.profile, target: chosen, category: false, offset: 0, limit: 60 })
      .then((p) => live && setPage(p))
      .catch(() => live && setPage(null));
    return () => {
      live = false;
    };
  }, [data?.profile, chosen, sh.tick]);
  const [recent, setRecent] = useState<Record<string, number>>({});
  const now = useMinute().getTime();
  useEffect(() => {
    const read = () => void deskWidget("recent").then((r) => setRecent((r as Record<string, number>) ?? {})).catch(() => {});
    read();
    addEventListener("nx-recent", read);
    return () => removeEventListener("nx-recent", read);
  }, []);
  const open = (row: Row) => sh.run(() => request("open", { profile: data!.profile, target: chosen, category: false, item: row.id }));
  const rows = page?.rows ?? [];
  const last = lastOpened(rows, recent);
  const slim = shape === "4x1" || shape === "1x4";
  const hero = slim ? null : last;
  const tall = shape === "4x3";
  const shown = slim ? strip(rows, last, shape === "4x1" ? 6 : 5) : rows.filter((r) => r !== hero).slice(0, hero ? (tall ? 8 : 6) : tall ? 12 : 8);
  const link = (row: Row) => {
    const label = presentName(row).text;
    const art = page?.art[row.key];
    const when = row === last ? openedAgo(recent[row.id], now) : "";
    return (
      <button
        key={row.id}
        type="button"
        className={"nx-dw-link" + (row === hero ? " nx-dw-hero" : "")}
        data-missing={row.status !== "available" || undefined}
        data-last={(slim && row === last) || undefined}
        title={`${label} · en «${name}»${slim && when ? ` · ${when.toLowerCase()}` : ""}`}
        aria-label={`Abrir ${label}${when ? `. Lo último que abriste: ${when.toLowerCase()}` : ""}`}
        onClick={() => open(row)}
      >
        <span className="nx-dw-ico">{art ? <img src={"data:image/png;base64," + art} alt="" draggable={false} /> : row.kind === "Folder" ? <Folder aria-hidden="true" /> : <FileText aria-hidden="true" />}</span>
        {row === hero ? (
          <span className="nx-dw-last"><b className="nx-cw-ell">{label}</b><span>{when}</span></span>
        ) : (
          <span className="nx-dw-label nx-cw-ell">{label}</span>
        )}
      </button>
    );
  };
  return (
    <>
      {!data ? null : !chosen ? (
        <p className="nx-dw-empty">Todavía no tienes contenedores. Crea uno en el Espacio de trabajo y sus elementos aparecerán aquí.</p>
      ) : page && rows.length === 0 ? (
        <p className="nx-dw-empty">«{name}» no tiene elementos todavía. Clic derecho › Contenedor para elegir otro.</p>
      ) : (
        <>
          {hero && link(hero)}
          <div className="nx-dw-links" data-hero={hero ? "true" : undefined}>{shown.map(link)}</div>
        </>
      )}
      <Surface menu={menu} label="Accesos">
        {sizeMenu ?? (menu.view === "container" ? (
          <>
            <Back text="Contenedor" menu={menu} />
            <div className="nx-sep" />
            {groups.map((g) => <Item key={g.id} menu={menu} icon={<Folder />} text={g.name} checked={g.id === chosen} onClick={() => save({ container: g.id })} />)}
          </>
        ) : (
          <>
            <Sub menu={menu} icon={<FolderOpen />} text="Contenedor" hint={name} view="container" />
            {common}
          </>
        ))}
      </Surface>
    </>
  );
}

// ───────── Nota rápida: la primera línea es el título y las que empiezan por «-», tareas ─────────
export function Note({ own, save, menu, common, sizeMenu, tap }: Own & Menus & { tap: React.MutableRefObject<(() => void) | null> }) {
  const [state, setState] = useState(() => notesOf(own));
  const [editing, setEditing] = useState(false);
  const [gone, setGone] = useState<{ note: NotePage; at: number } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const now = useMinute().getTime();
  const { notes, page } = state;
  const note = notes[page];
  const written = !!note.text.trim();

  // Se guarda medio segundo después de escribir, y sin esperar al salir de la nota o de la ventana.
  const timer = useRef(0);
  const latest = useRef(state);
  const flush = () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = 0;
    // `text` y `at` eran la nota única de antes: ya está en `notes`.
    save({ notes: latest.current.notes, page: latest.current.page, text: undefined, at: undefined });
  };
  const change = (next: { notes: NotePage[]; page: number }, typing = false) => {
    setState((latest.current = next));
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 500);
    if (!typing) flush();
  };
  useEffect(() => {
    addEventListener("blur", flush);
    addEventListener("pagehide", flush);
    return () => {
      removeEventListener("blur", flush);
      removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const write = (text: string, typing = false) => change({ notes: notes.map((n, i) => (i === page ? { text, at: Date.now() } : n)), page }, typing);
  /** Cambiar de nota descarta las que se quedaron en blanco. */
  const go = (to: number) => {
    const target = notes[to];
    const kept = notes.filter((n) => n === target || n.text.trim());
    setEditing(false);
    change({ notes: kept, page: kept.indexOf(target) });
  };
  const canAdd = written && notes.length < MAX_NOTES;
  const add = () => {
    change({ notes: [...notes, { text: "", at: 0 }], page: notes.length });
    setEditing(true);
  };
  const remove = () => {
    const rest = notes.filter((_, i) => i !== page);
    setGone({ note, at: page });
    setEditing(false);
    change({ notes: rest.length ? rest : [{ text: "", at: 0 }], page: Math.max(0, Math.min(page, rest.length - 1)) });
  };
  const undo = () => {
    if (!gone) return;
    const kept = notes.filter((n) => n.text.trim());
    const at = Math.min(gone.at, kept.length);
    change({ notes: [...kept.slice(0, at), gone.note, ...kept.slice(at)], page: at });
    setGone(null);
  };
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setGone(null), 9000);
    return () => clearTimeout(t);
  }, [gone]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!editing || !el || document.activeElement === el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing, page]);
  tap.current = () => setEditing(true);

  const large = readsLarge(note.text) || undefined;
  return (
    <>
      {editing || !written ? (
        <textarea
          ref={area}
          className="nx-dw-text"
          data-large={large}
          aria-label="Nota rápida"
          placeholder="Escribe algo para recordar"
          maxLength={MAX_NOTE}
          spellCheck
          value={note.text}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            setEditing(false);
            flush();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            (e.currentTarget.closest(".nx-dw") as HTMLElement | null)?.focus();
          }}
          onChange={(e) => {
            setEditing(true);
            write(e.target.value, true);
          }}
        />
      ) : (
        <div className="nx-dw-read" data-large={large}>
          {readNote(note.text).map((l) =>
            l.kind === "task" ? (
              <div key={l.line} className="nx-dw-todo" data-done={l.done || undefined}>
                <button type="button" role="checkbox" aria-checked={l.done} aria-label={l.text} onClick={() => write(toggleTask(note.text, l.line))}>
                  <i>{l.done && <Check aria-hidden="true" />}</i>
                </button>
                <span aria-hidden="true">{l.text}</span>
              </div>
            ) : l.kind === "gap" ? (
              <div key={l.line} className="nx-dw-gap" />
            ) : l.kind === "title" ? (
              <b key={l.line}>{l.text}</b>
            ) : (
              <p key={l.line}>{l.text}</p>
            ),
          )}
          <button type="button" className="nx-dw-edit" onClick={() => setEditing(true)}>Editar la nota</button>
        </div>
      )}
      <div className="nx-dw-foot">
        {notes.length > 1 && (
          <div className="nx-dw-pages" role="group" aria-label="Notas">
            {notes.map((_, i) => (
              <button key={i} type="button" aria-label={`Nota ${i + 1} de ${notes.length}`} aria-current={i === page ? "true" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => go(i)}><i /></button>
            ))}
          </div>
        )}
        {gone ? (
          <span className="nx-dw-gone" role="status">Nota borrada <button type="button" onClick={undo}>Deshacer</button></span>
        ) : written ? (
          <span className="nx-dw-saved nx-cw-ell">{savedAgo(note.at, Math.max(now, note.at))}</span>
        ) : (
          <span className="nx-dw-hint">Empieza una línea con un guion y será una tarea.</span>
        )}
        {canAdd && <button type="button" className="nx-dw-btn nx-dw-add" aria-label="Nota nueva" title="Nota nueva" onMouseDown={(e) => e.preventDefault()} onClick={add}><Plus aria-hidden="true" /></button>}
      </div>
      <Surface menu={menu} label="Nota rápida">
        {sizeMenu ?? (
          <>
            {written && <Item menu={menu} icon={<Pencil />} text="Editar la nota" onClick={() => setEditing(true)} />}
            {canAdd && <Item menu={menu} icon={<Plus />} text="Nota nueva" onClick={add} />}
            {written && <Item menu={menu} icon={<Trash2 />} danger text="Borrar esta nota" onClick={remove} />}
            {written && <div className="nx-sep" />}
            {common}
          </>
        )}
      </Surface>
    </>
  );
}
