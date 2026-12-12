import React, { useEffect, useLayoutEffect, useState } from "react";
import { clearCategoryScope, label, native, role, setCategoryScope } from "./bridge";
import { Dock } from "./Dock";
import { Organizer } from "./Organizer";
import { Panel } from "./Panel";
import { DockPanel, deliverPanel } from "./taskbar/DockPanel";
import { MenuWindow } from "./ui/MenuWindow";
import { blockNativeDrag } from "./ui/useReorder";
import { startLiquid } from "./ui/liquid";

/**
 * Entry point of every floating surface. The window label decides which one is drawn:
 * dock, organize (workspace manager and global search), or a container/category panel.
 */
export function Floating() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add("nx-app", "role-" + role);
    const releaseDrag = blockNativeDrag();
    const stopLiquid = startLiquid();
    return () => {
      releaseDrag();
      stopLiquid();
      root.classList.remove("nx-app", "role-" + role);
    };
  }, []);
  if (label === "dockpanel") return <DockSurface />;
  if (label === "menu") return <MenuWindow />;
  if (role === "dock") return <Dock />;
  if (role === "organize") return <Organizer />;
  return <Panel />;
}

type CategoryRequest = { profile: string; id: string; serial: number };
declare global {
  interface Window {
    /** Host → page: draw this category in the dock popup (or stop drawing it). */
    __nxCategory?: (request: CategoryRequest | null) => void;
  }
}

/**
 * 0.3.0-beta.2 (L2) · NexDock's single popup window: it shows either a Companion panel (calendar, search, menus) or
 * the open category — never both, so one WebView serves them all. The host assigns the category while the window is
 * hidden; the category panel is mounted afresh for it (nothing from the previous one survives) and the window is
 * shown when that panel reports its content drawn.
 */
function DockSurface() {
  const [category, setCategory] = useState<CategoryRequest | null>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("role-category", !!category);
    root.classList.toggle("role-dockpanel", !category);
  }, [category]);
  useEffect(() => {
    window.__nxCategory = (request) => {
      if (request) setCategoryScope(request.profile, request.id);
      else clearCategoryScope();
      setCategory(request);
    };
    window.__nxPanel = (payload) => {
      if (payload) {
        clearCategoryScope();
        setCategory(null);
      }
      deliverPanel(payload);
    };
    // A popup created on demand loads after the host assigned its category: ask for it.
    void native("categoryScope").catch(() => {});
    return () => {
      delete window.__nxCategory;
      window.__nxPanel = deliverPanel;
    };
  }, []);
  return category ? <Panel key={category.serial} reveal={category.serial} /> : <DockPanel />;
}
