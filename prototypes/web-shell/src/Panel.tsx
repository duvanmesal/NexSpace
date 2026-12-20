import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { folderPlanFacts, folderProgressText, folderResultText, type FolderJobStatus, type FolderPlan } from "./engine/folderImport";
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
  FolderInput,
  FolderOpen,
  Link2,
  MoveHorizontal,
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
  describe,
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
import { OrganizerBoard, OrganizerStrip, OrganizerTabs } from "./organizer/OrganizerBoard";
import { nameOf, useOrganizer } from "./organizer/useOrganizer";
import { MAX_TABS, moveItem, type OrganizerLayout } from "./engine/organizer";
import { organizerCall } from "./widgets/desk";
import { CELL_PX, CONTAINER_MAX, CONTAINER_MIN } from "./engine/grid";
import { useAppearance } from "./ui/appearance";
import { DEFAULT_ROWS, ROW_CHOICES, effectiveLook, normalizeLook, tileSpec } from "./engine/look";
import { presentName } from "./engine/labels";
import { openOrganizer } from "./Dock";
import { Button, EmptyState, Highlighted, useShell } from "./ui/primitives";
import { CONTROLS, describeMenu, ownLook, type MenuEvent } from "./ui/menuMirror";
import { useReorder } from "./ui/useReorder";
import { useTourSpot } from "./ui/tour";
import {
  clampPage,
  fitHeight,
  pageLabel,
  dotWindow,
  pageOfIndex,
  pageStart,
  planPages,
  wheelStep, fitArea, fitRows, rowPitch, type Grant } from "./engine/layout";
import { matchesShortcut } from "./engine/text";
import { placeMenu, type Box } from "./engine/placement";

type MenuView = "main" | "organize" | "view" | "manage";
type PanelMenu =
  | { kind: "options"; trigger: HTMLButtonElement; view: MenuView }
  | { kind: "entry"; trigger: HTMLButtonElement; row: Row; view: "main" | "order"; located?: boolean; point?: { x: number; y: number } };

const ORGANIZE_MODES: Array<{ mode: string; short: string; label: string; icon: React.ReactNode }> = [
  { mode: "name-asc", short: "Nombre (A–Z)", label: "Nombre (A–Z)", icon: <ArrowDownAZ /> },
  { mode: "name-desc", short: "Nombre (Z–A)", label: "Nombre (Z–A)", icon: <ArrowUpAZ /> },
  { mode: "type", short: "Por tipo", label: "Por tipo", icon: <Shapes /> },
  { mode: "added", short: "Por fecha", label: "Por fecha de incorporación", icon: <Calendar /> },
  { mode: "category", short: "Por categoría", label: "Por categoría", icon: <Tags /> },
  { mode: "smart", short: "Inteligente", label: "Organización inteligente", icon: <Sparkles /> },
];

let menuSerial = Date.now();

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

