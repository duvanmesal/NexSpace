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
import { useAppearance } from "./ui/appearance";
import { AppearancePanel, isDirty, type SectionId } from "./ui/AppearancePanel";
import { Button, EmptyState, Highlighted, useShell } from "./ui/primitives";
import { OPEN_TAB_KEY } from "./Dock";
import { STANDARD_SIZE } from "./engine/layout";

const TABS = [
  { id: "search", name: "Buscar", icon: <Search /> },
  { id: "containers", name: "Contenedores", icon: <LayoutGrid /> },
  { id: "categories", name: "Categorías", icon: <Shapes /> },
  { id: "profiles", name: "Perfiles", icon: <Users /> },
  { id: "look", name: "Apariencia", icon: <Palette /> },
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
  const look = useAppearance(draft ?? data?.ui);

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
      else close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sh.form, dirty]);

  /** Closing with pending appearance changes asks first; discarding leaves nothing persisted. */
  function close() {
    if (!dirty) return sh.run(() => native("dismiss"));
    sh.ask({
      title: "Hay cambios de apariencia sin aplicar. ¿Descartarlos y cerrar?",
      confirm: "Descartar y cerrar",
      apply: async () => {
        setDraft(undefined);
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
    request(op, { profile: active, ...fields }).then(() => sh.setError(""));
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
            {t.id === "look" && dirty && <span className="nx-pending" aria-label="cambios sin aplicar" />}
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
        {data && tab === "look" && (
          <AppearancePanel data={data} saved={ui} draft={draft} setDraft={setDraft} act={act} sh={sh} report={look?.report}
            fallback={look?.resolved.fallback ?? null} compensated={!!look?.resolved.tokens?.compensated} alpha={look?.resolved.tokens?.alpha ?? 1}
            section={section} setSection={setSection} container={lookContainer} setContainer={setLookContainer} />
        )}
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

