/**
 * Apariencia 3.1 · personalisation centre of the manager window.
 *
 * Draft model: every control edits a draft (`draft` prop); the manager window and the live preview show the
 * draft at once, but nothing is persisted until «Aplicar». «Cancelar» drops the draft, «Restablecer» loads
 * the defaults into the draft (custom visual profiles are kept). Dock geometry (orientation, size, spacing) is
 * a window-placement operation of the host and is applied immediately; the panel says so next to it.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FileText, Folder, Gamepad2, Image, LayoutGrid, Music, RotateCcw, Search, Settings2, Zap } from "lucide-react";
import type { Manifest, Ui } from "../bridge";
import { DEFAULT_UI, describe } from "../bridge";
import {
  BUILTIN_PROFILES, DEFAULT_LOOK, GLASSES, GLASS_IDS, LIMITS, PRESETS, PRESET_IDS, presetSpec, diffOverride, effectiveLook, darkOnly, normalizeLook, profileBody,
  serializeLook, type ContainerLook, type DockLook, type GlassId, type Look, type PresetId, type ProfileBody,
} from "../engine/look";
import { ACCENTS, globalAccent, nativeReason, paintPreview, previewTokens, type NativeReport, type Scope } from "./appearance";
import { shortcutFromEvent } from "../engine/text";
import { fingerprint, withShape, type BarShape } from "../engine/taskbar";
import { TaskbarSection } from "./TaskbarSection";
import type { useShell } from "./primitives";

type Shell = ReturnType<typeof useShell>;
type Act = (op: string, fields?: Record<string, unknown>) => Promise<void>;

export const SECTIONS = [
  { id: "styles", name: "Estilos y materiales" },
  { id: "colors", name: "Colores y tema" },
  { id: "surface", name: "Superficie y efectos" },
  { id: "containers", name: "Contenedores" },
  { id: "icons", name: "Iconos y distribución" },
  { id: "dock", name: "NexDock" },
  { id: "taskbar", name: "NexDock Taskbar" },
  { id: "motion", name: "Animaciones y accesibilidad" },
  { id: "profiles", name: "Perfiles visuales" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

const MATERIALS: Array<{ id: Ui["material"]; name: string; text: string }> = [
  { id: "native", name: "Acrílico de Windows", text: "Desenfoque real del escritorio, si Windows lo permite" },
  { id: "glass", name: "Cristal", text: "Translúcido, el predeterminado" },
  { id: "reinforced", name: "Reforzado", text: "Más opaco, para fotos con detalle" },
  { id: "solid", name: "Sólido", text: "Sin transparencia, el más ligero" },
  { id: "system", name: "Automático", text: "Acrílico si está disponible; sólido si Windows reduce la transparencia" },
];
const DOCK_SIZES = [
  { size: 36, name: "Compacto" },
  { size: 44, name: "Mediano" },
  { size: 56, name: "Grande" },
];
const BACKDROPS = [
  { id: "dark", name: "Oscuro" },
  { id: "light", name: "Claro" },
  { id: "photo", name: "Foto" },
  { id: "contrast", name: "Contraste" },
] as const;

/* ───────── Small controls ───────── */

