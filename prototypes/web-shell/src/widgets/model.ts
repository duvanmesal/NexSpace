/** widgets-v2 · lógica pura de los widgets (probada en model.test.ts). */

export type DeskKind = "clock" | "timer" | "stats" | "links" | "note";
export const DESK_KINDS: DeskKind[] = ["clock", "timer", "stats", "links", "note"];

/** `widget-clock` → `clock`; cualquier otra ventana → null. */
export function deskKindOf(label: string): DeskKind | null {
  const k = label.startsWith("widget-") ? label.slice(7) : "";
  return (DESK_KINDS as string[]).includes(k) ? (k as DeskKind) : null;
}

/**
 * La hora (24 h o 12 h según Windows) y la fecha en español. `half` es el «p. m.» aparte, para dibujarlo pequeño.
 */
export function formatClock(now: Date, locale?: string) {
  const parts = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).formatToParts(now);
  const half = parts.find((p) => p.type === "dayPeriod")?.value ?? "";
  const time = parts.filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim();
  const es = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es", o).format(now);
  return {
    time, half,
    date: es({ weekday: "long", day: "numeric", month: "long" }),
    weekday: es({ weekday: "long" }),
    day: es({ day: "numeric", month: "long" }),
    short: es({ weekday: "short", day: "numeric" }).replace(",", ""),
    brief: es({ weekday: "short", day: "numeric", month: "long" }),
  };
}

/** Horas transcurridas del día, 0..24. */
export const dayHours = (now: Date) => now.getHours() + now.getMinutes() / 60;
/** ADR-034 · la curva del día: 0 a medianoche, 1 a mediodía, 0 a medianoche. */
export const dayCurve = (hours: number) => (1 - Math.cos((hours / 24) * 2 * Math.PI)) / 2;

/** Las casillas del mes: lunes primero, con huecos (null) hasta el día 1. */
export function monthCells(now: Date): (number | null)[] {
  const y = now.getFullYear(), m = now.getMonth();
  const before = (new Date(y, m, 1).getDay() + 6) % 7;
  return [...Array<null>(before).fill(null), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => i + 1)];
}

/** Reloj de agujas: el lado donde cabe la fecha sin que la tape una aguja (la derecha, si está libre). */
export function freeSide(now: Date): "right" | "left" | "bottom" | "top" {
  const minute = now.getMinutes() * 6, hour = ((now.getHours() % 12) + now.getMinutes() / 60) * 30;
  const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const sides = [["right", 90], ["left", 270], ["bottom", 180], ["top", 0]] as const;
  return sides.find(([, at]) => gap(at, minute) > 36 && gap(at, hour) > 36)?.[0] ?? "right";
}

export type TimerPhase = "work" | "break" | "long";
export interface TimerState {
  phase: TimerPhase;
  /** Ronda de enfoque, 1..4. */
  round: number;
  running: boolean;
  /** Milisegundos que quedan cuando está en pausa. */
  left: number;
  total: number;
  /** Cuándo termina mientras corre (ms de época). */
  endsAt: number;
}
const BREAK = 5 * 60000;
const LONG = 15 * 60000;

/**
 * Un paso del reloj. Al acabar un bloque de enfoque empieza solo el descanso (largo tras la cuarta ronda); al acabar
 * un descanso, el siguiente bloque queda listo y en pausa, para empezarlo cuando la persona quiera.
 */
export function timerStep(s: TimerState, now: number, minutes: number): TimerState {
  if (!s.running || now < s.endsAt) return s;
  if (s.phase === "work") {
    const total = s.round >= 4 ? LONG : BREAK;
    return { phase: s.round >= 4 ? "long" : "break", round: s.round, running: true, left: total, total, endsAt: now + total };
  }
  const total = minutes * 60000;
  return { phase: "work", round: s.phase === "long" ? 1 : s.round + 1, running: false, left: total, total, endsAt: 0 };
}

/** «Saltar»: el bloque actual termina ya. */
export const timerSkip = (s: TimerState, now: number, minutes: number): TimerState => timerStep({ ...s, running: true, endsAt: now }, now, minutes);

/** ADR-034 · cuánta agua hay en el depósito (0..1): enfocarse lo vacía y descansar lo vuelve a llenar. */
export function tankLevel(phase: TimerPhase, left: number, total: number): number {
  const share = total > 0 ? Math.min(1, Math.max(0, left / total)) : 1;
  return phase === "work" ? share : 1 - share;
}
/** Rondas terminadas (0..4): durante el descanso, la ronda que lo trajo ya cuenta. */
export const roundsDone = (s: Pick<TimerState, "phase" | "round">) => (s.phase === "work" ? s.round - 1 : s.round);

// ───────── Equipo ─────────
export interface Load {
  cpu: number | null;
  memory: { used: number; total: number } | null;
  disk: { free: number; total: number; drive: string } | null;
  top?: { name: string; bytes: number } | null;
}
export type Health = { text: string; about: "memory" | "disk" | "cpu" | null };
const GB = 1024 ** 3;
/** Cuántas lecturas de 2 s caben en el trazo: dos minutos. */
export const CPU_SAMPLES = 60;

/**
 * La frase de Equipo. Avisa cuando queda menos del 10 % de memoria, menos de 10 GB de disco (o del 5 %, si el disco es
 * pequeño) o el procesador lleva 20 s por encima del 90 %.
 */
