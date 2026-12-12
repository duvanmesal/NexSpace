/**
 * First start: choose a theme, then how NexDock works, then an optional tour. Drawn inside the manager window, so the desktop, NexDock and
 * the containers stay usable all the time. The tour card takes its own strip above the footer: it never covers the
 * section it talks about, whatever the size of the window.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Compass } from "lucide-react";
import type { Manifest, Ui } from "../bridge";
import { ClassicBar } from "../Dock";
import { Taskbar } from "../taskbar/Taskbar";
import type { TaskbarData } from "../taskbar/useTaskbar";
import type { TaskbarMode } from "../engine/taskbar";
import { GLASSES, PRESETS, darkOnly, minimalBar, neonBar, obsidianTone, serializeLook, type Look, type PresetId, type Theme } from "../engine/look";
import type { TourStep } from "../engine/tour";
import { Preview, PresetCards, lookOf, matchesProfile, presetMaterial } from "./AppearancePanel";
import { paintPreview, previewTokens } from "./appearance";
import { setSpot } from "./tour";

const THEMES: Array<{ id: Theme; name: string; text: string }> = [
  { id: "light", name: "Claro", text: "Fondos claros y texto oscuro" },
  { id: "dark", name: "Oscuro", text: "Fondos oscuros y texto claro" },
  { id: "system", name: "Automático", text: "Sigue el modo de Windows" },
];

export type WelcomeStage = "theme" | "dock" | "offer";
const STAGES: Array<{ id: WelcomeStage; name: string }> = [
  { id: "theme", name: "Tema" },
  { id: "dock", name: "NexDock" },
  { id: "offer", name: "Recorrido" },
];
function Progress({ stage }: { stage: WelcomeStage }) {
  const at = STAGES.findIndex((s) => s.id === stage);
  return (
    <ol className="nx-steps" aria-label="Progreso de la bienvenida">
      {STAGES.map((s, i) => (
        <li key={s.id} aria-current={i === at ? "step" : undefined} data-done={i < at || undefined}>
          <span className="nx-sr">Paso </span>{i + 1}. {s.name}
        </li>
      ))}
    </ol>
  );
}

/** Arrow keys move and choose inside a group of cards, as in any group of radio buttons. */
function arrows(e: React.KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = all[(at + step + all.length) % all.length];
  next.focus();
  next.click();
}