export function Segmented<T extends string | number>({ label, id, value, options, onChange }: { label: string; id: string; value: T; options: Array<{ value: T; name: string; hint?: string }>; onChange: (v: T) => void }) {
  return (
    <div className="nx-field-row">
      <span className="nx-field-label" id={id}>{label}</span>
      <div className="nx-seg" role="radiogroup" aria-labelledby={id}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} title={o.hint ?? o.name} onClick={() => onChange(o.value)}>
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Range control. With `commit` the value is kept locally while dragging and handed over once, when the pointer or
 * key is released (settings that the host saves at once must not write on every movement).
 */
export function Slider({ label, value, fallback, min, max, unit, onChange, onReset, note, commit }: { label: string; value: number | null; fallback: number; min: number; max: number; unit: string; onChange: (v: number) => void; onReset?: () => void; note?: string; commit?: boolean }) {
  const [local, setLocal] = useState<number | null>(null);
  const shown = local ?? value ?? fallback;
  const done = () => {
    if (local === null) return;
    setLocal(null);
    if (local !== (value ?? fallback)) onChange(local);
  };
  return (
    <div className="nx-field-row">
      <label className="nx-field-label">
        {label}
        <input type="range" min={min} max={max} step={1} value={shown} aria-label={label} aria-valuetext={shown + unit} style={{ ["--v" as string]: ((shown - min) / (max - min)) * 100 + "%" }}
          onChange={(e) => (commit ? setLocal(Number(e.target.value)) : onChange(Number(e.target.value)))}
          onPointerUp={commit ? done : undefined} onKeyUp={commit ? done : undefined} onBlur={commit ? done : undefined} />
      </label>
      <output className="nx-value">{shown}{unit}{value === null && local === null ? " · del estilo" : ""}</output>
      {onReset && (
        <button type="button" className="nx-icon-btn" aria-label={"Restablecer " + label.toLowerCase()} title="Restablecer" disabled={value === null} onClick={onReset}>
          <RotateCcw />
        </button>
      )}
      {note && <small className="nx-note nx-field-note">{note}</small>}
    </div>
  );
}

/* ───────── Live preview ───────── */

const SAMPLE = [
  { name: "Proyectos", icon: <Folder /> },
  { name: "Informe trimestral.xlsx", icon: <FileText /> },
  { name: "Fotos de viaje", icon: <Image /> },
  { name: "Música", icon: <Music /> },
  { name: "Juego.exe", icon: <Gamepad2 /> },
  { name: "Aplicaciones", icon: <LayoutGrid /> },
];

export function Preview({ ui, look, scope, backdrop, setBackdrop }: { ui: Ui; look: Look; scope: Scope; backdrop: string; setBackdrop: (b: string) => void }) {
  const card = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const cardScope = scope.kind === "dock" ? { kind: "global" as const } : scope;
  useLayoutEffect(() => {
    if (card.current) paintPreview(card.current, ui, look, cardScope);
    if (dock.current) paintPreview(dock.current, ui, look, { kind: "dock" });
  });
  const e = effectiveLook(look, cardScope);
  const title = scope.kind === "container" ? "Contenedor seleccionado" : "Archivos";
  return (
    <figure className="nx-preview" data-backdrop={backdrop} aria-label="Vista previa en vivo">
      <div className="nx-preview-stage" aria-hidden="true">
        <div ref={card} className="nx-preview-scope">
          <div className="nx-card nx-preview-card">
            <header className="nx-head">
              <span className="nx-mark-box"><Folder className="nx-mark" /></span>
              <span className="nx-title">{title}</span>
              <span className="nx-tool"><Search /></span>
              <span className="nx-tool"><Settings2 /></span>
            </header>
            <div className={e.iconSize === 64 ? "nx-grid nx-preview-grid wide" : "nx-grid nx-preview-grid"}>
              {SAMPLE.slice(0, e.iconSize === 64 ? 4 : 6).map((s, i) => (
                <span key={s.name} className={"nx-tile" + (i === 1 ? " selected" : "")} title={s.name}>
                  {React.cloneElement(s.icon, { className: "nx-art" })}
                  <span className="nx-name">{s.name}</span>
                </span>
              ))}
            </div>
            <div className="nx-pager">
              <span className="nx-dots"><span className="nx-dot" aria-current="page" /><span className="nx-dot" /><span className="nx-dot" /></span>
              <span className="nx-pagelabel">1 / 3</span>
            </div>
          </div>
        </div>
        <div ref={dock} className="nx-preview-scope nx-preview-dockwrap">
          <div className="nx-card nx-dock nx-preview-dock">
            <span className="nx-dock-btn"><Settings2 /></span>
            <span className="nx-dock-btn is-open"><Folder /></span>
            <span className="nx-dock-btn selected"><Gamepad2 /></span>
            <span className="nx-dock-btn"><LayoutGrid /></span>
          </div>
        </div>
      </div>
      <figcaption>
        <span>Vista previa en vivo</span>
        <span className="nx-seg small" role="radiogroup" aria-label="Fondo de la vista previa">
          {BACKDROPS.map((b) => (
            <button key={b.id} type="button" role="radio" aria-checked={backdrop === b.id} onClick={() => setBackdrop(b.id)}>{b.name}</button>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}

/* ───────── Panel ───────── */

export interface AppearanceProps {
  data: Manifest;
  /** Saved preferences (what the other windows show). */
  saved: Ui;
  /** Draft being edited (undefined = no pending changes). */
  draft: Ui | undefined;
  setDraft: React.Dispatch<React.SetStateAction<Ui | undefined>>;
  act: Act;
  sh: Shell;
  report?: NativeReport;
  fallback: string | null;
  compensated: boolean;
  alpha: number;
  section: SectionId;
  setSection: (s: SectionId) => void;
  container: string | null;
  setContainer: (id: string | null) => void;
}

/** Waits until NexDock is really using this configuration; throws the reason when it is saved but not active. */
export async function confirmTaskbar(now: Look) {
  const active = await invoke<{ companion: boolean; hideFullscreen: boolean; stepAside: boolean; reserved: boolean }>("taskbar", { op: "confirm", value: fingerprint(now.taskbar, now.glass) });
  const t = now.taskbar;
  if (active && (active.companion !== (t.mode !== "classic") || (active.companion && (active.hideFullscreen !== (t.fullscreen === "hide") || active.stepAside !== (t.overlap === "aside") || active.reserved !== t.reserve)))) throw "taskbar-not-applied";
}

export const lookOf = (ui: Ui) => normalizeLook(ui.look, ui);
/** Window sizing lives in the same document but is edited in Organizar › Contenedores and saved at once: a draft
 *  of Appearance always carries the stored value, so applying or resetting it never undoes a sizing change. */
const sized = (draft: Ui, saved: Ui): Look => {
  const stored = lookOf(saved);
  const look = lookOf(draft);
  // Pinned apps (edited from the bar itself) and the shape of the bar are saved at once, like window sizing.
  return { ...look, sizing: stored.sizing, frame: stored.frame, rows: stored.rows, welcome: stored.welcome, taskbar: { ...look.taskbar, pinned: stored.taskbar.pinned, shape: stored.taskbar.shape } };
};
export const isDirty = (saved: Ui, draft: Ui | undefined) => !!draft && JSON.stringify({ ...draft, look: serializeLook(sized(draft, saved)) }) !== JSON.stringify({ ...saved, look: serializeLook(lookOf(saved)) });

export function AppearancePanel(p: AppearanceProps) {
  const { data, saved, act, sh } = p;
  const ui = p.draft ?? saved;
  const look = useMemo(() => lookOf(ui), [ui]);
  const dirty = isDirty(saved, p.draft);
  const [backdrop, setBackdrop] = useState("photo");
  // Feedback in the action bar's status line (a toast would cover the bar's own buttons).
  const [applied, setApplied] = useState(false);
  const [applying, setApplying] = useState(false);
  // Stays in the status line: the error strip is cleared by the library reload that follows every change.
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (p.draft) setApplied(false);
  }, [p.draft]);
  const [recording, setRecording] = useState<"searchShortcut" | "globalSearchShortcut" | null>(null);
  const [probe, setProbe] = useState<NativeReport & { support?: { accent?: string | null } }>();
  useEffect(() => {
    invoke<NativeReport>("material", { native: false }).then(setProbe, () => setProbe(undefined));
  }, []);
  const info = p.report ?? probe;

  /** Edits the draft. `patch` changes the look; `uiPatch` the legacy fields that travel with it. */
  const edit = (patch: Partial<Look> = {}, uiPatch: Partial<Ui> = {}) => {
    const next = { ...look, ...patch };
    if (!("profile" in patch)) next.profile = matchesProfile(next);
    p.setDraft({ ...ui, ...uiPatch, look: serializeLook(next) });
  };

  const containerId = p.container ?? data.groups[0]?.id ?? null;
  const scope: Scope = p.section === "containers" && containerId ? { kind: "container", id: containerId } : p.section === "dock" || p.section === "taskbar" ? { kind: "dock" } : { kind: "global" };

  useEffect(() => {
    if (!recording) return;
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const chord = shortcutFromEvent(e);
      if (!chord) return;
      setRecording(null);
      // Shortcuts are not visual: they are saved at once, and carried into a pending draft.
      sh.run(() => act("setUi", { ui: { ...saved, [recording]: chord } }));
      if (p.draft) p.setDraft({ ...p.draft, [recording]: chord });
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [recording, saved, p.draft]);

  const apply = () => sh.run(async () => {
    const sent = p.draft ?? (problem ? saved : undefined); // after a failure, «Aplicar» tries the saved values again
    if (!sent) return;
    const look = sized(sent, saved);
    setApplying(true);
    setProblem("");
    try {
      await act("setUi", { ui: { ...sent, look: serializeLook(look) } });
      // Saved. Only what was sent leaves the draft: an option changed meanwhile stays pending (it used to be dropped
      // in silence while the status said «aplicada»).
      p.setDraft((now) => (now === sent ? undefined : now));
      // «Aplicada» is only said once NexDock confirms it is using this configuration.
      await confirmTaskbar(normalizeLook(serializeLook(look), sent));
      setApplied(true);
    } catch (e) {
      setProblem(describe(e));
    } finally {
      setApplying(false);
    }
  });
  /**
   * Shape of the bar («NexDock Obsidian» or «Taskbar clásica»): one click, saved at once. Only the shape changes (and
   * the classic dock becomes the bar); the rest of a pending draft stays pending.
   */
  const pickShape = (shape: BarShape) => sh.run(async () => {
    const shaped = (l: Look): Look => ({ ...l, taskbar: withShape(l.taskbar, shape) });
    const next = { ...saved, look: serializeLook(shaped(lookOf(saved))) };
    await act("setUi", { ui: next });
    p.setDraft((d) => d && { ...d, look: serializeLook(shaped(lookOf(d))) });
    await confirmTaskbar(normalizeLook(next.look, next));
  });
  const reset = () => {
    const stored = lookOf(saved);
    const fresh: Look = { ...DEFAULT_LOOK, profiles: look.profiles, containers: look.containers, sizing: stored.sizing, frame: stored.frame, rows: stored.rows, welcome: stored.welcome, taskbar: look.taskbar };
    p.setDraft({ ...DEFAULT_UI, searchShortcut: ui.searchShortcut, globalSearchShortcut: ui.globalSearchShortcut, look: serializeLook(fresh) });
  };

  const sections: Record<SectionId, React.ReactNode> = {
    styles: <StylesSection {...p} ui={ui} look={look} edit={edit} info={info} />,
    colors: <ColorsSection ui={ui} look={look} edit={edit} windowsAccent={probe?.support?.accent ?? null} />,
    surface: <SurfaceSection look={look} edit={edit} {...containerFloor(ui, look)} />,
    containers: <ContainersSection {...p} look={look} edit={edit} containerId={containerId} />,
    icons: <IconsSection look={look} edit={edit} />,
    dock: <DockSection {...p} look={look} edit={edit} />,
    taskbar: <TaskbarSection saved={saved} look={look} edit={edit} pickShape={pickShape} act={act} sh={sh} />,
    motion: <MotionSection ui={ui} look={look} edit={edit} recording={recording} setRecording={setRecording} />,
    profiles: <ProfilesSection {...p} ui={ui} look={look} edit={edit} />,
  };

  return (
    <div className="nx-look">
      <label className="nx-look-pick">
        <span className="nx-sr">Sección</span>
        <select aria-label="Sección de Apariencia" value={p.section} onChange={(e) => p.setSection(e.target.value as SectionId)}>
          {SECTIONS.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <nav className="nx-look-nav" aria-label="Secciones de Apariencia">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" id={"look-" + s.id} aria-current={p.section === s.id ? "page" : undefined} onClick={() => p.setSection(s.id)}>
            {s.name}
          </button>
        ))}
      </nav>
      <div className="nx-look-main">
        <Preview ui={ui} look={look} scope={scope} backdrop={backdrop} setBackdrop={setBackdrop} />
        <div className="nx-look-section" role="group" aria-labelledby={"look-h-" + p.section}>
          <h3 id={"look-h-" + p.section} className="nx-look-title">{SECTIONS.find((s) => s.id === p.section)!.name}</h3>
          {sections[p.section]}
        </div>
      </div>
      <div className="nx-look-bar" role="toolbar" aria-label="Cambios de apariencia">
        <span className="nx-note" role="status">{applying ? "Aplicando…" : problem || (dirty ? "Cambios sin aplicar" : applied ? "Apariencia aplicada · sin cambios pendientes" : "Sin cambios pendientes")}</span>
        <button type="button" className="nx-btn" onClick={reset} title="Carga los valores predeterminados en el borrador (pulsa Aplicar para guardarlos). Se conservan tus perfiles visuales, los ajustes de cada contenedor, la disposición de NexDock, la configuración de NexDock Taskbar y los atajos.">
          Restablecer
        </button>
        <button type="button" className="nx-btn" disabled={!p.draft} onClick={() => p.setDraft(undefined)}>
          Cancelar
        </button>
        <button type="button" className="nx-btn primary" disabled={(!dirty && !problem) || applying} onClick={apply}>
          Aplicar
        </button>
      </div>
    </div>
  );
}

/**
 * Window material that goes with a style. Solid is opaque and Fluent asks for Windows acrylic («Automático»). The
 * glass styles keep an explicit glass choice (Cristal, Reforzado, Acrílico) but never inherit the Solid or
 * «Automático» that Solid or Fluent left behind: Minimal after Fluent was opaque on a PC without transparency effects.
 */
export function presetMaterial(id: PresetId, current: Ui["material"]): Ui["material"] {
  if (id === "solid") return "solid";
  if (id === "fluent") return current === "glass" || current === "solid" ? "system" : current;
  return current === "solid" || current === "system" ? "glass" : current;
}

/**
 * Compensation as the containers see it. The organizer itself is a dense reading surface with a stricter floor
 * (engine/look.ts Env.dense), so its own tokens would overstate the adjustment.
 */
function containerFloor(ui: Ui, look: Look) {
  const { tokens } = previewTokens(ui, look, { kind: "global" });
  return { compensated: tokens.compensated, alpha: tokens.alpha };
}

/** The profile whose body equals the look, if any (so «Liquid Glass» stays marked until something changes). */
export function matchesProfile(look: Look): string | null {
  const body = JSON.stringify(profileBody(look));
  return [...BUILTIN_PROFILES, ...look.profiles].find((pr) => JSON.stringify(pr.body) === body)?.id ?? null;
}

export type Edit = (patch?: Partial<Look>, uiPatch?: Partial<Ui>) => void;

/* ───────── Sections ───────── */

export function PresetCards({ value, onPick, ui, labelId }: { value: PresetId; onPick: (id: PresetId) => void; ui: Ui; labelId: string }) {
  return (
    <div className="nx-presets" role="radiogroup" aria-labelledby={labelId}>
      {PRESET_IDS.map((id) => {
        const { tokens } = previewTokens(ui, { ...DEFAULT_LOOK, preset: id, glass: lookOf(ui).glass, theme: lookOf(ui).theme });
        return (
          <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onPick(id)} className="nx-preset">
            <span className="nx-preset-swatch" aria-hidden="true" style={tokens.vars as React.CSSProperties}>
              <span className="nx-preset-glass"><b /><i /><i /></span>
            </span>
            <strong>{PRESETS[id].name}</strong>
            <small>{PRESETS[id].text}</small>
          </button>
        );
      })}
    </div>
  );
}

/** 0.3.0-beta.2 · The three finishes of Liquid Glass. Each sample is painted with the finish's own tokens. */
function GlassCards({ look, onPick, ui }: { look: Look; onPick: (id: GlassId) => void; ui: Ui }) {
  return (
    <div className="nx-presets nx-glasses" role="radiogroup" aria-labelledby="nx-h-glass" aria-describedby="nx-glass-note">
      {GLASS_IDS.map((id) => {
        const { tokens } = previewTokens(ui, { ...DEFAULT_LOOK, preset: "liquid", glass: id, theme: darkOnly(id) ? "dark" : look.theme });
        return (
          <button key={id} type="button" role="radio" aria-checked={look.preset === "liquid" && look.glass === id && !(darkOnly(id) && look.theme === "light")} data-glass-option={id} onClick={() => onPick(id)} className="nx-preset">
            <span className="nx-preset-swatch" aria-hidden="true" style={tokens.vars as React.CSSProperties}>
              <span className="nx-preset-glass">
                <span className="nx-glass-head"><b /><i /></span>
                <span className="nx-glass-tiles"><b /><b /><b /></span>
              </span>
            </span>
            <strong>{GLASSES[id].name}</strong>
            <small>{GLASSES[id].text}</small>
          </button>
        );
      })}
    </div>
  );
}

function StylesSection({ ui, look, edit, info, fallback }: AppearanceProps & { ui: Ui; look: Look; edit: Edit; info?: NativeReport }) {
  const pickPreset = (id: PresetId) => {
    const material = presetMaterial(id, ui.material);
    edit({ preset: id, opacity: null, reflections: null, shadow: null, radius: null }, { material });
  };
  /** Picking a finish also selects Liquid Glass and lets the finish decide opacity, light and shadow. */
  const pickGlass = (glass: GlassId) =>
    edit({ preset: "liquid", glass, opacity: null, reflections: null, shadow: null, ...(darkOnly(glass) ? { theme: "dark" as const } : {}) }, { material: presetMaterial("liquid", ui.material) });
  return (
    <>
      <span className="nx-field-label" id="nx-h-glass">Material Liquid Glass</span>
      <GlassCards look={look} onPick={pickGlass} ui={ui} />
      <p className="nx-note" id="nx-glass-note" style={{ margin: 0 }}>
        Se aplica a todas las ventanas de NexSpace que usan Liquid Glass; solo cambia el acabado, no el tamaño ni la disposición. Los acabados Neon y los cuatro minimalistas son de vidrio oscuro: al elegirlos se usa el tema oscuro.
        {info?.active ? "" : " Ahora mismo Windows no ofrece desenfoque a estas ventanas, así que el fondo no se difumina: el esmerilado lo sustituye por un velo casi opaco."}
      </p>
      <span className="nx-field-label" id="nx-h-preset">Estilo visual</span>
      <PresetCards value={look.preset} onPick={pickPreset} ui={ui} labelId="nx-h-preset" />
      <div className="nx-group">
        <h3 id="nx-h-material">Material base de las ventanas</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-material" aria-describedby="nx-material-status" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {MATERIALS.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={ui.material === m.id} onClick={() => edit(m.id === "solid" ? { preset: "solid" } : look.preset === "solid" ? { preset: "liquid" } : {}, { material: m.id })}>
              {m.name}
              <small>{m.text}</small>
            </button>
          ))}
        </div>
        <p id="nx-material-status" className="nx-note" role="status" style={{ margin: 0 }}>
          {info?.active
            ? "Acrílico de Windows activo en esta ventana." + (info.forced ? " (Forzado solo para pruebas aisladas.)" : "")
            : info?.support?.native === false || (ui.material === "native" && fallback)
              ? "Acrílico de Windows · " + nativeReason(fallback ?? info?.support?.reason)
              : "El acrílico de Windows se aplica solo cuando el sistema lo permite."}
        </p>
        <p className="nx-note" style={{ margin: 0 }}>
          Sin acrílico, el vidrio es un tinte translúcido: el navegador integrado no puede desenfocar el escritorio que hay detrás de la ventana.
        </p>
      </div>
      <Segmented label="Menús y hojas" id="nx-h-menus" value={look.menus} onChange={(menus) => edit({ menus })}
        options={[{ value: "match", name: "Como la superficie" }, { value: "solid", name: "Sólidos" }]} />
    </>
  );
}

