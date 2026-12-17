import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ModuleId } from "../engine/taskbar";

/**
 * What NexDock had to show smaller (or hide) because there was no room, so that «Personalizar NexDock» can say it
 * next to the module instead of the setting seeming to do nothing. Each bar (one per monitor) writes its own entry
 * in the shared localStorage; the settings read them all. The change is also written to the common log.
 */
const PREFIX = "nx-dock-squeezed:";
const me = PREFIX + Math.random().toString(36).slice(2, 10);

export interface Squeezed {
  squeezed: ModuleId[];
  dropped: ModuleId[];
}

let last = "";
export function reportSqueezed(state: Squeezed, detail: Record<string, number>) {
  const key = JSON.stringify(state);
  if (key === last) return;
  const first = last === "";
  last = key;
  if (!state.squeezed.length && !state.dropped.length) localStorage.removeItem(me);
  else localStorage.setItem(me, key);
  if (first && !state.squeezed.length && !state.dropped.length) return;
  const msg = state.squeezed.length || state.dropped.length
    ? `sin sitio: compacto ${state.squeezed.join(",") || "-"}; oculto ${state.dropped.join(",") || "-"}`
    : "todos los módulos con su forma elegida";
  void invoke("log", { lvl: "info", ev: "ui.dock.squeezed", msg, data: { ...state, ...detail } }).catch(() => {});
}
addEventListener("pagehide", () => localStorage.removeItem(me));

function read(): Squeezed {
  const out: Squeezed = { squeezed: [], dropped: [] };
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(PREFIX)) continue;
    try {
      const v = JSON.parse(localStorage.getItem(k) ?? "") as Squeezed;
      for (const id of v.squeezed ?? []) if (!out.squeezed.includes(id)) out.squeezed.push(id);
      for (const id of v.dropped ?? []) if (!out.dropped.includes(id)) out.dropped.push(id);
    } catch {
      localStorage.removeItem(k);
    }
  }
  return out;
}

/** The settings side: what the bars report right now (live, through the storage event). */
export function useSqueezed(): Squeezed {
  const [state, setState] = useState(read);
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith(PREFIX)) setState(read());
    };
    addEventListener("storage", on);
    return () => removeEventListener("storage", on);
  }, []);
  return state;
}

/** The note shown under a module's name, or nothing. */
export function squeezeNote(id: ModuleId, s: Squeezed): string {
  if (s.dropped.includes(id)) return "Oculto en NexDock por falta de espacio";
  if (s.squeezed.includes(id)) return "Compacto en NexDock por falta de espacio";
  return "";
}
