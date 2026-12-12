import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Eye, EyeOff, Folder, FileText, LayoutGrid, LocateFixed, Palette, RefreshCw, Search, SearchX, Settings2, Shapes, Users, X } from "lucide-react";
import {
  DEFAULT_UI,
  native,
  request,
  type Fields,
  type GlobalResult,
  type Manifest,
  type Ui,
} from "./bridge";
import { useAppearance } from "./ui/appearance";
import { AppearancePanel, confirmTaskbar, isDirty, type SectionId } from "./ui/AppearancePanel";
import { Button, EmptyState, Highlighted, useShell } from "./ui/primitives";
import { UpdatesSection } from "./ui/UpdatesSection";
import { DockStep, ThemeStep, TourCard, TourOffer, type WelcomeStage } from "./ui/Welcome";
import { setSpot } from "./ui/tour";
import { tourSteps, stepForTab } from "./engine/tour";
import type { TaskbarMode } from "./engine/taskbar";
import { OPEN_TAB_KEY } from "./Dock";
import { STANDARD_SIZE } from "./engine/layout";
import { equalizeMessage, equalizeScope } from "./engine/equalize";
import { FRAME_SIZES, normalizeLook, serializeLook, type FrameClass, type Sizing } from "./engine/look";
import { overlaps, planArrangement, undoMoves, type ArrangePlan, type Geometry, type Move } from "./engine/arrange";

const SIZING_TEXT: Record<Sizing, { name: string; text: string }> = {
  uniform: { name: "Uniforme", text: "Todos los contenedores toman el tamaño de la clase elegida y no se redimensionan a mano." },
  adaptive: { name: "Adaptativo", text: "El alto sigue a los elementos y tú eliges el ancho. El contenedor crece y aparta a los de debajo mientras quepa en la pantalla; solo entonces usa páginas." },
  custom: { name: "Personalizado", text: "Cada contenedor conserva el tamaño que le des con el tirador." },
};
const FRAME_TEXT: Record<FrameClass, string> = { compact: "Compacto", standard: "Estándar", large: "Amplio" };
/** The previous positions survive closing the organizer (each window has its own sessionStorage; localStorage is shared). */
const UNDO_KEY = "nx-arrange-undo";

