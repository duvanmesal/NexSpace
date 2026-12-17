/**
 * NexDock Obsidian · geometry of the sculpted bar. Pure: no DOM, testable with `node --test`.
 *
 * The bar keeps its full thickness around Start and the player and is a little slimmer everywhere else; smooth ramps
 * join both levels. The outline follows the modules where they really are, so it adapts to any order, size or
 * missing module.
 */
export interface Span {
  from: number;
  to: number;
}
export interface Level extends Span {
  inset: number;
}
/** Length of the ramp between two levels (px). */
export const RAMP = 34;

/** How much slimmer the bar is between its raised parts. */
export const insetFor = (height: number) => Math.round(Math.min(7, Math.max(3, height * 0.094)));

/**
 * Splits the bar [0, length] into levels: 0 under the raised spans, `inset` elsewhere. Raised spans closer than a
 * ramp to an end reach it, those closer than two ramps to each other merge, and those too short for a ramp vanish.
 */
export function levels(length: number, raised: readonly Span[], inset: number, ramp = RAMP): Level[] {
  const spans: Span[] = [];
  for (const s of [...raised].sort((a, b) => a.from - b.from)) {
    const from = s.from < ramp * 1.5 ? 0 : s.from;
    const to = s.to > length - ramp * 1.5 ? length : Math.min(s.to, length);
    if (!(to - from >= ramp * 1.2)) continue;
    const last = spans[spans.length - 1];
    if (last && from - last.to < ramp * 2) last.to = Math.max(last.to, to);
    else spans.push({ from, to });
  }
  const out: Level[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.from > at) out.push({ from: at, to: s.from, inset });
    out.push({ ...s, inset: 0 });
    at = s.to;
  }
  if (at < length) out.push({ from: at, to: length, inset: out.length ? inset : 0 });
  return out;
}

/** Closed SVG path of the bar: `levels` along x, rounded ends of `radius` (at most half of each end's thickness). */
export function barPath(x: number, y: number, height: number, parts: readonly Level[], radius: number, ramp = RAMP): string {
  if (!parts.length) return "";
  const n = (v: number) => +v.toFixed(2);
  const first = parts[0], last = parts[parts.length - 1];
  const top = (l: Level) => n(y + l.inset), bottom = (l: Level) => n(y + height - l.inset);
  const round = (l: Level) => Math.max(0, Math.min(radius, height / 2 - l.inset, (l.to - l.from) / 2));
  const a = round(first), b = round(last), x0 = x + first.from, x1 = x + last.to;
  let d = `M${n(x0 + a)} ${top(first)}`;
  for (let i = 0; i < parts.length - 1; i++) {
    const e = x + parts[i].to;
    d += `L${n(e - ramp / 2)} ${top(parts[i])}C${n(e)} ${top(parts[i])} ${n(e)} ${top(parts[i + 1])} ${n(e + ramp / 2)} ${top(parts[i + 1])}`;
  }
  d += `L${n(x1 - b)} ${top(last)}A${n(b)} ${n(b)} 0 0 1 ${n(x1)} ${n(y + last.inset + b)}L${n(x1)} ${n(y + height - last.inset - b)}A${n(b)} ${n(b)} 0 0 1 ${n(x1 - b)} ${bottom(last)}`;
  for (let i = parts.length - 1; i > 0; i--) {
    const e = x + parts[i].from;
    d += `L${n(e + ramp / 2)} ${bottom(parts[i])}C${n(e)} ${bottom(parts[i])} ${n(e)} ${bottom(parts[i - 1])} ${n(e - ramp / 2)} ${bottom(parts[i - 1])}`;
  }
  return d + `L${n(x0 + a)} ${bottom(first)}A${n(a)} ${n(a)} 0 0 1 ${n(x0)} ${n(y + height - first.inset - a)}L${n(x0)} ${n(y + first.inset + a)}A${n(a)} ${n(a)} 0 0 1 ${n(x0 + a)} ${top(first)}Z`;
}

/**
 * Light the cover throws on the edge below it: its most colourful tone, brightened. A grey cover gives a neutral
 * blue-white. `rgba` is image data (4 bytes per pixel).
 */
export function coverTone(rgba: ArrayLike<number>): string {
  let r = 0, g = 0, b = 0, total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const max = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]), min = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    const weight = max < 40 ? 0 : (((max - min) / max) ** 2 * max) / 255;
    r += rgba[i] * weight;
    g += rgba[i + 1] * weight;
    b += rgba[i + 2] * weight;
    total += weight;
  }
  if (!total || total / (rgba.length / 4) < 0.02) return "#cfdcff";
  const k = 255 / Math.max(r, g, b);
  // Never fully saturated: a fifth of white keeps it light, not paint.
  const hex = (v: number) => Math.round(v * k * 0.8 + 51).toString(16).padStart(2, "0");
  return "#" + hex(r) + hex(g) + hex(b);
}

/**
 * Points of the bar's outline (an absolute M/L/C/A/Z path from engine/obsidian.ts `barPath`): curves split in 12 and
 * arcs taken as straight lines (they are the round ends, where the water is still).
 */
export function flatten(d: string): [number, number][] {
  const tok = d.match(/[MLCAZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const out: [number, number][] = [];
  let i = 0, cmd = "", x = 0, y = 0;
  const num = () => parseFloat(tok[i++]);
  while (i < tok.length) {
    if (/^[a-z]$/i.test(tok[i])) {
      cmd = tok[i++].toUpperCase();
      if (cmd === "Z" && out.length) out.push(out[0]);
      continue;
    }
    if (cmd === "M" || cmd === "L") {
      x = num();
      y = num();
      out.push([x, y]);
    } else if (cmd === "C") {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
      for (let k = 1; k <= 12; k++) {
        const u = k / 12, v = 1 - u;
        out.push([v * v * v * x + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3, v * v * v * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3]);
      }
      x = x3;
      y = y3;
    } else if (cmd === "A") {
      i += 5; // radii, rotation and flags
      x = num();
      y = num();
      out.push([x, y]);
    } else i++;
  }
  return out;
}
