import React, { useEffect, useRef } from "react";
import { Search, Settings2 } from "lucide-react";
import { DEFAULT_UI, native, quiet, request, type Manifest, type Ui } from "./bridge";
import { systemDark, useAppearance } from "./ui/appearance";
import { Button, useShell } from "./ui/primitives";
import { matchesShortcut } from "./engine/text";
import { useState } from "react";
import { minimalBar, neonBar, normalizeLook, obsidianTone, serializeLook } from "./engine/look";
import { playerMaterial } from "./taskbar/cover";
import { Taskbar } from "./taskbar/Taskbar";
import { taskbarCall } from "./taskbar/useTaskbar";
import { fingerprint, placeModule, type ModuleId } from "./engine/taskbar";
import { useTourSpot } from "./ui/tour";

export const OPEN_TAB_KEY = "nx-open-tab";

/**
 * Liquid Glass 3.2 · NexDock zones, in reading order. Only "system" and "pinned" are drawn today; "tasks" (open
 * applications) and "status" (clock, tray) are reserved for NexDock Taskbar and render nothing until then, so the
 * geometry (src-tauri dock_frame, one slot per button) and the CSS already know where they go.
 */
export const DOCK_ZONES = ["system", "pinned", "tasks", "status"] as const;

/** The dock never opens windows itself: it asks the organizer, passing the wanted tab through shared storage. */
export function openOrganizer(tab?: string) {
  if (tab) localStorage.setItem(OPEN_TAB_KEY, tab + ":" + Date.now());
}

export function Dock() {
  const sh = useShell();
  const [data, setData] = useState<Manifest>();
  const ready = React.useRef(false);

  useEffect(() => {
    let live = true;
    request<Manifest>("manifest", {})
      .then(async (result) => {
        if (!live) return;
        setData(result);
        sh.setError("");
        if (!ready.current) {
          ready.current = true;
          await native("ready");
        }
      })
      .catch((e) => live && sh.fail(e));
    return () => {
      live = false;
    };
  }, [sh.tick, sh.retry]);

  const ui = data?.ui ?? DEFAULT_UI;
  useTourSpot("dock");
  // First start of a new library: the manager window shows the welcome. NexDock stays usable meanwhile.
  const welcome = !!data && normalizeLook(ui.look, ui).welcome !== undefined;
  useEffect(() => {
    if (welcome && !quiet) sh.run(() => native("organize"));
  }, [welcome]);
  // ADR-032 · after the update that brings the grid, once per start: where each piece would go, and the person
  // decides («Alinear mis piezas», «Ver otras formas» or «Ahora no»). Never during the welcome; nothing moves by itself.
  const introAsked = useRef(false);
  const gridIntro = !quiet && !!data && !welcome && !normalizeLook(ui.look, ui).grid && data.groups.some((g) => g.shown);
  useEffect(() => {
    if (!gridIntro || introAsked.current) return;
    // Marked when it opens: if the condition flickers while waiting (the manifest is read again when the welcome
    // ends), the timer is cancelled and must be able to start again.
    const t = setTimeout(() => {
      introAsked.current = true;
      void native("arrange", { payload: "intro" }).catch(() => {});
    }, 2500);
    return () => clearTimeout(t);
  }, [gridIntro]);
  const look = useAppearance(data?.ui, { kind: "dock" }, undefined, true);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (matchesShortcut(e, ui.globalSearchShortcut)) {
        e.preventDefault();
        openOrganizer("search");
        sh.run(() => native("organize"));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [ui.globalSearchShortcut]);

  // NexDock Taskbar 1.0: the companion bar replaces the classic layout inside the same window.
  const current = normalizeLook(ui.look, ui);
  const taskbar = current.taskbar;
  // After each paint, the host learns which configuration is on screen: «Aplicar» waits for it.
  const mark = data ? fingerprint(taskbar, current.glass) : null;
  useEffect(() => {
    if (mark !== null) void taskbarCall("painted", { value: mark }).catch(() => {});
  }, [mark]);
  // 0.3.0-beta.3 · the player dragged to another gap of the bar: its place is saved like any other setting.
  const placePlayer = (before: ModuleId | null) => {
    if (!data) return;
    const next = placeModule(taskbar, "media", before);
    if (next !== taskbar) sh.run(() => request("setUi", { profile: data.profile, ui: { ...ui, look: serializeLook({ ...current, taskbar: next }) } }));
  };
  const sizePlayer = (px: number) => {
    if (!data || px === taskbar.playerExtra) return;
    sh.run(() => request("setUi", { profile: data.profile, ui: { ...ui, look: serializeLook({ ...current, taskbar: { ...taskbar, playerExtra: px } }) } }));
  };
  // reproductor-v3 · in the bar or as a widget, and where the widget was left.
  const setPlayer = (patch: Partial<typeof taskbar>) => {
    if (!data) return;
    const next = { ...taskbar, ...patch };
    if (JSON.stringify(next) === JSON.stringify(taskbar)) return;
    sh.run(() => request("setUi", { profile: data.profile, ui: { ...ui, look: serializeLook({ ...current, taskbar: next }) } }));
  };
  if (data && taskbar.mode !== "classic")
    return <Taskbar data={data} config={taskbar} run={sh.run} tone={obsidianTone(current.glass)} neon={neonBar(current)} finish={minimalBar(current, systemDark())} material={playerMaterial(current, systemDark())} onPlacePlayer={placePlayer} onPlayerExtra={sizePlayer} onPlayer={setPlayer} onLogo={setPlayer} />;

  return (
    <ClassicBar data={data} ui={ui} run={sh.run}>
      {/* Reserved for NexDock Taskbar (open applications, clock and tray). Empty zones take no space. */}
      <div className="nx-dock-zone" data-zone="tasks" hidden />
      <div className="nx-dock-zone" data-zone="status" hidden />
      {sh.error && (
        <output role="alert">
          <span style={{ flex: 1 }}>{sh.error}</span>
          <button onClick={() => sh.run(async () => { await native("recover"); sh.setRetry((i) => i + 1); })}>Reintentar</button>
        </output>
      )}
    </ClassicBar>
  );
}