function ColorsSection({ ui, look, edit, windowsAccent }: { ui: Ui; look: Look; edit: Edit; windowsAccent: string | null }) {
  const current = look.accent ?? globalAccent(ui);
  const [hex, setHex] = useState(current);
  useEffect(() => setHex(current), [current]);
  const setAccent = (value: string) => edit({ accent: null }, { accent: value.toLowerCase() });
  return (
    <>
      <Segmented label="Tema" id="nx-h-theme" value={look.theme} onChange={(theme) => edit({ theme })}
        options={[{ value: "light", name: "Claro" }, { value: "dark", name: "Oscuro" }, { value: "system", name: "Automático", hint: "Sigue el modo de aplicaciones de Windows" }]} />
      <div className="nx-group">
        <h3 id="nx-h-accent">Color de acento</h3>
        <div className="nx-swatches" role="radiogroup" aria-labelledby="nx-h-accent">
          {ACCENTS.map((a) => (
            <button key={a.key} type="button" role="radio" className="nx-swatch" title={a.name} aria-label={a.name}
              aria-checked={current.toLowerCase() === a.hex} style={{ background: a.hex }} onClick={() => setAccent(a.hex)} />
          ))}
          <label className="nx-note nx-inline">
            <input type="color" aria-label="Color personalizado" value={/^#[0-9a-f]{6}$/i.test(current) ? current : "#7fd1c2"} onChange={(e) => setAccent(e.target.value)} />
            Personalizado
          </label>
        </div>
        <div className="nx-field-row">
          <label className="nx-field-label">
            Hexadecimal
            <input className="nx-field nx-hex" aria-label="Color hexadecimal" value={hex} maxLength={7} spellCheck={false}
              aria-invalid={!/^#[0-9a-f]{6}$/i.test(hex)}
              onChange={(e) => { setHex(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setAccent(e.target.value); }} />
          </label>
          <button type="button" className="nx-btn" disabled={!windowsAccent} title={windowsAccent ? "Copia el acento actual de Windows (solo lectura)" : "No se pudo leer el acento de Windows"}
            onClick={() => windowsAccent && setAccent(windowsAccent)}>
            Usar acento de Windows
          </button>
          <button type="button" className="nx-btn" onClick={() => edit({ accent: null }, { accent: "system" })}>
            Restablecer color
          </button>
        </div>
        {!/^#[0-9a-f]{6}$/i.test(hex) && <p className="nx-note nx-error" role="alert">Escribe un color como #7fd1c2.</p>}
        <p className="nx-note" style={{ margin: 0 }}>El contraste se ajusta solo para que el texto y el foco sigan siendo legibles.</p>
      </div>
    </>
  );
}

function SurfaceSection({ look, edit, compensated, alpha }: { look: Look; edit: Edit; compensated: boolean; alpha: number }) {
  const spec = presetSpec(look);
  const solid = look.preset === "solid";
  return (
    <>
      <Slider label="Opacidad" value={look.opacity} fallback={Math.round(spec.opacity * 100)} min={LIMITS.opacity[0]} max={LIMITS.opacity[1]} unit=" %"
        onChange={(opacity) => edit({ opacity })} onReset={() => edit({ opacity: null })}
        note={solid ? "El estilo Solid siempre es opaco." : compensated ? `Ajustada a ${Math.round(alpha * 100)} % en los contenedores para mantener el texto legible; tu valor se conserva. El organizador usa un mínimo mayor porque tiene más texto.` : undefined} />
      <Slider label="Intensidad del vidrio" value={look.intensity} fallback={60} min={0} max={100} unit="" onChange={(intensity) => edit({ intensity })}
        onReset={look.intensity !== 60 ? () => edit({ intensity: 60 }) : undefined} note="Controla a la vez reflejo, borde luminoso y profundidad." />
      <Slider label="Reflejos" value={look.reflections} fallback={spec.reflections} min={0} max={100} unit=" %" onChange={(reflections) => edit({ reflections })} onReset={() => edit({ reflections: null })} />
      <Segmented label="Sombras" id="nx-h-shadow" value={look.shadow ?? spec.shadow} onChange={(shadow) => edit({ shadow })}
        options={[{ value: "none", name: "Ninguna" }, { value: "soft", name: "Suave" }, { value: "normal", name: "Normal" }, { value: "deep", name: "Profunda" }]} />
      <Slider label="Radio de esquinas" value={look.radius} fallback={spec.radius} min={LIMITS.radius[0]} max={LIMITS.radius[1]} unit=" px" onChange={(radius) => edit({ radius })} onReset={() => edit({ radius: null })}
        note="Con el acrílico de Windows, DWM recorta las ventanas a 8 px; el radio elegido se usa en los demás materiales." />
    </>
  );
}

function IconsSection({ look, edit }: { look: Look; edit: Edit }) {
  return (
    <>
      <Segmented label="Estilo de iconos" id="nx-h-iconstyle" value={look.iconStyle} onChange={(iconStyle) => edit({ iconStyle })}
        options={[{ value: "original", name: "Original", hint: "Iconos de Windows sin decoración" }, { value: "glass", name: "Glass", hint: "Icono original sobre una placa de vidrio" }, { value: "minimal", name: "Minimal", hint: "Sin placa ni sombra" }]} />
      <Segmented label="Tamaño de iconos" id="nx-h-iconsize" value={look.iconSize} onChange={(iconSize) => edit({ iconSize })}
        options={[{ value: "auto", name: "Según densidad" }, { value: 32, name: "32" }, { value: 40, name: "40" }, { value: 48, name: "48" }, { value: 64, name: "64" }]} />
      <Slider label="Separación entre iconos" value={look.iconGap} fallback={4} min={LIMITS.iconGap[0]} max={LIMITS.iconGap[1]} unit=" px" onChange={(iconGap) => edit({ iconGap })} onReset={() => edit({ iconGap: null })} />
      <Segmented label="Densidad" id="nx-h-density" value={look.density} onChange={(density) => edit({ density }, { tileSize: density })}
        options={[{ value: "compact", name: "Compacta" }, { value: "comfortable", name: "Normal" }, { value: "large", name: "Amplia" }]} />
      <Segmented label="Etiquetas" id="nx-h-labels" value={look.labels} onChange={(labels) => edit({ labels })}
        options={[{ value: "always", name: "Siempre" }, { value: "hover", name: "Al pasar el cursor" }, { value: "hidden", name: "Ocultas" }]} />
      <Segmented label="Extensiones en los nombres" id="nx-h-extensions" value={look.extensions} onChange={(extensions) => edit({ extensions })}
        options={[{ value: "hide-links", name: "Ocultar .lnk y .url" }, { value: "show", name: "Mostrar todas" }]} />
      <Segmented label="Encabezado" id="nx-h-header" value={look.header} onChange={(header) => edit({ header })}
        options={[{ value: "full", name: "Completo" }, { value: "compact", name: "Compacto" }]} />
      <p className="nx-note">El nombre completo sigue disponible en la descripción emergente y para lectores de pantalla. La capacidad de cada página se recalcula con el tamaño elegido; nunca se desborda.</p>
    </>
  );
}

function ContainersSection({ data, look, edit, containerId, setContainer }: AppearanceProps & { look: Look; edit: Edit; containerId: string | null }) {
  if (!containerId) return <p className="nx-note">No hay contenedores en este perfil.</p>;
  const override = look.containers[containerId];
  const custom = !!override;
  const eff = effectiveLook(look, { kind: "container", id: containerId });
  const set = (patch: ContainerLook) => {
    const global = effectiveLook(look);
    const next = diffOverride<ContainerLook>(global as ContainerLook, { ...(override ?? {}), ...patch });
    const containers = { ...look.containers };
    if (Object.keys(next).length) containers[containerId] = next;
    else delete containers[containerId];
    edit({ containers });
  };
  const inherit = () => {
    const containers = { ...look.containers };
    delete containers[containerId];
    edit({ containers });
  };
  return (
    <>
      <div className="nx-field-row">
        <label className="nx-field-label">
          Contenedor
          <select aria-label="Contenedor" value={containerId} onChange={(e) => setContainer(e.target.value)}>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}{look.containers[g.id] ? " · personalizado" : ""}</option>
            ))}
          </select>
        </label>
      </div>
      <Segmented label="Configuración" id="nx-h-inherit" value={custom ? "custom" : "inherit"}
        onChange={(v) => (v === "inherit" ? inherit() : set({ iconSize: eff.iconSize === "auto" ? 48 : eff.iconSize }))}
        options={[{ value: "inherit", name: "Heredar global" }, { value: "custom", name: "Personalizar" }]} />
      {custom && (
        <>
          <Segmented label="Estilo" id="nx-h-c-preset" value={eff.preset} onChange={(preset) => set({ preset })} options={PRESET_IDS.map((id) => ({ value: id, name: PRESETS[id].name }))} />
          <div className="nx-field-row">
            <span className="nx-field-label" id="nx-h-c-accent">Acento</span>
            <div className="nx-swatches" role="radiogroup" aria-labelledby="nx-h-c-accent">
              {ACCENTS.map((a) => (
                <button key={a.key} type="button" role="radio" className="nx-swatch" aria-label={"Acento del contenedor: " + a.name} title={a.name} aria-checked={eff.accent === a.hex} style={{ background: a.hex }} onClick={() => set({ accent: a.hex })} />
              ))}
            </div>
          </div>
          <Slider label="Opacidad del contenedor" value={override?.opacity ?? null} fallback={eff.opacity ?? Math.round(PRESETS[eff.preset].opacity * 100)} min={20} max={95} unit=" %" onChange={(opacity) => set({ opacity })} />
          <Slider label="Radio del contenedor" value={override?.radius ?? null} fallback={eff.radius ?? PRESETS[eff.preset].radius} min={4} max={24} unit=" px" onChange={(radius) => set({ radius })} />
          <Segmented label="Tamaño de iconos" id="nx-h-c-size" value={eff.iconSize} onChange={(iconSize) => set({ iconSize })}
            options={[{ value: "auto", name: "Auto" }, { value: 32, name: "32" }, { value: 40, name: "40" }, { value: 48, name: "48" }, { value: 64, name: "64" }]} />
          <Segmented label="Densidad" id="nx-h-c-density" value={eff.density} onChange={(density) => set({ density })}
            options={[{ value: "compact", name: "Compacta" }, { value: "comfortable", name: "Normal" }, { value: "large", name: "Amplia" }]} />
          <Segmented label="Etiquetas" id="nx-h-c-labels" value={eff.labels} onChange={(labels) => set({ labels })}
            options={[{ value: "always", name: "Siempre" }, { value: "hover", name: "Al pasar" }, { value: "hidden", name: "Ocultas" }]} />
          <Segmented label="Iconos" id="nx-h-c-icons" value={eff.iconStyle} onChange={(iconStyle) => set({ iconStyle })}
            options={[{ value: "original", name: "Original" }, { value: "glass", name: "Glass" }, { value: "minimal", name: "Minimal" }]} />
          <Segmented label="Encabezado" id="nx-h-c-header" value={eff.header} onChange={(header) => set({ header })}
            options={[{ value: "full", name: "Completo" }, { value: "compact", name: "Compacto" }]} />
          <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="nx-btn" onClick={inherit}>Restablecer a la configuración global</button>
          </div>
          <p className="nx-note">Solo se guardan las diferencias con la configuración global. La distribución en cuadrícula o lista se cambia desde el menú del contenedor.</p>
        </>
      )}
    </>
  );
}

