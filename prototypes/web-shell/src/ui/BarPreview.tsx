/**
 * The real NexDock drawn as a preview (welcome, Personalizar NexDock): the bar of each mode by its own component,
 * with example data, scaled to fit. It cannot be used from here and reads nothing from the computer.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Manifest, Ui } from "../bridge";
import { ClassicBar } from "../Dock";
import { Taskbar } from "../taskbar/Taskbar";
import type { TaskbarData } from "../taskbar/useTaskbar";
import { minimalBar, neonBar, normalizeLook, obsidianTone } from "../engine/look";
import { paintPreview } from "./appearance";

/** Example data for the preview of the bar with modules: invented and said so; nothing is read from the computer. */
const example = (name: string, state: { active?: boolean; minimized?: boolean } = {}) =>
  ({ id: name, app: name, name, title: name, icon: null, minimized: false, active: false, launchable: false, ...state });
export const SAMPLE_BAR: TaskbarData = {
  agent: "running",
  windows: [example("Navegador", { active: true }), example("Documento"), example("Correo", { minimized: true })],
  media: { state: "none" },
  timeline: null,
  lyrics: null,
  system: { battery: { present: false, plugged: null, charging: false, percent: null }, network: { state: "internet", kind: "wifi", bars: 3 }, volume: { available: true, level: 40, muted: false } },
  stats: null,
  images: {},
  clockEpoch: 0,
};

export function BarShot({ mode, data, ui, vertical = false, height }: {
  mode: "classic" | "companion";
  data: Manifest;
  ui: Ui;
  /** Draw the bar as it looks on the left edge of the screen. */
  vertical?: boolean;
  /** Fixed height of the stage; the bar is scaled down to fit it (a vertical bar is taller than it is wide). */
  height?: number;
}) {
  const look = useMemo(() => normalizeLook(ui.look, ui), [ui]);
  const stage = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (bar.current) paintPreview(bar.current, ui, look, { kind: "dock" });
  }, [ui, look]);
  useLayoutEffect(() => {
    const box = stage.current, el = bar.current;
    if (!box || !el) return;
    const fit = () => {
      const byWidth = (box.clientWidth - 24) / el.offsetWidth;
      const scale = Math.min(1, byWidth, height ? (height - 24) / el.offsetHeight : Infinity);
      el.style.transform = `translate(-50%, -50%) scale(${scale})`;
      box.style.height = (height ?? Math.round(el.offsetHeight * scale + 20)) + "px";
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    watch.observe(el);
    return () => watch.disconnect();
  }, [height, vertical, mode]);
  // «Extendida» fills the screen: here it would only be the same bar, stretched to the edges of the preview.
  const flat = { ...data, vertical, selected: null };
  return (
    <div className="nx-dockshot" ref={stage} data-orientation={vertical ? "vertical" : "horizontal"} inert aria-hidden="true">
      <div className="nx-dockshot-bar" ref={bar}>
        {mode === "classic"
          ? <ClassicBar data={flat} ui={ui} run={() => {}} />
          : <Taskbar data={flat} config={{ ...look.taskbar, mode: "companion", layout: look.taskbar.layout === "extended" ? "centered" : look.taskbar.layout, pinned: [], labels: false }} run={() => {}} sample={SAMPLE_BAR} tone={obsidianTone(look.glass)} neon={neonBar(look)} finish={minimalBar(look)} />}
      </div>
    </div>
  );
}
