import { useEffect } from "react";
import { SPOT_KEY, SPOT_MS, spotOf, type TourPart, type TourSpot } from "../engine/tour";

/** Asks the windows of one kind to outline themselves (null = none). Presentation only. */
export function setSpot(spot: TourSpot | null, part?: TourPart) {
  if (spot) localStorage.setItem(SPOT_KEY, spot + (part ? "." + part : "") + ":" + Date.now());
  else localStorage.removeItem(SPOT_KEY);
}

/** Outlines this window (and the part being explained) while the guided tour talks about its kind. */
export function useTourSpot(kind: TourSpot, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    let timer = 0;
    const set = (value: string | null) => {
      const now = spotOf(value);
      const on = now?.spot === kind;
      window.clearTimeout(timer);
      root.classList.toggle("nx-tour-spot", on);
      if (on && now.part) root.dataset.tourPart = now.part;
      else delete root.dataset.tourPart;
      if (on) timer = window.setTimeout(() => set(null), SPOT_MS);
    };
    const onStorage = (e: StorageEvent) => (e.key === SPOT_KEY || e.key === null) && set(e.newValue);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      set(null);
    };
  }, [kind, enabled]);
}
