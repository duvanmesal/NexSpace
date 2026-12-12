import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { WindowInfo } from "../engine/taskbar";

/** NexDock Taskbar 1.0 · live data pushed by the native agent through the host (`nx-taskbar` events). */
export type MediaState =
  | { state: "loading" | "none" | "unavailable" }
  | {
      state: "session";
      status: "playing" | "paused" | "stopped" | "other";
      title: string;
      artist: string;
      source: string;
      art: string | null;
      can: { play: boolean; pause: boolean; toggle: boolean; next: boolean; previous: boolean };
    };
export interface SystemState {
  battery: { state?: "present" | "none" | "unknown" | "error"; present: boolean; plugged: boolean | null; charging: boolean; percent: number | null; error?: boolean };
  network: { state: "internet" | "constrained" | "local" | "disconnected" | "unknown"; kind: "wifi" | "cellular" | "ethernet" | null; bars: number | null };
  volume: { available: false } | { available: true; level: number; muted: boolean };
}
/** Real use of the computer, only while the widget is on the bar. */
export interface StatsState {
  cpu: number;
  memory: number;
  usedGb: number;
  totalGb: number;
}
export interface TaskbarData {
  /** "starting" until the first window list, "stopped" if the agent ended (providers unavailable). */
  agent: "starting" | "running" | "stopped";
  windows: WindowInfo[];
  media: MediaState;
  system: SystemState | null;
  stats: StatsState | null;
  images: Record<string, string>;
  /** Bumped when the time zone or regional format changes, so the clock rebuilds its formatter. */
  clockEpoch: number;
}

const initial: TaskbarData = { agent: "starting", windows: [], media: { state: "loading" }, system: null, stats: null, images: {}, clockEpoch: 0 };

export const taskbarCall = (op: string, args: { id?: string; path?: string; action?: string; value?: number } = {}) =>
  invoke("taskbar", { op, ...args });

function reduce(d: TaskbarData, m: any): TaskbarData {
  switch (m?.t) {
    case "windows":
      return { ...d, agent: "running", windows: Array.isArray(m.items) ? m.items : [] };
    case "art":
      // Only the cover on screen is kept: they are large and every song brings another one.
      return typeof m.data === "string" ? { ...d, images: { ...Object.fromEntries(Object.entries(d.images).filter(([k]) => !k.startsWith("art:"))), ["art:" + m.key]: m.data } } : d;
    case "stats":
      return { ...d, stats: m as StatsState };
    case "icon":
      return typeof m.data === "string" ? { ...d, images: { ...d.images, [m.t + ":" + m.key]: m.data } } : d;
    case "media":
      return { ...d, media: m.state === "session" ? (m as MediaState) : { state: m.state === "unavailable" ? "unavailable" : "none" } };
    case "system":
      return { ...d, system: m as SystemState };
    case "clock":
      return { ...d, clockEpoch: d.clockEpoch + 1 };
    case "agent":
      return m.state === "stopped" ? { ...d, agent: "stopped", media: { state: "unavailable" } } : d;
    default:
      return d;
  }
}

export function useTaskbar(enabled = true): TaskbarData {
  const [data, setData] = useState(initial);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const on = (e: Event) => live && setData((d) => reduce(d, (e as CustomEvent).detail));
    window.addEventListener("nx-taskbar", on);
    taskbarCall("snapshot")
      .then((s: any) => {
        if (!live || !s) return;
        setData((d) => {
          let next = { ...d, images: { ...d.images, ...(s.images ?? {}) } };
          for (const k of ["windows", "media", "system"]) if (s[k]) next = reduce(next, s[k]);
          if (s.agent === "stopped") next = reduce(next, { t: "agent", state: "stopped" });
          return next;
        });
      })
      .catch(() => {});
    return () => {
      live = false;
      window.removeEventListener("nx-taskbar", on);
    };
  }, [enabled]);
  return data;
}

/** Payload for the shared dock panel (calendar, windows of an app, search, menu). */
export const PANEL_KEY = "nx-dockpanel";
export type PanelPayload =
  | { kind: "calendar" }
  | { kind: "system" }
  | { kind: "search"; query?: string }
  | { kind: "windows"; app: string }
  | { kind: "menu"; app: string };
export function openPanel(payload: PanelPayload, anchor: number) {
  // `at` is the click time: the panel records when its first frame is painted (latency measurements).
  const text = JSON.stringify({ ...payload, at: Date.now() });
  localStorage.setItem(PANEL_KEY, text);
  return invoke("surface", { op: "dockpanel", category: payload.kind, anchor, payload: text });
}
