/**
 * 0.3.0-beta.3 · «Personalizar NexDock»: one screen for the bar, opened from the bar itself (clic derecho ›
 * Personalizar NexDock…) or from Apariencia. Every control is an existing setting with its existing effect; this
 * screen only gathers them next to a live preview of the real bar. What does not fit here stays in «Más opciones»
 * (Apariencia › NexDock Taskbar and NexDock), unchanged.
 *
 * Like the rest of Apariencia, the controls edit the draft (Aplicar / Cancelar). The shape and the orientation of
 * the bar are saved at once, as they always were, and the group that holds them says so.
 */
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Zap } from "lucide-react";
import type { Manifest, Ui } from "../bridge";
import { PRESETS, PRESET_IDS, effectiveLook, normalizeLook, type DockLook, type Look, type PresetId } from "../engine/look";
import { MODULES, effectiveModules, moveModule, setVariant, type BarShape, type ModuleId, type TaskbarConfig } from "../engine/taskbar";
import { Segmented, Slider, type Edit } from "./AppearancePanel";
import { squeezeNote, useSqueezed } from "../taskbar/squeezed";
import { BarShot } from "./BarPreview";
import type { useShell } from "./primitives";

type Act = (op: string, fields?: Record<string, unknown>) => Promise<void>;

/** «Tamaño» of the bar with modules: the same height and icon size that «Más opciones» sets one by one. */
export const BAR_SIZES = [
  { id: "compact", name: "Compacto", height: 56, icon: 26 },
  { id: "medium", name: "Mediano", height: 64, icon: 30 },
  { id: "large", name: "Grande", height: 76, icon: 36 },
] as const;
/** Size of the classic NexDock (host geometry, saved at once). */
const DOCK_SIZES = [
  { size: 36, name: "Compacto" },
  { size: 44, name: "Mediano" },
  { size: 56, name: "Grande" },
];

