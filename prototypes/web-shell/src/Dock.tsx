import React, { useEffect } from "react";
import { Search, Settings2 } from "lucide-react";
import { DEFAULT_UI, native, request, type Manifest } from "./bridge";
import { useAppearance } from "./ui/appearance";
import { Button, useShell } from "./ui/primitives";
import { matchesShortcut } from "./engine/text";
import { useState } from "react";
import { normalizeLook } from "./engine/look";
import { Taskbar } from "./taskbar/Taskbar";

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
  const look = useAppearance(data?.ui, { kind: "dock" });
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
  const taskbar = normalizeLook(ui.look, ui).taskbar;
  if (data && taskbar.mode !== "classic") return <Taskbar data={data} config={taskbar} run={sh.run} />;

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
        <Button name="Organizar espacio y perfiles" className="nx-dock-btn" action={() => sh.run(() => native("organize"))}>
          <Settings2 />
        </Button>
        <Button
          name="Buscar en NexSpace"
          title={`Buscar en NexSpace (${ui.globalSearchShortcut})`}
          className="nx-dock-btn"
          action={() => {
            openOrganizer("search");
            sh.run(() => native("organize"));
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
                sh.run(() =>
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
      {/* Reserved for NexDock Taskbar (open applications, clock and tray). Empty zones take no space. */}
      <div className="nx-dock-zone" data-zone="tasks" hidden />
      <div className="nx-dock-zone" data-zone="status" hidden />
      {sh.error && (
        <output role="alert">
          <span style={{ flex: 1 }}>{sh.error}</span>
          <button onClick={() => sh.run(async () => { await native("recover"); sh.setRetry((i) => i + 1); })}>Reintentar</button>
        </output>
      )}
    </nav>
  );
}
