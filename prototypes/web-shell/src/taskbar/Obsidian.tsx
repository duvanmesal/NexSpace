/**
 * The body of the bar. Its outline is the shape (sculpted in NexDock Obsidian, a plain capsule in «Taskbar clásica»)
 * and its glass is the style: with Neon it is drawn here; with any other one the glass is still the CSS of that style,
 * cut to the outline. Neon is drawn behind and over the modules with two static SVGs
 * (no animation, no blur of the desktop): the first one is the glass, the second only its lit edge, so that the edge
 * also runs over the cover of the player. It measures the modules where they are and talks to nobody.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { barPath, coverTone, insetFor, levels, type Span } from "../engine/obsidian";
import type { GlassId } from "../engine/look";
import { mixHex, type WallColors } from "./wallColors";

const FOLD_LEFT = new URL("../assets/neon/bar-left.webp", import.meta.url).href;
const FOLD_RIGHT = new URL("../assets/neon/bar-right.webp", import.meta.url).href;
/** Room around the bar for its shadow (the dock window leaves the same margin). */
const BLEED = 10;

export type ObsidianTone = "neon" | "aurora";
export interface ObsidianGeo {
  width: number;
  height: number;
  radius: number;
  vertical: boolean;
  raised: Span[];
  /** Centres or spans along the bar that receive their own light (null = not on the bar). */
  start: number | null;
  media: Span | null;
  clock: number | null;
  active: number | null;
  /** How much slimmer the bar is between its raised parts (default: from its height). */
  inset?: number;
}

function measure(nav: HTMLElement, vertical: boolean, sculpted: boolean): ObsidianGeo {
  const box = nav.getBoundingClientRect();
  const scale = nav.offsetWidth ? box.width / nav.offsetWidth : 1; // previews shrink the bar with a transform
  const span = (el: Element | null): Span | null => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return vertical
      ? { from: Math.round((r.top - box.top) / scale), to: Math.round((r.bottom - box.top) / scale) }
      : { from: Math.round((r.left - box.left) / scale), to: Math.round((r.right - box.left) / scale) };
  };
  const mid = (s: Span | null) => s && Math.round((s.from + s.to) / 2);
  const start = span(nav.querySelector('.nx-tb-module[data-module="start"]'));
  const media = span(nav.querySelector('.nx-tb-module[data-module="media"]'));
  const strip = span(nav.querySelector(".nx-tb-strip"));
  const active = mid(span(nav.querySelector('.nx-tb-app[data-state="active"]')));
  const raised: Span[] = [];
  if (start && sculpted) raised.push({ from: start.from - 4, to: start.to + 4 });
  if (media && sculpted) raised.push({ from: media.from - 22, to: media.to + 10 });
  return {
    width: nav.offsetWidth,
    height: nav.offsetHeight,
    radius: Math.round(parseFloat(getComputedStyle(nav).borderTopLeftRadius) || nav.offsetHeight / 2),
    vertical,
    raised,
    start: mid(span(nav.querySelector(".nx-tb-start"))),
    media,
    clock: span(nav.querySelector('.nx-tb-module[data-module="clock"]'))?.from ?? null,
    // Scrolled out of the strip: its light would point at nothing.
    active: active !== null && strip && active > strip.from && active < strip.to ? active : null,
  };
}

