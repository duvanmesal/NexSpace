/** Text helpers shared by search UI: accent/case folding that mirrors NexCore, highlighting and shortcuts. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Ranges of `text` to emphasise for the tokens in `query`, merged and sorted. Indexes refer to the original string. */
export function highlightRanges(text: string, query: string): Array<[number, number]> {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  // Folding can change the length (e.g. precomposed vs decomposed); map folded offsets back per original char.
  const map: number[] = [];
  let folded = "";
  for (let i = 0; i < text.length; i++) {
    const piece = fold(text[i]);
    for (let k = 0; k < piece.length; k++) map.push(i);
    folded += piece;
  }
  const raw: Array<[number, number]> = [];
  for (const token of tokens) {
    for (let at = folded.indexOf(token); at >= 0; at = folded.indexOf(token, at + token.length)) {
      raw.push([map[at], map[at + token.length - 1] + 1]);
    }
  }
  raw.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const range of raw) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey?: boolean;
}

/** True when the event is exactly the chord `shortcut` ("Ctrl+Shift+F", "F3"). */
export function matchesShortcut(event: KeyLike, shortcut: string): boolean {
  const parts = shortcut.split("+");
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  return (
    event.key.toUpperCase() === key.toUpperCase() &&
    event.ctrlKey === mods.has("Ctrl") &&
    event.shiftKey === mods.has("Shift") &&
    event.altKey === mods.has("Alt") &&
    !event.metaKey
  );
}

/** Turns a keydown into the stored shortcut format, or null when it is not a usable chord. */
export function shortcutFromEvent(event: KeyLike): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return null;
  const key = /^F([1-9]|1[0-2])$/i.test(event.key) ? event.key.toUpperCase() : /^[a-z0-9]$/i.test(event.key) ? event.key.toUpperCase() : null;
  if (!key) return null;
  const mods = [event.ctrlKey && "Ctrl", event.shiftKey && "Shift", event.altKey && "Alt"].filter(Boolean) as string[];
  if (!mods.length && !key.startsWith("F")) return null;
  return [...mods, key].join("+");
}
