import React, { useLayoutEffect } from "react";
import { role } from "./bridge";
import { Dock } from "./Dock";
import { Organizer } from "./Organizer";
import { Panel } from "./Panel";
import { DockPanel } from "./taskbar/DockPanel";
import { blockNativeDrag } from "./ui/useReorder";

/**
 * Entry point of every floating surface. The window label decides which one is drawn:
 * dock, organize (workspace manager and global search), or a container/category panel.
 */
export function Floating() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add("nx-app", "role-" + role);
    const releaseDrag = blockNativeDrag();
    return () => {
      releaseDrag();
      root.classList.remove("nx-app", "role-" + role);
    };
  }, []);
  if (role === "dock") return <Dock />;
  if (role === "organize") return <Organizer />;
  if (role === "dockpanel") return <DockPanel />;
  return <Panel />;
}
