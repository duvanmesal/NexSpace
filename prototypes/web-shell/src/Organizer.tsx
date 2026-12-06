import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Folder, FileText, LayoutGrid, LocateFixed, Palette, Search, SearchX, Settings2, Shapes, Users, X } from "lucide-react";
import {
  DEFAULT_UI,
  native,
  request,
  type Fields,
  type GlobalResult,
  type Manifest,
  type Ui,
} from "./bridge";
import { ACCENTS, nativeReason, useAppearance, type NativeReport } from "./ui/appearance";
import { Button, EmptyState, Highlighted, useShell } from "./ui/primitives";
import { OPEN_TAB_KEY } from "./Dock";
import { shortcutFromEvent } from "./engine/text";
import { STANDARD_SIZE } from "./engine/layout";

const TABS = [
  { id: "search", name: "Buscar", icon: <Search /> },
  { id: "containers", name: "Contenedores", icon: <LayoutGrid /> },
  { id: "categories", name: "Categorías", icon: <Shapes /> },
  { id: "profiles", name: "Perfiles", icon: <Users /> },
  { id: "look", name: "Apariencia", icon: <Palette /> },
] as const;
type TabId = (typeof TABS)[number]["id"];

const MATERIALS: Array<{ id: Ui["material"]; name: string; text: string }> = [
  { id: "native", name: "Acrílico de Windows", text: "Desenfoque real del escritorio, si Windows lo permite" },
  { id: "glass", name: "Cristal", text: "Translúcido, el predeterminado" },
  { id: "reinforced", name: "Reforzado", text: "Más opaco, para fotos con detalle" },
  { id: "solid", name: "Sólido", text: "Sin transparencia, el más ligero" },
  { id: "system", name: "Automático", text: "Acrílico si está disponible; sólido si Windows reduce la transparencia" },
];
const DENSITIES: Array<{ id: Ui["tileSize"]; name: string; text: string }> = [
  { id: "compact", name: "Compacto", text: "Más elementos por página" },
  { id: "comfortable", name: "Cómodo", text: "Equilibrado" },
  { id: "large", name: "Grande", text: "Iconos amplios" },
];
const DOCK_SIZES = [
  { size: 36, name: "Compacto" },
  { size: 44, name: "Mediano" },
  { size: 56, name: "Grande" },
];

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
  const look = useAppearance(data?.ui);

  // The dock asks for a tab through shared storage; honour it on load and while open.
  useEffect(() => {
    const read = () => {
      const wanted = localStorage.getItem(OPEN_TAB_KEY)?.split(":")[0];
      if (wanted && TABS.some((t) => t.id === wanted)) {
        setTab(wanted as TabId);
        localStorage.removeItem(OPEN_TAB_KEY);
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
      else sh.run(() => native("dismiss"));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sh.form]);

  // Keep the selected tab visible when the strip has to scroll in a compact window.
  useEffect(() => {
    document.getElementById("tab-" + tab)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);

  const active = data?.profile;
  const act = (op: string, fields: Fields & { category?: boolean } = {}) =>
    request(op, { profile: active, ...fields }).then(() => sh.setError(""));
  const rename = (title: string, current: string, op: string, fields: Fields) =>
    sh.ask({ title, value: current, confirm: "Guardar", apply: (name) => act(op, { ...fields, name }) });
  const remove = (title: string, op: string, fields: Fields) => sh.ask({ title, confirm: "Quitar", apply: () => act(op, fields) });
  const setUi = (patch: Partial<Ui>) => sh.run(() => act("setUi", { ui: { ...ui, ...patch } }));

  return (
    <main className="nx-card glass nx-organizer organizer">
      <header className="nx-head">
        <span className="nx-mark-box" aria-hidden="true">
          <Settings2 className="nx-mark" aria-hidden="true" />
        </span>
        <h1 className="nx-title">Espacio de trabajo</h1>
        <Button name="Cerrar" className="nx-tool" action={() => sh.run(() => native("dismiss"))}>
          <X />
        </Button>
      </header>
      <nav className="nx-tabs" role="tablist" aria-label="Secciones">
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
          </button>
        ))}
      </nav>
      <section id="nx-panel" className="nx-panelbody" role="tabpanel" aria-labelledby={"tab-" + tab}>
        {!data && !sh.error && <p role="status">Cargando biblioteca…</p>}
        {data && tab === "search" && <SearchTab data={data} act={act} sh={sh} />}
        {data && tab === "containers" && <ContainersTab data={data} act={act} sh={sh} rename={rename} />}
        {data && tab === "categories" && (
          <CategoriesTab data={data} act={act} sh={sh} rename={rename} remove={remove} link={link} setLink={setLink} />
        )}
        {data && tab === "profiles" && <ProfilesTab data={data} act={act} sh={sh} rename={rename} />}
        {data && tab === "look" && <LookTab data={data} ui={ui} setUi={setUi} act={act} sh={sh} report={look?.report} fallback={look?.resolved.fallback ?? null} />}
      </section>
      <footer className="nx-foot">
        <button type="button" className="nx-btn" onClick={() => sh.run(() => native("recover"))}>
          Recuperar ventanas
        </button>
        <button type="button" className="nx-btn" onClick={() => sh.run(() => native("quit"))}>
          Salir
        </button>
      </footer>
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
function ContainersTab({ data, act, sh, rename }: { data: Manifest; act: Act; sh: Shell; rename: Rename }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [reference, setReference] = useState("");
  const visible = useMemo(() => data.groups.filter((g) => g.shown), [data.groups]);
  const targets = selected.length ? selected : visible.map((g) => g.id);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const equalize = (op: "standard" | "match") =>
    sh.run(async () => {
      await invoke("layout", { op, targets, reference: op === "match" ? reference || null : null });
      sh.toast(op === "standard" ? "Tamaño estándar aplicado." : "Tamaños igualados.");
    });

  return (
    <>
      <div className="nx-group">
        <h3>Contenedores</h3>
        {data.groups.map((g) => (
          <div className="nx-line setting" key={g.id}>
            <input
              type="checkbox"
              aria-label={"Seleccionar " + g.name}
              checked={selected.includes(g.id)}
              disabled={!g.shown}
              onChange={() => toggle(g.id)}
            />
            <span className="grow">{g.name}</span>
            <button type="button" className="nx-btn" onClick={() => sh.run(() => act("show", { target: g.id, flag: !g.shown }))}>
              {g.shown ? "Ocultar" : "Mostrar"}
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="nx-btn" onClick={() => rename("Crear contenedor", "", "createGroup", {})}>
            ＋ Nuevo contenedor
          </button>
        </div>
      </div>
      <div className="nx-group">
        <h3>Tamaños uniformes</h3>
        <p className="nx-note" style={{ margin: 0 }}>
          El tamaño estándar es {STANDARD_SIZE.width} × {STANDARD_SIZE.height} y se adapta a la escala de cada pantalla.
          {selected.length ? ` Se aplica a los ${selected.length} seleccionados.` : " Sin selección, se aplica a todos los visibles."}
        </p>
        <div className="nx-line">
          <label className="grow" htmlFor="nx-ref">
            Tomar como medida
          </label>
          <select id="nx-ref" value={reference} onChange={(e) => setReference(e.target.value)}>
            <option value="">Tamaño estándar</option>
            {visible.map((g) => (
              <option key={g.id} value={g.id}>
                Igual que «{g.name}»
              </option>
            ))}
          </select>
        </div>
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn primary" disabled={!visible.length} onClick={() => equalize(reference ? "match" : "standard")}>
            Igualar tamaños
          </button>
          <button type="button" className="nx-btn" disabled={!visible.length} onClick={() => equalize("standard")}>
            Restablecer estándar
          </button>
        </div>
      </div>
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

/* ───────── Apariencia ───────── */
function LookTab({ data, ui, setUi, act, sh, report, fallback }: { data: Manifest; ui: Ui; setUi: (p: Partial<Ui>) => void; act: Act; sh: Shell; report?: NativeReport; fallback: string | null }) {
  const [recording, setRecording] = useState<"searchShortcut" | "globalSearchShortcut" | null>(null);
  const dockSize = data.dock?.size ?? 44;
  // Without a native request this window has no report yet: ask the host only for the availability.
  const [probe, setProbe] = useState<NativeReport>();
  useEffect(() => {
    if (!report) invoke<NativeReport>("material", { native: false }).then(setProbe, () => setProbe(undefined));
  }, [report]);
  const info = report ?? probe;

  useEffect(() => {
    if (!recording) return;
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const chord = shortcutFromEvent(e);
      if (!chord) return;
      setRecording(null);
      setUi({ [recording]: chord });
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [recording, ui]);

  return (
    <>
      <div className="nx-group">
        <h3 id="nx-h-material">Material</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-material" aria-describedby="nx-material-status" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {MATERIALS.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={ui.material === m.id} onClick={() => setUi({ material: m.id })}>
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
      </div>
      <div className="nx-group">
        <h3 id="nx-h-accent">Color de acento</h3>
        <div className="nx-swatches" role="radiogroup" aria-labelledby="nx-h-accent">
          {ACCENTS.map((a) => (
            <button
              key={a.key}
              type="button"
              role="radio"
              className="nx-swatch"
              title={a.name}
              aria-label={a.name}
              aria-checked={ui.accent === a.hex || (ui.accent === "system" && a.key === "sea-glass")}
              style={{ background: a.hex }}
              onClick={() => setUi({ accent: a.hex })}
            />
          ))}
          <label className="nx-note" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="color"
              aria-label="Color personalizado"
              value={/^#[0-9a-f]{6}$/i.test(ui.accent) ? ui.accent : "#7fd1c2"}
              onChange={(e) => setUi({ accent: e.target.value })}
            />
            Personalizado
          </label>
        </div>
        <p className="nx-note" style={{ margin: 0 }}>El contraste se ajusta solo para que el texto y el foco sigan siendo legibles.</p>
      </div>
      <div className="nx-group">
        <h3 id="nx-h-density">Tamaño de iconos</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-density">
          {DENSITIES.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={ui.tileSize === d.id} onClick={() => setUi({ tileSize: d.id })}>
              {d.name}
              <small>{d.text}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="nx-group">
        <h3 id="nx-h-motion">Movimiento</h3>
        <div className="nx-choice" role="radiogroup" aria-labelledby="nx-h-motion" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button type="button" role="radio" aria-checked={ui.motion !== "reduced"} onClick={() => setUi({ motion: "system" })}>
            Seguir al sistema<small>Respeta «Efectos de animación» de Windows</small>
          </button>
          <button type="button" role="radio" aria-checked={ui.motion === "reduced"} onClick={() => setUi({ motion: "reduced" })}>
            Reducir animaciones<small>Sin transiciones</small>
          </button>
        </div>
      </div>
      <div className="nx-group">
        <h3 id="nx-h-dock-layout">NexDock</h3>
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
          {DOCK_SIZES.map((d) => (
            <button key={d.size} type="button" role="radio" aria-checked={dockSize === d.size} onClick={() => sh.run(() => act("dockSize", { index: d.size }))}>
              {d.name}
            </button>
          ))}
        </div>
      </div>
      <div className="nx-group">
        <h3>Atajos de búsqueda</h3>
        {(
          [
            ["searchShortcut", "Buscar en el contenedor"],
            ["globalSearchShortcut", "Buscar en NexSpace"],
          ] as const
        ).map(([field, text]) => (
          <div className="nx-line" key={field}>
            <span className="grow">{text}</span>
            <kbd className="nx-kbd">{recording === field ? "Pulsa la combinación…" : ui[field]}</kbd>
            <button type="button" className="nx-btn" onClick={() => setRecording(recording === field ? null : field)}>
              {recording === field ? "Cancelar" : "Cambiar"}
            </button>
          </div>
        ))}
        <p className="nx-note" style={{ margin: 0 }}>
          Evita Ctrl+Alt (AltGr) y las combinaciones de Windows. Requiere Ctrl, Mayús o Alt, o una tecla de función.
        </p>
      </div>
      <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="nx-btn" onClick={() => sh.run(() => act("setUi", { ui: DEFAULT_UI }))}>
          Restablecer apariencia
        </button>
      </div>
    </>
  );
}
