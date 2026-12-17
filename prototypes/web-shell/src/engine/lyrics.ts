/**
 * reproductor-v4 (approved 2026-12-13) · Synced lyrics in the player widget: which line is sung now, how many of its
 * words are already lit, and where the song is between two reports from Windows. Pure, so it is tested without a
 * player. The lines come from NexCore (a .lrc file of the user's folder or, if chosen, LRCLIB).
 */

/** [seconds, text]; an empty text is an instrumental pause. */
export type LyricLine = [number, string];

export type LyricsState =
  | { state: "none" | "loading" | "instrumental" | "error"; key: string; source?: "lrc" | "lrclib" }
  | { state: "synced"; key: string; source: "lrc" | "lrclib"; lines: LyricLine[] }
  | { state: "plain"; key: string; source: "lrc" | "lrclib"; text: string };

/** What Windows last said about the position (NexCore «timeline» message). */
export interface Timeline {
  /** Seconds into the song when it was reported. */
  position: number;
  length: number;
  /** Unix ms of that report. */
  at: number;
  rate: number;
  playing: boolean;
}

/** Key of a song for its lyrics: title and artist (the same NexCore uses). */
export const songKey = (title: string, artist: string) => `${title}\u0001${artist}`;

/**
 * Where the song is now. Players only report the position on play, pause and seek, so it moves on with the clock
 * while playing (at the reported speed), never past the end and never backwards past zero.
 */
export function positionAt(t: Timeline | null, now: number): number {
  if (!t) return 0;
  const run = t.playing ? Math.max(0, (now - t.at) / 1000) * (t.rate > 0 && t.rate < 8 ? t.rate : 1) : 0;
  const p = t.position + run;
  return Math.max(0, t.length > 0 ? Math.min(t.length, p) : p);
}

/** Index of the line sung at `time` (-1 before the first one). */
export function lineAt(lines: LyricLine[], time: number): number {
  let lo = 0, hi = lines.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid][0] <= time) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * How many words of a line are lit at `time`. A .lrc only times lines, so the words share the line's time in
 * proportion to their length and finish a little before the next line (80 %), as a singer usually does.
 */
export function wordsLit(text: string, start: number, end: number, time: number): number {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length || time < start) return 0;
  const span = Math.max(0.4, (end - start) * 0.8);
  const total = words.reduce((s, w) => s + w.length + 1, 0);
  let acc = 0, lit = 0;
  for (const w of words) {
    if (start + (acc / total) * span <= time) lit++;
    acc += w.length + 1;
  }
  return lit;
}

/** End of line `i`: the start of the next one, or a few seconds later for the last. */
export const lineEnd = (lines: LyricLine[], i: number, length = 0) =>
  i + 1 < lines.length ? lines[i + 1][0] : Math.max(lines[i][0] + 4, length || 0);