const TABS = [
  { id: "search", name: "Buscar", icon: <Search /> },
  { id: "containers", name: "Contenedores", icon: <LayoutGrid /> },
  { id: "categories", name: "Categorías", icon: <Shapes /> },
  { id: "profiles", name: "Perfiles", icon: <Users /> },
  { id: "look", name: "Apariencia", icon: <Palette /> },
  { id: "settings", name: "Configuración", icon: <RefreshCw /> },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function Organizer() {
  const sh = useShell();
  const [data, setData] = useState<Manifest>();
  const [tab, setTab] = useState<TabId>("containers");
  const [link, setLink] = useState("");
  const ready = useRef(false);

  useEffect(() => {
    let live = true;
    request<Manifest>("manifest", {})
      .then(async (result) => {
        if (!live) return;
        setData(result);
        sh.setError("");
        if (!ready.current) {
          ready.current = true;
          await native("ready");
        }
      })
      .catch((e) => live && sh.fail(e));
    return () => {
      live = false;
    };
  }, [sh.tick, sh.retry]);

  const ui = data?.ui ?? DEFAULT_UI;
  // Appearance draft: this window shows it live; other windows change only on «Aplicar».
  const [draft, setDraft] = useState<Ui>();
  const [section, setSection] = useState<SectionId>("styles");
  const [lookContainer, setLookContainer] = useState<string | null>(null);
  const dirty = isDirty(ui, draft);
  // Welcome (theme, NexDock, offer of a tour) and step of the tour. Its drafts are its own: they never mix with Apariencia's.
  const [welcome, setWelcome] = useState<WelcomeStage>();
  const [dockMode, setDockMode] = useState<TaskbarMode>();
  const [dockProblem, setDockProblem] = useState("");
  const [trial, setTrial] = useState<Ui>();
  const [saving, setSaving] = useState(false);
  const [tour, setTour] = useState<number>();
  const look = useAppearance((welcome ? trial : draft) ?? data?.ui);
  const current = useMemo(() => normalizeLook(ui.look, ui), [ui]);
  const mark = data ? current.welcome : undefined;
  const steps = useMemo(() => tourSteps(current.taskbar.mode), [current.taskbar.mode]);
  const greeted = useRef(false);
  useEffect(() => {
    if (!mark || greeted.current) return;
    greeted.current = true;
    setWelcome(mark === "pending" ? "theme" : mark);
  }, [mark]);

  /**
   * Saves what was confirmed and where a first start would resume (`stage`; none = it is over). Nothing is written
   * when there is nothing to save. A NexDock mode counts only once NexDock confirms it: otherwise the previous one
   * is put back and the reason is thrown.
   */
  async function settle(confirmed: { theme?: Ui; mode?: TaskbarMode } = {}, stage?: "dock" | "offer") {
    const now = (await request<Manifest>("manifest", {})).ui ?? DEFAULT_UI;
    const stored = normalizeLook(now.look, now);
    const { theme: chosen, mode } = confirmed;
    if (!chosen && !mode && !stored.welcome) return;
    const next = { ...stored };
    if (chosen) {
      const { theme, preset, opacity, reflections, shadow, radius, profile } = normalizeLook(chosen.look, chosen);
      Object.assign(next, { theme, preset, opacity, reflections, shadow, radius, profile });
    }
    if (mode) next.taskbar = { ...stored.taskbar, mode };
    if (stored.welcome && stage) next.welcome = stage;
    else delete next.welcome;
    const material = chosen?.material ?? now.material;
    await act("setUi", { ui: { ...now, material, look: serializeLook(next) } });
    if (!mode || mode === stored.taskbar.mode) return;
    try {
      await confirmTaskbar(next);
    } catch (e) {
      await act("setUi", { ui: { ...now, material, look: serializeLook({ ...next, taskbar: stored.taskbar, welcome: stored.welcome }) } });
      throw e;
    }
  }
  const step = (fn: () => Promise<void>) =>
    sh.run(async () => {
      setSaving(true);
      try {
        await fn();
      } finally {
        setSaving(false);
      }
    });
  const leaveTheme = (chosen?: Ui) =>
    step(async () => {
      await settle({ theme: chosen }, "dock");
      setTrial(undefined);
      setWelcome("dock");
    });
  const leaveDock = (mode?: TaskbarMode) =>
    step(async () => {
      setDockProblem("");
      try {
        await settle({ mode }, "offer");
      } catch (e) {
        if (!mode) throw e;
        setDockMode(undefined);
        setDockProblem(String(e).includes("taskbar-agent") ? "el servicio de NexDock que habla con Windows no responde." : "NexDock no confirmó el cambio.");
        return;
      }
      setDockMode(undefined);
      setWelcome("offer");
    });
  /** Ends the welcome or the tour and leaves the manager window as always. */
  function endWelcome(focusTab = true) {
    if (saving) return;
    sh.run(() => settle());
    setTrial(undefined);
    setDockMode(undefined);
    setDockProblem("");
    setWelcome(undefined);
    setTour(undefined);
    if (focusTab) requestAnimationFrame(() => document.querySelector<HTMLElement>('.nx-tab[aria-selected="true"]')?.focus());
  }
  function goStep(n: number) {
    const to = steps[n];
    setWelcome(undefined);
    setTour(n);
    setTab(to.tab);
    if (to.section) setSection(to.section);
  }
  /** From Configuración. The welcome previews themes, so a pending change of Apariencia has to be resolved first. */
  function replay() {
    const start = () => {
      setDraft(undefined);
      setTour(undefined);
      setWelcome("theme");
    };
    if (!dirty) return start();
    sh.ask({ title: "Hay cambios de apariencia sin aplicar. ¿Descartarlos y ver la bienvenida?", confirm: "Descartar y continuar", apply: async () => start() });
  }
  // Opening another section by hand takes the tour with it.
  useEffect(() => {
    setTour((n) => (n === undefined ? n : stepForTab(steps, tab, n)));
  }, [tab]);

  // Asking for a section from NexDock or a container closes the welcome instead of being hidden by it.
  const asked = useRef(() => {});
  asked.current = () => {
    if (welcome) endWelcome(false);
  };

  // The dock asks for a tab through shared storage; honour it on load and while open.
  useEffect(() => {
    const read = () => {
      const [wanted, extra] = localStorage.getItem(OPEN_TAB_KEY)?.split(":") ?? [];
      if (wanted && TABS.some((t) => t.id === wanted)) {
        setTab(wanted as TabId);
        // "look:<containerId>:<time>" comes from a container's «Apariencia de este contenedor…».
        if (wanted === "look" && extra && /^[0-9a-f-]{8,}$/i.test(extra)) {
          setSection("containers");
          setLookContainer(extra);
        }
        localStorage.removeItem(OPEN_TAB_KEY);
        asked.current();
      }
    };
    read();
    const onStorage = (e: StorageEvent) => e.key === OPEN_TAB_KEY && read();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (sh.form) sh.setForm(undefined);
      else if (welcome || tour !== undefined) endWelcome();
      else close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sh.form, dirty, welcome, tour, data, saving]);

  /** Closing with pending appearance changes asks first; discarding leaves nothing persisted. */
  function close() {
    if (!dirty)
      return sh.run(async () => {
        setSpot(null);
        if (welcome || tour !== undefined) await settle();
        await native("dismiss");
      });
    sh.ask({
      title: "Hay cambios de apariencia sin aplicar. ¿Descartarlos y cerrar?",
      confirm: "Descartar y cerrar",
      apply: async () => {
        setDraft(undefined);
        if (tour !== undefined) await settle();
        await native("dismiss");
      },
    });
  }

  // Keep the selected tab visible when the strip has to scroll in a compact window.
  useEffect(() => {
    document.getElementById("tab-" + tab)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);

  const active = data?.profile;
  const act = (op: string, fields: Fields & { category?: boolean } = {}) =>
    request(op, { profile: active, ...fields }).then(async () => {
      sh.setError("");
      // Preferences: what is saved is read back before the caller goes on. Otherwise the next edit started from the
      // previous values and, once applied, undid the change just made.
      if (op === "setUi") setData(await request<Manifest>("manifest", {}));
    });
  const rename = (title: string, current: string, op: string, fields: Fields) =>
    sh.ask({ title, value: current, confirm: "Guardar", apply: (name) => act(op, { ...fields, name }) });
  const remove = (title: string, op: string, fields: Fields) => sh.ask({ title, confirm: "Quitar", apply: () => act(op, fields) });

  return (
    <main className={"nx-card glass nx-organizer organizer" + (tab === "look" ? " is-look" : "")}>
      <header className="nx-head">
        <span className="nx-mark-box" aria-hidden="true">
          <Settings2 className="nx-mark" aria-hidden="true" />
        </span>
        <h1 className="nx-title">Espacio de trabajo</h1>
        <Button name="Cerrar" className="nx-tool" action={close}>
          <X />
        </Button>
      </header>
      {welcome === "theme" && data && (
        <ThemeStep saved={ui} draft={trial} setDraft={setTrial} busy={saving} onContinue={() => leaveTheme(trial)} onSkip={() => leaveTheme()} />
      )}
      {welcome === "dock" && data && (
        <DockStep data={data} ui={ui} mode={dockMode} setMode={setDockMode} busy={saving} problem={dockProblem}
          onBack={() => setWelcome("theme")} onContinue={() => leaveDock(dockMode)} onSkip={() => { setDockMode(undefined); leaveDock(); }} />
      )}
      {welcome === "offer" && <TourOffer steps={steps.length} onBack={() => setWelcome("dock")} onStart={() => goStep(0)} onSkip={() => endWelcome()} />}
      {!welcome && <nav className="nx-tabs" role="tablist" aria-label="Secciones">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={"tab-" + t.id}
            aria-selected={tab === t.id}
            aria-controls="nx-panel"
            className="nx-tab"
            title={t.name}
            aria-label={t.name}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              const at = TABS.findIndex((x) => x.id === tab);
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                const next = TABS[(at + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length].id;
                setTab(next);
                requestAnimationFrame(() => document.getElementById("tab-" + next)?.focus());
              }
            }}
          >
            {t.icon}
            <span className="nx-tab-name">{t.name}</span>
            {t.id === "look" && dirty && <span className="nx-pending" aria-label="cambios sin aplicar" />}
          </button>
        ))}
      </nav>}
      {!welcome && <section id="nx-panel" className="nx-panelbody" role="tabpanel" aria-labelledby={"tab-" + tab}>
        {!data && !sh.error && <p role="status">Cargando biblioteca…</p>}
        {data && tab === "search" && <SearchTab data={data} act={act} sh={sh} />}
        {data && tab === "containers" && <ContainersTab data={data} act={act} sh={sh} rename={rename} />}
        {data && tab === "categories" && (
          <CategoriesTab data={data} act={act} sh={sh} rename={rename} remove={remove} link={link} setLink={setLink} />
        )}
        {data && tab === "profiles" && <ProfilesTab data={data} act={act} sh={sh} rename={rename} />}
        {data && tab === "look" && (
          <AppearancePanel data={data} saved={ui} draft={draft} setDraft={setDraft} act={act} sh={sh} report={look?.report}
            fallback={look?.resolved.fallback ?? null} compensated={!!look?.resolved.tokens?.compensated} alpha={look?.resolved.tokens?.alpha ?? 1}
            section={section} setSection={setSection} container={lookContainer} setContainer={setLookContainer} />
        )}
        {tab === "settings" && (
          <>
            <div className="nx-group">
              <h3>Bienvenida y recorrido</h3>
              <p className="nx-note" style={{ margin: 0 }}>Elige el tema otra vez y recorre las partes principales. Tu configuración se conserva.</p>
              <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
                <button type="button" className="nx-btn" id="nx-welcome-again" onClick={replay}>
                  Volver a ver la bienvenida
                </button>
                <button type="button" className="nx-btn" onClick={() => goStep(0)}>
                  Solo el recorrido
                </button>
              </div>
            </div>
            <UpdatesSection sh={sh} />
          </>
        )}
      </section>}
      {!welcome && tour !== undefined && <TourCard steps={steps} step={tour} onStep={goStep} onEnd={() => endWelcome()} />}
      {!welcome && <footer className="nx-foot">
        <button type="button" className="nx-btn" onClick={() => sh.run(() => native("recover"))}>
          Recuperar ventanas
        </button>
        <button type="button" className="nx-btn" onClick={() => sh.run(() => native("quit"))}>
          Salir
        </button>
      </footer>}
      {sh.dialog}
      {sh.toasts}
      {sh.error && (
        <output role="alert">
          <span style={{ flex: 1 }}>{sh.error}</span>
          <button onClick={() => sh.run(async () => sh.setRetry((i) => i + 1))}>Reintentar</button>
        </output>
      )}
    </main>
  );
}

