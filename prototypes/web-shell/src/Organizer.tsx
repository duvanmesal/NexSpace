import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronLeft, ChevronRight, Compass, Folder, FileText, LayoutGrid, LifeBuoy, LocateFixed, MonitorUp, Palette, Power, RefreshCw, Search, SearchX, Settings2, Shapes, SlidersHorizontal, Users, X } from "lucide-react";
import { DESK_KINDS, DESK_WIDGETS } from "./widgets/desk";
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
import { AppearancePanel, confirmTaskbar, isDirty, SECTIONS as LOOK_SECTIONS, SECTION_WORDS, type LookView } from "./ui/AppearancePanel";
import { Button, EmptyState, Highlighted, useShell } from "./ui/primitives";
import { StartupSection } from "./ui/StartupSection";
import { UpdatesSection } from "./ui/UpdatesSection";
import { LogsTab } from "./ui/LogsTab";
import { DockStep, ThemeStep, TourCard, TourOffer, type WelcomeStage } from "./ui/Welcome";
import { setSpot } from "./ui/tour";
import { tourSteps, stepForTab } from "./engine/tour";
import { fold } from "./engine/text";
import type { TaskbarMode } from "./engine/taskbar";
import { OPEN_TAB_KEY } from "./Dock";
import { DeskTab, PiecesTab } from "./ui/SpaceDesk";
import { normalizeLook, serializeLook } from "./engine/look";

/**
 * widgets-v2 (aprobado 2026-12-17) · De siete pestañas a tres secciones: Mi espacio (contenedores, categorías y
 * widgets), Apariencia y Ajustes (perfiles, bienvenida, actualizaciones, ayuda y diagnóstico, y «Cerrar NexSpace»).
 * La búsqueda queda arriba, siempre a mano (Ctrl+K), y encuentra elementos, contenedores y ajustes. Los nombres de las
 * pestañas de antes siguen sirviendo para abrir un sitio concreto (desde NexDock, un contenedor o el recorrido).
 */
const SECTIONS = [
  { id: "space", name: "Mi espacio", icon: <LayoutGrid /> },
  { id: "look", name: "Apariencia", icon: <Palette /> },
  { id: "settings", name: "Ajustes", icon: <SlidersHorizontal /> },
] as const;
type Section = (typeof SECTIONS)[number]["id"];
type SpaceView = "desk" | "containers" | "categories" | "widgets";
type SettingsView = "home" | "profiles" | "welcome" | "startup" | "updates" | "help";
const TAB_IDS = ["search", "desk", "containers", "categories", "widgets", "profiles", "look", "settings", "logs"] as const;
type TabId = (typeof TAB_IDS)[number];
const SETTINGS_PAGES: Array<{ id: Exclude<SettingsView, "home">; dom: string; name: string; text: string; icon: React.ReactNode }> = [
  { id: "profiles", dom: "tab-profiles", name: "Perfiles", text: "Espacios distintos, cada uno con sus contenedores y su apariencia", icon: <Users /> },
  { id: "welcome", dom: "set-welcome", name: "Bienvenida y recorrido", text: "Vuelve a ver la presentación de NexSpace", icon: <Compass /> },
  { id: "startup", dom: "set-startup", name: "Inicio con Windows", text: "Abre NexSpace solo al iniciar sesión, si tú quieres", icon: <MonitorUp /> },
  { id: "updates", dom: "set-updates", name: "Actualizaciones", text: "Busca versiones nuevas e instálalas cuando quieras", icon: <RefreshCw /> },
  { id: "help", dom: "tab-logs", name: "Ayuda y diagnóstico", text: "Recuperar ventanas, registros e informe de errores", icon: <LifeBuoy /> },
];

