/**
 * Apariencia › NexDock Taskbar › Reproducción: how the cover is shown. Each option is drawn by the real module with an
 * invented song, so what is seen is what the bar does. The examples talk to nobody and cannot be used.
 */
import { playerMaterial } from "../taskbar/cover";
import { systemDark } from "./appearance";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Circle, CircleCheck } from "lucide-react";
import type { Ui } from "../bridge";
import type { Look } from "../engine/look";
import type { MediaArt } from "../engine/taskbar";
import { MediaModule } from "../taskbar/Taskbar";
import type { MediaState } from "../taskbar/useTaskbar";
import { paintPreview } from "./appearance";

const SAMPLE_COVER =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2478"/><stop offset=".6" stop-color="#d85f8a"/><stop offset="1" stop-color="#ffb37a"/></linearGradient></defs><rect width="300" height="300" fill="url(#s)"/><circle cx="172" cy="122" r="13" fill="#ffe9c9"/><path d="M0 142 40 122l34 16 52-26 46 28 40-18 88 24v158H0z" fill="#2a1650"/></svg>`,
  );
const SAMPLE: MediaState = {
  state: "session", status: "playing", title: "Canción de ejemplo", artist: "Artista de ejemplo", source: "ejemplo", art: "sample",
  can: { play: false, pause: true, toggle: true, next: true, previous: true },
};
const MODES: { id: MediaArt; name: string; text: string }[] = [
  { id: "thumbnail", name: "Miniatura", text: "La portada en un cuadro, junto al título y los controles" },
  { id: "cover", name: "Fondo del reproductor", text: "La portada llena el módulo, detrás del título y los controles" },
];

export function MediaArtChoice({ value, onChange, look, ui }: { value: MediaArt; onChange: (v: MediaArt) => void; look: Look; ui: Ui }) {
  return (
    <div className="nx-mediaart" role="radiogroup" aria-labelledby="nx-h-tb-art">
      {MODES.map((m) => (
        <div key={m.id} data-picked={value === m.id} onClick={() => onChange(m.id)}>
          <Shot mode={m.id} look={look} ui={ui} />
          <button type="button" role="radio" aria-checked={value === m.id} className="nx-btn" onClick={() => onChange(m.id)}>
            {value === m.id ? <CircleCheck aria-hidden="true" /> : <Circle aria-hidden="true" />}
            <span>
              {m.name}
              <small>{m.text}</small>
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}

function Shot({ mode, look, ui }: { mode: MediaArt; look: Look; ui: Ui }) {
  const box = useRef<HTMLDivElement>(null);
  const key = useMemo(() => JSON.stringify(look), [look]);
  useLayoutEffect(() => {
    if (box.current) paintPreview(box.current, ui, look, { kind: "dock" });
  }, [key, ui]);
  return (
    <div className="nx-mediashot" ref={box} inert aria-hidden="true">
      <div className="nx-card glass nx-dock nx-taskbar" data-orientation="horizontal" data-layout="extended" style={{ ["--tb-h" as string]: "64px", ["--tb-gap" as string]: "8px" }}>
        <section className="nx-tb-module" data-module="media" data-variant="full">
          <MediaModule media={SAMPLE} images={{ "art:sample": SAMPLE_COVER }} art={mode} variant="full" vertical={false} run={() => {}} material={playerMaterial(look, systemDark())} />
        </section>
      </div>
    </div>
  );
}