/** Colour of the cover on screen, for the light under the player and the colour of the track. */
export function useCoverTone(src: string | undefined) {
  const [tone, setTone] = useState<string>();
  useEffect(() => {
    setTone(undefined);
    if (!src) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 12;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!live || !ctx) return;
      try {
        ctx.drawImage(img, 0, 0, 12, 12);
        setTone(coverTone(ctx.getImageData(0, 0, 12, 12).data));
      } catch {
        // A picture that cannot be read simply gives no light.
      }
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return tone;
}

/** Child of the bar: measures its parent after every render and whenever a module changes its size. */
export function ObsidianSkin({ neon, sculpted, tone, cover, vertical, modules, finish, wall }: { neon: boolean; /** Minimal finish of the bar (its lit edge). */ finish?: GlassId; /** false = «Taskbar clásica», a plain capsule. */ sculpted: boolean; tone: ObsidianTone; cover?: string; vertical: boolean; /** Modules on the bar, to watch them again when they change. */ modules: string; /** «Colores del fondo de pantalla». */ wall?: WallColors }) {
  const here = useRef<HTMLSpanElement>(null);
  const [geo, setGeo] = useState<ObsidianGeo>();
  const light = useCoverTone(cover);
  const update = () => {
    const nav = here.current?.parentElement;
    if (!nav) return;
    const next = measure(nav, vertical, sculpted);
    setGeo((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  };
  useLayoutEffect(update);
  useEffect(() => {
    const nav = here.current?.parentElement;
    if (!nav) return;
    const watch = new ResizeObserver(update);
    watch.observe(nav);
    nav.querySelectorAll(":scope > .nx-tb-module").forEach((m) => watch.observe(m));
    nav.addEventListener("scroll", update, { capture: true, passive: true });
    return () => {
      watch.disconnect();
      nav.removeEventListener("scroll", update, { capture: true });
    };
  }, [modules, vertical, sculpted]);
  // Any style but Neon: the bar's own background, cut to the outline (ui/obsidian.css reads --ob-path). The sculpted
  // outline also shapes the moving light of ui/liquid.css: a sharp ring for its edge and a soft one for the refraction.
  const cut = geo && geo.width > 0 && (sculpted || !neon) ? outline(geo, 0) : null;
  useLayoutEffect(() => {
    const nav = here.current?.parentElement;
    if (!nav || !cut || !geo) return;
    const ring = (width: number, blur: number) =>
      `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${geo.width} ${geo.height}' width='${geo.width}' height='${geo.height}'>${blur ? `<filter id='b' x='-10%' y='-50%' width='120%' height='200%'><feGaussianBlur stdDeviation='${blur}'/></filter>` : ""}<path d='${cut}' fill='none' stroke='#000' stroke-width='${width}'${blur ? " filter='url(#b)'" : ""}/></svg>`)}")`;
    nav.style.setProperty("--ob-path", `path("${cut}")`);
    nav.style.setProperty("--ob-ring", ring(3.2, 0));
    nav.style.setProperty("--ob-band", ring(22, 4));
    return () => {
      for (const k of ["--ob-path", "--ob-ring", "--ob-band"]) nav.style.removeProperty(k);
    };
  }, [cut]);
  return (
    <>
      <span ref={here} hidden className="nx-ob-probe" />
      {geo && geo.width > 0 && (neon ? <ObsidianArt geo={geo} tone={tone} light={light} wall={wall} /> : sculpted && <GlassEdge geo={geo} finish={finish} />)}
    </>
  );
}

const outline = (geo: ObsidianGeo, at: number) =>
  geo.vertical
    ? barPath(at, at, geo.height, levels(geo.width, [], 0), geo.radius)
    : barPath(at, at, geo.height, levels(geo.width, geo.raised, geo.inset ?? insetFor(geo.height)), geo.radius);

/**
 * Lit edge of each minimal finish (ui/minimal.css): where its light sits along the outline. Offsets along the gradient,
 * colour (a CSS colour or variable) and opacity; the direction is in the first item.
 */
const EDGES: Partial<Record<GlassId, { to: [number, number]; stops: Array<[number, string, number]> }>> = {
  clear: { to: [1, 1], stops: [[0, "#fff", 1], [0.1, "#fff", 0.5], [0.4, "#cfe8ff", 0.16], [0.8, "#fff", 0.16], [1, "#dff0ff", 0.8]] },
  frost: { to: [0, 1], stops: [[0, "#fff", 0.65], [0.6, "#fff", 0.2], [1, "#fff", 0.3]] },
  reflect: { to: [1, 0], stops: [[0, "#a9ccff", 1], [0.35, "#5a82ff", 0.45], [0.65, "#785aff", 0.4], [1, "#c9a3ff", 1]] },
  dew: { to: [1, 1], stops: [[0, "#fff", 0.95], [0.12, "#fff", 0.35], [0.35, "#fff", 0.14], [0.7, "#fff", 0.14], [0.9, "#fff", 0.5], [1, "#fff", 0.9]] },
  onyx: { to: [1, 0], stops: [[0, "#fff", 0.07], [0.28, "#ffc480", 0.1], [0.42, "#ffe2b8", 0.7], [0.5, "#fff", 1], [0.58, "#ffe2b8", 0.7], [0.72, "#ffc480", 0.1], [1, "#fff", 0.07]] },
  opal: { to: [1, 0], stops: [[0, "#7fdcff", 1], [0.02, "#a99bff", 1], [0.05, "#ff9ec4", 0.8], [0.12, "#fff", 0.2], [0.88, "#fff", 0.2], [0.95, "#7fdcff", 0.9], [0.98, "#b79bff", 1], [1, "#ffd9a0", 1]] },
  agate: { to: [0, 1], stops: [[0, "var(--m-claro)", 1], [0.3, "var(--m-c)", 0.6], [1, "var(--m-c)", 0.3]] },
};

/**
 * mockups-estilos-logo · Ónix Eclipse: its half moon rises behind what plays (the player), not in the middle of the bar;
 * narrower than the bar-wide one. Without a player it stays centred.
 */
function centred(edge: (typeof EDGES)[GlassId], finish: GlassId, geo: ObsidianGeo) {
  if (!edge || finish !== "onyx" || !geo.media || geo.vertical || !geo.width) return edge;
  const f = (geo.media.from + geo.media.to) / 2 / geo.width;
  return { ...edge, stops: edge.stops.map(([at, c, o]) => [Math.min(1, Math.max(0, f + (at - 0.5) * 0.55)), c, o] as [number, string, number]) };
}

/** Edge of the sculpted bar in any style but Neon: one line in the colours of that style. `body` also fills it (thumbnail). */
export function GlassEdge({ geo, body = false, finish }: { geo: ObsidianGeo; body?: boolean; finish?: GlassId }) {
  const id = "ob" + useId().replace(/[^\w]/g, "");
  const W = geo.width + 2 * BLEED, H = geo.height + 2 * BLEED, path = outline(geo, BLEED);
  const edge = finish ? centred(EDGES[finish], finish, geo) : undefined;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden focusable={false} className="nx-ob nx-ob-edge nx-ob-glass" data-finish={edge ? finish : undefined}>
      <clipPath id={id}><path d={path} /></clipPath>
      {edge && (
        <linearGradient id={id + "edge"} x1="0" y1="0" x2={edge.to[0]} y2={edge.to[1]}>
          {edge.stops.map(([at, color, opacity], i) => <stop key={i} offset={at} style={{ stopColor: color, stopOpacity: opacity }} />)}
        </linearGradient>
      )}
      {body && <path className="nx-ob-fill" d={path} />}
      <g clipPath={`url(#${id})`} fill="none">
        <path className="nx-ob-shine" d={path} transform="translate(0 1)" strokeWidth="2" />
        <path className="nx-ob-line" d={path} strokeWidth="2" style={edge ? { stroke: `url(#${id}edge)` } : undefined} />
      </g>
    </svg>
  );
}

