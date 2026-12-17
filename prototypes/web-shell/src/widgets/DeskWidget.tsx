import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Cpu, FileText, Folder, FolderOpen, HardDrive, MemoryStick, Move, Pause, Play, RotateCcw, Timer, X } from "lucide-react";
import { DEFAULT_UI, request, type Manifest, type Page, type Row } from "../bridge";
import { useAppearance } from "../ui/appearance";
import { useShell } from "../ui/primitives";
import { presentName } from "../engine/labels";
import { Back, Item, Sub, Surface, menuKeys, onContext, useWidgetMenu, type WidgetMenu } from "./menu";
import { DESK_WIDGETS, deskWidget, type DeskKind } from "./desk";
import { formatClock, timerStep, type TimerState } from "./model";

/**
 * widgets-v2 (aprobado 2026-12-17) · Un widget del escritorio: el mismo vidrio sereno que el reproductor y, con
 * «Colores del fondo de pantalla», el tinte del fondo. Se mueve arrastrándolo o con las flechas; su menú de clic derecho
 * tiene sus opciones, «Mover con el teclado» y «Quitar del escritorio». Lee solo lo suyo: nada de aquí cambia la
 * biblioteca, y Accesos solo abre (con un clic) las referencias del contenedor que muestra.
 */
export function DeskWidget({ kind }: { kind: DeskKind }) {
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
  // Como los contenedores: el estilo global (Ónix, Neón, Cuarzo…) y, si está encendido, el color del fondo.
  useAppearance(data?.ui ?? DEFAULT_UI, undefined, undefined, true);
  const menu = useWidgetMenu(DESK_WIDGETS[kind].name);
  const root = useRef<HTMLElement>(null);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!moving) return;
    root.current?.focus();
    const t = setTimeout(() => setMoving(false), 9000);
    return () => clearTimeout(t);
  }, [moving]);

  // Lo que el widget recuerda (su nota, su duración, su contenedor): se lee una vez y se guarda cuando cambia.
  const [own, setOwn] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    void deskWidget("read")
      .then((v) => setOwn(v && typeof v === "object" ? (v as Record<string, unknown>) : {}))
      .catch(() => setOwn({}));
  }, []);
  const save = (patch: Record<string, unknown>) =>
    setOwn((now) => {
      const next = { ...(now ?? {}), ...patch };
      void deskWidget("save", { data: next }).catch(() => {});
      return next;
    });

  // Arrastrar: la ventana sigue al puntero en coordenadas de pantalla; se guarda al soltar.
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean; frame: number; at: { x: number; y: number } } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button, textarea, a")) return;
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
        void deskWidget("move", { at: d.at }).catch(() => {});
      });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) {
      cancelAnimationFrame(d.frame);
      void deskWidget("end", { at: d.at }).catch(() => {});
    }
  };
  const keyEnd = useRef(0);
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (menuKeys(menu, e)) return;
    if (moving && (e.key === "Enter" || e.key === "Escape")) {
      e.preventDefault();
      return setMoving(false);
    }
    const step = e.shiftKey ? 96 : 24;
    const v = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!v || e.target !== e.currentTarget) return;
    e.preventDefault();
    void deskWidget("move", { at: { x: screenX + v[0], y: screenY + v[1] } }).catch(() => {});
    clearTimeout(keyEnd.current);
    keyEnd.current = window.setTimeout(() => void deskWidget("end", { at: { x: screenX, y: screenY } }).catch(() => {}), 600);
  };

  const common = (
    <>
      <Item menu={menu} icon={<Move />} text="Mover con el teclado" onClick={() => setMoving(true)} />
      <div className="nx-sep" />
      <Item menu={menu} icon={<X />} text="Quitar del escritorio" onClick={() => void deskWidget("close").catch(() => {})} />
    </>
  );
  const body = own === null ? null : kind === "clock" ? (
    <Clock />
  ) : kind === "timer" ? (
    <FocusTimer own={own} save={save} menu={menu} common={common} />
  ) : kind === "stats" ? (
    <Stats />
  ) : kind === "links" ? (
    <Links own={own} save={save} data={data} sh={sh} menu={menu} common={common} />
  ) : (
    <Note own={own} save={save} />
  );
  const ownMenu = kind === "timer" || kind === "links";
  return (
    <section
      ref={root}
      className="nx-calm nx-dw nx-card glass"
      data-kind={kind}
      data-moving={moving ? "true" : undefined}
      aria-label={DESK_WIDGETS[kind].name}
      aria-roledescription="widget"
      title={kind === "note" ? undefined : "Arrástralo para moverlo · clic derecho: más opciones"}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        if ((e.target as Element).closest("textarea")) return; // la nota conserva el menú de texto de Windows
        onContext(menu)(e);
      }}
    >
      {body}
      {kind === "note" && <span className="nx-dw-grip" aria-hidden="true" />}
      {moving && (
        <span className="nx-cw-tip" role="status">
          Flechas: moverlo · Mayús: más lejos · Intro: listo
        </span>
      )}
      {sh.error && (
        <span className="nx-cw-tip" role="alert">
          {sh.error}
        </span>
      )}
      {!ownMenu && (
        <Surface menu={menu} label={DESK_WIDGETS[kind].name}>
          {common}
        </Surface>
      )}
    </section>
  );
}