function DockSection({ data, look, edit, act, sh }: AppearanceProps & { look: Look; edit: Edit }) {
  const dockSize = data.dock?.size ?? 44;
  const spacing = data.dock?.spacing ?? 8;
  const d = look.dock;
  const eff = effectiveLook(look, { kind: "dock" });
  const set = (patch: DockLook) => {
    const next: DockLook = { ...d, ...patch };
    for (const k of Object.keys(next) as Array<keyof DockLook>) if (next[k] === undefined || next[k] === null) delete next[k];
    edit({ dock: next });
  };
  return (
    <>
      <Segmented label="Estilo de NexDock" id="nx-h-d-preset" value={d.preset ?? "inherit"} onChange={(v) => set({ preset: v === "inherit" ? undefined : (v as PresetId) })}
        options={[{ value: "inherit", name: "Como el global" }, ...PRESET_IDS.map((id) => ({ value: id, name: PRESETS[id].name }))]} />
      <Slider label="Opacidad de NexDock" value={d.opacity ?? null} fallback={eff.opacity ?? Math.round(PRESETS[eff.preset].opacity * 100)} min={20} max={95} unit=" %" onChange={(opacity) => set({ opacity })} onReset={() => set({ opacity: undefined })} />
      <Slider label="Reflejos de NexDock" value={d.reflections ?? null} fallback={eff.reflections ?? PRESETS[eff.preset].reflections} min={0} max={100} unit=" %" onChange={(reflections) => set({ reflections })} onReset={() => set({ reflections: undefined })} />
      <Segmented label="Sombras de NexDock" id="nx-h-d-shadow" value={d.shadow ?? "inherit"} onChange={(v) => set({ shadow: v === "inherit" ? undefined : v })}
        options={[{ value: "inherit", name: "Como el global" }, { value: "none", name: "Ninguna" }, { value: "soft", name: "Suave" }, { value: "normal", name: "Normal" }, { value: "deep", name: "Profunda" }]} />
      <div className="nx-field-row">
        <span className="nx-field-label" id="nx-h-d-accent">Acento de NexDock</span>
        <div className="nx-swatches" role="radiogroup" aria-labelledby="nx-h-d-accent">
          <button type="button" role="radio" className="nx-btn" aria-checked={!d.accent} onClick={() => set({ accent: undefined })}>Global</button>
          {ACCENTS.map((a) => (
            <button key={a.key} type="button" role="radio" className="nx-swatch" aria-label={"Acento de NexDock: " + a.name} title={a.name} aria-checked={d.accent === a.hex} style={{ background: a.hex }} onClick={() => set({ accent: a.hex })} />
          ))}
        </div>
      </div>
      <Segmented label="Indicador de abierto" id="nx-h-d-ind" value={d.indicators ?? "dot"} onChange={(indicators) => set({ indicators })}
        options={[{ value: "dot", name: "Punto" }, { value: "bar", name: "Barra" }, { value: "none", name: "Ninguno" }]} />
      <div className="nx-group nx-immediate" aria-describedby="nx-dock-now">
        <p className="nx-now" id="nx-dock-now"><Zap aria-hidden="true" /> Se aplica al momento · no depende de Aplicar ni Cancelar</p>
        <h3 id="nx-h-dock-layout">Disposición</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-dock-layout">
          <button type="button" role="radio" aria-checked={!data.vertical && dockSize !== 36} onClick={() => sh.run(async () => { if (data.vertical) await act("vertical", { flag: false }); if (dockSize === 36) await act("dockSize", { index: 44 }); })}>
            Horizontal<small>Centrado abajo</small>
          </button>
          <button type="button" role="radio" aria-checked={data.vertical} onClick={() => sh.run(() => act("vertical", { flag: true }))}>
            Vertical<small>En el borde izquierdo</small>
          </button>
          <button type="button" role="radio" aria-checked={!data.vertical && dockSize === 36} onClick={() => sh.run(async () => { if (data.vertical) await act("vertical", { flag: false }); await act("dockSize", { index: 36 }); })}>
            Compacto<small>Horizontal y más bajo</small>
          </button>
        </div>
        <h3 id="nx-h-dock">Tamaño de NexDock</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-dock">
          {DOCK_SIZES.map((s) => (
            <button key={s.size} type="button" role="radio" aria-checked={dockSize === s.size} onClick={() => sh.run(() => act("dockSize", { index: s.size }))}>{s.name}</button>
          ))}
        </div>
        <Slider label="Separación de NexDock" value={spacing} fallback={8} min={4} max={20} unit=" px" commit onChange={(v) => sh.run(() => act("dockSpacing", { index: v }))} />
      </div>
    </>
  );
}