export function Organizer() {
  const sh = useShell();
  const [data, setData] = useState<Manifest>();
  const [where, setWhere] = useState<{ section: Section; space: SpaceView; settings: SettingsView }>({ section: "space", space: "containers", settings: "home" });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  // The old tab names still say where to go (NexDock, a container, the tour): «tab» is derived from where we are.
  const tab: TabId = searching
    ? "search"
    : where.section === "look"
      ? "look"
      : where.section === "space"
        ? where.space
        : where.settings === "profiles"
          ? "profiles"
          : where.settings === "help"
            ? "logs"
            : "settings";
  function setTab(t: TabId) {
    if (t === "search") {
      setSearching(true);
      requestAnimationFrame(() => searchInput.current?.focus());
      return;
    }
    setSearching(false);
    setQuery("");
    if (t === "look") setWhere((w) => ({ ...w, section: "look" }));
    else if (t === "desk" || t === "containers" || t === "categories" || t === "widgets") setWhere((w) => ({ ...w, section: "space", space: t }));
    else setWhere((w) => ({ ...w, section: "settings", settings: t === "profiles" ? "profiles" : t === "logs" ? "help" : "home" }));
  }
  /** What the search at the top finds of NexSpace itself, besides the references. */
  const places: Place[] = [
    ...SETTINGS_PAGES.map((p) => ({ name: p.name, where: "Ajustes", words: p.text, go: () => { setSearching(false); setWhere((w) => ({ ...w, section: "settings" as const, settings: p.id })); } })),
    { name: "Cerrar NexSpace", where: "Ajustes", words: "salir quit apagar", go: () => goSection("settings") },
    { name: "Cuadrícula del escritorio", where: "Mi espacio › Escritorio", words: "organizar acomodar celdas encajar zona libre iconos tamaño de celda alinear", go: () => setTab("desk") },
    { name: "Widgets del escritorio", where: "Mi espacio › Piezas", words: "reloj temporizador enfoque pomodoro equipo cpu memoria disco accesos nota", go: () => setTab("widgets") },
    ...DESK_KINDS.map((k) => ({ name: DESK_WIDGETS[k].name, where: "Mi espacio › Piezas", words: DESK_WIDGETS[k].text, go: () => setTab("widgets") })),
    { name: "Contenedores y organizadores", where: "Mi espacio › Piezas", words: "crear nuevo mostrar ocultar tamaños organizador", go: () => setTab("containers") },
    { name: "Categorías", where: "Mi espacio", words: "reglas extensiones tipos", go: () => setTab("categories") },
    ...LOOK_SECTIONS.map((s) => ({ name: s.name, where: "Apariencia", words: SECTION_WORDS[s.id], go: () => { setSection(s.id); setTab("look"); } })),
  ];
  const goSection = (s: Section) => {
    setSearching(false);
    setQuery("");
    setWhere((w) => ({ ...w, section: s, settings: s === "settings" ? "home" : w.settings }));
  };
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
  const [section, setSection] = useState<LookView>("simple");
  const [lookContainer, setLookContainer] = useState<string | null>(null);
  const dirty = isDirty(ui, draft);
  // Welcome (theme, NexDock, offer of a tour) and step of the tour. Its drafts are its own: they never mix with Apariencia's.
  const [welcome, setWelcome] = useState<WelcomeStage>();
  const [dockMode, setDockMode] = useState<TaskbarMode>();
  const [dockProblem, setDockProblem] = useState("");
  const [trial, setTrial] = useState<Ui>();
  const [saving, setSaving] = useState(false);
  const [tour, setTour] = useState<number>();
  // The Workspace takes the wallpaper's colours too (asked by the user on 2026-12-16), like NexDock and the containers.
  const look = useAppearance((welcome ? trial : draft) ?? data?.ui, undefined, undefined, true);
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
      if (wanted && (TAB_IDS as readonly string[]).includes(wanted)) {
        setTab(wanted as TabId);
        // "look:<containerId>:<time>" comes from a container's «Apariencia de este contenedor…».
        // "look:nexdock:<time>" comes from the bar's own menu («Personalizar NexDock…»).
        if (wanted === "look" && (extra === "nexdock" || extra === "simple")) setSection(extra);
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
      // Ctrl+K: the search at the top, from anywhere in the window.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !welcome) {
        e.preventDefault();
        return setTab("search");
      }
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (sh.form) sh.setForm(undefined);
      else if (searching) {
        setQuery("");
        setSearching(false);
      }
      else if (welcome || tour !== undefined) endWelcome();
      else close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sh.form, dirty, welcome, tour, data, saving, searching]);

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
  // The window is moved by its header (the host keeps the held point under the cursor and the window on screen).
  const moveHandlers = useWindowMove();
  const rename = (title: string, current: string, op: string, fields: Fields) =>
    sh.ask({ title, value: current, confirm: "Guardar", apply: (name) => act(op, { ...fields, name }) });
  const remove = (title: string, op: string, fields: Fields) => sh.ask({ title, confirm: "Quitar", apply: () => act(op, fields) });

  return (
    <main className={"nx-card glass nx-organizer organizer nx-ws" + (tab === "look" ? " is-look" : "") + (tab === "logs" ? " is-logs" : "")}
      data-section={where.section} data-layout={welcome ? undefined : "sections"} data-searching={searching ? "" : undefined}>
      <header className="nx-head" {...moveHandlers} style={{ cursor: "grab", touchAction: "none" }} title="Arrastra para mover la ventana">
        <span className="nx-mark-box" aria-hidden="true">
          <Settings2 className="nx-mark" aria-hidden="true" />
        </span>
        <h1 className="nx-title">Espacio de trabajo</h1>
        {!welcome && (
          <button type="button" className="nx-btn nx-ws-find" id="tab-search" aria-pressed={searching} title="Buscar elementos, contenedores y ajustes (Ctrl+K)" onClick={() => setTab("search")}>
            <Search aria-hidden="true" /> Buscar <kbd>Ctrl K</kbd>
          </button>
        )}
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
        {SECTIONS.map((t) => (
          <button key={t.id} type="button" role="tab" id={"tab-" + t.id} aria-selected={!searching && where.section === t.id} aria-controls="nx-panel"
            className="nx-tab" title={t.name} aria-label={t.name} onClick={() => goSection(t.id)}>
            {t.icon}
            <span className="nx-tab-name">{t.name}</span>
            {t.id === "look" && dirty && <span className="nx-pending" aria-label="cambios sin aplicar" />}
          </button>
        ))}
        <span className="nx-ws-grow" />
        {data && (
          <button type="button" className="nx-ws-profile" title="Cambiar de perfil" aria-label={"Perfil: " + (data.profiles.find((p) => p.id === data.profile)?.name ?? "") + ". Cambiar de perfil"}
            onClick={() => { setSearching(false); setWhere((w) => ({ ...w, section: "settings", settings: "profiles" })); }}>
            <i aria-hidden="true">{(data.profiles.find((p) => p.id === data.profile)?.name ?? "?").trim().charAt(0).toUpperCase()}</i>
            <span>{data.profiles.find((p) => p.id === data.profile)?.name}<small>Cambiar de perfil</small></span>
          </button>
        )}
      </nav>}
      {!welcome && <section id="nx-panel" className="nx-panelbody" role="tabpanel">
        {!data && !sh.error && <p role="status">Cargando biblioteca…</p>}
        {data && searching && <SearchTab data={data} act={act} sh={sh} places={places} />}
        {data && !searching && where.section === "space" && (
          <>
            <div className="nx-ws-page">
              <div>
                <h2>Mi espacio</h2>
                <p>{where.space === "desk" ? "Todo lo que pones en el escritorio encaja en una cuadrícula. Aquí la ves desde arriba y eliges cómo se comporta." : where.space === "categories" ? "Grupos automáticos por tipo de archivo, con sus reglas." : "Contenedores, organizadores, widgets y el reproductor, con su tamaño en celdas. Son referencias: los archivos siguen donde están."}</p>
              </div>
            </div>
            <span className="nx-seg nx-ws-views" role="tablist" aria-label="Mi espacio">
              {([["desk", "Escritorio"], ["containers", "Piezas"], ["categories", "Categorías"]] as const).map(([id, name]) => {
                const on = where.space === id || (id === "containers" && where.space === "widgets");
                return <button key={id} type="button" role="tab" id={"tab-" + id} aria-selected={on} aria-checked={on} title={name} onClick={() => setTab(id)}>{name}</button>;
              })}
            </span>
            {where.space === "desk" && <DeskTab sh={sh} tick={data} />}
            {(where.space === "containers" || where.space === "widgets") && <PiecesTab data={data} act={act} sh={sh} tick={data} start={where.space === "widgets" ? "widget" : "all"} />}
            {where.space === "categories" && <CategoriesTab data={data} act={act} sh={sh} rename={rename} remove={remove} link={link} setLink={setLink} />}
          </>
        )}
        {data && !searching && where.section === "look" && (
          <AppearancePanel data={data} saved={ui} draft={draft} setDraft={setDraft} act={act} sh={sh} report={look?.report}
            fallback={look?.resolved.fallback ?? null} compensated={!!look?.resolved.tokens?.compensated} alpha={look?.resolved.tokens?.alpha ?? 1}
            section={section} setSection={setSection} container={lookContainer} setContainer={setLookContainer} />
        )}
        {!searching && where.section === "settings" && where.settings === "home" && (
          <>
            <div className="nx-ws-page">
              <div>
                <h2>Ajustes</h2>
                <p>Lo que no es de apariencia: perfiles, ayuda y el cierre de NexSpace.</p>
              </div>
            </div>
            <div className="nx-ws-rows">
              {SETTINGS_PAGES.map((p) => (
                <button key={p.id} type="button" id={p.dom} className="nx-ws-row" onClick={() => setWhere((w) => ({ ...w, settings: p.id }))}>
                  <span className="nx-ws-ico" aria-hidden="true">{p.icon}</span>
                  <span className="nx-ws-tx"><b>{p.name}</b><small>{p.text}</small></span>
                  <ChevronRight aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="nx-ws-rows nx-ws-quit">
              <div className="nx-ws-row">
                <span className="nx-ws-ico" aria-hidden="true"><Power /></span>
                <span className="nx-ws-tx"><b>Cerrar NexSpace</b><small>Cierra NexDock, los contenedores y los widgets hasta que vuelvas a abrirlo. No se borra nada.</small></span>
                <button type="button" className="nx-btn" id="nx-quit" onClick={() => sh.run(() => native("quit"))}>Cerrar</button>
              </div>
            </div>
          </>
        )}
        {!searching && where.section === "settings" && where.settings !== "home" && (
          <>
            <button type="button" className="nx-ws-back" onClick={() => setWhere((w) => ({ ...w, settings: "home" }))}><ChevronLeft aria-hidden="true" />Ajustes</button>
            <div className="nx-ws-page">
              <div><h2>{SETTINGS_PAGES.find((p) => p.id === where.settings)?.name}</h2></div>
              {where.settings === "help" && (
                <button type="button" className="nx-btn" title="Trae de vuelta a la pantalla los contenedores y NexDock si alguno quedó fuera de la vista" onClick={() => sh.run(() => native("recover"))}>
                  Recuperar ventanas
                </button>
              )}
            </div>
            {where.settings === "profiles" && data && <ProfilesTab data={data} act={act} sh={sh} rename={rename} />}
            {where.settings === "welcome" && (
              <div className="nx-group">
                <h3>Bienvenida y recorrido</h3>
                <p className="nx-note" style={{ margin: 0 }}>Elige el tema otra vez y recorre las partes principales. Tu configuración se conserva.</p>
                <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
                  <button type="button" className="nx-btn" id="nx-welcome-again" onClick={replay}>Volver a ver la bienvenida</button>
                  <button type="button" className="nx-btn" onClick={() => goStep(0)}>Solo el recorrido</button>
                </div>
              </div>
            )}
            {where.settings === "startup" && <StartupSection sh={sh} />}
            {where.settings === "updates" && <UpdatesSection sh={sh} />}
            {where.settings === "help" && (
              <LogsTab sh={sh} look={current} ui={ui} />
            )}
          </>
        )}
      </section>}
      {!welcome && tour !== undefined && <TourCard steps={steps} step={tour} onStep={goStep} onEnd={() => endWelcome()} />}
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
/** Something of NexSpace itself that the search finds by name (a section, a setting, a widget). */
type Place = { name: string; where: string; words: string; go: () => void };
function SearchTab({ data, act, sh, places = [] }: { data: Manifest; act: Act; sh: Shell; places?: Place[] }) {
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
          aria-label="Buscar elementos, contenedores y ajustes"
          placeholder="Buscar elementos, contenedores y ajustes"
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
      {query.trim() && places.some((p) => fold(p.name + " " + p.words).includes(fold(query.trim()))) && (
        <div className="nx-hits nx-ws-setting-hits" role="list" aria-label="Ajustes y secciones">
          {places.filter((p) => fold(p.name + " " + p.words).includes(fold(query.trim()))).slice(0, 4).map((p) => (
            <div className="nx-hit" role="listitem" key={"place-" + p.name}>
              <button type="button" className="nx-open" onClick={p.go}>
                <SlidersHorizontal className="nx-art" aria-hidden="true" />
                <span className="nx-texts">
                  <span><Highlighted text={p.name} query={query} /></span>
                  <span className="nx-result-owner">{p.where}</span>
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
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


/** Dragging the Espacio de trabajo by its header, like a container's (buttons in the header keep their click). */
function useWindowMove() {
  const drag = useRef<number | null>(null);
  const queue = useRef(Promise.resolve<unknown>(null));
  const busy = useRef(false);
  const send = (phase: string) => (queue.current = queue.current.then(() => invoke("frame", { phase, resize: false, dx: 0, dy: 0 })).catch(() => {}));
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as Element).closest("button,input,a")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = e.pointerId;
      void send("begin");
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (drag.current !== e.pointerId || busy.current) return;
      busy.current = true;
      void send("update").finally(() => (busy.current = false));
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLElement>) => {
      if (drag.current !== e.pointerId) return;
      drag.current = null;
      void send("end");
    },
  };
}