/* ── Reloj: la hora grande y la fecha. Nada más. ── */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t = 0;
    const tick = () => {
      setNow(new Date());
      t = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
    };
    t = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
    // El huso o el formato regional cambian: se vuelve a leer.
    const again = () => setNow(new Date());
    addEventListener("focus", again);
    return () => {
      clearTimeout(t);
      removeEventListener("focus", again);
    };
  }, []);
  const { time, date } = formatClock(now);
  return (
    <>
      <div className="nx-dw-time" role="timer" aria-live="off">
        {time}
      </div>
      <div className="nx-dw-date">{date}</div>
    </>
  );
}

/* ── Temporizador de enfoque: bloques de trabajo, un anillo que se vacía y la cuenta de rondas. ── */
const MINUTES = [15, 25, 50] as const;
function FocusTimer({ own, save, menu, common }: { own: Record<string, unknown>; save: (p: Record<string, unknown>) => void; menu: WidgetMenu; common: React.ReactNode }) {
  const minutes = MINUTES.includes(own.minutes as 25) ? (own.minutes as number) : 25;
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
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
  const C = 2 * Math.PI * 33;
  const what = t.phase === "work" ? `Enfoque · ronda ${t.round} de 4` : t.phase === "long" ? "Descanso largo" : "Descanso";
  const state = t.running ? what : left === t.total && t.phase === "work" && t.round === 1 ? `Listo para ${minutes} min` : `En pausa · ${what.toLowerCase()}`;
  return (
    <>
      <button type="button" className="nx-dw-ring" aria-label={t.running ? "Pausar el temporizador" : "Iniciar el temporizador"} onClick={toggle}>
        <svg viewBox="0 0 74 74" aria-hidden="true">
          <circle cx="37" cy="37" r="33" />
          <circle cx="37" cy="37" r="33" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - left / t.total) }} />
        </svg>
        <span aria-hidden="true">{t.running ? <Pause /> : <Play />}</span>
      </button>
      <div className="nx-dw-left">
        <b role="timer" aria-live="off">
          {String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}
        </b>
        <span>{state}</span>
      </div>
      <Surface menu={menu} label="Temporizador de enfoque">
        {menu.view === "minutes" ? (
          <>
            <Back text="Duración del enfoque" menu={menu} />
            <div className="nx-sep" />
            {MINUTES.map((m) => (
              <Item key={m} menu={menu} icon={<Timer />} text={`${m} minutos`} checked={m === minutes} onClick={() => {
                save({ minutes: m });
                reset(m);
              }} />
            ))}
          </>
        ) : (
          <>
            <Item menu={menu} icon={t.running ? <Pause /> : <Play />} text={t.running ? "Pausar" : "Iniciar"} onClick={toggle} />
            <Item menu={menu} icon={<RotateCcw />} text="Reiniciar" onClick={() => reset()} />
            <Sub menu={menu} icon={<Timer />} text="Duración del enfoque" hint={`${minutes} min`} view="minutes" />
            {common}
          </>
        )}
      </Surface>
    </>
  );
}

/* ── Equipo: procesador, memoria y el espacio libre de la unidad del sistema. Lo lee el host (funciona también con
   NexDock clásico, sin el agente de la barra), cada 2 s y solo mientras el widget está en el escritorio. ── */
type Load = { cpu: number | null; memory: { used: number; total: number } | null; disk: { free: number; total: number; drive: string } | null };
function Stats() {
  const [load, setLoad] = useState<Load | null>(null);
  useEffect(() => {
    const read = () => void deskWidget("load").then((d) => setLoad(d as Load)).catch(() => setLoad(null));
    read();
    const i = window.setInterval(read, 2000);
    return () => clearInterval(i);
  }, []);
  const cpu = load?.cpu ?? null, mem = load?.memory ?? null, disk = load?.disk ?? null;
  const gb = (b: number) => (b / 1024 ** 3).toLocaleString("es", { maximumFractionDigits: b / 1024 ** 3 >= 100 ? 0 : 1 });
  const rows: Array<{ icon: React.ReactNode; name: string; value: string; p: number | null }> = [
    { icon: <Cpu aria-hidden="true" />, name: "Procesador", value: cpu == null ? "…" : `${cpu} %`, p: cpu },
    { icon: <MemoryStick aria-hidden="true" />, name: "Memoria", value: mem ? `${gb(mem.used)} de ${gb(mem.total)} GB` : "…", p: mem ? Math.round((mem.used / mem.total) * 100) : null },
    {
      icon: <HardDrive aria-hidden="true" />,
      name: disk ? `Disco ${disk.drive}` : "Disco",
      value: disk ? `${gb(disk.free)} GB libres` : "…",
      p: disk && disk.total > 0 ? Math.round(((disk.total - disk.free) / disk.total) * 100) : null,
    },
  ];
  return (
    <>
      {rows.map((r) => (
        <div key={r.name} className="nx-dw-row" role="img" aria-label={`${r.name}: ${r.value}`}>
          {r.icon}
          <span>{r.name}</span>
          <span className="nx-dw-v">{r.value}</span>
          <span className="nx-dw-bar" aria-hidden="true">
            <i style={{ width: r.p == null ? "0%" : `${Math.min(100, Math.max(0, r.p))}%` }} />
          </span>
        </div>
      ))}
    </>
  );
}