type Shell = ReturnType<typeof useShell>;
type Act = (op: string, fields?: Fields & { category?: boolean }) => Promise<void>;
type Rename = (title: string, current: string, op: string, fields: Fields) => void;

/* ───────── Búsqueda global ───────── */
function SearchTab({ data, act, sh }: { data: Manifest; act: Act; sh: Shell }) {
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState(false);
  const [result, setResult] = useState<GlobalResult>();
  const profileName = data.profiles.find((p) => p.id === data.profile)?.name ?? "";

  useEffect(() => {
    if (!query.trim()) {
      setResult(undefined);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      request<GlobalResult>("searchAll", { profile: data.profile, query: query.trim(), flag: hidden })
        .then((r) => live && setResult(r))
        .catch((e) => live && sh.fail(e));
    }, 140);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query, hidden, data.profile, sh.tick]);

  return (
    <>
      <div className="nx-search" role="search" style={{ animation: "none", height: 38 }}>
        <Search aria-hidden="true" />
        <input
          autoFocus
          value={query}
          maxLength={128}
          aria-label="Buscar en todos los contenedores"
          placeholder="Buscar en todos los contenedores de NexSpace"
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button type="button" className="nx-tool" aria-label="Borrar búsqueda" onClick={() => setQuery("")}>
            <X />
          </button>
        )}
      </div>
      <label className="nx-line" style={{ borderBottom: 0 }}>
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        <span className="grow">Incluir contenedores ocultos</span>
        <span className="nx-result-owner">Perfil: {profileName}</span>
      </label>
      {!query.trim() && (
        <EmptyState
          icon={<Search />}
          title="Encuentra cualquier referencia"
          text="Busca por nombre, extensión o categoría en todos los contenedores del perfil activo. Solo se consultan las referencias que NexSpace administra."
        />
      )}
      {query.trim() && result && result.total === 0 && result.owners.length === 0 && (
        <EmptyState icon={<SearchX />} title="Sin coincidencias" text={`Nada coincide con «${query.trim()}» en este perfil.`}>
          {!hidden && (
            <button type="button" className="nx-btn" onClick={() => setHidden(true)}>
              Incluir contenedores ocultos
            </button>
          )}
        </EmptyState>
      )}
      {result && result.owners.length > 0 && (
        <div className="nx-hits" role="list" aria-label="Contenedores y categorías">
          {result.owners.map((o) => (
            <div className="nx-hit" role="listitem" key={"owner-" + o.id}>
              <span className="nx-open owner">
                {o.isCategory ? <Shapes className="nx-art" aria-hidden="true" /> : <LayoutGrid className="nx-art" aria-hidden="true" />}
                <span className="nx-texts">
                  <span>
                    <Highlighted text={o.name} query={query} />
                  </span>
                  <span className="nx-result-owner">
                    {o.isCategory ? "Categoría" : "Contenedor"} · {o.count} {o.count === 1 ? "elemento" : "elementos"}
                  </span>
                </span>
              </span>
              {!o.isCategory && (
                <button
                  type="button"
                  className="nx-btn"
                  aria-label={"Mostrar el contenedor " + o.name}
                  onClick={() => sh.run(() => native("focus", { profile: data.profile, category: o.id }))}
                >
                  Mostrar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {result && result.total > 0 && (
        <>
          <div className="nx-status" aria-live="polite" style={{ border: 0, padding: 0 }}>
            {result.total} {result.total === 1 ? "resultado" : "resultados"}
            {result.total > result.rows.length ? ` · mostrando los ${result.rows.length} más relevantes` : ""}
          </div>
          <div className="nx-hits" role="list">
            {result.rows.map((hit) => (
              <div className="nx-hit" role="listitem" key={hit.ownerId + hit.row.id}>
                <button
                  type="button"
                  className="nx-open"
                  title={"Abrir " + hit.row.name}
                  onClick={() => sh.run(() => act("open", { target: hit.ownerId, category: hit.isCategory, item: hit.row.id }))}
                >
                  {result.art[hit.row.key] ? (
                    <img alt="" className="nx-art" src={"data:image/png;base64," + result.art[hit.row.key]} />
                  ) : hit.row.kind === "Folder" ? (
                    <Folder className="nx-art" />
                  ) : (
                    <FileText className="nx-art" />
                  )}
                  <span className="nx-texts">
                    <span>
                      <Highlighted text={hit.row.name} query={query} />
                    </span>
                    <span className="nx-result-owner">
                      {hit.isCategory ? "Categoría" : "Contenedor"} · {hit.owner} · {hit.row.category}
                    </span>
                  </span>
                </button>
                {!hit.isCategory && (
                  <button
                    type="button"
                    className="nx-tool"
                    aria-label={"Ir al contenedor " + hit.owner}
                    title="Ir al contenedor"
                    onClick={() => sh.run(() => native("focus", { profile: data.profile, category: hit.ownerId }))}
                  >
                    <LocateFixed />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/* ───────── Contenedores y tamaños ───────── */
/** Miniature of the desktop: work areas, the dock, the current frames (dashed) and the planned ones. */
function ArrangeMap({ geo, plan }: { geo: Geometry; plan: ArrangePlan }) {
  const used = geo.monitors.filter((m) => geo.groups.some((g) => g.monitor === m.key) || m.primary);
  const xs = used.flatMap((m) => [m.work[0], m.work[0] + m.work[2]]);
  const ys = used.flatMap((m) => [m.work[1], m.work[1] + m.work[3]]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const stroke = Math.max(w, h) / 320;
  return (
    <svg className="nx-arrange-map" viewBox={`${x0} ${y0} ${w} ${h}`} role="img" aria-label="Vista previa de la distribución">
      {used.map((m) => (
        <rect key={m.key} x={m.work[0]} y={m.work[1]} width={m.work[2]} height={m.work[3]} className="screen" strokeWidth={stroke} />
      ))}
      {geo.dock && <rect x={geo.dock[0]} y={geo.dock[1]} width={geo.dock[2]} height={geo.dock[3]} rx={stroke * 6} className="dock" />}
      {geo.groups.map((g) => (
        <rect key={"b" + g.id} x={g.rect[0]} y={g.rect[1]} width={g.rect[2]} height={g.rect[3]} rx={stroke * 4} className="before" strokeWidth={stroke} strokeDasharray={`${stroke * 4} ${stroke * 3}`} />
      ))}
      {geo.groups.map((g) => {
        const f = plan.frames[g.id];
        return (
          <g key={"a" + g.id} className={g.locked ? "locked" : "after"}>
            <rect x={f[0]} y={f[1]} width={f[2]} height={f[3]} rx={stroke * 4} strokeWidth={stroke} />
            <text x={f[0] + f[2] / 2} y={f[1] + f[3] / 2} fontSize={Math.min(f[3] * 0.24, f[2] / Math.max(6, ((g.locked ? 2 : 0) + (g.name ?? "").length) * 0.62))} textAnchor="middle" dominantBaseline="middle">
              {(g.locked ? "🔒 " : "") + (g.name ?? "")}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function SizingGroup({ data, act, sh }: { data: Manifest; act: Act; sh: Shell }) {
  const ui = data.ui ?? DEFAULT_UI;
  const look = useMemo(() => normalizeLook(ui.look, ui), [ui]);
  const save = (patch: { sizing?: Sizing; frame?: FrameClass }) =>
    sh.run(async () => {
      await act("setUi", { ui: { ...ui, look: serializeLook({ ...look, ...patch }) } });
      sh.toast("Tamaño de los contenedores: " + SIZING_TEXT[patch.sizing ?? look.sizing].name.toLowerCase() + ".");
    });
  return (
    <div className="nx-group nx-immediate">
      <h3 id="nx-h-sizing">Tamaño de los contenedores</h3>
      <div className="nx-seg" role="radiogroup" aria-labelledby="nx-h-sizing">
        {(["uniform", "adaptive", "custom"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={look.sizing === m} onClick={() => look.sizing !== m && save({ sizing: m })}>
            {SIZING_TEXT[m].name}
          </button>
        ))}
      </div>
      <p className="nx-note" style={{ margin: 0 }}>{SIZING_TEXT[look.sizing].text} Los contenedores bloqueados conservan su tamaño.</p>
      {look.sizing === "uniform" && (
        <div className="nx-seg small" role="radiogroup" aria-label="Clase de tamaño">
          {(["compact", "standard", "large"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={look.frame === f} onClick={() => look.frame !== f && save({ frame: f })}>
              {FRAME_TEXT[f]} · {FRAME_SIZES[f].width} × {FRAME_SIZES[f].height}
            </button>
          ))}
        </div>
      )}
      <p className="nx-now">Se aplica al momento · no depende de Apariencia</p>
    </div>
  );
}

function ArrangeGroup({ sh }: { sh: Shell }) {
  const [preview, setPreview] = useState<{ geo: Geometry; plan: ArrangePlan }>();
  const [undo, setUndo] = useState<Move[] | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(UNDO_KEY) ?? "null");
    } catch {
      return null;
    }
  });
  const remember = (moves: Move[] | null) => {
    setUndo(moves);
    if (moves) localStorage.setItem(UNDO_KEY, JSON.stringify(moves));
    else localStorage.removeItem(UNDO_KEY);
  };
  const open = () =>
    sh.run(async () => {
      const geo = await invoke<Geometry>("layout", { op: "geometry" });
      const plan = planArrangement(geo);
      if (!plan.changed) {
        sh.toast("Los contenedores ya están distribuidos.");
        return;
      }
      setPreview({ geo, plan });
    });
  const apply = () =>
    sh.run(async () => {
      if (!preview) return;
      await invoke("layout", { op: "arrange", moves: preview.plan.moves });
      remember(undoMoves(preview.geo));
      setPreview(undefined);
      sh.toast("Distribución aplicada.", { action: { label: "Deshacer", run: () => restore() } });
    });
  const restore = () =>
    sh.run(async () => {
      const moves = JSON.parse(localStorage.getItem(UNDO_KEY) ?? "null") as Move[] | null;
      if (!moves) return;
      await invoke("layout", { op: "arrange", moves });
      remember(null);
      sh.toast("Distribución anterior restaurada.");
    });
  const locked = preview?.geo.groups.filter((g) => g.locked).length ?? 0;
  // NexDock covering a container (for instance after switching it to vertical) is reported, never fixed silently.
  const [covered, setCovered] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    invoke<Geometry>("layout", { op: "geometry" })
      .then((geo) => live && setCovered(geo?.dock ? geo.groups.filter((g) => overlaps(g.rect, geo.dock!)).map((g) => g.name ?? "") : []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [preview, undo]);
  return (
    <div className="nx-group">
      <h3>Organizar el escritorio</h3>
      {covered.length > 0 && !preview && (
        <p className="nx-note nx-warn" role="status" style={{ margin: 0 }}>
          NexDock tapa {covered.length === 1 ? `«${covered[0]}»` : `${covered.length} contenedores`}. La distribución reserva su franja.
        </p>
      )}
      <p className="nx-note" style={{ margin: 0 }}>
        Coloca los contenedores visibles en columnas junto a los bordes, deja libre el centro y la franja de NexDock. No cambia tamaños, no mueve los
        bloqueados ni el contenido de ningún contenedor.
      </p>
      {preview ? (
        <>
          <ArrangeMap geo={preview.geo} plan={preview.plan} />
          <p className="nx-note" style={{ margin: 0 }} aria-live="polite">
            {preview.plan.changed} {preview.plan.changed === 1 ? "contenedor cambia" : "contenedores cambian"} de posición
            {locked ? ` · ${locked} bloqueado${locked === 1 ? "" : "s"} no se mueve${locked === 1 ? "" : "n"}` : ""}
            {preview.plan.overflow ? ` · ${preview.plan.overflow} no caben sin solaparse y se escalonan` : ""}.
          </p>
          <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="nx-btn primary" onClick={apply}>
              Aplicar distribución
            </button>
            <button type="button" className="nx-btn" onClick={() => setPreview(undefined)}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn" onClick={open}>
            Vista previa de la distribución…
          </button>
          <button type="button" className="nx-btn" disabled={!undo} onClick={restore}>
            Deshacer última distribución
          </button>
        </div>
      )}
    </div>
  );
}

function ContainersTab({ data, act, sh, rename }: { data: Manifest; act: Act; sh: Shell; rename: Rename }) {
  const uniform = useMemo(() => normalizeLook(data.ui?.look, data.ui).sizing === "uniform", [data.ui]);
  const [selected, setSelected] = useState<string[]>([]);
  const [reference, setReference] = useState("");
  const visible = useMemo(() => data.groups.filter((g) => g.shown), [data.groups]);
  // Only visible containers count: a container picked earlier may have been hidden, deleted or left with its profile.
  const scope = equalizeScope(visible.map((g) => g.id), selected, reference);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const equalize = (op: "standard" | "match") =>
    sh.run(async () => {
      const done = await invoke<{ resized?: number } | null>("layout", { op, targets: scope.targets, reference: op === "match" ? scope.reference || null : null });
      const message = equalizeMessage(op, done?.resized);
      sh.toast(message.text, message.changed ? {} : { kind: "error" });
    });

  const count = scope.selected.length;
  const hidden = data.groups.length - visible.length;
  // Presentation only: the selection, the reference and what the buttons send all come from `scope` above.
  const target = count ? (count === 1 ? "1 contenedor seleccionado" : `${count} contenedores seleccionados`) : `todos los visibles (${visible.length})`;
  const refName = visible.find((g) => g.id === scope.reference)?.name;
  return (
    <>
      <section className="nx-group nx-cl" aria-labelledby="nx-h-containers">
        <div className="nx-cl-head">
          <h3 id="nx-h-containers">Contenedores</h3>
          <span className="nx-cl-count" aria-live="polite">
            {visible.length} visible{visible.length === 1 ? "" : "s"}
            {hidden ? ` · ${hidden} oculto${hidden === 1 ? "" : "s"}` : ""}
            {count ? <strong> · {count} seleccionado{count === 1 ? "" : "s"}</strong> : null}
          </span>
          {count > 0 && (
            <button type="button" className="nx-cl-link" onClick={() => setSelected([])}>
              Quitar selección
            </button>
          )}
        </div>
        <ul className="nx-cl-list" aria-label="Contenedores" data-many={data.groups.length > 8 || undefined}>
          {data.groups.map((g) => {
            const checked = g.shown && selected.includes(g.id);
            return (
              <li key={g.id} className="nx-cl-row" data-selected={checked || undefined} data-hidden={!g.shown || undefined}>
                <label className="nx-cl-pick" title={g.shown ? g.name : `${g.name} · oculto: muéstralo para seleccionarlo`}>
                  <input type="checkbox" aria-label={"Seleccionar " + g.name} checked={checked} disabled={!g.shown} onChange={() => toggle(g.id)} />
                  <span className="nx-cl-name">{g.name}</span>
                </label>
                <button
                  type="button"
                  className="nx-cl-vis"
                  aria-pressed={g.shown}
                  aria-label={(g.shown ? "Ocultar " : "Mostrar ") + g.name}
                  title={g.shown ? "Visible en el escritorio · pulsa para ocultarlo" : "Oculto · pulsa para mostrarlo"}
                  onClick={() => sh.run(() => act("show", { target: g.id, flag: !g.shown }))}
                >
                  {g.shown ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                  <span>{g.shown ? "Visible" : "Oculto"}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div>
          <button type="button" className="nx-btn" onClick={() => rename("Crear contenedor", "", "createGroup", {})}>
            ＋ Nuevo contenedor
          </button>
        </div>
      </section>
      {!uniform && <section className="nx-group nx-eq" aria-labelledby="nx-h-equalize">
        <h3 id="nx-h-equalize">Mismo tamaño para varios</h3>
        <p className="nx-eq-target" aria-live="polite">
          Se aplica a <strong>{target}</strong>
          {!count && visible.length > 1 && <span className="nx-note"> · marca contenedores en la lista para elegir solo algunos</span>}
        </p>
        <div className="nx-eq-ref">
          <label htmlFor="nx-ref">Medida de referencia</label>
          <select id="nx-ref" value={scope.reference} onChange={(e) => setReference(e.target.value)}>
            <option value="">Tamaño estándar · {STANDARD_SIZE.width} × {STANDARD_SIZE.height}</option>
            {visible.length > 0 && (
              <optgroup label="Igual que el contenedor">
                {visible.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <p className="nx-note" style={{ margin: 0 }}>
          {refName
            ? `Tomarán el tamaño actual de «${refName}». Posiciones y contenido no cambian.`
            : "El tamaño estándar se adapta a la escala de cada pantalla. Posiciones y contenido no cambian."}
        </p>
        <div className="nx-actions nx-eq-actions">
          <button type="button" className="nx-btn primary" data-action="equalize" disabled={!visible.length} onClick={() => equalize(scope.reference ? "match" : "standard")}>
            Igualar tamaños
          </button>
          <button type="button" className="nx-btn" disabled={!visible.length} onClick={() => equalize("standard")}>
            Restablecer estándar
          </button>
        </div>
      </section>}
      <SizingGroup data={data} act={act} sh={sh} />
      <ArrangeGroup sh={sh} />
    </>
  );
}

/* ───────── Categorías ───────── */
function CategoriesTab({
  data, act, sh, rename, remove, link, setLink,
}: { data: Manifest; act: Act; sh: Shell; rename: Rename; remove: (t: string, op: string, f: Fields) => void; link: string; setLink: (v: string) => void }) {
  return (
    <>
      <div className="nx-line">
        <label className="grow" htmlFor="nx-link">
          Vincular a
        </label>
        <select id="nx-link" value={link} onChange={(e) => setLink(e.target.value)}>
          <option value="">Categoría con referencias propias</option>
          {data.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <button type="button" className="nx-btn" onClick={() => rename("Crear categoría", "", "createCategory", { link: link || null })}>
          ＋ Nueva categoría
        </button>
      </div>
      {data.categories.map((c, i) => (
        <div className="nx-line setting" key={c.id}>
          <span className="grow">{c.name}</span>
          <div className="nx-line-actions">
          <button type="button" className="nx-btn" onClick={() => rename("Renombrar categoría", c.name, "editCategory", { target: c.id, link: c.containerId })}>
            Renombrar
          </button>
          <select
            aria-label={"Contenedor de " + c.name}
            value={c.containerId || ""}
            onChange={(e) => {
              const next = e.target.value || null;
              sh.ask({
                title: "¿Cambiar el origen de " + c.name + "?",
                confirm: "Aplicar",
                apply: () => act("editCategory", { target: c.id, name: c.name, link: next }),
              });
            }}
          >
            <option value="">Referencias propias</option>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <button type="button" className="nx-btn" disabled={!i} aria-label={"Subir " + c.name} onClick={() => sh.run(() => act("moveCategory", { target: c.id, offset: -1 }))}>
            ↑
          </button>
          <button type="button" className="nx-btn" disabled={i + 1 === data.categories.length} aria-label={"Bajar " + c.name} onClick={() => sh.run(() => act("moveCategory", { target: c.id, offset: 1 }))}>
            ↓
          </button>
          <button type="button" className="nx-btn danger" onClick={() => remove("¿Quitar la categoría " + c.name + "?", "deleteCategory", { target: c.id })}>
            Quitar
          </button>
          </div>
        </div>
      ))}
      <div>
        <button type="button" className="nx-btn" onClick={() => sh.run(() => act("vertical", { flag: !data.vertical }))}>
          Usar dock {data.vertical ? "horizontal" : "vertical"}
        </button>
      </div>
    </>
  );
}

/* ───────── Perfiles ───────── */
function ProfilesTab({ data, act, sh, rename }: { data: Manifest; act: Act; sh: Shell; rename: Rename }) {
  return (
    <>
      <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="nx-btn" onClick={() => rename("Crear perfil", "", "createProfile", {})}>
          ＋ Nuevo perfil
        </button>
        <button type="button" className="nx-btn" onClick={() => rename("Duplicar perfil activo", "", "createProfile", { flag: true })}>
          Duplicar activo
        </button>
      </div>
      {data.profiles.map((p) => (
        <div className="nx-line setting" key={p.id}>
          <span className="grow">{p.name}</span>
          <div className="nx-line-actions">
          <button type="button" className="nx-btn" onClick={() => rename("Renombrar perfil", p.name, "renameProfile", { target: p.id })}>
            Renombrar
          </button>
          <button type="button" className="nx-btn" disabled={data.profile === p.id} onClick={() => sh.run(() => act("switchProfile", { target: p.id }))}>
            {data.profile === p.id ? "Activo" : "Activar"}
          </button>
          </div>
        </div>
      ))}
    </>
  );
}