type Stop = [at: number, color: string, opacity?: number];

/** The drawing itself, from a geometry: the bar and its thumbnail in Apariencia use the same one. */
export function ObsidianArt({ geo, tone, light, wall }: { geo: ObsidianGeo; tone: ObsidianTone; light?: string; wall?: WallColors }) {
  const id = "ob" + useId().replace(/[^\w]/g, "");
  const { width, height, vertical: v } = geo;
  const night = tone === "neon";
  const W = width + 2 * BLEED, H = height + 2 * BLEED;
  const x0 = BLEED, x1 = BLEED + width, y0 = BLEED, y1 = BLEED + height;
  const path = outline(geo, BLEED);
  const url = (name: string) => `url(#${id}${name})`;
  // The bar's long axis: x in a horizontal bar, y in a vertical one.
  const long = v ? height : width;
  const at = (p: number) => BLEED + p;
  const along = (a: number, b: number) => (v ? { x1: 0, x2: 0, y1: a, y2: b } : { x1: a, x2: b, y1: 0, y2: 0 });
  const line = (name: string, stops: Stop[]) => {
    const sorted = stops.map(([p, c, o = 1]) => [Math.min(1, Math.max(0, p / long)), c, o] as const).sort((a, b) => a[0] - b[0]);
    return (
      <linearGradient id={id + name} gradientUnits="userSpaceOnUse" {...along(at(0), at(long))}>
        {sorted.map(([p, c, o], i) => <stop key={i} offset={p} stopColor={c} stopOpacity={o} />)}
      </linearGradient>
    );
  };
  const spot = (name: string, p: number | null, color: string, reach: number, strength: number) =>
    p === null ? null : (
      <linearGradient id={id + name} gradientUnits="userSpaceOnUse" {...along(at(p - reach), at(p + reach))}>
        <stop offset="0" stopColor={color} stopOpacity="0" />
        <stop offset=".3" stopColor={color} stopOpacity={0.9 * strength} />
        <stop offset=".5" stopColor="#f2fbff" stopOpacity={strength} />
        <stop offset=".7" stopColor={color} stopOpacity={0.9 * strength} />
        <stop offset="1" stopColor={color} stopOpacity="0" />
      </linearGradient>
    );
  // mockups-gif-adaptativo · with the wallpaper's colours the same drawing uses its two vivid colours and its tint.
  const ac = wall?.accent ?? null, ac2 = wall?.accent2 ?? ac;
  const cyan = ac ?? "#58e1ff", violet = ac2 ?? "#9a6bff", blue = ac && ac2 ? mixHex(ac, ac2, 0.35) : "#4c8dff";
  const tintOf = (own: string, mixed: () => string) => (ac && ac2 ? mixed() : own);
  const rim: Stop[] = [
    [0, tintOf("#b6f6ff", () => mixHex(cyan, "#ffffff", 0.55))], [Math.min(60, long * 0.08), cyan], [Math.min((geo.start ?? 0) + 260, long * 0.36), blue, 0.95], [long * 0.44, tintOf("#6f8dff", () => mixHex(cyan, violet, 0.5)), night ? 0.85 : 0.8],
    [geo.media?.from ?? long * 0.6, tintOf("#8a7bff", () => mixHex(cyan, violet, 0.7)), 0.95], [geo.media?.to ?? long * 0.74, violet], [long - Math.min(130, long * 0.16), tintOf("#b47bff", () => violet)], [long - Math.min(30, long * 0.05), tintOf("#ff8fd6", () => mixHex(violet, "#ffffff", 0.3))], [long, tintOf("#ffa6dc", () => mixHex(violet, "#ffffff", 0.45))],
  ];
  const body = wall
    ? [mixHex(wall.tint2, cyan, 0.22), wall.tint2, wall.tint, mixHex(wall.tint, violet, 0.14), mixHex(wall.tint2, violet, 0.3)]
    : night ? ["#103a78", "#0b1d50", "#080f30", "#170f48", "#34166a"] : ["#17447c", "#15285a", "#121b42", "#241c5c", "#452a7c"];
  const mediaAt = geo.media && light ? geo.media.from + Math.min(120, (geo.media.to - geo.media.from) / 2) : null;
  const spots = [
    { n: "s", p: geo.start, c: cyan, r: 130, o: 1 },
    { n: "m", p: mediaAt, c: light ?? violet, r: 210, o: 1 },
    { n: "c", p: geo.clock === null ? null : geo.clock - 12, c: ac2 ?? "#b27bff", r: 66, o: 0.9 },
    { n: "a", p: geo.active, c: cyan, r: 46, o: 1 },
  ].filter((s) => s.p !== null);
  const across = v ? { x1: x0, x2: x1, y1: 0, y2: 0 } : { x1: 0, x2: 0, y1: y0, y2: y1 };
  const fold = Math.min(860, width * 0.5);
  const whole = { x: 0, y: 0, width: W, height: H };
  const svg = { xmlns: "http://www.w3.org/2000/svg", viewBox: `0 0 ${W} ${H}`, width: W, height: H, "aria-hidden": true, focusable: false } as const;
  const stroke = (paint: string, w: number, opacity: number, blur?: string) => <path d={path} fill="none" stroke={url(paint)} strokeWidth={w} opacity={opacity} filter={blur && url(blur)} />;
  return (
    <>
      <svg {...svg} className="nx-ob nx-ob-body">
        <defs>
          <clipPath id={id + "clip"}><path d={path} /></clipPath>
          <linearGradient id={id + "fill"} gradientUnits="userSpaceOnUse" x1={x0} y1={y0} x2={x1} y2={y1 + 40}>
            {body.map((c, i) => (
              <stop key={i} offset={[0, 0.22, 0.5, 0.78, 1][i]} stopColor={c} />
            ))}
          </linearGradient>
          <linearGradient id={id + "volume"} x1="0" y1="0" x2={v ? 1 : 0} y2={v ? 0 : 1}>
            <stop offset="0" stopColor="#b9d4ff" stopOpacity=".16" /><stop offset=".45" stopColor="#b9d4ff" stopOpacity="0" /><stop offset="1" stopColor="#01030f" stopOpacity=".34" />
          </linearGradient>
          <linearGradient id={id + "low"} gradientUnits="userSpaceOnUse" {...across}><stop offset=".42" stopColor="#000" /><stop offset=".95" stopColor="#fff" /></linearGradient>
          <linearGradient id={id + "high"} gradientUnits="userSpaceOnUse" {...across}><stop offset="0" stopColor="#fff" /><stop offset=".5" stopColor="#000" /></linearGradient>
          <mask id={id + "lowm"} maskUnits="userSpaceOnUse" {...whole}><rect {...whole} fill={url("low")} /></mask>
          <mask id={id + "highm"} maskUnits="userSpaceOnUse" {...whole}><rect {...whole} fill={url("high")} /></mask>
          <linearGradient id={id + "gleam"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#eaf3ff" stopOpacity=".2" /><stop offset="1" stopColor="#eaf3ff" stopOpacity=".035" /></linearGradient>
          <linearGradient id={id + "calm"}><stop offset="0" stopColor="#140c3a" stopOpacity="0" /><stop offset=".4" stopColor="#140c3a" stopOpacity=".58" /><stop offset=".82" stopColor="#1e1048" stopOpacity=".58" /><stop offset="1" stopColor="#1e1048" stopOpacity=".05" /></linearGradient>
          {line("rim", rim)}
          {spots.map((s) => <g key={s.n}>{spot("spot" + s.n, s.p, s.c, s.r, s.o)}</g>)}
          <filter id={id + "shade"} filterUnits="userSpaceOnUse" {...whole}><feGaussianBlur stdDeviation="3.2" /></filter>
          <filter id={id + "glow"} filterUnits="userSpaceOnUse" {...whole}><feGaussianBlur stdDeviation="6" /></filter>
          <filter id={id + "soft"} filterUnits="userSpaceOnUse" {...whole}><feGaussianBlur stdDeviation="1.6" /></filter>
          {/* Neon Aurora (ADR-027): the same drawing in the colours of an aurora, cyan-blue turned green-teal. Fixed, never animated. */}
          {!night && !wall && (
            <filter id={id + "aurora"} filterUnits="userSpaceOnUse" {...whole} colorInterpolationFilters="sRGB">
              <feColorMatrix type="hueRotate" values="-52" />
              <feColorMatrix type="saturate" values="1.2" />
              <feComponentTransfer><feFuncR type="linear" slope="1.04" /><feFuncG type="linear" slope="1.04" /><feFuncB type="linear" slope="1.04" /></feComponentTransfer>
            </filter>
          )}
        </defs>
        <g filter={night || wall ? undefined : url("aurora")}>
        <path d={path} transform="translate(0 3)" fill={night ? "#000" : "#1a2340"} opacity={night ? 0.6 : 0.42} filter={url("shade")} />
        <path d={path} fill={url("fill")} opacity={night ? 0.8 : 0.86} />
        <path d={path} fill={url("volume")} />
        <g clipPath={url("clip")}>
          {!v && (
            <>
              <image href={FOLD_LEFT} x={x0} y={y0} width={fold} height={height} preserveAspectRatio="none" opacity={night ? 0.95 : 0.86} />
              <image href={FOLD_RIGHT} x={x1 - fold} y={y0} width={fold} height={height} preserveAspectRatio="none" opacity={night ? 0.95 : 0.86} />
              {geo.clock !== null && <rect x={at(geo.clock) - 60} y={y0} width={Math.max(0, x1 - at(geo.clock) + 60)} height={height} fill={url("calm")} />}
              <path
                d={`M${x0} ${y0}H${x1}V${y0 + height * 0.2}C${x0 + width * 0.78} ${y0 + height * 0.5} ${x0 + width * 0.6} ${y0 + height * 0.3} ${x0 + width * 0.42} ${y0 + height * 0.36}S${x0 + width * 0.12} ${y0 + height * 0.62} ${x0} ${y0 + height * 0.44}Z`}
                fill={url("gleam")} opacity=".55"
              />
            </>
          )}
          <g mask={url("lowm")}>
            {stroke("rim", 14, 0.6, "glow")}
            {geo.active !== null && stroke("spota", 16, 0.8, "glow")}
          </g>
          {stroke("rim", 10, 0.34, "glow")}
          <g mask={url("highm")}><path d={path} fill="none" stroke="#dfeaff" strokeWidth="4" filter={url("soft")} opacity=".2" /></g>
        </g>
        </g>
      </svg>
      <svg {...svg} className="nx-ob nx-ob-edge">
        <g clipPath={url("clip")} filter={night ? undefined : url("aurora")}>
          <g mask={url("lowm")}>
            {spots.filter((s) => s.n !== "a").map((s) => <g key={s.n}>{stroke("spot" + s.n, 14, 0.6, "glow")}</g>)}
          </g>
          <path d={path} fill="none" stroke="#02040a" strokeWidth="6" opacity=".22" />
          {stroke("rim", 4, night ? 0.82 : 0.88)}
          <g mask={url("lowm")}>
            {stroke("rim", 4, 1)}
            {spots.map((s) => <g key={s.n}>{stroke("spot" + s.n, 5, 1)}</g>)}
          </g>
        </g>
      </svg>
    </>
  );
}