export function ThemeStep({ saved, draft, setDraft, busy, onContinue, onSkip }: {
  saved: Ui;
  draft: Ui | undefined;
  setDraft: (ui: Ui | undefined) => void;
  busy: boolean;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const ui = draft ?? saved;
  const look = lookOf(ui);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const edit = (patch: Partial<Look>, uiPatch: Partial<Ui> = {}) => {
    const next = { ...look, ...patch };
    next.profile = matchesProfile(next);
    setDraft({ ...ui, ...uiPatch, look: serializeLook(next) });
  };
  const pickStyle = (id: PresetId) =>
    id !== look.preset && edit({ preset: id, opacity: null, reflections: null, shadow: null, radius: null }, { material: presetMaterial(id, ui.material) });
  const before = lookOf(saved);
  const changed = look.theme !== before.theme || look.preset !== before.preset;
  return (
    <>
      <section className="nx-panelbody nx-welcome" aria-labelledby="nx-h-welcome">
        <Progress stage="theme" />
        <div>
          <h2 id="nx-h-welcome" ref={heading} tabIndex={-1}>Te damos la bienvenida a NexSpace</h2>
          <p className="nx-note">Elige cómo quieres verlo. Prueba lo que quieras: no se guarda hasta que pulses «Continuar».</p>
        </div>
        <Preview ui={ui} look={look} scope={{ kind: "global" }} backdrop="photo" setBackdrop={() => {}} />
        <span className="nx-field-label" id="nx-h-welcome-theme">Tema</span>
        <div className="nx-presets" role="radiogroup" aria-labelledby="nx-h-welcome-theme" onKeyDown={arrows}>
          {THEMES.map((t) => {
            const { tokens } = previewTokens(ui, { ...look, theme: t.id });
            return (
              <button key={t.id} type="button" role="radio" data-theme-option={t.id} aria-checked={look.theme === t.id} className="nx-preset"
                onClick={() => look.theme !== t.id && edit({ theme: t.id })}>
                <span className="nx-preset-swatch" aria-hidden="true" style={tokens.vars as React.CSSProperties}>
                  <span className="nx-preset-glass"><b /><i /><i /></span>
                </span>
                <strong>{t.name}</strong>
                <small>{t.text}</small>
              </button>
            );
          })}
        </div>
        <span className="nx-field-label" id="nx-h-welcome-style">Estilo visual</span>
        <div onKeyDown={arrows}>
          <PresetCards value={look.preset} onPick={pickStyle} ui={ui} labelId="nx-h-welcome-style" />
        </div>
      </section>
      <div className="nx-welcome-bar">
        <span className="nx-note" role="status">
          Seleccionado: <strong>{THEMES.find((t) => t.id === look.theme)!.name} · {PRESETS[look.preset].name}</strong>
          {look.preset === "liquid" ? ` (${GLASSES[look.theme === "light" && darkOnly(look.glass) ? "clear" : look.glass].name})` : ""}
          {changed ? " · sin guardar" : " · el actual"}
        </span>
        <button type="button" className="nx-btn" disabled={busy} onClick={onSkip} title="Conserva el tema actual. Puedes cambiarlo más tarde en Apariencia.">
          Omitir por ahora
        </button>
        <button type="button" className="nx-btn primary" disabled={busy} onClick={onContinue}>
          Continuar
        </button>
      </div>
    </>
  );
}

/** Example data for the preview of the bar with modules: invented and said so; nothing is read from the computer. */
const example = (name: string, state: { active?: boolean; minimized?: boolean } = {}) =>
  ({ id: name, app: name, name, title: name, icon: null, minimized: false, active: false, launchable: false, ...state });
const SAMPLE_BAR: TaskbarData = {
  agent: "running",
  windows: [example("Navegador", { active: true }), example("Documento"), example("Correo", { minimized: true })],
  media: { state: "none" },
  system: { battery: { present: false, plugged: null, charging: false, percent: null }, network: { state: "internet", kind: "wifi", bars: 3 }, volume: { available: true, level: 40, muted: false } },
  stats: null,
  images: {},
  clockEpoch: 0,
};

/** The real bar of each mode, drawn by its own component and scaled to fit; it cannot be used from here. */
function DockShot({ mode, data, ui }: { mode: "classic" | "companion"; data: Manifest; ui: Ui }) {
  const look = useMemo(() => lookOf(ui), [ui]);
  const stage = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (bar.current) paintPreview(bar.current, ui, look, { kind: "dock" });
  }, [ui, look]);
  useLayoutEffect(() => {
    const box = stage.current, el = bar.current;
    if (!box || !el) return;
    const fit = () => {
      const scale = Math.min(1, (box.clientWidth - 24) / el.offsetWidth);
      el.style.transform = `translate(-50%, -50%) scale(${scale})`;
      box.style.height = Math.round(el.offsetHeight * scale + 20) + "px";
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const flat = { ...data, vertical: false, selected: null };
  return (
    <div className="nx-dockshot" ref={stage} inert aria-hidden="true">
      <div className="nx-dockshot-bar" ref={bar}>
        {mode === "classic"
          ? <ClassicBar data={flat} ui={ui} run={() => {}} />
          : <Taskbar data={flat} config={{ ...look.taskbar, mode: "companion", layout: "centered", pinned: [], labels: false }} run={() => {}} sample={SAMPLE_BAR} tone={obsidianTone(look.glass)} neon={neonBar(look)} finish={minimalBar(look)} />}
      </div>
    </div>
  );
}

const MODES = [
  { id: "classic", name: "NexDock clásico", text: "La barra de siempre: botones para organizar, buscar y abrir tus categorías." },
  { id: "companion", name: "Taskbar", text: "Una barra con módulos: búsqueda, categorías, aplicaciones abiertas, reproducción, red, volumen y hora." },
] as const;

export function DockStep({ data, ui, mode, setMode, busy, problem, onBack, onContinue, onSkip }: {
  data: Manifest;
  ui: Ui;
  /** Choice not confirmed yet (undefined = the saved one). */
  mode: TaskbarMode | undefined;
  setMode: (m: TaskbarMode | undefined) => void;
  busy: boolean;
  /** Why the mode could not be changed, if it was tried. */
  problem: string;
  onBack: () => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const saved: TaskbarMode = lookOf(ui).taskbar.mode === "classic" ? "classic" : "companion";
  const picked = mode ?? saved;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    alert.current?.scrollIntoView({ block: "nearest" }); // no return value: newer engines return a promise here
  }, [problem]);
  const pick = (id: TaskbarMode) => !busy && setMode(id === saved ? undefined : id);
  return (
    <>
      <section className="nx-panelbody nx-welcome" aria-labelledby="nx-h-mode">
        <Progress stage="dock" />
        <div>
          <h2 id="nx-h-mode" ref={heading} tabIndex={-1}>¿Cómo quieres NexDock?</h2>
          <p className="nx-note">Las dos opciones dejan intacta la barra de tareas de Windows. Puedes cambiar cuando quieras en Apariencia › NexDock Taskbar.</p>
        </div>
        {problem && (
          <p className="nx-note nx-warn" role="alert" ref={alert}>
            No se pudo cambiar el modo: {problem} NexDock sigue en modo {saved === "classic" ? "clásico" : "Taskbar"}.
          </p>
        )}
        <div className="nx-modes" role="radiogroup" aria-labelledby="nx-h-mode" onKeyDown={arrows}>
          {MODES.map((m) => {
            const blocked = m.id === "companion" && !!problem && saved === "classic";
            return (
              <div key={m.id} className="nx-mode" data-checked={picked === m.id || undefined}>
                <button type="button" role="radio" data-dock-mode={m.id} aria-checked={picked === m.id} disabled={blocked} onClick={() => pick(m.id)}
                  aria-describedby={m.id === "companion" ? "nx-mode-note" : undefined}>
                  <strong>{m.name}{m.id === "companion" && <em className="nx-badge">Experimental</em>}{saved === m.id && <span className="nx-note"> · en uso</span>}</strong>
                  <span>{m.text}</span>
                  {m.id === "companion" && (
                    <small id="nx-mode-note">
                      Puede tener limitaciones y no sustituye a la barra de Windows. De forma predeterminada se aparta cuando la ventana que usas ocupa su sitio.
                    </small>
                  )}
                </button>
                <DockShot mode={m.id} data={data} ui={ui} />
              </div>
            );
          })}
        </div>
        <p className="nx-note">Vistas previas con la apariencia actual. En Taskbar, las aplicaciones y los valores son de ejemplo.</p>
      </section>
      <div className="nx-welcome-bar">
        <span className="nx-note" role="status">
          {busy ? "Aplicando…" : <>Seleccionado: <strong>{MODES.find((m) => m.id === picked)!.name}</strong>{mode ? " · sin guardar" : " · el actual"}</>}
        </span>
        <button type="button" className="nx-btn" disabled={busy} onClick={onBack}>Atrás</button>
        <button type="button" className="nx-btn" disabled={busy} onClick={onSkip} title="Conserva el modo actual de NexDock">Omitir por ahora</button>
        <button type="button" className="nx-btn primary" disabled={busy} onClick={onContinue}>Continuar</button>
      </div>
    </>
  );
}

export function TourOffer({ steps, onBack, onStart, onSkip }: { steps: number; onBack: () => void; onStart: () => void; onSkip: () => void }) {
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => start.current?.focus(), []);
  return (
    <section className="nx-panelbody nx-welcome nx-welcome-offer" aria-labelledby="nx-h-offer">
      <Progress stage="offer" />
      <Compass aria-hidden="true" />
      <h2 id="nx-h-offer">¿Quieres un recorrido rápido?</h2>
      <p className="nx-note">
        Son {steps} pasos breves sobre las partes principales. Puedes salir cuando quieras con Esc y repetirlo desde Configuración.
      </p>
      <div className="nx-actions">
        <button type="button" className="nx-btn" onClick={onBack}>Atrás</button>
        <button type="button" className="nx-btn" onClick={onSkip}>Saltar recorrido</button>
        <button type="button" className="nx-btn primary" ref={start} onClick={onStart}>Empezar recorrido</button>
      </div>
    </section>
  );
}