function MotionSection({ ui, look, edit, recording, setRecording }: { ui: Ui; look: Look; edit: Edit; recording: string | null; setRecording: (r: "searchShortcut" | "globalSearchShortcut" | null) => void }) {
  return (
    <>
      <Segmented label="Animaciones" id="nx-h-motion" value={look.motion} onChange={(motion) => edit({ motion }, { motion: motion === "reduced" ? "reduced" : "system" })}
        options={[{ value: "reduced", name: "Reducidas" }, { value: "normal", name: "Normales" }, { value: "enhanced", name: "Mejoradas" }]} />
      <p className="nx-note">«Efectos de animación» desactivado en Windows siempre tiene prioridad. Solo se animan opacidad y posición; nunca el desenfoque.</p>
      <div className="nx-group nx-immediate" aria-describedby="nx-keys-now">
        <p className="nx-now" id="nx-keys-now"><Zap aria-hidden="true" /> Se aplica al momento · no depende de Aplicar ni Cancelar</p>
        <h3>Atajos de búsqueda</h3>
        {([["searchShortcut", "Buscar en el contenedor"], ["globalSearchShortcut", "Buscar en NexSpace"]] as const).map(([field, text]) => (
          <div className="nx-line" key={field}>
            <span className="grow">{text}</span>
            <kbd className="nx-kbd">{recording === field ? "Pulsa la combinación…" : ui[field]}</kbd>
            <button type="button" className="nx-btn" onClick={() => setRecording(recording === field ? null : field)}>{recording === field ? "Cancelar" : "Cambiar"}</button>
          </div>
        ))}
        <p className="nx-note" style={{ margin: 0 }}>Evita Ctrl+Alt (AltGr) y las combinaciones de Windows. Requiere Ctrl, Mayús o Alt, o una tecla de función.</p>
      </div>
      <p className="nx-note">Contraste alto de Windows: NexSpace usa los colores del sistema y desactiva reflejos y transparencias.</p>
    </>
  );
}