export function NexDockCustomize({ data, ui, saved, look, edit, pickShape, act, sh, onMore }: {
  data: Manifest;
  /** Draft (or saved) preferences, for the preview. */
  ui: Ui;
  saved: Ui;
  look: Look;
  edit: Edit;
  pickShape: (shape: BarShape) => Promise<unknown> | void;
  act: Act;
  sh: ReturnType<typeof useShell>;
  /** Opens the full NexDock Taskbar section. */
  onMore: () => void;
}) {
  const t = look.taskbar;
  const stored = normalizeLook(saved.look, saved).taskbar;
  const on = t.mode === "companion";
  const [vertical, setVertical] = useState(!!data.vertical);
  useEffect(() => setVertical(!!data.vertical), [data.vertical]);

  const set = (patch: Partial<TaskbarConfig>) => edit({ taskbar: { ...t, ...patch } });
  const setModule = (id: ModuleId, enabled: boolean) => set({ modules: t.modules.map((m) => (m.id === id ? { ...m, enabled } : m)) });
  const d = look.dock;
  const eff = effectiveLook(look, { kind: "dock" });
  const setDock = (patch: DockLook) => {
    const next: DockLook = { ...d, ...patch };
    for (const k of Object.keys(next) as Array<keyof DockLook>) if (next[k] === undefined || next[k] === null) delete next[k];
    edit({ dock: next });
  };
  const size = BAR_SIZES.find((s) => s.height === t.height && s.icon === t.icon)?.id ?? "custom";
  const dockSize = data.dock?.size ?? 44;
  const modules = effectiveModules(t);
  const squeezed = useSqueezed();

  return (
    <div className="nx-ndc">
      <section className="nx-ndc-preview" aria-labelledby="nx-ndc-h-preview">
        <header>
          <div>
            <h3 id="nx-ndc-h-preview">Vista previa</h3>
            <p className="nx-note">Así se verá tu barra, con aplicaciones de ejemplo. Nada se guarda hasta pulsar Aplicar.</p>
          </div>
          <span className="nx-seg small" role="radiogroup" aria-label="Orientación de la vista previa">
            <button type="button" role="radio" aria-checked={!vertical} onClick={() => setVertical(false)}>Horizontal</button>
            <button type="button" role="radio" aria-checked={vertical} onClick={() => setVertical(true)}>Vertical</button>
          </span>
        </header>
        <BarShot mode={on ? "companion" : "classic"} data={data} ui={ui} vertical={vertical} height={vertical ? 460 : undefined} />
      </section>

      <div className="nx-ndc-cols">
        <div className="nx-ndc-col">
          <div className="nx-group nx-immediate" aria-describedby="nx-ndc-now">
            <p className="nx-now" id="nx-ndc-now"><Zap aria-hidden="true" /> Se aplica al momento · no depende de Aplicar ni Cancelar</p>
            <Segmented label="Forma de la barra" id="nx-ndc-h-shape" value={stored.mode === "companion" ? stored.shape : "none"}
              onChange={(shape) => shape !== "none" && shape !== stored.shape && pickShape(shape)}
              options={[{ value: "obsidian", name: "NexDock Obsidian", hint: "Con relieve en Inicio y en el reproductor" }, { value: "classic", name: "Taskbar clásica", hint: "Una cápsula lisa" }]} />
            <Segmented label="Orientación" id="nx-ndc-h-orient" value={data.vertical ? "v" : "h"}
              onChange={(v) => (v === "v") !== !!data.vertical && sh.run(() => act("vertical", { flag: v === "v" }))}
              options={[{ value: "h", name: "Horizontal", hint: "Centrada abajo" }, { value: "v", name: "Vertical", hint: "En el borde izquierdo" }]} />
            {!on && <p className="nx-note" style={{ margin: 0 }}>Ahora usas NexDock clásico. Al elegir una forma, NexDock pasa a la barra con módulos; puedes volver en Más opciones › Modo.</p>}
          </div>

          <Segmented label="Estilo de NexDock" id="nx-ndc-h-style" value={d.preset ?? "inherit"} onChange={(v) => setDock({ preset: v === "inherit" ? undefined : (v as PresetId) })}
            options={[{ value: "inherit", name: "Como el global", hint: "El estilo y el acabado elegidos en Estilos y materiales" }, ...PRESET_IDS.map((id) => ({ value: id, name: PRESETS[id].name }))]} />
          {on ? (
            <Segmented label="Tamaño" id="nx-ndc-h-size" value={size} onChange={(id) => { const s = BAR_SIZES.find((x) => x.id === id); if (s) set({ height: s.height, icon: s.icon }); }}
              options={[...BAR_SIZES.map((s) => ({ value: s.id as string, name: s.name, hint: `Altura ${s.height} px · iconos de ${s.icon} px` })), ...(size === "custom" ? [{ value: "custom", name: "Personalizado", hint: `Altura ${t.height} px · iconos de ${t.icon} px (Más opciones)` }] : [])]} />
          ) : (
            <Segmented label="Tamaño (al momento)" id="nx-ndc-h-dsize" value={dockSize} onChange={(index) => sh.run(() => act("dockSize", { index }))}
              options={DOCK_SIZES.map((s) => ({ value: s.size, name: s.name }))} />
          )}
          <Slider label="Opacidad de NexDock" value={d.opacity ?? null} fallback={eff.opacity ?? Math.round(PRESETS[eff.preset].opacity * 100)} min={20} max={95} unit=" %" onChange={(opacity) => setDock({ opacity })} onReset={() => setDock({ opacity: undefined })} />
          <Slider label="Reflejos de NexDock" value={d.reflections ?? null} fallback={eff.reflections ?? PRESETS[eff.preset].reflections} min={0} max={100} unit=" %" onChange={(reflections) => setDock({ reflections })} onReset={() => setDock({ reflections: undefined })} />
          {on && (
            <Segmented label="Distribución" id="nx-ndc-h-layout" value={t.layout} onChange={(layout) => set({ layout })}
              options={[{ value: "centered", name: "Ajustada al contenido", hint: "Centrada; crece con las aplicaciones abiertas hasta el ancho máximo" }, { value: "compact", name: "Compacta", hint: "Ajustada al contenido con los módulos en su forma compacta" }, { value: "extended", name: "Extendida", hint: "Ocupa todo el ancho del área de trabajo" }]} />
          )}
        </div>

        <fieldset className="nx-ndc-col nx-ndc-modules" disabled={!on}>
          <legend id="nx-ndc-h-modules">Módulos</legend>
          <p className="nx-note">{on ? "Enciende, ordena y elige la forma de cada uno. La barra vertical usa los mismos." : "Los módulos son de la barra con forma NexDock Obsidian o Taskbar clásica."}</p>
          <ul aria-labelledby="nx-ndc-h-modules">
            {modules.map((m, i) => {
              const spec = MODULES[m.id];
              return (
                <li key={m.id} data-enabled={m.enabled}>
                  <span className="nx-ndc-mod-name">
                    <strong>{spec.name}</strong>
                    {spec.essential && <small>Siempre visible</small>}
                    {squeezeNote(m.id, squeezed) && <small className="nx-ndc-squeezed" role="status">{squeezeNote(m.id, squeezed)}</small>}
                  </span>
                  {m.id !== "apps" && m.id !== "categories" && m.id !== "logo" && (
                    <span className="nx-seg small" role="radiogroup" aria-label={"Variante de " + spec.name}>
                      <button type="button" role="radio" aria-checked={m.variant === "full"} onClick={() => set(setVariant(t, m.id, "full"))}>Completo</button>
                      <button type="button" role="radio" aria-checked={m.variant === "compact"} onClick={() => set(setVariant(t, m.id, "compact"))}>Compacto</button>
                    </span>
                  )}
                  <span className="nx-ndc-move">
                    <button type="button" className="nx-icon-btn" aria-label={"Subir " + spec.name} disabled={i === 0} onClick={() => set(moveModule(t, m.id, -1))}><ArrowUp /></button>
                    <button type="button" className="nx-icon-btn" aria-label={"Bajar " + spec.name} disabled={i === modules.length - 1} onClick={() => set(moveModule(t, m.id, 1))}><ArrowDown /></button>
                  </span>
                  <button type="button" role="switch" className="nx-switch" aria-checked={m.enabled} aria-label={"Mostrar " + spec.name}
                    disabled={spec.essential} title={spec.essential ? "Siempre visible" : spec.description} onClick={() => setModule(m.id, !m.enabled)} />
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>

      <button type="button" className="nx-link nx-ndc-more" onClick={onMore}>
        Más opciones: altura, iconos, separación, esquinas, reproducción y comportamiento
      </button>
    </div>
  );
}