/** Frame around the highlighted control. It follows it when the window is resized, scrolled or redrawn. */
function Ring({ targets }: { targets: string[] }) {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number }>();
  const key = targets.join();
  useLayoutEffect(() => {
    const find = () => targets.map((s) => document.querySelector<HTMLElement>(s)).find((e) => e && e.getClientRects().length > 0) ?? null;
    let last: Element | null = null;
    const place = () => {
      const el = find();
      if (el && el !== last) el.scrollIntoView({ block: "nearest", inline: "nearest" });
      last = el;
      const r = el?.getBoundingClientRect();
      // A control that scrolled out of its section is not framed over whatever is there now.
      const view = el?.closest("#nx-panel")?.getBoundingClientRect() ?? { left: 1, top: 1, right: innerWidth - 1, bottom: innerHeight - 1 };
      const x = r && Math.max(view.left, r.x - 2), y = r && Math.max(view.top, r.y - 2);
      const next = r && { x: x!, y: y!, w: Math.min(r.right + 2, view.right) - x!, h: Math.min(r.bottom + 2, view.bottom) - y! };
      setBox((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    place();
    const timer = window.setInterval(place, 200);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [key]);
  if (!box || box.w <= 0 || box.h <= 0) return null;
  return createPortal(<div className="nx-tour-ring" aria-hidden="true" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />, document.body);
}

export function TourCard({ steps, step, onStep, onEnd }: { steps: TourStep[]; step: number; onStep: (n: number) => void; onEnd: () => void }) {
  const at = steps[step];
  const last = step === steps.length - 1;
  const next = useRef<HTMLButtonElement>(null);
  // Steps started from this card keep the keyboard here (the search section takes the focus when it opens). A section
  // the person opened by hand keeps the focus where they put it.
  const keep = useRef(true);
  useEffect(() => {
    setSpot(at.spot ?? null, at.part);
    if (!keep.current) return;
    keep.current = false;
    const frame = requestAnimationFrame(() => next.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [step]);
  useEffect(() => {
    const off = () => setSpot(null);
    window.addEventListener("pagehide", off);
    return () => {
      window.removeEventListener("pagehide", off);
      off();
    };
  }, []);
  const go = (n: number) => {
    keep.current = true;
    onStep(n);
  };
  return (
    <>
      <Ring targets={at.targets} />
      <section className="nx-tour" role="region" aria-label="Recorrido guiado">
        <div className="nx-tour-text" aria-live="polite" aria-atomic="true">
          <span className="nx-note">Paso {step + 1} de {steps.length}</span>
          <h2>{at.title}</h2>
          <p>{at.text}</p>
          <p className="nx-note">{at.how}</p>
        </div>
        <div className="nx-tour-actions">
          <button type="button" className="nx-btn" onClick={onEnd} hidden={last}>Saltar recorrido</button>
          <span className="nx-tour-gap" />
          <button type="button" className="nx-btn" disabled={step === 0} onClick={() => go(step - 1)}>Anterior</button>
          <button type="button" className="nx-btn primary" ref={next} onClick={() => (last ? onEnd() : go(step + 1))}>
            {last ? "Finalizar" : "Siguiente"}
          </button>
        </div>
      </section>
    </>
  );
}