function ProfilesSection({ ui, look, edit, sh }: AppearanceProps & { ui: Ui; look: Look; edit: Edit }) {
  const all = [...BUILTIN_PROFILES.map((p) => ({ ...p, builtin: true })), ...look.profiles.map((p) => ({ ...p, builtin: false }))];
  const [selected, setSelected] = useState(look.profile ?? all[0].id);
  const chosen = all.find((p) => p.id === selected) ?? all[0];
  const newId = () => "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const applyBody = (body: ProfileBody, id: string) => {
    const material = presetMaterial(body.preset, ui.material);
    edit({ ...body, profile: id }, { material, tileSize: body.density, motion: body.motion === "reduced" ? "reduced" : "system" });
  };
  const save = (profiles: typeof look.profiles, extra: Partial<Look> = {}) => edit({ profiles, ...extra });
  const exists = (name: string) => all.some((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const named = (name: string) => {
    const n = name.trim().slice(0, 40);
    if (!n) throw "invalid-profile-name";
    if (exists(n)) throw "duplicate-profile-name";
    return n;
  };
  return (
    <>
      <ul className="nx-profiles" role="radiogroup" aria-label="Perfiles visuales">
        {all.map((pr) => (
          <li key={pr.id}>
            <button type="button" role="radio" aria-checked={selected === pr.id} onClick={() => setSelected(pr.id)}>
              <strong>{pr.name}</strong>
              <small>{pr.builtin ? "Predeterminado" : "Personalizado"}{look.profile === pr.id ? " · en uso" : ""}</small>
            </button>
          </li>
        ))}
      </ul>
      <div className="nx-actions nx-wrap" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="nx-btn primary" onClick={() => applyBody(chosen.body, chosen.id)}>Aplicar perfil</button>
        <button type="button" className="nx-btn" disabled={look.profiles.length >= 24}
          onClick={() => sh.ask({ title: "Nombre del perfil nuevo (con los ajustes actuales)", value: "Mi estilo", confirm: "Crear", apply: async (name) => { const id = newId(); save([...look.profiles, { id, name: named(name), body: profileBody(look) }], { profile: id }); setSelected(id); } })}>
          Crear desde los ajustes actuales
        </button>
        <button type="button" className="nx-btn" disabled={look.profiles.length >= 24}
          onClick={() => sh.ask({ title: "Nombre de la copia", value: chosen.name + " (copia)", confirm: "Duplicar", apply: async (name) => { const id = newId(); save([...look.profiles, { id, name: named(name), body: chosen.body }]); setSelected(id); } })}>
          Duplicar
        </button>
        {!chosen.builtin && (
          <>
            <button type="button" className="nx-btn" onClick={() => save(look.profiles.map((x) => (x.id === chosen.id ? { ...x, body: profileBody(look) } : x)), { profile: chosen.id })}>Guardar ajustes actuales aquí</button>
            <button type="button" className="nx-btn" onClick={() => sh.ask({ title: "Renombrar perfil", value: chosen.name, confirm: "Guardar", apply: async (name) => { const n = name.trim().slice(0, 40); if (!n) throw "invalid-profile-name"; if (n.toLowerCase() !== chosen.name.toLowerCase() && exists(n)) throw "duplicate-profile-name"; save(look.profiles.map((x) => (x.id === chosen.id ? { ...x, name: n } : x))); } })}>Renombrar</button>
            <button type="button" className="nx-btn danger" onClick={() => sh.ask({ title: `¿Eliminar el perfil visual «${chosen.name}»? No afecta a tus contenedores.`, confirm: "Eliminar", apply: async () => { save(look.profiles.filter((x) => x.id !== chosen.id), look.profile === chosen.id ? { profile: null } : {}); setSelected(all[0].id); } })}>Eliminar</button>
          </>
        )}
      </div>
      <div className="nx-actions nx-wrap" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="nx-btn" onClick={() => sh.run(async () => { await navigator.clipboard.writeText(JSON.stringify({ nexspaceProfile: 1, name: chosen.name, body: chosen.body })); sh.toast("Perfil copiado al portapapeles."); })}>
          Exportar al portapapeles
        </button>
        <button type="button" className="nx-btn" disabled={look.profiles.length >= 24}
          onClick={() => sh.ask({ title: "Pega el perfil exportado", value: "", confirm: "Importar", maxLength: 8000, apply: async (text) => {
            let raw: { nexspaceProfile?: number; name?: string; body?: unknown };
            try { raw = JSON.parse(text); } catch { throw "invalid-profile"; }
            if (raw?.nexspaceProfile !== 1 || typeof raw.name !== "string") throw "invalid-profile";
            // Imported values go through the same validation as stored ones (clamped, unknown keys dropped).
            const body = profileBody(normalizeLook({ v: 1, ...(raw.body as object) }));
            let name = raw.name.trim().slice(0, 34) || "Importado";
            while (exists(name)) name += " ·";
            const id = newId();
            save([...look.profiles, { id, name, body }]);
            setSelected(id);
          } })}>
          Importar
        </button>
      </div>
      <p className="nx-note">Los perfiles visuales solo guardan apariencia: no cambian tus perfiles de escritorio, contenedores ni referencias. Los predeterminados no se pueden eliminar. Los cambios se guardan al pulsar «Aplicar».</p>
    </>
  );
}