export function health(load: Load | null, cpu: readonly number[]): Health {
  const { memory, disk } = load ?? {};
  if (memory && memory.total > 0 && memory.used / memory.total >= 0.9) return { text: "Queda poca memoria", about: "memory" };
  if (disk && disk.total > 0 && disk.free < Math.min(10 * GB, disk.total * 0.05)) return { text: `Queda poco espacio en ${disk.drive}`, about: "disk" };
  const last = cpu.slice(-10);
  if (last.length === 10 && last.every((v) => v >= 90)) return { text: "El procesador está al máximo", about: "cpu" };
  return { text: "Todo va bien", about: null };
}
export function gigabytes(bytes: number): string {
  const n = bytes / GB;
  return n.toLocaleString("es", { maximumFractionDigits: n >= 100 ? 0 : 1 });
}
/** Un trazo suave que pasa por todos los puntos. */
export function smooth(p: readonly (readonly [number, number])[]): string {
  if (!p.length) return "";
  const n = (v: number) => v.toFixed(1);
  let d = `M${n(p[0][0])},${n(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c;
    d += `C${n(b[0] + (c[0] - a[0]) / 6)},${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)},${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])},${n(c[1])}`;
  }
  return d;
}

// ───────── Accesos ─────────
/** «Hace 20 min», «Ayer», «12 de dic»: cuándo se abrió algo. */
export function openedAgo(at: number, now: number): string {
  const min = Math.floor(Math.max(0, now - at) / 60000);
  if (min < 1) return "Ahora mismo";
  if (min < 60) return `Hace ${min} min`;
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0 || min < 6 * 60) return `Hace ${Math.floor(min / 60)} h`;
  if (days === 1) return "Ayer";
  if (days < 7) return `Hace ${days} días`;
  return new Intl.DateTimeFormat("es", { day: "numeric", month: "short" }).format(at);
}
/** El último que se abrió de los que hay, o null si todavía no se ha abierto ninguno. */
export function lastOpened<T extends { id: string }>(rows: readonly T[], recent: Record<string, number>): T | null {
  return rows.reduce<T | null>((best, r) => ((recent[r.id] ?? 0) > (best ? recent[best.id] ?? 0 : 0) ? r : best), null);
}
/** La tira y la columna conservan el orden del contenedor; si lo último abierto queda fuera, ocupa el último hueco. */
export function strip<T extends { id: string }>(rows: readonly T[], last: T | null, slots: number): T[] {
  const shown = rows.slice(0, slots);
  return last && shown.length === slots && !shown.includes(last) ? [...shown.slice(0, -1), last] : shown;
}

// ───────── Nota ─────────
export interface NotePage { text: string; at: number }
/** Cuántas notas y cuánto texto en cada una (el host guarda hasta 224 KB: ver MAX_DATA en desk.rs). */
export const MAX_NOTES = 8;
export const MAX_NOTE = 8000;
/** Las notas guardadas. Antes de ADR-034 había una sola (`text`, `at`): pasa a ser la primera. */
export function notesOf(own: Record<string, unknown>): { notes: NotePage[]; page: number } {
  const one = (v: unknown): NotePage[] => {
    const n = v as Partial<NotePage> | null;
    return n && typeof n.text === "string" ? [{ text: n.text.slice(0, MAX_NOTE), at: typeof n.at === "number" ? n.at : 0 }] : [];
  };
  const notes = (Array.isArray(own.notes) ? own.notes.flatMap(one) : one(own)).slice(0, MAX_NOTES);
  if (!notes.length) notes.push({ text: "", at: 0 });
  const page = typeof own.page === "number" && Number.isInteger(own.page) ? Math.min(Math.max(0, own.page), notes.length - 1) : 0;
  return { notes, page };
}
export type NoteLine = { kind: "title" | "text" | "gap"; text: string; line: number } | { kind: "task"; text: string; done: boolean; line: number };
const TASK = /^\s*-\s*(?:\[([ xX])\]\s*)?(.*)$/;
/**
 * Cómo se lee una nota: la primera línea es el título (si hay más y no es una tarea) y las que empiezan por «-» son
 * tareas; «- [x]» es una tarea hecha.
 */
export function readNote(text: string): NoteLine[] {
  const lines = text.replace(/\s+$/, "").split("\n");
  return lines.map((raw, line): NoteLine => {
    const task = TASK.exec(raw);
    if (task && task[2].trim()) return { kind: "task", text: task[2].trim(), done: (task[1] ?? "").toLowerCase() === "x", line };
    if (!raw.trim()) return { kind: "gap", text: "", line };
    return { kind: line === 0 && lines.length > 1 ? "title" : "text", text: raw.trim(), line };
  });
}
/** Marca o desmarca la tarea de esa línea, sin tocar nada más. */
export function toggleTask(text: string, line: number): string {
  const lines = text.split("\n");
  const task = TASK.exec(lines[line] ?? "");
  if (!task) return text;
  lines[line] = `- [${(task[1] ?? "").toLowerCase() === "x" ? " " : "x"}] ${task[2].trim()}`;
  return lines.join("\n");
}
/** Una nota corta y sin tareas se lee en grande. */
export const readsLarge = (text: string) => !text.trim().includes("\n") && text.trim().length <= 60 && !TASK.test(text.trim());
/** Cuándo se guardó: «Guardada ahora», «Guardada hace 2 min», «Guardada ayer». */
export function savedAgo(at: number, now: number): string {
  return at ? ("Guardada " + openedAgo(at, now).replace("Ahora mismo", "ahora").replace(/^[HA]/, (c) => c.toLowerCase())).replace(/ (\d)/, (m, d, i) => (i === 8 ? " el " + d : m)) : "";
}
