import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FileSearch,
  FileText,
  Folder,
  Import,
  FolderPlus,
  Gamepad2,
  Grip,
  Inbox,
  LayoutGrid,
  List,
  Lock,
  LocateFixed,
  Monitor,
  Pencil,
  Plus,
  Rows3,
  Ruler,
  Settings2,
  SlidersHorizontal,
  Search,
  SearchX,
  Shapes,
  Sparkles,
  Tags,
  Trash2,
  Undo2,
  X,
  Palette,
} from "lucide-react";
import {
  native,
  surfaceKey,
  profile,
  request,
  role,
  target,
  type Fields,
  type Page,
  type Plan,
  type Row,
  type SearchResult,
} from "./bridge";
import { DEFAULT_UI } from "./bridge";
import { useAppearance } from "./ui/appearance";
import { effectiveLook, normalizeLook, tileSpec } from "./engine/look";
import { presentName } from "./engine/labels";
import { openOrganizer } from "./Dock";
import { Button, EmptyState, Highlighted, useShell } from "./ui/primitives";
import { useReorder } from "./ui/useReorder";
import {
  clampPage,
  fitHeight,
  pageLabel,
  pageOfIndex,
  pageStart,
  planPages,
  wheelStep,
} from "./engine/layout";
import { matchesShortcut } from "./engine/text";
import { placeMenu, type Box } from "./engine/placement";

type MenuView = "main" | "organize" | "view" | "manage";
type PanelMenu =
  | { kind: "options"; trigger: HTMLButtonElement; view: MenuView }
  | { kind: "entry"; trigger: HTMLButtonElement; row: Row; located?: boolean; point?: { x: number; y: number } };

const ORGANIZE_MODES: Array<{ mode: string; label: string; icon: React.ReactNode }> = [
  { mode: "name-asc", label: "Nombre (A–Z)", icon: <ArrowDownAZ /> },
  { mode: "name-desc", label: "Nombre (Z–A)", icon: <ArrowUpAZ /> },
  { mode: "type", label: "Por tipo", icon: <Shapes /> },
  { mode: "added", label: "Por fecha de incorporación", icon: <Calendar /> },
  { mode: "category", label: "Por categoría", icon: <Tags /> },
  { mode: "smart", label: "Organización inteligente", icon: <Sparkles /> },
];

const PAD_X = 12;
const PAD_Y = 8;

function Mark({ name }: { name: string }) {
  const props = { className: "nx-mark", "aria-hidden": true } as const;
  return /juego/i.test(name) ? <Gamepad2 {...props} /> : /aplic/i.test(name) ? <LayoutGrid {...props} /> : <Folder {...props} />;
}

function Art({ row, art }: { row: Row; art: Record<string, string | null> }) {
  return art[row.key] ? (
    <img alt="" className="nx-art" draggable={false} src={"data:image/png;base64," + art[row.key]} />
  ) : row.kind === "Folder" ? (
    <Folder className="nx-art" />
  ) : (
    <FileText className="nx-art" />
  );
}

/**
 * `reveal`: in the reused category window (0.3.0-beta.2, L2) the host keeps the window hidden until the page has drawn
 * the category it asked for; the page then reports that serial so only the current request is shown.
 */
