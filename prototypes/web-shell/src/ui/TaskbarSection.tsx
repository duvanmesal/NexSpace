/**
 * Apariencia › NexDock Taskbar. Every control edits the Appearance draft (Aplicar / Cancelar / Restablecer); only
 * the pinned list and the shape of the bar are saved at once.
 * The replacement mode is shown but blocked (docs/decisions/ADR-025): only its recovery can be practised.
 */
import { ArrowDown, ArrowUp, Circle, CircleCheck, Pin, X, Zap } from "lucide-react";
import type { Ui } from "../bridge";
import { minimalBar, neonBar, normalizeLook, obsidianTone, serializeLook, type GlassId, type Look } from "../engine/look";
import { DEFAULT_ORDER, DEFAULT_TASKBAR, MODULES, dateShown, effectiveModules, moveModule, setDate, setVariant, type BarShape, type ModuleId, type TaskbarConfig } from "../engine/taskbar";
import { Segmented, Slider, type Edit } from "./AppearancePanel";
import { MediaArtChoice } from "./MediaArtChoice";
import { GlassEdge, ObsidianArt, type ObsidianGeo, type ObsidianTone } from "../taskbar/Obsidian";
import { ReplacementInfo } from "./ReplacementInfo";
import type { useShell } from "./primitives";

type Act = (op: string, fields?: Record<string, unknown>) => Promise<void>;
type Props = { saved: Ui; look: Look; edit: Edit; pickShape: (shape: BarShape) => Promise<unknown> | void; act: Act; sh: ReturnType<typeof useShell> };

const yesNo = [{ value: "on", name: "Sí" }, { value: "off", name: "No" }] as const;