/** What an element is and what happens if its original goes away: one line in its menu, the rest in the tooltip. */
function entryNote(row: Row): { short: string; long: string } {
  const gone = row.status !== "available";
  if (row.kind === "SystemResource") return { short: "Recurso de Windows", long: "Recurso de Windows." };
  if (row.origin === "imported")
    return row.status === "target-missing"
      ? { short: "Copia de NexSpace · falta el destino", long: "Administrado por NexSpace, pero el programa o archivo al que apunta ya no está." }
      : { short: "Copia guardada en NexSpace", long: "Administrado por NexSpace: guarda su propia copia; puedes quitar el original del escritorio." };
  if (row.status === "target-missing") return { short: "El destino ya no existe", long: "El destino de este acceso directo ya no existe." };
  if (gone) return { short: "No se encuentra el original", long: "No se encuentra el original y NexSpace no tiene una copia. Usa «Localizar…» si lo moviste." };
  return row.kind === "Folder"
    ? { short: "Vínculo a la carpeta original", long: "Vínculo: si borras la carpeta original, este elemento dejará de abrir. «Importar carpeta» guarda una copia en NexSpace." }
    : { short: "Referencia al original", long: "Referencia: depende del original." };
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
  /** Adaptive mode: the host's last answer about the height (undefined in the other modes). */
  const [grant, setGrant] = useState<Grant>();
  const [menu, setMenu] = useState<PanelMenu>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult>();
  const [sheet, setSheet] = useState<(Plan & { label: string }) | undefined>();
  const [located, setLocated] = useState<string>();
  const [applying, setApplying] = useState(false);

  const main = useRef<HTMLDivElement>(null);
  const menuSurface = useRef<HTMLElement>(null);
  const [inlineMenu, setInlineMenu] = useState(false);
  const menuSent = useRef<{ serial: number; text: string; trigger: HTMLElement; point?: { x: number; y: number }; anchor: Box } | null>(null);
  const menuClosed = useRef<{ at: number; trigger?: HTMLElement }>({ at: -1e9 });
  const onMenuEvent = useRef<(e: MenuEvent) => void>(() => {});
  const inputRef = useRef<HTMLInputElement>(null);
  const ready = useRef(false);
  const focusAfter = useRef<"first" | "last" | { id: string } | null>(null);
  const wheelLock = useRef(0);

  const ui = page?.ui ?? DEFAULT_UI;
  const scope = useMemo(() => (popup ? { kind: "global" as const } : { kind: "container" as const, id: target }), [popup]);
  // Tile geometry follows the effective look (global → this container's override), so capacity always matches the CSS.
  const doc = useMemo(() => normalizeLook(ui.look, ui), [ui]);
  const spec = useMemo(() => tileSpec(effectiveLook(doc, scope)), [doc, scope]);
  // ADR-032 · with the grid, «Ajustar al contenido» is per container; an organizer always keeps its size.
  const [organizer, setOrganizer] = useState<OrganizerLayout | null>(null);
  useEffect(() => {
    if (popup || role !== "group") return;
    const read = () => void organizerCall("read").then((v) => setOrganizer(v && typeof v === "object" ? (v as OrganizerLayout) : null)).catch(() => setOrganizer(null));
    read();
    addEventListener("nx-organizers", read);
    return () => removeEventListener("nx-organizers", read);
  }, []);
  const org = useOrganizer({ layout: organizer, profile, target, sh, total });
  const fitsContent = doc.grid ? doc.grid.fit.includes(target) : doc.sizing === "adaptive";
  const sizing = popup || organizer ? "custom" : doc.grid ? (fitsContent ? "adaptive" : "custom") : doc.sizing;
  const pitch = CELL_PX[doc.grid?.cell ?? "normal"] + 16;
  const cellsNow: [number, number] = [Math.max(1, Math.round((window.innerWidth + 16) / pitch)), Math.max(1, Math.round((window.innerHeight + 16) / pitch))];
  const listMode = popup || !!page?.list;
  const collapsed = !popup && !!page?.collapsed;
  // A collapsed container has no search: it closes with the container and stays closed until it is opened again.
  useLayoutEffect(() => {
    if (!collapsed) return;
    clearSearch(true);
    setMenu(undefined);
  }, [collapsed]);
  const searching = searchOpen && !collapsed && query.trim().length > 0;
  // The organizer board replaces the list: there is nothing to measure, but the state of the container is still read.
  const board = !!organizer && !searching && !collapsed;

  const look = useAppearance(page?.ui, scope, undefined, true);
  useTourSpot("group", role === "group");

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
  }, [collapsed, board]);

  // Adaptive mode: the container grows until the host says that the screen has no more room, and only then there are
  // pages. The capacity comes from that answer, never from the current window (or shrinking it would create pages).
  const fitting = sizing === "adaptive" && !collapsed && !!page && !page.locked;
  const mode = listMode ? "list" : "grid";
  const measured = area.width > 0 && area.chrome > 0;
  const maxRows = doc.rows[target] ?? DEFAULT_ROWS;
  const wanted = fitting && measured ? fitHeight(total, area.width, mode, spec, area.chrome, maxRows) : null;
  const paged = wanted !== null && fitRows(total, area.width, mode, spec) > maxRows;
  const planArea = wanted === null ? area : { width: area.width, height: fitArea(wanted, grant, area.chrome) };
  const plan = useMemo(
    () => planPages(total, planArea, listMode ? "list" : "grid", spec, wanted === null ? undefined : maxRows),
    [total, planArea.width, planArea.height, listMode, spec, wanted === null, maxRows],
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

  // Adaptive height: one request for every way the content or the size may change (items added or removed, manual
  // resize, mode, profile, a neighbour that grew or left). The host answers with the height the screen gives.
  const fitAsked = useRef(false);
  const fitSerial = useRef(0);
  const searchingFit = searchOpen && query.trim().length > 0;
  useEffect(() => {
    if (popup || role !== "group" || collapsed || !page) return;
    const serial = ++fitSerial.current;
    const ask = (dy: number, resize = false) => invoke<Grant | null>("frame", { phase: paged ? "fit-paged" : "fit", resize, dx: rowPitch(mode, spec), dy });
    if (!fitting) {
      if (fitAsked.current) {
        fitAsked.current = false;
        setGrant(undefined);
        void ask(0).catch(() => {});
      }
      return;
    }
    if (!measured) return;
    fitAsked.current = true;
    void ask(wanted ?? 0, searchingFit)
      .then((r) => {
        if (serial === fitSerial.current && r && wanted !== null) setGrant((g) => (g?.wanted === wanted && g.granted === r.granted ? g : { wanted, granted: r.granted }));
      })
      .catch(() => {});
  }, [fitting, measured, wanted, paged, mode, spec, collapsed, searchingFit, page]);
  const crowded = !!page?.crowded;
  useEffect(() => {
    if (crowded) sh.toast("No hay espacio suficiente en esta pantalla para separar los contenedores.");
  }, [crowded]);

  // What is no longer in the container stops counting as selected (it may be on another page: that stays).
  useEffect(() => {
    if (page && page.total < selection.size) clearSelection();
  }, [page]);

  // Load the visible page. Re-runs when the capacity, the page or the library changes.
  useEffect(() => {
    if (collapsed || board || area.width <= 0) return;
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
  }, [current, plan.perPage, sh.tick, sh.retry, collapsed, board, area.width > 0]);

  // The collapsed header and the organizer still need the metadata (name, state) even though the list is not drawn.
  // Without it a collapsed organizer never learnt that it was collapsed, and could not be opened again.
  useEffect(() => {
    if (!collapsed && !board) return;
    let live = true;
    request<Page>("page", { ...ownerFields, offset: 0, limit: 1 })
      .then(async (result) => {
        if (!live) return;
        setPage(result);
        setTotal(result.total);
        sh.setError("");
        revealNow();
        if (!ready.current) {
          ready.current = true;
          await native("ready");
        }
      })
      .catch((e) => live && sh.fail(e));
    return () => {
      live = false;
    };
  }, [collapsed, board, sh.tick, sh.retry]);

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

  // ───────── Importar carpeta (0.3.0-beta.2) ─────────
  const [folderCopy, setFolderCopy] = useState<{ name: string; job: string; text: string; percent: number } | null>(null);
  /** `fresh`: the folder has just been added by drag-and-drop or the picker, so «Cancelar» also takes the link back. */
  type FolderAsk = { id: string; name: string; fresh: boolean; plan: FolderPlan };
  const [folderAsk, setFolderAsk] = useState<FolderAsk | null>(null);
  const [folderQueue, setFolderQueue] = useState<{ item: string; name: string; existing: boolean }[]>([]);
  const folderBusy = useRef(false);
  async function importFolder(entry: { id: string; name: string }, fresh = false) {
    const plan = await request<FolderPlan>("folderPlan", { ...ownerFields, item: entry.id });
    if (plan.refusal && !fresh) throw plan.refusal;
    setMenu(undefined);
    setFolderAsk({ id: entry.id, name: plan.name, fresh, plan });
  }
  async function copyFolder(a: FolderAsk) {
    if (folderBusy.current) return;
    folderBusy.current = true;
    try {
      const started = await request<{ job: string }>("folderImport", { ...ownerFields, item: a.id });
      setFolderAsk(null);
      setFolderCopy({ name: a.name, job: started.job, text: "Preparando la copia…", percent: 0 });
      void followFolder(a.name, started.job);
    } finally {
      folderBusy.current = false;
    }
  }
  /** Drops the question. A folder that has just been added leaves with it; its original is never touched. */
  function cancelFolderAsk() {
    const a = folderAsk;
    setFolderAsk(null);
    if (a?.fresh) sh.run(() => act("remove", { item: a.id }));
  }
  useEffect(() => {
    const added = (e: Event) => {
      const list = (e as CustomEvent).detail;
      if (!Array.isArray(list)) return;
      setFolderQueue((q) => [...q, ...list.filter((f) => typeof f?.item === "string")]);
    };
    window.addEventListener("folders-added", added);
    return () => window.removeEventListener("folders-added", added);
  }, []);
  // Several folders dropped at once are asked about one at a time, after the running copy ends.
  useEffect(() => {
    if (!folderQueue.length || folderAsk || folderCopy) return;
    const [next, ...rest] = folderQueue;
    setFolderQueue(rest);
    sh.run(async () => {
      if (collapsed && !popup) await act("collapse", { flag: false });
      await importFolder({ id: next.item, name: next.name }, !next.existing);
    });
  }, [folderQueue, folderAsk, folderCopy, collapsed]);
  async function followFolder(name: string, job: string) {
    for (;;) {
      await new Promise((r) => setTimeout(r, 350));
      let status: FolderJobStatus;
      try {
        status = await request<FolderJobStatus>("folderJob", { ...ownerFields, query: job });
      } catch (e) {
        setFolderCopy(null);
        sh.fail(e);
        return;
      }
      if (status.state === "copying") {
        const p = folderProgressText(status);
        setFolderCopy((c) => (c && c.job === job ? { ...c, ...p } : c));
        continue;
      }
      setFolderCopy(null);
      const r = folderResultText(status, (code) => describe(code));
      sh.toast(r.text, { kind: r.ok ? "info" : "error", ms: 9000 });
      if (status.state === "done") sh.setError("");
      return;
    }
  }
  const cancelFolder = () => folderCopy && sh.run(() => request("folderCancel", { ...ownerFields, query: folderCopy.job }));

  function act(op: string, fields: Fields = {}) {
    return request(op, { ...ownerFields, ...fields }).then(() => sh.setError(""));
  }
  function rename(title: string, currentName: string, op: string, fields: Fields) {
    sh.ask({ title, value: currentName, confirm: "Guardar", apply: (name) => act(op, { ...fields, name }) });
  }
  function remove(title: string, op: string, fields: Fields) {
    sh.ask({
      title,
      confirm: "Quitar",
      apply: async () => {
        await act(op, fields);
        const gone = op === "remove" ? (fields as { item?: string }).item : undefined;
        if (gone) setSelection((now) => new Map([...now].filter(([id]) => id !== gone)));
      },
    });
  }

  // ───────── Selección (contenedores) ─────────
  // A click selects and a double click opens. The categories of NexDock keep opening with one click, like the dock.
  const selectable = !popup;
  const [selection, setSelection] = useState<ReadonlyMap<string, string>>(() => new Map());
  const picked = selection.size;
  const several = picked > 1;
  const clearSelection = () => setSelection((now) => (now.size ? new Map() : now));
  function select(row: Row, toggle: boolean) {
    setSelection((now) => {
      const next = new Map(toggle ? now : []);
      if (toggle && now.has(row.id)) next.delete(row.id);
      else next.set(row.id, presentName(row, doc.extensions).text);
      return next;
    });
  }
  /** Asks before taking references out of the container; the files are never touched. */
  function askRemove(list: ReadonlyMap<string, string>) {
    if (!list.size) return;
    setMenu(undefined);
    const names = [...list.values()];
    const rest = names.length - 3;
    sh.ask({
      title: list.size === 1 ? `¿Quitar «${names[0]}» del contenedor?` : `¿Quitar ${list.size} elementos del contenedor?`,
      text:
        (list.size === 1 ? "" : names.slice(0, 3).map((n) => `«${n}»`).join(", ") + (rest > 0 ? ` y ${rest} más. ` : ". ")) +
        "Los archivos originales y las copias de NexSpace se conservan; no se desinstala nada.",
      confirm: list.size === 1 ? "Quitar" : `Quitar ${list.size}`,
      apply: async () => {
        const { removed } = await request<{ removed: number }>("removeItems", { ...ownerFields, items: [...list.keys()] });
        clearSelection();
        sh.toast(removed === 1 ? "1 elemento quitado del contenedor." : `${removed} elementos quitados del contenedor.`);
      },
    });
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
    delete surface.dataset.tight;
    const measure = () => ({ width: surface.offsetWidth, height: surface.scrollHeight + (surface.offsetHeight - surface.clientHeight) });
    let size = measure();
    if (size.height > bounds.height - 16) {
      surface.dataset.tight = "";
      size = measure();
    }
    const spot = placeMenu(anchor, bounds, size);
    surface.style.right = "auto";
    surface.style.left = spot.left + "px";
    surface.style.top = spot.top + "px";
    surface.style.maxHeight = spot.maxHeight + "px";
    surface.style.maxWidth = spot.maxWidth + "px";
    surface.style.transformOrigin = (spot.side === "below" ? "top" : "bottom") + (anchor.width === 0 ? " left" : " right");
    surface.dataset.side = spot.side;
    surface.dataset.scrolls = size.height > spot.maxHeight + 1 ? "true" : "false";
  }
  useLayoutEffect(() => {
    const surface = menuSurface.current;
    if (!menu || !surface) return;
    if (inlineMenu) placeSurface(surface, menu);
    const dismissOutside = (event: Event) => {
      const t = event.target;
      if (t instanceof Node && !surface.contains(t) && !menu.trigger.contains(t)) setMenu(undefined);
    };
    const dismiss = () => setMenu(undefined);
    document.addEventListener("pointerdown", dismissOutside, true);
    // In its own window the menu takes the focus, and the host says when it is lost.
    if (!inlineMenu) return () => document.removeEventListener("pointerdown", dismissOutside, true);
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
  }, [menu, inlineMenu]);

  // The menu window: one description per change; the same serial while it is the same menu (submenus included).
  useLayoutEffect(() => {
    const sent = menuSent.current;
    const surface = menuSurface.current;
    if (!menu || inlineMenu || !surface) {
      menuSent.current = null;
      if (sent) void invoke("menu", { op: "hide", serial: sent.serial, payload: null }).catch(() => {});
      if (!menu && inlineMenu) setInlineMenu(false);
      return;
    }
    const point = menu.kind === "entry" ? menu.point : undefined;
    const same = sent && sent.trigger === menu.trigger && sent.point === point;
    const rect = menu.trigger.getBoundingClientRect();
    const anchor = same ? sent.anchor : point ? { x: point.x, y: point.y, width: 0, height: 0 } : { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    const body = { label: surface.getAttribute("aria-label") ?? "", look: ownLook(), nodes: describeMenu(surface) };
    const text = JSON.stringify(body);
    if (same && sent.text === text) return;
    const serial = same ? sent.serial : ++menuSerial;
    menuSent.current = { serial, text, trigger: menu.trigger, point, anchor };
    // Without the menu window (or if it fails) the menu is drawn inside the panel, as before.
    const inside = () => menuSent.current?.serial === serial && setInlineMenu(true);
    invoke("menu", { op: "show", serial, payload: { ...body, anchor } }).catch(inside);
  });
  useEffect(
    () => () => {
      const sent = menuSent.current;
      if (sent) void invoke("menu", { op: "hide", serial: sent.serial, payload: null }).catch(() => {});
    },
    [],
  );
  onMenuEvent.current = (e) => {
    if (!menu || e.serial !== menuSent.current?.serial) return;
    const control = e.n === undefined ? undefined : menuSurface.current?.querySelectorAll<HTMLElement>(CONTROLS)[e.n];
    if (e.type === "click") control?.click();
    else if (e.type === "change" && control instanceof HTMLSelectElement) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(control, e.value ?? "");
      control.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (e.type === "escape") escape();
    else if (e.type === "back" && menu.view !== "main") setMenu({ ...menu, view: "main" });
    else if (e.type === "closed") {
      menuClosed.current = { at: performance.now(), trigger: menu.trigger };
      setMenu(undefined);
    }
  };
  useEffect(() => {
    const heard = (e: Event) => onMenuEvent.current((e as CustomEvent<MenuEvent>).detail);
    window.addEventListener("menu-event", heard);
    return () => window.removeEventListener("menu-event", heard);
  }, []);

  function escape() {
    if (sh.form) sh.setForm(undefined);
    else if (folderAsk) cancelFolderAsk();
    else if (sheet) setSheet(undefined);
    else if (menu && menu.view !== "main") setMenu({ ...menu, view: "main" });
    else if (menu) closeMenuAndRestoreFocus();
    else if (searchOpen) {
      if (picked) clearSelection();
      else if (query) clearSearch(false);
      else clearSearch(true);
    } else if (picked) clearSelection();
    else if (popup) sh.run(() => native("dismiss"));
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        escape();
      } else if (matchesShortcut(e, ui.searchShortcut)) {
        e.preventDefault();
        openSearch();
      } else if (e.key === "Delete" && selectable && !menu && !sheet && !sh.form && !folderAsk && !(e.target instanceof Element && e.target.closest("input, select, textarea"))) {
        const tile = document.activeElement?.closest<HTMLElement>("[data-tile]");
        if (!picked && !tile) return;
        e.preventDefault();
        askRemove(picked ? selection : new Map([[tile!.dataset.id!, tile!.title]]));
      } else if ((e.key === "PageDown" || e.key === "PageUp") && !searching && !menu && !sheet && !sh.form && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        go(e.key === "PageDown" ? "next" : "prev", "first");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sh.form, folderAsk, menu, sheet, searchOpen, searching, query, ui.searchShortcut, collapsed, current, plan.pages, selection]);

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
    const linked = row.kind === "Folder" && row.origin !== "imported";
    const open = () => sh.run(() => act("open", { item: row.id }));
    const classes = [
      listMode || opts.result ? "nx-row" : "nx-tile",
      unavailable ? "nx-unavailable" : "",
      reorder.dragging?.id === row.id ? "dragging" : "",
      located === row.id ? "located" : "",
      selection.has(row.id) ? "selected" : "",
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
        aria-pressed={selectable ? selection.has(row.id) : undefined}
        onClick={(e) => {
          if (reorder.swallowClick()) return;
          if (selectable) select(row, e.ctrlKey);
          else open();
        }}
        onDoubleClick={(e) => {
          if (selectable && !e.ctrlKey && !reorder.swallowClick()) open();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (selectable && !selection.has(row.id)) select(row, false);
          setMenu({ kind: "entry", view: "main", row, trigger: e.currentTarget, located: !!opts.result, point: { x: e.clientX, y: e.clientY } });
        }}
        onKeyDown={(e) => {
          if (selectable && e.key === "Enter") {
            e.preventDefault();
            if (!e.repeat) open();
          } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
            e.preventDefault();
            if (selectable && !selection.has(row.id)) select(row, false);
            setMenu({ kind: "entry", view: "main", row, trigger: e.currentTarget, located: !!opts.result });
          }
        }}
      >
        <Art row={row} art={art} />
        {linked && <Link2 className="nx-link-badge" aria-hidden="true" />}
        <span className="nx-name">
          <Highlighted text={shown.text} query={opts.hit ?? ""} />
          {shown.full && <span className="nx-sr"> · {shown.full}</span>}
          {linked && <span className="nx-sr"> · Vínculo a la carpeta original</span>}
          {unavailable && <span className="nx-sr"> · {row.status === "target-missing" ? "Destino no encontrado" : "No disponible"}</span>}
        </span>
        {opts.result && <span className="nx-meta">{row.category}</span>}
        {opts.result && plan.pages > 1 && <span className="nx-meta">Pág. {pageOfIndex(row.index, plan.perPage) + 1}</span>}
      </button>
    );
  }

  const body = !collapsed && (
    <div
      className="nx-body"
      onWheel={onWheel}
      onClick={(e) => {
        if (!reorder.swallowClick() && !(e.target as Element).closest("button, select, input, label")) clearSelection();
      }}
    >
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
                {dotWindow(current, plan.pages).map(({ page: i, edge }) => (
                  <button
                    type="button"
                    key={i}
                    className={"nx-dot" + (edge ? " edge" : "") + (reorder.overPager === String(i) ? " drop-ready" : "")}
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

  function item(text: string, icon: React.ReactNode, action: () => void, extra: { hint?: string; danger?: boolean; checked?: boolean; disabled?: boolean; key?: string; title?: string } = {}) {
    return (
      <button
        type="button"
        key={extra.key}
        title={extra.title}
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

  function submenu(text: string, icon: React.ReactNode, view: MenuView | "order", disabled = false) {
    return (
      <button type="button" data-keep-open="" data-submenu="" role="menuitem" aria-haspopup="menu" disabled={disabled} onClick={() => menu && setMenu({ ...menu, view } as PanelMenu)}>
        {icon}
        <span>{text}</span>
        <ChevronRight className="hint" />
      </button>
    );
  }
  function back(text: string) {
    return (
      <button type="button" data-keep-open="" role="menuitem" onClick={() => menu && setMenu({ ...menu, view: "main" })}>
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
        {searchOpen && !collapsed ? (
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
        ) : org && page && !several && org.org.tabs.length > 1 && !collapsed ? (
          <OrganizerTabs o={org} name={page.name} />
        ) : (
          <h1 className="nx-title" title={page?.name}>
            {several ? <span className="nx-picked">{picked} seleccionados</span> : page?.name || "Cargando…"}
          </h1>
        )}
        <span className="nx-sr" role="status">{picked ? `${picked} ${picked === 1 ? "seleccionado" : "seleccionados"}` : ""}</span>
        {several && !collapsed && (
          <div className="nx-pick-actions">
            <button type="button" className="nx-btn" title={`Quitar ${picked} elementos del contenedor (Supr)`} onClick={() => askRemove(selection)}>
              <Trash2 size={14} /> Quitar {picked}
            </button>
            <button type="button" className="nx-tool" aria-label="Quitar la selección" title="Dejar de seleccionar (Esc)" onClick={clearSelection}>
              <X />
            </button>
          </div>
        )}
        {org && collapsed && <OrganizerStrip o={org} />}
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
              // The press that took the focus from the menu already closed it.
              if (menuClosed.current.trigger === trigger && performance.now() - menuClosed.current.at < 350) return;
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

      {board && org && page ? (
        <OrganizerBoard o={org} name={page.name} menu={(row, trigger, point) => setMenu({ kind: "entry", view: "main", row, trigger, point })} />
      ) : (
        body
      )}

      {menu && (
        <aside
          className={"choices" + (inlineMenu ? "" : " mirrored")}
          role="menu"
          ref={menuSurface}
          aria-label={entry ? (menu.view === "order" ? "Mover " : "Acciones de ") + entry.name : optionsMenu?.view === "organize" ? "Ordenar elementos" : optionsMenu?.view === "view" ? "Tamaño en la cuadrícula" : optionsMenu?.view === "manage" ? "Contenedor" : "Opciones del panel"}
          onKeyDown={(e) => {
            if (e.target instanceof HTMLSelectElement && e.key !== "Escape") return; // the arrows choose the value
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
            } else if ((e.key === "ArrowLeft" || e.key === "Backspace") && menu.view !== "main") {
              e.preventDefault();
              setMenu({ ...menu, view: "main" });
            }
          }}
          onClick={(event) => {
            // The item's own handler runs first; closing afterwards keeps the DOM node alive for it.
            if (event.target instanceof Element && event.target.closest("button") && !event.target.closest("[data-keep-open]"))
              closeMenuAndRestoreFocus();
          }}
        >
          {entry && menu.view === "order" && org ? (
            <>
              {back("Llevar «" + nameOf(entry) + "» a…")}
              <div className="nx-sep" />
              {org.org.tabs.flatMap((t) =>
                t.sections.filter((s) => s.type === "apps").map((s) =>
                  item((org.org.tabs.length > 1 ? (t.name || page?.name) + " · " : "") + (s.name || "Accesos"), <LayoutGrid />, () => void org.save(moveItem(org.org, entry.id, s.id)), {
                    key: s.id,
                    checked: s.type === "apps" && s.items.includes(entry.id),
                  }),
                ),
              )}
            </>
          ) : entry && menu.view === "order" ? (
            <>
              {back("Mover «" + presentName(entry, doc.extensions).text + "»")}
              <div className="nx-sep" />
              {item("Mover antes", <ChevronLeft />, () => sh.run(() => act("moveItem", { item: entry.id, offset: -1 })))}
              {item("Mover después", <ChevronRight />, () => sh.run(() => act("moveItem", { item: entry.id, offset: 1 })))}
            </>
          ) : entry ? (
            <>
              <strong className="nx-menu-title" title={presentName(entry, doc.extensions).full ?? undefined}>{presentName(entry, doc.extensions).text}</strong>
              <span className="nx-menu-note" title={entryNote(entry).long}>
                {entry.kind === "Folder" && entry.origin !== "imported" && <Link2 aria-hidden="true" />}
                <span aria-hidden="true">{entryNote(entry).short}</span>
                <span className="nx-sr">{entryNote(entry).long}</span>
              </span>
              <div className="nx-sep" />
              {item(entry.kind === "Folder" ? "Abrir carpeta" : "Abrir", <FolderOpen />, () => (org ? org.open(entry) : sh.run(() => act("open", { item: entry.id }))), { disabled: entry.status !== "available" })}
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
              {entry.status === "available" && entry.origin !== "imported" && entry.kind === "Folder" && !folderCopy &&
                item("Importar carpeta a NexSpace…", <FolderInput />, () => sh.run(() => importFolder(entry)))}
              {item("Renombrar", <Pencil />, () => rename("Nombre visible (el archivo no cambia)", presentName(entry, doc.extensions).text, "rename", { item: entry.id }))}
              {!searching && submenu(org ? "Llevar a…" : "Mover", <MoveHorizontal />, "order")}
              <div className="nx-sep" />
              {several && selection.has(entry.id) && item(`Quitar los ${picked} seleccionados…`, <Trash2 />, () => askRemove(selection), { danger: true })}
              {item(several && selection.has(entry.id) ? "Quitar solo esta referencia" : "Quitar referencia", <Trash2 />, () => remove("¿Quitar la referencia? El original se conserva.", "remove", { item: entry.id }), { danger: true })}
            </>
          ) : optionsMenu?.view === "organize" ? (
            <>
              {back("Ordenar")}
              <div className="nx-sep" />
              {item("Manual (tu orden)", <Rows3 />, () => {}, { checked: true, hint: "arrastra para ordenar" })}
              <div className="nx-menu-pair" role="none">{ORGANIZE_MODES.slice(0, 4).map((m) => item(m.short, m.icon, () => sh.run(() => preview(m.mode, m.label)), { key: m.mode, title: m.label }))}</div>
              {ORGANIZE_MODES.slice(4).map((m) => item(m.label, m.icon, () => sh.run(() => preview(m.mode, m.label)), { key: m.mode }))}
              {page?.canUndo && (
                <>
                  <div className="nx-sep" />
                  {item("Deshacer última organización", <Undo2 />, () => sh.run(undo))}
                </>
              )}
            </>
          ) : optionsMenu?.view === "view" ? (
            <>
              {back("Tamaño en la cuadrícula")}
              <div className="nx-sep" />
              {/* ADR-032 · columnas × filas, como al insertar una tabla. */}
              <div className="nx-cellpick" role="group" aria-label={`Tamaño en celdas, ahora ${cellsNow[0]} × ${cellsNow[1]}`}>
                {Array.from({ length: CONTAINER_MAX[1] }, (_, r) =>
                  Array.from({ length: CONTAINER_MAX[0] }, (_, c) => {
                    const w = c + 1, h = r + 1;
                    const small = w < CONTAINER_MIN[0] || h < CONTAINER_MIN[1];
                    return (
                      <button
                        key={`${w}x${h}`}
                        type="button"
                        role="menuitemradio"
                        aria-checked={w === cellsNow[0] && h === cellsNow[1]}
                        aria-label={`${w} × ${h} celdas`}
                        title={small ? `Mínimo ${CONTAINER_MIN[0]} × ${CONTAINER_MIN[1]}` : `${w} × ${h}`}
                        data-in={w <= cellsNow[0] && h <= cellsNow[1] ? "" : undefined}
                        disabled={small || !!page?.locked || (fitsContent && h !== cellsNow[1])}
                        onClick={() => sh.run(() => invoke("layout", { op: "cells", targets: null, reference: null, moves: [{ cols: w, rows: h }] }))}
                      />
                    );
                  }),
                )}
              </div>
              {/* En un menú estrecho (contenedor pequeño), la misma elección en una fila: ancho y alto de celda en celda. */}
              <div className="nx-cellstep" role="group" aria-label={`Tamaño en celdas, ahora ${cellsNow[0]} × ${cellsNow[1]}`}>
                {([["Ancho", 0], ["Alto", 1]] as const).map(([word, axis]) => {
                  const go = (d: number) => {
                    const next: [number, number] = [...cellsNow];
                    next[axis] = Math.min(CONTAINER_MAX[axis], Math.max(CONTAINER_MIN[axis], next[axis] + d));
                    sh.run(() => invoke("layout", { op: "cells", targets: null, reference: null, moves: [{ cols: next[0], rows: next[1] }] }));
                  };
                  const off = !!page?.locked || (axis === 1 && fitsContent);
                  return (
                    <span key={word} className="nx-cellstep-axis">
                      <span>{word}</span>
                      <button type="button" aria-label={`${word}: una celda menos`} disabled={off || cellsNow[axis] <= CONTAINER_MIN[axis]} onClick={() => go(-1)}>−</button>
                      <strong>{cellsNow[axis]}</strong>
                      <button type="button" aria-label={`${word}: una celda más`} disabled={off || cellsNow[axis] >= CONTAINER_MAX[axis]} onClick={() => go(1)}>+</button>
                    </span>
                  );
                })}
              </div>
              <span className="nx-cellpick-now">Ahora {cellsNow[0]} × {cellsNow[1]} celdas{page?.locked ? " · posición bloqueada" : fitsContent ? " · el alto sigue al contenido" : ""}</span>
              <div className="nx-sep" />
              {!organizer && item("Ajustar al contenido", <Rows3 />, () => sh.run(() => invoke("layout", { op: "fit", targets: null, reference: fitsContent ? "off" : "on", moves: null })), { checked: fitsContent, hint: "el alto crece por filas" })}
              {!organizer && (
                <label className="nx-menu-select" title={fitting ? "Filas que puede mostrar este contenedor antes de usar páginas, si caben en la pantalla" : page?.locked ? "Desbloquea el contenedor para cambiarlo" : "Con «Ajustar al contenido»"}>
                  <Rows3 aria-hidden="true" />
                  <span>Filas antes de paginar</span>
                  <select value={maxRows} disabled={!fitting} onChange={(e) => { const index = Number(e.target.value); sh.run(() => act("rows", { index })); }}>
                    {ROW_CHOICES.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!organizer && item(page?.list ? "Mostrar cuadrícula" : "Mostrar lista", page?.list ? <LayoutGrid /> : <List />, () => sh.run(() => act("listView", { flag: !page?.list })))}
              {item("Apariencia de este contenedor…", <Palette />, () => { openOrganizer("look:" + target); sh.run(() => native("organize")); })}
            </>
          ) : optionsMenu?.view === "manage" ? (
            <>
              {back("Contenedor")}
              <div className="nx-sep" />
              {page?.multipleDisplays && !page.locked &&
                item("Mover a otra pantalla", <Monitor />, () => sh.run(() => invoke("frame", { phase: "next-monitor", resize: false, dx: 0, dy: 0 })))}
              {item(page?.locked ? "Desbloquear posición" : "Bloquear posición", <Lock />, () => sh.run(() => act("lock", { flag: !page?.locked })))}
              {item("Renombrar contenedor", <Pencil />, () => rename("Renombrar contenedor", page?.name || "", "renameGroup", {}))}
              {/* ADR-032 · los accesos no cambian nunca; al volver, sus widgets quedan sin colocar. */}
              {item(organizer ? "Volver a contenedor" : "Convertir en organizador", <LayoutGrid />, () =>
                sh.run(() => organizerCall("set", { data: { on: !organizer } }).then(() => sh.toast(organizer ? "Vuelve a ser un contenedor. Sus accesos siguen aquí; sus secciones se han quitado." : "Ahora es un organizador: pulsa «Editar» para añadirle secciones."))))}
              <div className="nx-sep" />
              {item("Quitar contenedor", <Trash2 />, () => remove("¿Quitar " + page?.name + " y sus referencias?", "deleteGroup", {}), { danger: true })}
            </>
          ) : (
            <>
              {item("Añadir archivos o accesos", <Plus />, () => picker(false))}
              {item("Añadir carpeta", <FolderPlus />, () => picker(true))}
              <div className="nx-sep" />
              {org && item(org.editing ? "Terminar de editar" : "Editar organizador", <Pencil />, () => org.setEditing(!org.editing))}
              {org && item("Ordenar por mí", <Sparkles />, () => org.trySort("type"), { disabled: !org.tab.sections.some((s) => s.type === "apps" && s.items.length > 1) })}
              {org && org.org.tabs.length < MAX_TABS && item("Nueva pestaña…", <Plus />, () => org.setSheet("tab"))}
              {org && <div className="nx-sep" />}
              {!organizer && submenu("Ordenar elementos", <ArrowDownAZ />, "organize", !page?.organizable || total < 2)}
              {!popup && submenu("Tamaño en la cuadrícula", <SlidersHorizontal />, "view")}
              {!popup && item("Organizar el escritorio…", <LayoutGrid />, () => sh.run(() => native("arrange")))}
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
            // ADR-032 · one cell per press (the host snaps to whole cells).
            const k = doc.grid?.snap === false ? 12 : 1;
            const d: Record<string, number[]> = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] };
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
      {folderAsk && (
        <div
          className="nx-sheet nx-folder-ask"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nx-folder-title"
          aria-describedby="nx-folder-why"
          onKeyDown={(e) => {
            if (e.key !== "Tab") return;
            const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']"));
            const at = all.indexOf(document.activeElement as HTMLElement);
            e.preventDefault();
            all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
          }}
        >
          <h2 id="nx-folder-title">
            <FolderInput aria-hidden="true" />
            <span>{folderAsk.plan.refusal ? `«${folderAsk.name}» no se puede copiar` : `¿Copiar «${folderAsk.name}» a NexSpace?`}</span>
          </h2>
          <div className="nx-folder-info" tabIndex={0}>
            {folderAsk.plan.refusal ? (
              <p id="nx-folder-why">{describe(folderAsk.plan.refusal)}</p>
            ) : (
              <>
                <p id="nx-folder-why">
                  NexSpace guardará su propia copia verificada: seguirá abriendo aunque borres la carpeta del escritorio. El original no se mueve ni se borra.
                </p>
                <dl>
                  {folderPlanFacts(folderAsk.plan).map((f) => (
                    <React.Fragment key={f.label}>
                      <dt>{f.label}</dt>
                      <dd title={f.value}>{f.value}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              </>
            )}
            {folderAsk.fresh && (
              <p className="nx-folder-link">
                <Link2 aria-hidden="true" /> Un vínculo no es una copia: si borras o mueves el original, dejará de abrir.
              </p>
            )}
          </div>
          <div className="nx-actions">
            <button type="button" className="nx-btn" onClick={cancelFolderAsk}>Cancelar</button>
            {folderAsk.fresh && (
              <button type="button" className="nx-btn" onClick={() => setFolderAsk(null)}>Solo vínculo</button>
            )}
            {!folderAsk.plan.refusal && (
              <button type="button" className="nx-btn primary" autoFocus onClick={() => sh.run(() => copyFolder(folderAsk))}>Copiar a NexSpace</button>
            )}
          </div>
        </div>
      )}
      {folderCopy && (
        <div className="nx-folder-copy" role="status" aria-live="polite">
          <strong>Copiando «{folderCopy.name}» a NexSpace</strong>
          <span>{folderCopy.text}</span>
          <progress max={100} value={folderCopy.percent} aria-label="Progreso de la copia" />
          <button type="button" className="nx-btn" onClick={cancelFolder}>Cancelar</button>
        </div>
      )}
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