export function Panel({ reveal }: { reveal?: number } = {}) {
  const sh = useShell();
  const revealed = useRef(false);
  const revealNow = () => {
    if (reveal === undefined || revealed.current) return;
    revealed.current = true;
    requestAnimationFrame(() => {
      // Benchmarks read when the content was drawn (epoch ms); the host shows the window right after this report.
      (window as Window & { __nxCategoryDrawn?: { serial: number; at: number } }).__nxCategoryDrawn = { serial: reveal, at: performance.timeOrigin + performance.now() };
      void native("reveal", { payload: String(reveal) }).catch(() => {});
    });
  };
  const popup = role === "category";
  const ownerFields = { profile, target, category: popup };

  const [page, setPage] = useState<Page>();
  const [total, setTotal] = useState(0);
  const [pageNo, setPageNo] = useState(() => Number(sessionStorage.getItem("nx-page:" + surfaceKey())) || 0);
  const [direction, setDirection] = useState<"" | "next" | "prev">("");
  const [area, setArea] = useState({ width: 0, height: 0, chrome: 0 });
  /** Logical frame height reported by the host while the adaptive mode fits the window (undefined otherwise). */
  const [frameH, setFrameH] = useState<number>();
  const [menu, setMenu] = useState<PanelMenu>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult>();
  const [sheet, setSheet] = useState<(Plan & { label: string }) | undefined>();
  const [located, setLocated] = useState<string>();
  const [applying, setApplying] = useState(false);

  const main = useRef<HTMLDivElement>(null);
  const menuSurface = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ready = useRef(false);
  const focusAfter = useRef<"first" | "last" | { id: string } | null>(null);
  const wheelLock = useRef(0);

  const ui = page?.ui ?? DEFAULT_UI;
  const scope = useMemo(() => (popup ? { kind: "global" as const } : { kind: "container" as const, id: target }), [popup]);
  // Tile geometry follows the effective look (global → this container's override), so capacity always matches the CSS.
  const doc = useMemo(() => normalizeLook(ui.look, ui), [ui]);
  const spec = useMemo(() => tileSpec(effectiveLook(doc, scope)), [doc, scope]);
  const sizing = popup ? "custom" : doc.sizing;
  const listMode = popup || !!page?.list;
  const collapsed = !popup && !!page?.collapsed;
  const searching = searchOpen && query.trim().length > 0;

  const look = useAppearance(page?.ui, scope);

  // Measure the area the items may use. Capacity comes from this, never from a constant.
  useLayoutEffect(() => {
    const el = main.current;
    if (!el) return;
    const read = () => {
      const height = el.clientHeight - PAD_Y * 2;
      setArea({ width: el.clientWidth - PAD_X * 2, height, chrome: window.innerHeight - height });
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [collapsed]);

  // In the adaptive mode the capacity comes from the frame (the size the user gave the container), never from the
  // fitted window: otherwise shrinking the window would shrink the capacity and create pages.
  const fitting = sizing === "adaptive" && !collapsed && !page?.locked;
  const planArea = fitting && frameH ? { width: area.width, height: frameH - area.chrome } : area;
  const plan = useMemo(
    () => planPages(total, planArea, listMode ? "list" : "grid", spec),
    [total, planArea.width, planArea.height, listMode, spec],
  );
  const current = clampPage(pageNo, plan.pages);

  function go(to: "prev" | "next" | number, focus?: "first" | "last") {
    const next = clampPage(to === "prev" ? current - 1 : to === "next" ? current + 1 : to, plan.pages);
    if (next === current) return false;
    setDirection(next > current ? "next" : "prev");
    if (focus) focusAfter.current = focus;
    setPageNo(next);
    return true;
  }

  useEffect(() => {
    if (current !== pageNo) setPageNo(current);
    sessionStorage.setItem("nx-page:" + surfaceKey(), String(current));
  }, [current, pageNo]);

  // Adaptive height: ask the host for the height of the rows in use (null → the frame height). The host keeps the
  // top-left corner, never touches locked containers and answers with the frame height used for the capacity.
  const sentFit = useRef<number | null>(null);
  useEffect(() => {
    if (popup || role !== "group") return;
    if (!fitting) {
      if (sentFit.current !== null) {
        sentFit.current = null;
        setFrameH(undefined);
        void invoke("frame", { phase: "fit", resize: false, dx: 0, dy: 0 }).catch(() => {});
      }
      return;
    }
    if (!page || area.height <= 0) {
      if (sentFit.current === null) {
        sentFit.current = -1;
        void invoke<{ frame: number }>("frame", { phase: "fit", resize: false, dx: 0, dy: -1 }).then((r) => setFrameH(r?.frame)).catch(() => {});
      }
      return;
    }
    const wanted = searchOpen ? null : fitHeight(total, plan, listMode ? "list" : "grid", spec, area.chrome, frameH ?? window.innerHeight);
    const value = wanted ?? 0;
    if (sentFit.current === value) return;
    sentFit.current = value;
    void invoke<{ frame: number }>("frame", { phase: "fit", resize: false, dx: 0, dy: value })
      .then((r) => r?.frame && setFrameH(r.frame))
      .catch(() => {});
  }, [fitting, page, total, plan.pages, plan.cols, listMode, spec, area.chrome, area.height > 0, frameH, searchOpen]);

  // Load the visible page. Re-runs when the capacity, the page or the library changes.
  useEffect(() => {
    if (collapsed || area.width <= 0) return;
    let live = true;
    (async () => {
      try {
        const result = await request<Page>("page", { ...ownerFields, offset: pageStart(current, plan.perPage), limit: plan.perPage });
        if (!live) return;
        setPage(result);
        setTotal(result.total);
        sh.setError("");
        revealNow();
        if (!ready.current) {
          ready.current = true;
          await native("ready");
        }
      } catch (e) {
        if (live) {
          sh.fail(e);
          revealNow();
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [current, plan.perPage, sh.tick, sh.retry, collapsed, area.width > 0]);

  // The collapsed header still needs its metadata (name, state) even though no items are drawn.
  useEffect(() => {
    if (!collapsed) return;
    let live = true;
    request<Page>("page", { ...ownerFields, offset: 0, limit: 1 })
      .then(async (result) => {
        if (!live) return;
        setPage(result);
        setTotal(result.total);
        if (!ready.current) {
          ready.current = true;
          await native("ready");
        }
      })
      .catch((e) => live && sh.fail(e));
    return () => {
      live = false;
    };
  }, [collapsed, sh.tick, sh.retry]);

  // Debounced search over every page.
  useEffect(() => {
    if (!searchOpen || !query.trim()) {
      setResults(undefined);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      request<SearchResult>("search", { ...ownerFields, query: query.trim() })
        .then((r) => live && setResults(r))
        .catch((e) => live && sh.fail(e));
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query, searchOpen, sh.tick]);

  // Restore keyboard focus after a page change or a "locate".
  useLayoutEffect(() => {
    const pending = focusAfter.current;
    if (!pending || !page) return;
    const tiles = Array.from(main.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? []);
    const target = typeof pending === "object" ? tiles.find((t) => t.dataset.id === pending.id) : pending === "first" ? tiles[0] : tiles[tiles.length - 1];
    if (target) {
      target.focus({ preventScroll: true });
      focusAfter.current = null;
    }
  }, [page, current]);

  function act(op: string, fields: Fields = {}) {
    return request(op, { ...ownerFields, ...fields }).then(() => sh.setError(""));
  }
  function rename(title: string, currentName: string, op: string, fields: Fields) {
    sh.ask({ title, value: currentName, confirm: "Guardar", apply: (name) => act(op, { ...fields, name }) });
  }
  function remove(title: string, op: string, fields: Fields) {
    sh.ask({ title, confirm: "Quitar", apply: () => act(op, fields) });
  }
  const picker = (folder: boolean) => sh.run(() => invoke("pick", { folder }));

  // ───────── Búsqueda ─────────
  function openSearch() {
    if (collapsed) return;
    setMenu(undefined);
    setSearchOpen(true);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }
  function clearSearch(close: boolean) {
    setQuery("");
    setResults(undefined);
    if (close) setSearchOpen(false);
  }
  function locate(row: Row) {
    clearSearch(true);
    setMenu(undefined);
    const target = pageOfIndex(row.index, plan.perPage);
    setDirection(target > current ? "next" : "prev");
    setPageNo(target);
    focusAfter.current = { id: row.id };
    setLocated(row.id);
    window.setTimeout(() => setLocated(undefined), 1600);
  }

  // ───────── Organización ─────────
  async function preview(mode: string, text: string) {
    setMenu(undefined);
    try {
      const result = await request<Plan>("organizePreview", { ...ownerFields, mode, capacity: plan.perPage });
      if (!result.moved) {
        sh.toast("Ya está en ese orden: " + text.toLowerCase() + ".");
        return;
      }
      setSheet({ ...result, label: text });
    } catch (e) {
      sh.fail(e);
    }
  }
  async function undo() {
    setMenu(undefined);
    try {
      await act("organizeUndo");
      sh.toast("Reorganización deshecha.");
    } catch (e) {
      sh.fail(e);
    }
  }
  async function apply() {
    if (!sheet || applying) return;
    setApplying(true);
    try {
      const result = await request<Plan>("organizeApply", { ...ownerFields, mode: sheet.mode, capacity: plan.perPage });
      setSheet(undefined);
      setPageNo(0);
      sh.toast(`Orden aplicado · ${result.moved} ${result.moved === 1 ? "elemento reubicado" : "elementos reubicados"}.`, {
        action: { label: "Deshacer", run: () => sh.run(undo) },
      });
    } catch (e) {
      sh.fail(e);
    } finally {
      setApplying(false);
    }
  }

  const reorder = useReorder({
    enabled: !searching && !collapsed,
    goPage: (to) => void go(to),
    commit: (row, index) => sh.run(() => act("moveTo", { item: row.id, index })),
    art: page?.art ?? {},
  });

  // Closing the preview returns the keyboard to the options button instead of dropping focus.
  const hadSheet = useRef(false);
  useEffect(() => {
    if (sheet) hadSheet.current = true;
    else if (hadSheet.current) {
      hadSheet.current = false;
      main.current?.closest("main")?.querySelector<HTMLElement>('button[aria-label="Opciones"]')?.focus({ preventScroll: true });
    }
  }, [sheet]);

  // ───────── Menú contextual: descarte y foco ─────────
  function closeMenuAndRestoreFocus() {
    setMenu(undefined);
    if (menu?.trigger.isConnected) menu.trigger.focus({ preventScroll: true });
  }
  // Places the menu next to its anchor inside the window; what does not fit scrolls inside the menu.
  function placeSurface(surface: HTMLElement, current: PanelMenu) {
    const card = surface.offsetParent as HTMLElement | null;
    if (!card) return;
    const frame = card.getBoundingClientRect();
    const bounds: Box = { x: 0, y: 0, width: card.clientWidth, height: card.clientHeight };
    const rect = current.trigger.getBoundingClientRect();
    const anchor: Box =
      current.kind === "entry" && current.point
        ? { x: current.point.x - frame.left, y: current.point.y - frame.top, width: 0, height: 0 }
        : { x: rect.left - frame.left, y: rect.top - frame.top, width: rect.width, height: rect.height };
    surface.style.maxHeight = "none";
    surface.style.maxWidth = bounds.width - 16 + "px";
    const size = { width: surface.offsetWidth, height: surface.scrollHeight + (surface.offsetHeight - surface.clientHeight) };
    const spot = placeMenu(anchor, bounds, size);
    surface.style.right = "auto";
    surface.style.left = spot.left + "px";
    surface.style.top = spot.top + "px";
    surface.style.maxHeight = spot.maxHeight + "px";
    surface.style.maxWidth = spot.maxWidth + "px";
    surface.style.transformOrigin = (spot.side === "below" ? "top" : "bottom") + " right";
    surface.dataset.side = spot.side;
    surface.dataset.scrolls = size.height > spot.maxHeight + 1 ? "true" : "false";
  }
  useLayoutEffect(() => {
    const surface = menuSurface.current;
    if (!menu || !surface) return;
    placeSurface(surface, menu);
    const dismissOutside = (event: Event) => {
      const t = event.target;
      if (t instanceof Node && !surface.contains(t) && !menu.trigger.contains(t)) setMenu(undefined);
    };
    const dismiss = () => setMenu(undefined);
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside);
    window.addEventListener("blur", dismiss);
    window.addEventListener("panel-focus-lost", dismiss);
    surface.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("panel-focus-lost", dismiss);
    };
  }, [menu]);

  function escape() {
    if (sh.form) sh.setForm(undefined);
    else if (sheet) setSheet(undefined);
    else if (menu?.kind === "options" && menu.view !== "main") setMenu({ ...menu, view: "main" });
    else if (menu) closeMenuAndRestoreFocus();
    else if (searchOpen) {
      if (query) clearSearch(false);
      else clearSearch(true);
    } else if (popup) sh.run(() => native("dismiss"));
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        escape();
      } else if (matchesShortcut(e, ui.searchShortcut)) {
        e.preventDefault();
        openSearch();
      } else if ((e.key === "PageDown" || e.key === "PageUp") && !searching && !menu && !sheet && !sh.form && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        go(e.key === "PageDown" ? "next" : "prev", "first");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sh.form, menu, sheet, searchOpen, searching, query, ui.searchShortcut, collapsed, current, plan.pages]);

  // ───────── Arrastre de la ventana y del tirador ─────────
  const drag = useRef<number | null>(null);
  const queue = useRef(Promise.resolve<unknown>(null));
  const updating = useRef(false);
  function gesture(resize: boolean) {
    function send(phase: string) {
      queue.current = queue.current.then(() => invoke("frame", { phase, resize, dx: 0, dy: 0 })).catch(sh.fail);
    }
    return {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (role !== "group" || !page || (!resize && page.locked) || e.button !== 0 || (!resize && (e.target as Element).closest("button,input"))) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = e.pointerId;
        send("begin");
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (drag.current !== e.pointerId || updating.current) return;
        updating.current = true;
        send("update");
        void queue.current.finally(() => {
          updating.current = false;
        });
      },
      onLostPointerCapture: (e: React.PointerEvent<HTMLElement>) => {
        if (drag.current !== e.pointerId) return;
        drag.current = null;
        send("end");
      },
    };
  }

  // ───────── Navegación con teclado y rueda ─────────
  function onItemsKey(e: React.KeyboardEvent<HTMLElement>) {
    const tiles = Array.from(main.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? []);
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const cols = listMode ? 1 : plan.cols;
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols };
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      tiles[e.key === "Home" ? 0 : tiles.length - 1]?.focus();
      return;
    }
    if (!(e.key in step) || (listMode && (e.key === "ArrowLeft" || e.key === "ArrowRight"))) return;
    e.preventDefault();
    const next = at + step[e.key];
    if (next >= tiles.length) {
      if (!go("next", "first")) tiles[tiles.length - 1].focus();
    } else if (next < 0) {
      if (!go("prev", "last")) tiles[0].focus();
    } else tiles[next].focus();
  }
  function onWheel(e: React.WheelEvent<HTMLElement>) {
    const dir = wheelStep(e.deltaX, e.deltaY, plan.pages);
    if (!dir || searching || performance.now() < wheelLock.current) return;
    wheelLock.current = performance.now() + 320;
    go(dir > 0 ? "next" : "prev");
  }

  // ───────── Subvistas ─────────
  const rows = page?.rows ?? [];
  const art = page?.art ?? {};
  const mark = reorder.mark;

  function tile(row: Row, art: Record<string, string | null>, opts: { result?: boolean; hit?: string } = {}) {
    const unavailable = row.status !== "available";
    const shown = presentName(row, doc.extensions);
    const classes = [
      listMode || opts.result ? "nx-row" : "nx-tile",
      unavailable ? "nx-unavailable" : "",
      reorder.dragging?.id === row.id ? "dragging" : "",
      located === row.id ? "located" : "",
      mark && !opts.result && mark.index === row.index ? (mark.after ? "drop-after" : "drop-before") : "",
    ].join(" ");
    return (
      <button
        key={row.id}
        type="button"
        data-tile=""
        data-id={row.id}
        data-index={row.index}
        data-layout={listMode || opts.result ? "list" : "grid"}
        className={classes}
        title={shown.full ?? shown.text}
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={opts.result ? undefined : (e) => reorder.onPointerDown(e, row)}
        onClick={() => {
          if (reorder.swallowClick()) return;
          sh.run(() => act("open", { item: row.id }));
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ kind: "entry", row, trigger: e.currentTarget, located: !!opts.result, point: { x: e.clientX, y: e.clientY } });
        }}
        onKeyDown={(e) => {
          if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
            e.preventDefault();
            setMenu({ kind: "entry", row, trigger: e.currentTarget, located: !!opts.result });
          }
        }}
      >
        <Art row={row} art={art} />
        <span className="nx-name">
          <Highlighted text={shown.text} query={opts.hit ?? ""} />
          {shown.full && <span className="nx-sr"> · {shown.full}</span>}
          {unavailable && <span className="nx-sr"> · {row.status === "target-missing" ? "Destino no encontrado" : "No disponible"}</span>}
        </span>
        {opts.result && <span className="nx-meta">{row.category}</span>}
        {opts.result && plan.pages > 1 && <span className="nx-meta">Pág. {pageOfIndex(row.index, plan.perPage) + 1}</span>}
      </button>
    );
  }

  const body = !collapsed && (
    <div className="nx-body" onWheel={onWheel}>
      <div className="nx-main" ref={main} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {page && total === 0 ? (
          <EmptyState
            icon={<Inbox />}
            title="Este contenedor está vacío"
            text="Arrastra archivos o carpetas aquí, o añádelos con el botón. Tus originales no se mueven."
          >
            <button type="button" className="nx-btn primary" onClick={() => picker(false)}>
              <Plus size={15} /> Añadir primera referencia
            </button>
          </EmptyState>
        ) : searching ? (
          results && results.total === 0 ? (
            <EmptyState icon={<SearchX />} title="Sin coincidencias" text={`No hay elementos que coincidan con «${query.trim()}». Prueba con otro nombre, extensión o categoría.`}>
              <button type="button" className="nx-btn" onClick={() => clearSearch(false)}>
                Borrar búsqueda
              </button>
            </EmptyState>
          ) : (
            <section className="nx-items results rows" aria-label={`Resultados de «${query.trim()}»`} onKeyDown={onItemsKey}>
              <div className="nx-list" style={{ height: "auto" }}>
                {results?.rows.map((row) => (
                  <div className="nx-result" key={row.id}>
                    {tile(row, results.art, { result: true, hit: query })}
                    <button
                      type="button"
                      className="nx-locate"
                      aria-label={"Mostrar " + row.name + " en su posición"}
                      title="Mostrar en su posición"
                      onClick={() => locate(row)}
                    >
                      <LocateFixed />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )
        ) : (
          <section
            className={"nx-items " + (listMode ? "rows" : "tiles")}
            data-dir={direction}
            key={current}
            onKeyDown={onItemsKey}
          >
            <div className={listMode ? "nx-list" : "nx-grid"} style={{ ["--nx-cols" as string]: plan.cols }}>
              {rows.map((row) => tile(row, art))}
            </div>
          </section>
        )}
        {searching && results && results.total > 0 && (
          <div className="nx-status" aria-live="polite">
            {results.total} {results.total === 1 ? "resultado" : "resultados"} en todas las páginas
          </div>
        )}
        {!searching && plan.showPager && total > 0 && (
          <nav
            className={"nx-pager" + (plan.pages > 7 ? " many" : "")}
            aria-label="Páginas"
            onKeyDown={(e) => {
              if (e.target instanceof HTMLSelectElement) return;
              const to = e.key === "Home" ? 0 : e.key === "End" ? plan.pages - 1 : e.key === "ArrowLeft" ? "prev" : e.key === "ArrowRight" ? "next" : null;
              if (to === null) return;
              e.preventDefault();
              go(to);
              // At the first or last page the arrow button becomes disabled and would drop the focus: keep it in the pager.
              const nav = e.currentTarget;
              requestAnimationFrame(() => {
                const active = document.activeElement as HTMLButtonElement | null;
                if (!active || !nav.contains(active) || active.disabled) nav.querySelector<HTMLElement>("select, button:not(:disabled)")?.focus({ preventScroll: true });
              });
            }}
          >
            <button
              type="button"
              className={"nx-tool" + (reorder.overPager === "prev" ? " drop-ready" : "")}
              data-pager-go="prev"
              aria-label="Página anterior"
              title="Página anterior (Re Pág)"
              disabled={current === 0}
              onClick={() => go("prev")}
            >
              <ChevronLeft />
            </button>
            {plan.pages <= 7 && (
              <span className="nx-dots">
                {Array.from({ length: plan.pages }, (_, i) => (
                  <button
                    type="button"
                    key={i}
                    className={"nx-dot" + (reorder.overPager === String(i) ? " drop-ready" : "")}
                    data-pager-go={i}
                    aria-label={`Ir a la página ${i + 1}`}
                    aria-current={i === current ? "page" : undefined}
                    onClick={() => go(i)}
                  />
                ))}
              </span>
            )}
            {plan.pages > 7 ? (
              <label className="nx-pagejump" title="Ir a la página">
                <span className="nx-sr">Ir a la página</span>
                <select value={current} onChange={(e) => go(Number(e.target.value))} aria-label={`Página ${current + 1} de ${plan.pages}. Ir a la página`}>
                  {Array.from({ length: plan.pages }, (_, i) => (
                    <option key={i} value={i}>
                      {i + 1}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true">/ {plan.pages}</span>
              </label>
            ) : (
              <span className="nx-pagelabel" aria-live="polite" aria-label={`Página ${current + 1} de ${plan.pages}`}>
                {pageLabel(current, plan.pages)}
              </span>
            )}
            <button
              type="button"
              className={"nx-tool" + (reorder.overPager === "next" ? " drop-ready" : "")}
              data-pager-go="next"
              aria-label="Página siguiente"
              title="Página siguiente (Av Pág)"
              disabled={current >= plan.pages - 1}
              onClick={() => go("next")}
            >
              <ChevronRight />
            </button>
          </nav>
        )}
      </div>
    </div>
  );

  const entry = menu?.kind === "entry" ? menu.row : undefined;
  const optionsMenu = menu?.kind === "options" ? menu : undefined;

  function item(text: string, icon: React.ReactNode, action: () => void, extra: { hint?: string; danger?: boolean; checked?: boolean; disabled?: boolean } = {}) {
    return (
      <button
        type="button"
        role={extra.checked === undefined ? "menuitem" : "menuitemradio"}
        aria-checked={extra.checked}
        className={extra.danger ? "danger" : ""}
        disabled={extra.disabled}
        onClick={action}
      >
        {icon}
        <span>{text}</span>
        {extra.hint && <span className="hint">{extra.hint}</span>}
      </button>
    );
  }

  function submenu(text: string, icon: React.ReactNode, view: MenuView, disabled = false) {
    return (
      <button type="button" data-keep-open="" data-submenu="" role="menuitem" aria-haspopup="menu" disabled={disabled} onClick={() => optionsMenu && setMenu({ ...optionsMenu, view })}>
        {icon}
        <span>{text}</span>
        <ChevronRight className="hint" />
      </button>
    );
  }
  function back(text: string) {
    return (
      <button type="button" data-keep-open="" role="menuitem" onClick={() => optionsMenu && setMenu({ ...optionsMenu, view: "main" })}>
        <ChevronLeft />
        <span>{text}</span>
      </button>
    );
  }

  return (
    <main
      className={"nx-card glass " + (popup ? "nx-popup" + (page?.vertical ? " side" : "") : "nx-panel") + (collapsed ? " collapsed" : "")}
      data-sizing={popup ? undefined : sizing}
    >
      <header className="nx-head" {...gesture(false)}>
        <span className="nx-mark-box" aria-hidden="true">
          <Mark name={page?.name || ""} />
        </span>
        {searchOpen ? (
          <div className="nx-search" role="search">
            <Search aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              placeholder={`Buscar en ${page?.name ?? "el contenedor"}`}
              aria-label={`Buscar en ${page?.name ?? "el contenedor"}`}
              maxLength={128}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim() && results && (
              <span className={"nx-count-chip" + (results.total === 0 ? " none" : "")} aria-hidden="true" title={`${results.total} resultados`}>
                {results.total}
              </span>
            )}
            <button type="button" className="nx-tool" aria-label="Borrar búsqueda" title="Borrar búsqueda (Esc)" onClick={() => clearSearch(true)}>
              <X />
            </button>
          </div>
        ) : (
          <h1 className="nx-title" title={page?.name}>
            {page?.name || "Cargando…"}
          </h1>
        )}
        <div className="nx-head-actions">
        {!searchOpen && !collapsed && (
          <Button name="Buscar" title={`Buscar en este contenedor (${ui.searchShortcut})`} action={openSearch} disabled={!page || total === 0} className="nx-tool">
            <Search />
          </Button>
        )}
        {(popup || !collapsed) && (
          <Button
            name="Opciones"
            className="nx-tool"
            expanded={menu?.kind === "options"}
            action={(event) => {
              const trigger = event.currentTarget;
              setMenu((c) => (c?.kind === "options" ? undefined : { kind: "options", trigger, view: "main" }));
            }}
          >
            <Ellipsis />
          </Button>
        )}
        {popup ? (
          <Button name="Cerrar categoría" className="nx-tool" action={() => sh.run(() => native("dismiss"))}>
            <X />
          </Button>
        ) : (
          <Button
            name={collapsed ? "Expandir" : "Contraer"}
            className="nx-tool"
            action={() => sh.run(() => act("collapse", { flag: !collapsed }))}
          >
            <ChevronDown className={collapsed ? "turned" : ""} />
          </Button>
        )}
        </div>
      </header>

      {body}

      {menu && (
        <aside
          className="choices"
          role="menu"
          ref={menuSurface}
          aria-label={entry ? "Acciones de " + entry.name : optionsMenu?.view === "organize" ? "Organizar elementos" : optionsMenu?.view === "view" ? "Vista y tamaño" : optionsMenu?.view === "manage" ? "Contenedor" : "Opciones del panel"}
          onKeyDown={(e) => {
            const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
            const at = items.indexOf(document.activeElement as HTMLButtonElement);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
            } else if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              items[e.key === "Home" ? 0 : items.length - 1]?.focus();
            } else if (e.key === "ArrowRight" && (document.activeElement as HTMLElement | null)?.dataset.submenu !== undefined) {
              e.preventDefault();
              (document.activeElement as HTMLButtonElement).click();
            } else if ((e.key === "ArrowLeft" || e.key === "Backspace") && optionsMenu && optionsMenu.view !== "main") {
              e.preventDefault();
              setMenu({ ...optionsMenu, view: "main" });
            }
          }}
          onClick={(event) => {
            // The item's own handler runs first; closing afterwards keeps the DOM node alive for it.
            if (event.target instanceof Element && event.target.closest("button") && !event.target.closest("[data-keep-open]"))
              closeMenuAndRestoreFocus();
          }}
        >
          {entry ? (
            <>
              <strong title={presentName(entry, doc.extensions).full ?? undefined}>{presentName(entry, doc.extensions).text}</strong>
              <span className="nx-menu-note">
                {entry.origin === "imported"
                  ? "Importado: NexSpace guarda su propia copia."
                  : entry.status === "target-missing"
                    ? "El destino de este acceso directo ya no existe."
                    : entry.status !== "available"
                      ? "No se encuentra el original."
                      : entry.kind === "SystemResource"
                        ? "Recurso de Windows."
                        : "Referencia: depende del original."}
              </span>
              {menu?.kind === "entry" && menu.located && item("Mostrar en su posición", <LocateFixed />, () => locate(entry))}
              {entry.status !== "available" && entry.kind !== "SystemResource" &&
                item("Localizar…", <FileSearch />, () => sh.run(() => invoke("pick", { folder: entry.kind === "Folder", item: entry.id })))}
              {entry.status === "available" && entry.origin !== "imported" && (entry.kind === "File" || entry.kind === "Shortcut") &&
                item("Importar a NexSpace", <Import />, () =>
                  sh.ask({
                    title: `¿Importar «${presentName(entry, doc.extensions).text}» a NexSpace?`,
                    text:
                      "NexSpace guardará su propia copia de este elemento y lo abrirá desde ella. El original no se mueve, no se modifica y no se borra: después podrás ordenar tu escritorio. " +
                      "Si es un acceso directo, se copia el acceso directo, no el programa: si el programa se desinstala o se mueve, la copia tampoco funcionará. " +
                      "Los programas, las carpetas y los archivos de más de 25 MB se mantienen como referencia.",
                    confirm: "Importar",
                    apply: () => act("import", { item: entry.id }),
                  }),
                )}
              {item("Renombrar", <Pencil />, () => rename("Nombre visible (el archivo no cambia)", presentName(entry, doc.extensions).text, "rename", { item: entry.id }))}
              {!searching && item("Mover antes", <ChevronLeft />, () => sh.run(() => act("moveItem", { item: entry.id, offset: -1 })))}
              {!searching && item("Mover después", <ChevronRight />, () => sh.run(() => act("moveItem", { item: entry.id, offset: 1 })))}
              <div className="nx-sep" />
              {item("Quitar referencia", <Trash2 />, () => remove("¿Quitar la referencia? El original se conserva.", "remove", { item: entry.id }), { danger: true })}
            </>
          ) : optionsMenu?.view === "organize" ? (
            <>
              {back("Organizar")}
              <div className="nx-sep" />
              {item("Manual (tu orden)", <Rows3 />, () => {}, { checked: true, hint: "arrastra para ordenar" })}
              {ORGANIZE_MODES.map((m) => item(m.label, m.icon, () => sh.run(() => preview(m.mode, m.label))))}
              {page?.canUndo && (
                <>
                  <div className="nx-sep" />
                  {item("Deshacer última organización", <Undo2 />, () => sh.run(undo))}
                </>
              )}
            </>
          ) : optionsMenu?.view === "view" ? (
            <>
              {back("Vista y tamaño")}
              <div className="nx-sep" />
              {item(page?.list ? "Mostrar cuadrícula" : "Mostrar lista", page?.list ? <LayoutGrid /> : <List />, () => sh.run(() => act("listView", { flag: !page?.list })))}
              {sizing === "uniform" ? (
                item("Tamaño uniforme (Organizar › Contenedores)", <Ruler />, () => {}, { disabled: true })
              ) : (
                <>
                  {item("Restablecer tamaño estándar", <Ruler />, () => sh.run(() => invoke("layout", { op: "reset" }).then(() => sh.toast("Tamaño estándar restablecido."))))}
                  {item("Igualar todos a este tamaño", <Ruler />, () => sh.run(() => invoke("layout", { op: "match-this" }).then(() => sh.toast("Contenedores igualados a este tamaño."))))}
                </>
              )}
              {!popup && item("Apariencia de este contenedor…", <Palette />, () => { openOrganizer("look:" + target); sh.run(() => native("organize")); })}
            </>
          ) : optionsMenu?.view === "manage" ? (
            <>
              {back("Contenedor")}
              <div className="nx-sep" />
              {page?.multipleDisplays && !page.locked &&
                item("Mover a otra pantalla", <Monitor />, () => sh.run(() => invoke("frame", { phase: "next-monitor", resize: false, dx: 0, dy: 0 })))}
              {item(page?.locked ? "Desbloquear posición" : "Bloquear posición", <Lock />, () => sh.run(() => act("lock", { flag: !page?.locked })))}
              {item("Renombrar contenedor", <Pencil />, () => rename("Renombrar contenedor", page?.name || "", "renameGroup", {}))}
              <div className="nx-sep" />
              {item("Quitar contenedor", <Trash2 />, () => remove("¿Quitar " + page?.name + " y sus referencias?", "deleteGroup", {}), { danger: true })}
            </>
          ) : (
            <>
              {item("Añadir archivos o accesos", <Plus />, () => picker(false))}
              {item("Añadir carpeta", <FolderPlus />, () => picker(true))}
              <div className="nx-sep" />
              {submenu("Organizar y ordenar", <ArrowDownAZ />, "organize", !page?.organizable || total < 2)}
              {!popup && submenu("Vista y tamaño", <SlidersHorizontal />, "view")}
              {!popup && submenu("Contenedor", <Settings2 />, "manage")}
              {page?.canUndo && item("Deshacer última organización", <Undo2 />, () => sh.run(undo))}
            </>
          )}
        </aside>
      )}

      {sheet && (
        <div
          className="nx-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nx-sheet-title"
          ref={(el) => {
            if (el && !el.dataset.focused) {
              el.dataset.focused = "1";
              el.querySelector<HTMLElement>(".nx-changes")?.focus({ preventScroll: true });
            }
          }}
          onKeyDown={(e) => {
            if (e.key !== "Tab") return;
            const focusables = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']"));
            const at = focusables.indexOf(document.activeElement as HTMLElement);
            const next = focusables[(at + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length];
            e.preventDefault();
            next?.focus();
          }}
        >
          <div className="nx-sheet-head">
            <h2 id="nx-sheet-title">Organizar · {sheet.label}</h2>
            <span className="nx-count">
              {sheet.moved} {sheet.moved === 1 ? "cambio" : "cambios"}
            </span>
          </div>
          <p className="nx-rules" title={sheet.rules.join(" ")}>
            {sheet.rules.join(" ")}
          </p>
          <ol className="nx-changes" tabIndex={0} aria-label={`${sheet.moved} elementos cambian de posición`}>
            {sheet.changes.map((c) => (
              <li key={c.id}>
                <span title={c.name}>{c.name}</span>
                <span>
                  {c.from + 1} → {c.to + 1}
                </span>
              </li>
            ))}
          </ol>
          <div className="nx-sheet-foot">
            <span className="nx-note">Solo cambia el orden en NexSpace; tus archivos no se mueven.</span>
            <div className="nx-actions">
              <button type="button" className="nx-btn" onClick={() => setSheet(undefined)}>
                Cancelar
              </button>
              <button type="button" className="nx-btn primary" disabled={applying} onClick={() => void apply()}>
                Aplicar orden
              </button>
            </div>
          </div>
        </div>
      )}

      {!popup && !collapsed && sizing !== "uniform" && (
        <button
          type="button"
          className="nx-grip"
          aria-label="Redimensionar"
          {...gesture(true)}
          onKeyDown={(e) => {
            const d: Record<string, number[]> = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] };
            if (d[e.key]) {
              e.preventDefault();
              sh.run(() => invoke("frame", { phase: "key", resize: true, dx: d[e.key][0], dy: d[e.key][1] }));
            }
          }}
        >
          <Grip size={14} />
        </button>
      )}

      {sh.dialog}
      {sh.toasts}
      {sh.error && (
        <output role="alert">
          <span style={{ flex: 1 }}>{sh.error}</span>
          <button onClick={() => sh.run(async () => sh.setRetry((i) => i + 1))}>Reintentar</button>
        </output>
      )}
      {reorder.ghostView}
    </main>
  );
}