/** The classic bar. Also drawn as a preview in the welcome, with the same markup. */
export function ClassicBar({ data, ui, run, children }: { data: Manifest | undefined; ui: Ui; run: (fn: () => Promise<unknown>) => void; children?: React.ReactNode }) {
  const size = data?.dock?.size ?? 44;
  const shown = new Set(data?.groups.filter((g) => g.shown).map((g) => g.id));

  return (
    <nav
      className={"nx-card glass nx-dock floating-dock" + (data?.vertical ? " vertical" : "")}
      data-orientation={data?.vertical ? "vertical" : "horizontal"}
      aria-label="NexDock"
      style={{ ["--dock-item" as string]: size + "px", ["--dock-spacing" as string]: (data?.dock?.spacing ?? 8) + "px" }}
    >
      <div className="nx-dock-slots" data-zone="system">
        <Button name="Organizar espacio y perfiles" className="nx-dock-btn" action={() => run(() => native("organize"))}>
          <Settings2 />
        </Button>
        <Button
          name="Buscar en NexSpace"
          title={`Buscar en NexSpace (${ui.globalSearchShortcut})`}
          className="nx-dock-btn"
          action={() => {
            openOrganizer("search");
            run(() => native("organize"));
          }}
        >
          <Search />
        </Button>
      </div>
      <i className="nx-dock-sep" />
      <div className="categories" data-zone="pinned">
        {data?.categories.map((c) => {
          const selected = c.id === data.selected;
          const open = !!c.containerId && shown.has(c.containerId);
          return (
            <button
              key={c.id}
              type="button"
              className={"nx-dock-btn" + (selected ? " selected" : "") + (open ? " is-open" : "")}
              data-category={c.id}
              title={c.name + (open ? " · visible en el escritorio" : "")}
              aria-label={c.name}
              aria-pressed={selected}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                run(() =>
                  native("category", {
                    profile: data.profile,
                    category: c.id,
                    anchor: data.vertical ? r.y + r.height / 2 : r.x + r.width / 2,
                  }),
                );
              }}
            >
              <span className="glyph">{c.glyph}</span>
            </button>
          );
        })}
      </div>
      {children}
    </nav>
  );
}
