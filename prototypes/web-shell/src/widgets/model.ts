/** widgets-v2 · lógica pura de los widgets (probada en model.test.ts). */

export type DeskKind = "clock" | "timer" | "stats" | "links" | "note";
export const DESK_KINDS: DeskKind[] = ["clock", "timer", "stats", "links", "note"];

/** `widget-clock` → `clock`; cualquier otra ventana → null. */
export function deskKindOf(label: string): DeskKind | null {
  const k = label.startsWith("widget-") ? label.slice(7) : "";
  return (DESK_KINDS as string[]).includes(k) ? (k as DeskKind) : null;
}

/** La hora en grande (24 h o 12 h según Windows) y la fecha larga, en español. */
export function formatClock(now: Date, locale?: string) {
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(now);
  const date = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long" }).format(now);
  return { time, date };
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