/* ── Accesos: los primeros ocho elementos de un contenedor, a un clic. Son sus referencias: nada se copia ni se mueve. ── */
function Links({ own, save, data, sh, menu, common }: {
  own: Record<string, unknown>; save: (p: Record<string, unknown>) => void; data?: Manifest; sh: ReturnType<typeof useShell>; menu: WidgetMenu; common: React.ReactNode;
}) {
  const groups = data?.groups ?? [];
  const chosen = typeof own.container === "string" && groups.some((g) => g.id === own.container) ? (own.container as string) : groups[0]?.id ?? null;
  const name = groups.find((g) => g.id === chosen)?.name ?? "";
  const [page, setPage] = useState<Page | null>(null);
  useEffect(() => {
    if (!data || !chosen) return setPage(null);
    let live = true;
    request<Page>("page", { profile: data.profile, target: chosen, category: false, offset: 0, limit: 8 })
      .then((p) => live && setPage(p))
      .catch(() => live && setPage(null));
    return () => {
      live = false;
    };
  }, [data?.profile, chosen, sh.tick]);
  const open = (row: Row) => sh.run(() => request("open", { profile: data!.profile, target: chosen, category: false, item: row.id }));
  const rows = page?.rows.slice(0, 8) ?? [];
  return (
    <>
      {!data ? null : !chosen ? (
        <p className="nx-dw-empty">Todavía no tienes contenedores. Crea uno en el Espacio de trabajo y sus primeros elementos aparecerán aquí.</p>
      ) : page && rows.length === 0 ? (
        <p className="nx-dw-empty">«{name}» no tiene elementos todavía. Clic derecho › Contenedor para elegir otro.</p>
      ) : (
        rows.map((row) => {
          const label = presentName(row).text;
          const art = page?.art[row.key];
          return (
            <button key={row.id} type="button" className="nx-dw-link" data-missing={row.status !== "available" || undefined} title={`${label} · en «${name}»`} aria-label={`Abrir ${label}`} onClick={() => open(row)}>
              <span className="nx-dw-ico">{art ? <img src={"data:image/png;base64," + art} alt="" draggable={false} /> : row.kind === "Folder" ? <Folder aria-hidden="true" /> : <FileText aria-hidden="true" />}</span>
              <span className="nx-cw-ell">{label}</span>
            </button>
          );
        })
      )}
      <Surface menu={menu} label="Accesos">
        {menu.view === "container" ? (
          <>
            <Back text="Contenedor" menu={menu} />
            <div className="nx-sep" />
            {groups.map((g) => (
              <Item key={g.id} menu={menu} icon={<Folder />} text={g.name} checked={g.id === chosen} onClick={() => save({ container: g.id })} />
            ))}
          </>
        ) : (
          <>
            <Sub menu={menu} icon={<FolderOpen />} text="Contenedor" hint={name} view="container" />
            {common}
          </>
        )}
      </Surface>
    </>
  );
}

/* ── Nota rápida: se guarda sola, solo en este equipo. ── */
function Note({ own, save }: { own: Record<string, unknown>; save: (p: Record<string, unknown>) => void }) {
  const [text, setText] = useState(typeof own.text === "string" ? own.text : "");
  const [at, setAt] = useState(typeof own.at === "number" ? own.at : 0);
  const timer = useRef(0);
  const [, tick] = useState(0);
  useEffect(() => {
    const i = window.setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(i);
  }, []);
  const change = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const when = Date.now();
      setAt(when);
      save({ text: value, at: when });
    }, 500);
  };
  const ago = useMemo(() => {
    if (!at) return "Se guarda sola, solo en este equipo";
    const min = Math.round((Date.now() - at) / 60000);
    return min < 1 ? "Se guarda sola · guardada ahora" : `Se guarda sola · editada hace ${new Intl.RelativeTimeFormat("es").format(-min, "minute").replace(/^hace /, "")}`;
  }, [at, text, Date.now() / 30000 | 0]);
  return (
    <>
      <textarea className="nx-dw-text" aria-label="Nota rápida" placeholder="Escribe algo para recordar…" maxLength={8000} spellCheck value={text} onChange={(e) => change(e.target.value)} />
      <div className="nx-dw-foot">{ago}</div>
    </>
  );
}
