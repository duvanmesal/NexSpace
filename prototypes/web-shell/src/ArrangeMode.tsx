import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppWindow, Check, Clock, Grid2x2, LayoutGrid, Monitor, Music, RotateCcw, Sparkles, X } from "lucide-react";
import { DEFAULT_UI, native } from "./bridge";
import { useAppearance } from "./ui/appearance";
import { CONTAINER_MIN, PROPOSALS, propose, settle, whereIs, type Cells, type Proposal } from "./engine/grid";
import { KIND_WORDS, aligned, applyCells, layoutOf, readDesktop, saveGrid, type Desktop, type Layout, UNDO_GRID_KEY } from "./ui/desktop";
import "./ui/arrange.css";

/**
 * ADR-032 · Modo organizar. One FLOATING window over the work area of one monitor: a veil, the grid, the free zone
 * of the wallpaper (gold), the reserved cells (grey) and a card for every piece of NexSpace on that screen. Cards
 * are dragged and snap; nothing on the desktop moves until «Listo», and «Deshacer» goes back to how it was.
 * With `intro` it is the first-run card: where each piece would go, and three choices. Only NexSpace's own windows
 * are ever moved: never the Windows icons, never a file.
 */
declare global {
  interface Window {
    __nxArrange?: { intro: boolean; suggest?: boolean; screen: string | null };
  }
}

type Drag = { id: string; mode: "move" | "size"; sx: number; sy: number; from: Cells; now: Cells; moved: boolean };

const ICONS = { container: AppWindow, organizer: Grid2x2, widget: Clock, player: Music } as const;
const TIPS = [
  { title: "Las piezas encajan solas", text: "Arrastra cualquier tarjeta: al soltarla ocupa celdas enteras. El tirador de la esquina cambia el tamaño de celda en celda." },
  { title: "El centro es de tu fondo", text: "La franja dorada es la parte más luminosa de tu fondo de pantalla. «Acomodar por mí» nunca pone nada ahí." },
  { title: "NexSpace puede acomodarlo por ti", text: "«Acomodar por mí» propone tres formas con vista previa. Nada cambia hasta que pulsas «Listo»." },
  { title: "Tus iconos de Windows tienen su sitio", text: "Las celdas grises quedan para los iconos del escritorio. NexSpace no los mueve ni los toca." },
];

