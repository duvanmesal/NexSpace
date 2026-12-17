import { fold } from "./text.ts";

/** One line of the common log (plan R1/R2, src-tauri/src/logs.rs). */
export interface LogLine {
  t: string;
  lvl: LogLevel;
  src: string;
  ev: string;
  msg: string;
  data?: unknown;
  session: string;
  n?: number;
  lost?: number;
}
export type LogLevel = "error" | "warn" | "info" | "debug";
export type LogPart = "host" | "core" | "taskbar" | "ui";

export const LEVELS: { id: LogLevel; name: string; short: string }[] = [
  { id: "error", name: "Errores", short: "Error" },
  { id: "warn", name: "Avisos", short: "Aviso" },
  { id: "info", name: "Información", short: "Info" },
  { id: "debug", name: "Detalle", short: "Detalle" },
];
export const PARTS: { id: LogPart; name: string }[] = [
  { id: "host", name: "Ventanas" },
  { id: "core", name: "NexCore" },
  { id: "taskbar", name: "Barra" },
  { id: "ui", name: "Interfaz" },
];

export function partOf(src: string): LogPart {
  if (src.startsWith("ui:")) return "ui";
  return src === "core" || src === "taskbar" ? src : "host";
}

/** Lines as the host sends them; anything that is not a valid line is skipped. */
export function parseLines(texts: string[]): LogLine[] {
  const out: LogLine[] = [];
  for (const text of texts) {
    try {
      const v = JSON.parse(text);
      if (v && typeof v.t === "string" && ["error", "warn", "info", "debug"].includes(v.lvl) && typeof v.ev === "string")
        out.push({ ...v, src: String(v.src ?? "host"), msg: String(v.msg ?? ""), session: String(v.session ?? "") });
    } catch {
      /* a cut line at the end of a file */
    }
  }
  return out;
}

export const lineKey = (l: LogLine) => (l.n === undefined ? `${l.session}|${l.t}|${l.ev}|${l.msg}` : `${l.session}|${l.n}`);

/** Adds new lines (oldest first) without repeating any and keeps at most `cap`, dropping the oldest. */
export function mergeLines(have: LogLine[], incoming: LogLine[], cap = 10000): LogLine[] {
  if (!incoming.length) return have;
  const seen = new Set(have.slice(-incoming.length - 200).map(lineKey));
  const fresh = incoming.filter((l) => {
    const k = lineKey(l);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!fresh.length) return have;
  const all = have.concat(fresh);
  return all.length > cap ? all.slice(all.length - cap) : all;
}

export interface LogFilter {
  levels: ReadonlySet<LogLevel>;
  parts: ReadonlySet<LogPart>;
  text: string;
}

export function filterLines(lines: LogLine[], f: LogFilter): LogLine[] {
  const q = fold(f.text.trim());
  return lines.filter(
    (l) =>
      f.levels.has(l.lvl) &&
      f.parts.has(partOf(l.src)) &&
      (!q || fold(`${l.ev} ${l.msg} ${l.src} ${l.data === undefined ? "" : JSON.stringify(l.data)}`).includes(q)),
  );
}

/** Local hour with milliseconds, for the list. */
export function clock(t: string): string {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return t;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

/** The text copied: one line per event, readable in a message or an issue. */
export function lineText(l: LogLine): string {
  const level = LEVELS.find((x) => x.id === l.lvl)?.short ?? l.lvl;
  const data = l.data === undefined ? "" : " " + JSON.stringify(l.data);
  const lost = l.lost ? ` (antes se perdieron ${l.lost} líneas)` : "";
  return `${l.t} ${level} ${l.src} ${l.ev}${l.msg ? " · " + l.msg : ""}${data}${lost}`;
}