export function TaskbarSection({ saved, look, edit, pickShape, act, sh }: Props) {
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
      <ShapeChoice value={stored.taskbar.mode === "companion" ? stored.taskbar.shape : null} tone={obsidianTone(look.glass)} neon={neonBar(look)} finish={minimalBar(look)} onPick={pickShape} />
      <div className="nx-group">
        <h3 id="nx-h-tb-mode">Modo</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-tb-mode" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
          <button type="button" role="radio" aria-checked={t.mode === "classic"} onClick={() => set({ mode: "classic" })}>
            Clásico<small>NexDock de siempre: categorías y accesos</small>
          </button>
          <button type="button" role="radio" aria-checked={on} onClick={() => set({ mode: "companion" })}>
            Barra complementaria<small>Módulos y aplicaciones abiertas; la barra de Windows se mantiene</small>
          </button>
          <button type="button" role="radio" aria-checked={false} aria-disabled="true" disabled title="Bloqueado en esta versión: no se puede garantizar todavía la recuperación de la barra de Windows">
            Reemplazo<small>Todavía no disponible</small>
          </button>
        </div>
        <p className="nx-note">NexDock Taskbar no oculta ni modifica la barra de tareas de Windows. Puedes cambiar entre Clásico y Barra complementaria cuando quieras: cada modo conserva sus ajustes.</p>
        <ReplacementInfo />
      </div>

      <fieldset className="nx-group" disabled={!on} style={{ border: 0, padding: 0, margin: 0 }}>
        <h3 id="nx-h-tb-art">Reproducción</h3>
        <MediaArtChoice value={t.mediaArt} onChange={(mediaArt) => set({ mediaArt })} look={look} ui={saved} />
        <p className="nx-note">Si la canción no trae portada se muestra una nota musical; si no suena nada, «Sin reproducción». Los botones que la aplicación no admite aparecen atenuados.</p>

        <h3 id="nx-h-tb-modules">Módulos</h3>
        <ul className="nx-dp-list" aria-labelledby="nx-h-tb-modules">
          {effectiveModules(t).map((m, i) => {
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
                    <button type="button" role="radio" aria-checked={m.variant === "full"} onClick={() => set(setVariant(t, m.id, "full"))}>Completo</button>
                    <button type="button" role="radio" aria-checked={m.variant === "compact"} onClick={() => set(setVariant(t, m.id, "compact"))}>Compacto</button>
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
        <p className="nx-note">Si falta espacio, la barra compacta y oculta primero los módulos de menor prioridad (equipo, categorías, reproducción, sistema). Inicio, aplicaciones y fecha y hora siempre quedan visibles.</p>

        <h3>Disposición</h3>
        <Segmented label="Distribución" id="nx-h-tb-layout" value={t.layout} onChange={(layout) => set({ layout })}
          options={[{ value: "centered", name: "Ajustada al contenido", hint: "Centrada; crece con las aplicaciones abiertas hasta el ancho máximo" }, { value: "compact", name: "Compacta", hint: "Ajustada al contenido con los módulos en su forma compacta" }, { value: "extended", name: "Extendida", hint: "Ocupa todo el ancho del área de trabajo" }]} />
        <Segmented label="Posición" id="nx-h-tb-pos" value={t.position} onChange={(position) => set({ position })}
          options={[{ value: "bottom", name: "Abajo" }, { value: "top", name: "Arriba" }]} />
        <p className="nx-note">Ajustada y compacta miden solo lo que ocupan sus módulos, centradas abajo, dejando ver el escritorio a ambos lados. Si hay más aplicaciones de las que caben en el ancho máximo, se desplazan con los botones anterior y siguiente.</p>
        <p className="nx-note">La orientación vertical se elige en NexDock › Disposición y coloca la barra en el borde izquierdo.</p>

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
        <p className="nx-note">Fijar y desfijar se guarda al momento. Solo se guarda la ruta del programa (o su identificador, si es de la Tienda), nunca títulos de ventanas.</p>

        <h3>Comportamiento</h3>
        <Segmented label="Botón Inicio" id="nx-h-tb-start" value={t.startAction} onChange={(startAction) => set({ startAction })}
          options={[{ value: "launcher", name: "Organizador de NexSpace" }, { value: "windows", name: "Inicio de Windows" }, { value: "search", name: "Búsqueda" }]} />
        <Segmented label="Con una aplicación a pantalla completa" id="nx-h-tb-full" value={t.fullscreen} onChange={(fullscreen) => set({ fullscreen })}
          options={[{ value: "hide", name: "Ocultar la barra" }, { value: "keep", name: "Mantenerla" }]} />
        <Segmented label="Si la aplicación activa queda bajo la barra" id="nx-h-tb-overlap" value={t.overlap} onChange={(overlap) => set({ overlap })}
          options={[{ value: "aside", name: "Apartarse (recomendado)" }, { value: "keep", name: "Mantener encima" }]} />
        <p className="nx-note">Apartarse: si la ventana que estás usando —por ejemplo WhatsApp maximizado— ocupa la franja de NexDock, la barra pasa detrás de ella y sus controles quedan libres. Vuelve al activar otra ventana o el escritorio, al dejar el puntero un momento en el borde de la pantalla junto a ella, con Ctrl+Mayús+Alt+Inicio o desde el icono de la bandeja. Mantener encima: la barra siempre queda delante y puede tapar el borde inferior de las aplicaciones.</p>
        <Segmented label="Formato de hora" id="nx-h-tb-12" value={t.clock.hour12} onChange={(hour12) => set({ clock: { ...t.clock, hour12 } })}
          options={[{ value: "auto", name: "Regional" }, { value: "12", name: "12 h" }, { value: "24", name: "24 h" }]} />
        <Segmented label="Fecha" id="nx-h-tb-date" value={dateShown(t) ? "on" : "off"} onChange={(v) => set(setDate(t, v === "on"))} options={[...yesNo]} />

        <details className="nx-more">
          <summary>Opciones avanzadas: medidas, separadores, segundos y reserva de espacio</summary>
          <Slider label="Altura" value={t.height} fallback={64} min={48} max={96} unit=" px" onChange={(height) => set({ height })} />
          {t.layout !== "extended" && <Slider label="Ancho máximo" value={t.width} fallback={80} min={40} max={100} unit=" %" onChange={(width) => set({ width })} />}
          <Slider label="Separación entre módulos" value={t.gap} fallback={10} min={4} max={24} unit=" px" onChange={(gap) => set({ gap })} />
          <Slider label="Tamaño de iconos" value={t.icon} fallback={30} min={20} max={40} unit=" px" onChange={(icon) => set({ icon })} />
          <Slider label="Radio de las esquinas" value={t.radius} fallback={Math.round(t.height / 2)} min={8} max={48} unit=" px" onChange={(radius) => set({ radius })} onReset={() => set({ radius: null })} />
          <Segmented label="Separadores" id="nx-h-tb-sep" value={t.separators ? "on" : "off"} onChange={(v) => set({ separators: v === "on" })} options={[...yesNo]} />
          <Segmented label="Segundos" id="nx-h-tb-sec" value={t.clock.seconds ? "on" : "off"} onChange={(v) => set({ clock: { ...t.clock, seconds: v === "on" } })} options={[...yesNo]} />
          <Segmented label="Reservar espacio en el escritorio (experimental)" id="nx-h-tb-reserve" value={t.reserve ? "on" : "off"} onChange={(v) => set({ reserve: v === "on" })} options={[...yesNo]} />
          <p className="nx-note">Reservar espacio registra la barra como AppBar de Windows (SHAppBarMessage) para que las ventanas maximizadas no la tapen; se libera al cerrar NexSpace o al desactivarlo. Desactivado por defecto. Con Apartarse no suele hacer falta.</p>
        </details>

        <h3>Accesibilidad</h3>
        <p className="nx-note">Todos los módulos se manejan con teclado (Tab entre módulos, flechas entre aplicaciones, Menú o Mayús+F10 para acciones). Los estados de las aplicaciones no dependen del color: activa = barra larga y placa resaltada, abierta = barra corta, minimizada = barra hueca, varias ventanas = barra doble. Respeta movimiento reducido y contraste alto de Windows.</p>
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn" onClick={() => set({ ...DEFAULT_TASKBAR, mode: t.mode, shape: t.shape, pinned: t.pinned })}>Restablecer NexDock Taskbar</button>
        </div>
      </fieldset>
    </>
  );
}

const normalizeSaved = (ui: Ui): Look => normalizeLook(ui.look, ui);

/* ───────── Shape of the bar ───────── */

const SHAPES: { id: BarShape; name: string; text: string }[] = [
  { id: "obsidian", name: "NexDock Obsidian", text: "La forma nueva: con relieve en Inicio y en el reproductor" },
  { id: "classic", name: "Taskbar clásica", text: "La forma de siempre: una cápsula lisa" },
];
const THUMB: ObsidianGeo = { width: 190, height: 34, radius: 17, vertical: false, raised: [{ from: 0, to: 42 }, { from: 118, to: 190 }], start: 18, media: { from: 112, to: 148 }, clock: 160, active: 66, inset: 5 };
const THUMB_PLAIN: ObsidianGeo = { ...THUMB, height: 30, radius: 15, raised: [] };

function ShapeChoice({ value, tone, neon, finish, onPick }: { /** null = NexDock is in its classic mode, without a bar. */ value: BarShape | null; tone: ObsidianTone; neon: boolean; finish?: GlassId; onPick: (shape: BarShape) => void }) {
  return (
    <div className="nx-group nx-immediate" aria-describedby="nx-shape-now">
      <p className="nx-now" id="nx-shape-now"><Zap aria-hidden="true" /> Se aplica al momento · no depende de Aplicar ni Cancelar</p>
      <h3 id="nx-h-tb-shape">Forma de la barra</h3>
      <div className="nx-shapes" role="radiogroup" aria-labelledby="nx-h-tb-shape" aria-describedby="nx-shape-note">
        {SHAPES.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={value === s.id} data-shape-option={s.id} onClick={() => value !== s.id && onPick(s.id)}>
            <span className="nx-shape-view" aria-hidden="true">
              <span className={s.id === "obsidian" ? undefined : "nx-shape-slim"}>
                {neon ? <ObsidianArt geo={s.id === "obsidian" ? THUMB : THUMB_PLAIN} tone={tone} /> : <GlassEdge geo={s.id === "obsidian" ? THUMB : THUMB_PLAIN} body finish={finish} />}
                <svg className="nx-shape-bits" viewBox="0 0 190 34" fill={neon ? "#eaf2ff" : "var(--nx-ink)"}>
                  {s.id === "obsidian" ? <rect x="8" y="9" width="21" height="16" rx="8" fillOpacity=".4" /> : <circle cx="18" cy="17" r="7" fillOpacity=".3" />}
                  <rect x="31" y="12" width="17" height="10" rx="5" fillOpacity=".22" />
                  {[66, 84].map((x) => <rect key={x} x={x - 6} y="11" width="12" height="12" rx="3.5" fillOpacity=".8" />)}
                  <rect x="108" y="10" width="14" height="14" rx="3" fill="#ff9d8a" fillOpacity=".9" />
                  <rect x="126" y="12" width="22" height="3" rx="1.5" fillOpacity=".85" />
                  <rect x="126" y="19" width="14" height="3" rx="1.5" fillOpacity=".5" />
                  <rect x="160" y="12" width="18" height="4" rx="2" fillOpacity=".9" />
                  <rect x="162" y="20" width="14" height="3" rx="1.5" fillOpacity=".55" />
                </svg>
              </span>
            </span>
            <span className="nx-shape-text">
              {value === s.id ? <CircleCheck aria-hidden="true" /> : <Circle aria-hidden="true" />}
              <span>
                <strong>{s.name}</strong>
                <small>{s.text}</small>
              </span>
            </span>
          </button>
        ))}
      </div>
      <p className="nx-note" id="nx-shape-note">
        {value === null
          ? "Ahora usas el modo Clásico. Al elegir una de estas formas NexDock pasa a Barra complementaria; puedes volver a Clásico aquí abajo."
          : "Solo cambia la forma: el estilo lo eliges en Estilos y materiales, y vale para las dos. Tus módulos, aplicaciones fijadas, categorías y contenedores se quedan como están."}
      </p>
    </div>
  );
}