export function ArrangeMode() {
  const [d, setD] = useState<Desktop | null>(null);
  const [screenKey, setScreenKey] = useState<string | null>(window.__nxArrange?.screen ?? null);
  const [intro, setIntro] = useState(!!window.__nxArrange?.intro);
  const [at, setAt] = useState<Record<string, Cells>>({});
  const [sheet, setSheet] = useState(!!window.__nxArrange?.suggest);
  const [tip, setTip] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  useAppearance(d?.manifest.ui ?? DEFAULT_UI, undefined, undefined, true);

  const load = useCallback(async () => {
    try {
      const next = await readDesktop(true);
      setD(next);
      setError(null);
    } catch {
      setError("No se pudo leer dónde están tus piezas. Cierra y vuelve a abrir el modo organizar.");
    }
  }, []);
  useEffect(() => {
    void load();
    const on = (e: Event) => {
      const detail = (e as CustomEvent).detail ?? {};
      setScreenKey(detail.screen ?? null);
      setIntro(!!detail.intro);
      setSheet(!!detail.suggest);
      void load();
    };
    addEventListener("nx-arrange", on);
    return () => removeEventListener("nx-arrange", on);
  }, [load]);

  const l: Layout | null = useMemo(() => (d ? layoutOf(d, screenKey) : null), [d, screenKey]);
  const start = useMemo(() => (l ? Object.fromEntries(l.pieces.map((p) => [p.id, p.at])) : {}), [l]);
  const proposalAlign = useMemo(() => (l ? aligned(l) : {}), [l]);
  useEffect(() => setAt(start), [start]);
  useEffect(() => {
    if (d && !intro && !sheet && !d.grid.guide && tip === null) setTip(0);
  }, [d, intro, sheet]);

  // CSS px of this window from physical px of the monitor.
  const css = (b: [number, number, number, number]) => {
    if (!l) return { left: 0, top: 0, width: 0, height: 0 };
    const s = l.screen.scale;
    return { left: (b[0] - l.screen.work[0]) / s, top: (b[1] - l.screen.work[1]) / s, width: b[2] / s, height: b[3] / s };
  };
  const box = (c: Cells) => {
    const m = l!.m;
    return css([m.x0 + c[0] * m.pitch, m.y0 + c[1] * m.pitch, c[2] * m.cell + (c[2] - 1) * m.gap, c[3] * m.cell + (c[3] - 1) * m.gap]);
  };
  const changed = l ? l.pieces.some((p) => at[p.id] && at[p.id].some((v, i) => v !== p.at[i])) : false;
  const piecesNow = () => (l ? l.pieces.map((p) => ({ ...p, at: at[p.id] ?? p.at })) : []);

  const close = () => void native("dismiss").catch(() => {});
  const done = async (next = at, alsoSave?: Parameters<typeof saveGrid>[1]) => {
    if (!l || !d) return;
    setBusy(true);
    try {
      await applyCells(l, next, !d.look.grid && d.look.sizing === "uniform");
      // «Deshacer» del Espacio de trabajo: dónde estaba todo antes de este «Listo» (localStorage es compartido).
      if (l.pieces.some((p) => next[p.id]?.some((v, i) => v !== p.at[i]))) localStorage.setItem(UNDO_GRID_KEY, JSON.stringify({ screen: l.screen.key, at: start }));
      if (alsoSave || !d.look.grid) await saveGrid(d, { intro: "done", ...alsoSave });
      close();
    } catch {
      setError("No se pudo aplicar. Tus piezas siguen donde estaban.");
      setBusy(false);
    }
  };
  const later = async () => {
    if (!d || !l) return;
    setBusy(true);
    try {
      // With the old «Uniforme», the sizes on screen are kept (the grid replaces that mode); nothing moves.
      if (!d.look.grid && d.look.sizing === "uniform") await applyCells(l, start, true);
      await saveGrid(d, { intro: "done" });
      close();
    } catch {
      setError("No se pudo guardar. Inténtalo otra vez.");
      setBusy(false);
    }
  };

  const drop = (id: string, cells: Cells) => {
    if (!l) return;
    const pieces = piecesNow().map((p) => (p.id === id ? { ...p, at: cells } : p));
    const s = settle(l.m, pieces, id, l.blocked);
    setAt(s.at);
    const name = l.meta[id].name;
    setSaid(`${name}: ${cells[2]} × ${cells[3]} celdas, ${whereIs(l.m, cells)}.` + (s.stuck.length ? " Algunas piezas no caben y se quedan encima." : ""));
  };

  // ── Pointer: drag a card, or its corner to resize ──
  const onDown = (id: string, mode: Drag["mode"]) => (e: React.PointerEvent) => {
    if (e.button !== 0 || !l) return;
    const p = l.pieces.find((x) => x.id === id);
    if (!p || p.locked) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const from = at[id] ?? p.at;
    setDrag({ id, mode, sx: e.clientX, sy: e.clientY, from, now: from, moved: false });
    setFocus(id);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag || !l) return;
    const pitch = l.m.pitch / l.screen.scale;
    const dc = Math.round((e.clientX - drag.sx) / pitch), dr = Math.round((e.clientY - drag.sy) / pitch);
    const [c, r, w, h] = drag.from;
    const meta = l.meta[drag.id];
    let now: Cells;
    if (drag.mode === "move") now = [Math.min(Math.max(0, c + dc), l.m.cols - w), Math.min(Math.max(0, r + dr), l.m.rows - h), w, h];
    else {
      const min = meta.kind === "container" || meta.kind === "organizer" ? CONTAINER_MIN : [1, 1];
      now = [c, r, Math.min(Math.max(min[0], w + dc), l.m.cols - c), meta.fits ? h : Math.min(Math.max(min[1], h + dr), l.m.rows - r)];
    }
    if (now.some((v, i) => v !== drag.now[i]) || (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4)) setDrag({ ...drag, now, moved: true });
  };
  const onUp = () => {
    if (!drag) return;
    if (drag.moved) drop(drag.id, drag.now);
    setDrag(null);
  };

  // ── Keyboard ──
  const order = l ? [...l.pieces].sort((a, b) => (at[a.id]?.[0] ?? 0) - (at[b.id]?.[0] ?? 0) || (at[a.id]?.[1] ?? 0) - (at[b.id]?.[1] ?? 0)) : [];
  const onCardKey = (id: string) => (e: React.KeyboardEvent) => {
    if (!l) return;
    const p = l.pieces.find((x) => x.id === id)!;
    const meta = l.meta[id];
    const v = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!v || p.locked) return;
    e.preventDefault();
    const [c, r, w, h] = at[id] ?? p.at;
    if (e.shiftKey) {
      if (meta.kind === "widget" && meta.sizes?.length) {
        const i = meta.sizes.findIndex(([a, b]) => a === w && b === h);
        const [nw, nh] = meta.sizes[(i + (v[0] + v[1] > 0 ? 1 : meta.sizes.length - 1)) % meta.sizes.length];
        return drop(id, [Math.min(c, l.m.cols - nw), Math.min(r, l.m.rows - nh), nw, nh]);
      }
      if (meta.kind === "player") return;
      const nw = Math.min(Math.max(CONTAINER_MIN[0], w + v[0]), l.m.cols - c);
      const nh = meta.fits ? h : Math.min(Math.max(CONTAINER_MIN[1], h + v[1]), l.m.rows - r);
      return drop(id, [c, r, nw, nh]);
    }
    drop(id, [Math.min(Math.max(0, c + v[0]), l.m.cols - w), Math.min(Math.max(0, r + v[1]), l.m.rows - h), w, h]);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (tip !== null) setTip(null);
      else if (sheet) setSheet(false);
      else close();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [sheet, tip]);

  const plans = useMemo(() => (l ? PROPOSALS.map((p) => ({ ...p, result: propose(l.m, piecesNow(), l.blocked, p.id) })) : []), [l, at]);
  const pick = (id: Proposal) => {
    const plan = plans.find((p) => p.id === id);
    if (!plan?.result.ok) return;
    setAt({ ...at, ...plan.result.at });
    setSheet(false);
    setSaid(`Propuesta «${plan.name}» en la vista previa. Pulsa «Listo» para aplicarla o «Deshacer».`);
  };
  const seenGuide = async () => {
    setTip(null);
    if (d) await saveGrid(d, { guide: true }).catch(() => {});
  };

  const screens = d?.geo.monitors ?? [];
  const nextScreen = () => {
    if (screens.length < 2 || !l) return;
    const i = screens.findIndex((s) => s.key === l.screen.key);
    void native("arrange", { payload: "screen:" + screens[(i + 1) % screens.length].key }).catch(() => {});
  };

  if (!l || !d)
    return (
      <main className="nx-arr" aria-busy={!error}>
        <div className="nx-arr-veil" />
        {error && (
          <div className="nx-arr-card" role="alert">
            <p>{error}</p>
            <button type="button" className="nx-arr-btn" onClick={close}>
              Cerrar
            </button>
          </div>
        )}
      </main>
    );

  const { m, blocked } = l;
  const cells: React.ReactNode[] = [];
  for (let r = 0; r < m.rows; r++)
    for (let c = 0; c < m.cols; c++) {
      const reserved = blocked.reserved.some(([x, y]) => x === c && y === r);
      const free = blocked.free && c >= blocked.free[0] && c <= blocked.free[1];
      cells.push(<i key={`${c}-${r}`} className="nx-arr-cell" data-reserved={reserved || undefined} data-free={free || undefined} style={box([c, r, 1, 1])} />);
    }
  const freeBox = blocked.free ? box([blocked.free[0], 0, blocked.free[1] - blocked.free[0] + 1, m.rows]) : null;
  const shown = intro ? proposalAlign : at;

  return (
    <main className="nx-arr" data-intro={intro || undefined} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="nx-arr-veil" />
      <div className="nx-arr-grid" aria-hidden="true">
        {cells}
        {freeBox && (
          <span className="nx-arr-free" style={freeBox}>
            <span>Zona libre · tu fondo</span>
          </span>
        )}
      </div>

      {/* The cards. In the intro, golden outlines of where each piece would go. */}
      <ul className="nx-arr-pieces" aria-label="Piezas de esta pantalla">
        {l.pieces.map((p) => {
          const meta = l.meta[p.id];
          const Icon = ICONS[meta.kind];
          const live = drag?.id === p.id ? drag.now : shown[p.id] ?? p.at;
          const moved = live.some((v, i) => v !== p.at[i]);
          return (
            <li key={p.id} style={{ display: "contents" }}>
              {(drag?.id === p.id || (intro && moved)) && <span className="nx-arr-hole" style={box(p.at)} aria-hidden="true" />}
              <button
                type="button"
                className="nx-arr-piece"
                data-kind={meta.kind}
                data-locked={p.locked || undefined}
                data-drag={drag?.id === p.id || undefined}
                data-focus={focus === p.id || undefined}
                data-outline={intro || undefined}
                style={box(live)}
                tabIndex={intro ? -1 : 0}
                aria-label={`${meta.name}, ${KIND_WORDS[meta.kind].toLowerCase()}, ${live[2]} × ${live[3]} celdas, ${whereIs(m, live)}${p.locked ? ", posición bloqueada" : ""}`}
                aria-describedby="nx-arr-keys"
                onPointerDown={intro ? undefined : onDown(p.id, "move")}
                onKeyDown={intro ? undefined : onCardKey(p.id)}
                onFocus={() => setFocus(p.id)}
              >
                <span className="nx-arr-ico" aria-hidden="true">
                  <Icon />
                </span>
                <span className="nx-arr-name">{meta.name}</span>
                <span className="nx-arr-meta">
                  {KIND_WORDS[meta.kind]} · {live[2]} × {live[3]}
                  {p.locked ? " · bloqueado" : ""}
                </span>
                {!intro && !p.locked && (meta.kind === "container" || meta.kind === "organizer") && (
                  <span className="nx-arr-grip" aria-hidden="true" onPointerDown={onDown(p.id, "size")} />
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {intro ? (
        <section className="nx-arr-card nx-arr-intro" role="dialog" aria-modal="true" aria-labelledby="nx-arr-intro-t">
          <span className="nx-arr-badge" aria-hidden="true">
            <LayoutGrid />
          </span>
          <h1 id="nx-arr-intro-t">Tu escritorio ya tiene cuadrícula</h1>
          <p>
            Los contornos dorados muestran dónde quedaría cada pieza: alineadas, con la misma separación y sin tapar el centro de tu fondo. Nada se mueve hasta que lo
            decidas.
          </p>
          <div className="nx-arr-row">
            <button type="button" className="nx-arr-btn" data-primary="" disabled={busy} autoFocus onClick={() => void done(proposalAlign)}>
              <Check aria-hidden="true" /> Alinear mis piezas
            </button>
            <button type="button" className="nx-arr-btn" disabled={busy} onClick={() => { setIntro(false); setSheet(true); setTip(null); }}>
              <Sparkles aria-hidden="true" /> Ver otras formas
            </button>
            <button type="button" className="nx-arr-btn" data-quiet="" disabled={busy} onClick={() => void later()}>
              Ahora no
            </button>
          </div>
          <p className="nx-arr-fine">«Ahora no» deja todo como está: las piezas se alinean solo cuando las mueves.</p>
        </section>
      ) : (
        <header className="nx-arr-bar" role="toolbar" aria-label="Organizar el escritorio">
          <strong>Organizar el escritorio</strong>
          <button type="button" className="nx-arr-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>
            <Sparkles aria-hidden="true" /> Acomodar por mí
          </button>
          <button type="button" className="nx-arr-btn" disabled={!changed || busy} onClick={() => { setAt(start); setSaid("Todo vuelve a como estaba."); }}>
            <RotateCcw aria-hidden="true" /> Deshacer
          </button>
          {screens.length > 1 && (
            <button type="button" className="nx-arr-btn" onClick={nextScreen}>
              <Monitor aria-hidden="true" /> Otra pantalla
            </button>
          )}
          <span className="nx-arr-gap" />
          <button type="button" className="nx-arr-btn" data-quiet="" onClick={close}>
            <X aria-hidden="true" /> Cancelar
          </button>
          <button type="button" className="nx-arr-btn" data-primary="" disabled={busy} onClick={() => void done()}>
            <Check aria-hidden="true" /> Listo
          </button>
        </header>
      )}

      {sheet && !intro && (
        <aside className="nx-arr-card nx-arr-sheet" aria-label="Acomodar por mí">
          <h2>Acomodar por mí</h2>
          <p className="nx-arr-fine">Elige una forma. Verás el resultado antes de aplicarlo.</p>
          {plans.map((p) => (
            <button key={p.id} type="button" className="nx-arr-plan" disabled={!p.result.ok} onClick={() => pick(p.id)}>
              <Mini l={l} at={p.result.ok ? p.result.at : at} />
              <span>
                <b>{p.name}</b>
                <small>{p.result.ok ? p.text : p.result.reason}</small>
              </span>
            </button>
          ))}
        </aside>
      )}

      {tip !== null && !intro && !sheet && (
        <div className="nx-arr-card nx-arr-tip" role="dialog" aria-labelledby="nx-arr-tip-t" data-step={tip}>
          <small>
            {tip + 1} de {TIPS.length}
          </small>
          <h2 id="nx-arr-tip-t">{TIPS[tip].title}</h2>
          <p>{TIPS[tip].text}</p>
          <div className="nx-arr-row">
            <button type="button" className="nx-arr-btn" data-quiet="" onClick={() => setTip(null)}>
              Más tarde
            </button>
            {tip < TIPS.length - 1 ? (
              <button type="button" className="nx-arr-btn" data-primary="" autoFocus onClick={() => setTip(tip + 1)}>
                Siguiente
              </button>
            ) : (
              <button type="button" className="nx-arr-btn" data-primary="" autoFocus onClick={() => void seenGuide()}>
                Entendido
              </button>
            )}
          </div>
        </div>
      )}

      {!intro && (
        <footer className="nx-arr-keys" id="nx-arr-keys">
          Tab: siguiente pieza · Flechas: mover · Mayús + flechas: tamaño · Esc: salir sin cambios
        </footer>
      )}
      <p className="nx-sr" role="status" aria-live="polite">
        {said}
      </p>
      {error && (
        <p className="nx-arr-error" role="alert">
          {error}
        </p>
      )}
      {order.length === 0 && !intro && (
        <div className="nx-arr-card nx-arr-empty">
          <p>No hay piezas de NexSpace en esta pantalla. Crea un contenedor o pon un widget desde el Espacio de trabajo › Mi espacio.</p>
        </div>
      )}
    </main>
  );
}

/** A small picture of a proposal: the screen, the free zone and the pieces. */
function Mini({ l, at }: { l: Layout; at: Record<string, { 0: number; 1: number; 2: number; 3: number }> }) {
  const { m, blocked } = l;
  const W = 132, H = Math.round((W * m.rows) / m.cols);
  const k = W / m.cols;
  return (
    <svg className="nx-arr-mini" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <rect width={W} height={H} rx="6" className="nx-arr-mini-bg" />
      {blocked.free && <rect x={blocked.free[0] * k} y={0} width={(blocked.free[1] - blocked.free[0] + 1) * k} height={H} className="nx-arr-mini-free" />}
      {l.pieces.map((p) => {
        const c = at[p.id] ?? p.at;
        return <rect key={p.id} x={c[0] * k + 1} y={c[1] * k + 1} width={c[2] * k - 2} height={c[3] * k - 2} rx="2.5" className="nx-arr-mini-p" data-kind={l.meta[p.id].kind} />;
      })}
    </svg>
  );
}
