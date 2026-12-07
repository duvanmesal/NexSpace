/**
 * Apariencia › NexDock Taskbar. Every control edits the Appearance draft (Aplicar / Cancelar / Restablecer); only
 * the pinned list is saved at once, because it is also edited from the bar's own context menu.
 * The replacement mode is shown but disabled: it is designed (docs/nexdock-taskbar) and not available.
 */
import { ArrowDown, ArrowUp, Pin, X } from "lucide-react";
import type { Ui } from "../bridge";
import { normalizeLook, serializeLook, type Look } from "../engine/look";
import { DEFAULT_ORDER, DEFAULT_TASKBAR, MODULES, moveModule, type ModuleId, type TaskbarConfig } from "../engine/taskbar";
import { Segmented, Slider, type Edit } from "./AppearancePanel";
import type { useShell } from "./primitives";

type Act = (op: string, fields?: Record<string, unknown>) => Promise<void>;
type Props = { saved: Ui; look: Look; edit: Edit; act: Act; sh: ReturnType<typeof useShell> };

const yesNo = [{ value: "on", name: "Sí" }, { value: "off", name: "No" }] as const;

export function TaskbarSection({ saved, look, edit, act, sh }: Props) {
  const t = look.taskbar;
  const set = (patch: Partial<TaskbarConfig>) => edit({ taskbar: { ...t, ...patch } });
  const on = t.mode === "companion";
  const setModule = (id: ModuleId, patch: Partial<TaskbarConfig["modules"][number]>) =>
    set({ modules: t.modules.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const restoreOrder = () => set({ modules: DEFAULT_ORDER.map((id) => t.modules.find((m) => m.id === id)!) });

  /** Pinned apps are saved at once (see sized() in AppearancePanel). */
  const stored = normalizeSaved(saved);
  const savePinned = (pinned: TaskbarConfig["pinned"]) =>
    sh.run(() => act("setUi", { ui: { ...saved, look: serializeLook({ ...stored, taskbar: { ...stored.taskbar, pinned } }) } }));
  const pinned = stored.taskbar.pinned;
  const movePin = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= pinned.length) return;
    const next = [...pinned];
    [next[i], next[j]] = [next[j], next[i]];
    savePinned(next);
  };

  return (
    <>
      <div className="nx-group">
        <h3 id="nx-h-tb-mode">Modo</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-tb-mode" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
          <button type="button" role="radio" aria-checked={t.mode === "classic"} onClick={() => set({ mode: "classic" })}>
            Clásico<small>NexDock de siempre: categorías y accesos</small>
          </button>
          <button type="button" role="radio" aria-checked={on} onClick={() => set({ mode: "companion" })}>
            Barra complementaria<small>Módulos y aplicaciones abiertas; la barra de Windows se mantiene</small>
          </button>
          <button type="button" role="radio" aria-checked={false} aria-disabled="true" disabled title="Diseñado y documentado; no está disponible en esta versión">
            Reemplazo<small>Todavía no disponible</small>
          </button>
        </div>
        <p className="nx-note">NexDock Taskbar no oculta ni modifica la barra de tareas de Windows. El modo de reemplazo está en diseño (requisitos de recuperación en la documentación) y permanece desactivado.</p>
      </div>

      <fieldset className="nx-group" disabled={!on} style={{ border: 0, padding: 0, margin: 0 }}>
        <h3 id="nx-h-tb-modules">Módulos</h3>
        <ul className="nx-dp-list" aria-labelledby="nx-h-tb-modules">
          {t.modules.map((m, i) => {
            const spec = MODULES[m.id];
            return (
              <li key={m.id} className="nx-line">
                <label className="grow" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" checked={m.enabled} disabled={spec.essential} onChange={(e) => setModule(m.id, { enabled: e.target.checked })} />
                  <span>
                    <strong>{spec.name}</strong>
                    <small className="nx-note" style={{ display: "block", margin: 0 }}>{spec.description}{spec.essential ? " · siempre visible" : ""}</small>
                  </span>
                </label>
                {m.id !== "apps" && m.id !== "categories" && (
                  <span className="nx-seg small" role="radiogroup" aria-label={"Variante de " + spec.name}>
                    <button type="button" role="radio" aria-checked={m.variant === "full"} onClick={() => setModule(m.id, { variant: "full" })}>Completo</button>
                    <button type="button" role="radio" aria-checked={m.variant === "compact"} onClick={() => setModule(m.id, { variant: "compact" })}>Compacto</button>
                  </span>
                )}
                <button type="button" className="nx-icon-btn" aria-label={"Subir " + spec.name} disabled={i === 0} onClick={() => set(moveModule(t, m.id, -1))}><ArrowUp /></button>
                <button type="button" className="nx-icon-btn" aria-label={"Bajar " + spec.name} disabled={i === t.modules.length - 1} onClick={() => set(moveModule(t, m.id, 1))}><ArrowDown /></button>
              </li>
            );
          })}
        </ul>
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn" onClick={restoreOrder}>Restaurar orden</button>
          <button type="button" className="nx-btn" onClick={() => set({ modules: t.modules.map((m) => ({ ...m, variant: "compact" })) })}>Compactar todos</button>
        </div>
        <p className="nx-note">Si falta espacio, la barra compacta y oculta primero los módulos de menor prioridad (categorías, reproducción, sistema). Inicio, aplicaciones y fecha y hora siempre quedan visibles.</p>

        <h3>Disposición</h3>
        <Segmented label="Distribución" id="nx-h-tb-layout" value={t.layout} onChange={(layout) => set({ layout })}
          options={[{ value: "centered", name: "Ajustada al contenido", hint: "Centrada; crece con las aplicaciones abiertas hasta el ancho máximo" }, { value: "compact", name: "Compacta", hint: "Ajustada al contenido con los módulos en su forma compacta" }, { value: "extended", name: "Extendida", hint: "Ocupa todo el ancho del área de trabajo" }]} />
        <Segmented label="Posición" id="nx-h-tb-pos" value={t.position} onChange={(position) => set({ position })}
          options={[{ value: "bottom", name: "Abajo" }, { value: "top", name: "Arriba" }]} />
        <p className="nx-note">Ajustada y compacta miden solo lo que ocupan sus módulos, centradas abajo, dejando ver el escritorio a ambos lados. Si hay más aplicaciones de las que caben en el ancho máximo, se desplazan con los botones anterior y siguiente.</p>
        <p className="nx-note">La orientación vertical se elige en NexDock › Disposición y coloca la barra en el borde izquierdo.</p>
        <Slider label="Altura" value={t.height} fallback={64} min={48} max={96} unit=" px" onChange={(height) => set({ height })} />
        <Slider label="Ancho máximo" value={t.width} fallback={80} min={40} max={100} unit=" %" onChange={(width) => set({ width })} />
        <Slider label="Separación entre módulos" value={t.gap} fallback={10} min={4} max={24} unit=" px" onChange={(gap) => set({ gap })} />
        <Slider label="Tamaño de iconos" value={t.icon} fallback={30} min={20} max={40} unit=" px" onChange={(icon) => set({ icon })} />
        <Slider label="Radio de las esquinas" value={t.radius} fallback={Math.round(t.height / 2)} min={8} max={48} unit=" px" onChange={(radius) => set({ radius })} onReset={() => set({ radius: null })} />
        <Segmented label="Separadores" id="nx-h-tb-sep" value={t.separators ? "on" : "off"} onChange={(v) => set({ separators: v === "on" })} options={[...yesNo]} />

        <h3>Aplicaciones</h3>
        <Segmented label="Agrupación" id="nx-h-tb-group" value={t.grouping} onChange={(grouping) => set({ grouping })}
          options={[{ value: "grouped", name: "Agrupar por aplicación" }, { value: "separate", name: "Una por ventana" }]} />
        <Segmented label="Pulsar la aplicación activa" id="nx-h-tb-active" value={t.minimizeActive ? "on" : "off"} onChange={(v) => set({ minimizeActive: v === "on" })}
          options={[{ value: "on", name: "La minimiza" }, { value: "off", name: "No hace nada" }]} />
        <Segmented label="Nombres bajo los iconos" id="nx-h-tb-labels" value={t.labels ? "on" : "off"} onChange={(v) => set({ labels: v === "on" })} options={[...yesNo]} />
        <span className="nx-field-label" id="nx-h-tb-pinned">Aplicaciones fijadas</span>
        {pinned.length === 0 ? (
          <p className="nx-note">Ninguna. Fija una aplicación abierta desde su menú en la barra (clic derecho › Fijar).</p>
        ) : (
          <ul className="nx-dp-list" aria-labelledby="nx-h-tb-pinned">
            {pinned.map((a, i) => (
              <li key={a.path} className="nx-line">
                <Pin aria-hidden="true" style={{ width: 15 }} />
                <span className="grow" title={a.path}>{a.name}</span>
                <button type="button" className="nx-icon-btn" aria-label={"Subir " + a.name} disabled={i === 0} onClick={() => movePin(i, -1)}><ArrowUp /></button>
                <button type="button" className="nx-icon-btn" aria-label={"Bajar " + a.name} disabled={i === pinned.length - 1} onClick={() => movePin(i, 1)}><ArrowDown /></button>
                <button type="button" className="nx-icon-btn" aria-label={"Desfijar " + a.name} onClick={() => savePinned(pinned.filter((_, k) => k !== i))}><X /></button>
              </li>
            ))}
          </ul>
        )}
        <p className="nx-note">Fijar y desfijar se guarda al momento. Solo se guarda la ruta del ejecutable, nunca títulos de ventanas.</p>

        <h3>Comportamiento</h3>
        <Segmented label="Botón Inicio" id="nx-h-tb-start" value={t.startAction} onChange={(startAction) => set({ startAction })}
          options={[{ value: "launcher", name: "Organizador de NexSpace" }, { value: "windows", name: "Inicio de Windows" }, { value: "search", name: "Búsqueda" }]} />
        <Segmented label="Con una aplicación a pantalla completa" id="nx-h-tb-full" value={t.fullscreen} onChange={(fullscreen) => set({ fullscreen })}
          options={[{ value: "hide", name: "Ocultar la barra" }, { value: "keep", name: "Mantenerla" }]} />
        <Segmented label="Formato de hora" id="nx-h-tb-12" value={t.clock.hour12} onChange={(hour12) => set({ clock: { ...t.clock, hour12 } })}
          options={[{ value: "auto", name: "Regional" }, { value: "12", name: "12 h" }, { value: "24", name: "24 h" }]} />
        <Segmented label="Segundos" id="nx-h-tb-sec" value={t.clock.seconds ? "on" : "off"} onChange={(v) => set({ clock: { ...t.clock, seconds: v === "on" } })} options={[...yesNo]} />
        <Segmented label="Fecha" id="nx-h-tb-date" value={t.clock.date ? "on" : "off"} onChange={(v) => set({ clock: { ...t.clock, date: v === "on" } })} options={[...yesNo]} />
        <Segmented label="Reservar espacio en el escritorio (experimental)" id="nx-h-tb-reserve" value={t.reserve ? "on" : "off"} onChange={(v) => set({ reserve: v === "on" })} options={[...yesNo]} />
        <p className="nx-note">Reservar espacio registra la barra como AppBar de Windows (SHAppBarMessage) para que las ventanas maximizadas no la tapen; se libera al cerrar NexSpace o al desactivarlo. Desactivado por defecto. La ocultación automática no está disponible en esta versión.</p>

        <h3>Accesibilidad</h3>
        <p className="nx-note">Todos los módulos se manejan con teclado (Tab entre módulos, flechas entre aplicaciones, Menú o Mayús+F10 para acciones). Los estados de las aplicaciones no dependen del color: activa = barra larga y placa resaltada, abierta = barra corta, minimizada = barra hueca, varias ventanas = barra doble. Respeta movimiento reducido y contraste alto de Windows.</p>
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn" onClick={() => set({ ...DEFAULT_TASKBAR, mode: t.mode, pinned: t.pinned })}>Restablecer NexDock Taskbar</button>
        </div>
      </fieldset>
    </>
  );
}

const normalizeSaved = (ui: Ui): Look => normalizeLook(ui.look, ui);
