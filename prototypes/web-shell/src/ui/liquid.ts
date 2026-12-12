/**
 * Liquid Glass · light and motion (docs/decisions/ADR-027). Two small effects, shared by every window:
 *
 * 1. Light that follows the glass. Each top-level card gets one decorative layer (`.nx-lq`, ui/liquid.css): a specular
 *    light on its edge where the pointer is, the light refracted to the opposite edge, and a soft glare on the surface.
 *    The edge is the card's own outline (its radius, or the sculpted path of NexDock Obsidian), so the light runs along
 *    the shape. With the pointer outside the window it rests at the top-left corner, dimmer. It only repaints that layer
 *    while the pointer moves over the window; the colours and strength come from the style (`--lq`, «Reflejos»).
 * 2. A selection that glides. When a tab, segment, choice or menu item becomes selected, a copy of its background slides
 *    from the previous one and settles, slightly stretched on the way. Only `transform`, one element, then removed.
 *
 * Both follow the motion tokens: with reduced motion the light jumps and the selection does not glide. With high
 * contrast ui/liquid.css hides the layer. Nothing here changes layout, focus, names or data.
 */

const LAYERS = ["nx-lq-sheen", "nx-lq-band", "nx-lq-caustic", "nx-lq-rim", "nx-lq-rim2"];
const CARDS = ".nx-card.glass";

type Lit = { card: HTMLElement; layer: HTMLElement };

const motionMs = (name: string) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  return Number.isFinite(n) ? (v.endsWith("ms") ? n : n * 1000) : 0;
};

/** Top-level glass cards of this window (not the miniatures inside Apariencia). */
function cards(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(CARDS)).filter(
    (c) => !c.parentElement?.closest(CARDS) && !c.closest(".nx-preview-scope, .nx-shape-view, .nx-mediaart, .nx-welcome-sample"),
  );
}

function attach(card: HTMLElement): HTMLElement {
  const own = card.querySelector<HTMLElement>(":scope > .nx-lq");
  if (own) return own;
  const layer = document.createElement("i");
  layer.className = "nx-lq";
  layer.setAttribute("aria-hidden", "true");
  for (const name of LAYERS) {
    const part = document.createElement("i");
    part.className = name;
    layer.append(part);
  }
  card.append(layer);
  return layer;
}

/** Starts both effects for this window. Returns the function that stops them. */
export function startLiquid(): () => void {
  let lit: Lit[] = [];
  let pointer: { x: number; y: number } | null = null;
  let frame = 0;

  const place = () => {
    frame = 0;
    for (const { card, layer } of lit) {
      if (!card.isConnected) continue;
      const r = card.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const bw = parseFloat(getComputedStyle(card).borderTopWidth) || 0;
      const w = r.width, h = r.height;
      // Inside the card the light follows the pointer; outside it slides towards the nearest point of the edge.
      const near = pointer ? Math.max(0, 1 - Math.max(Math.max(r.left - pointer.x, pointer.x - r.right, 0), Math.max(r.top - pointer.y, pointer.y - r.bottom, 0)) / 160) : 0;
      const x = pointer ? Math.min(w + 40, Math.max(-40, pointer.x - r.left)) : w * 0.18;
      const y = pointer ? Math.min(h + 40, Math.max(-40, pointer.y - r.top)) : 0;
      const s = layer.style;
      s.setProperty("--lq-bw", bw + "px");
      s.setProperty("--lq-r", Math.round(Math.min(260, Math.max(110, Math.max(w, h) * 0.5))) + "px");
      s.setProperty("--lx", Math.round(x) + "px");
      s.setProperty("--ly", Math.round(y) + "px");
      // The refracted light comes out on the opposite side of the glass.
      s.setProperty("--cx", Math.round(w - x) + "px");
      s.setProperty("--cy", Math.round(h - y) + "px");
      s.setProperty("--lq-p", near.toFixed(2));
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(place);
  };
  const scan = () => {
    lit = cards().map((card) => ({ card, layer: attach(card) }));
    schedule();
  };
  const move = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    schedule();
  };
  const leave = () => {
    pointer = null;
    schedule();
  };

  // Cards come and go with React: look for new ones after each change of the tree (cheap: two selectors).
  let pending = 0;
  const tree = new MutationObserver((records) => {
    if (records.some((r) => r.type === "childList" && Array.from(r.addedNodes).some((n) => n instanceof HTMLElement && !n.classList.contains("nx-lq") && !n.classList.contains("nx-glide"))))
      if (!pending) pending = requestAnimationFrame(() => ((pending = 0), scan()));
  });
  tree.observe(document.body, { childList: true, subtree: true });

  // ── 2. The selection glides ──
  const glide = new MutationObserver((records) => {
    const ms = motionMs("--nx-dur-slow");
    if (ms <= 0 || document.documentElement.dataset.preset !== "liquid") return;
    for (const r of records) {
      const el = r.target as HTMLElement;
      const now = el.getAttribute(r.attributeName!);
      if (r.oldValue === now || !(now === "true" || now === "page")) continue;
      const group = el.parentElement;
      if (!group || !group.matches('[role="tablist"], [role="radiogroup"], .nx-look-nav, .nx-seg, .nx-choice, [role="toolbar"]')) continue;
      const before = records.find((o) => o.target !== el && o.target.parentElement === group && o.attributeName === r.attributeName && (o.oldValue === "true" || o.oldValue === "page"));
      if (before) slide(before.target as HTMLElement, el, group, ms);
    }
  });
  glide.observe(document.body, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["aria-selected", "aria-checked", "aria-current"] });

  scan();
  addEventListener("pointermove", move, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
  addEventListener("blur", leave);
  addEventListener("resize", schedule);
  return () => {
    tree.disconnect();
    glide.disconnect();
    removeEventListener("pointermove", move);
    document.documentElement.removeEventListener("pointerleave", leave);
    removeEventListener("blur", leave);
    removeEventListener("resize", schedule);
    cancelAnimationFrame(frame);
    document.querySelectorAll(".nx-lq").forEach((l) => l.remove());
  };
}

/** A copy of the new selection's background travels from the old one and settles under it. */
function slide(from: HTMLElement, to: HTMLElement, group: HTMLElement, ms: number) {
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), g = group.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
  // Only along a row or a column, and not across the whole window: anything else reads as a jump, not a glide.
  if ((Math.abs(dx) > 2 && Math.abs(dy) > 2) || Math.hypot(dx, dy) > 640) return;
  const cs = getComputedStyle(to);
  const paint = { background: cs.background, boxShadow: cs.boxShadow, borderRadius: cs.borderRadius };
  if (cs.backgroundColor === "rgba(0, 0, 0, 0)" && cs.backgroundImage === "none" && cs.boxShadow === "none") return;
  const ghost = document.createElement("i");
  ghost.className = "nx-glide";
  ghost.setAttribute("aria-hidden", "true");
  const gs = getComputedStyle(group);
  const bx = parseFloat(gs.borderLeftWidth) || 0, by = parseFloat(gs.borderTopWidth) || 0;
  Object.assign(ghost.style, {
    ...paint,
    left: b.left - g.left - bx + group.scrollLeft + "px",
    top: b.top - g.top - by + group.scrollTop + "px",
    width: b.width + "px",
    height: b.height + "px",
  });
  const restore = [
    ["position", group.style.position, gs.position === "static" ? "relative" : ""],
    ["isolation", group.style.isolation, "isolate"],
  ] as const;
  for (const [k, , v] of restore) if (v) group.style.setProperty(k, v);
  const hidden = ["background", "box-shadow", "border-color"].map((k) => [k, to.style.getPropertyValue(k), to.style.getPropertyPriority(k)] as const);
  to.style.setProperty("background", "transparent", "important");
  to.style.setProperty("box-shadow", "none", "important");
  to.style.setProperty("border-color", "transparent", "important");
  group.prepend(ghost);
  const sx = a.width / b.width, sy = a.height / b.height;
  const stretch = 1 + Math.min(0.28, (Math.abs(dx) + Math.abs(dy)) / Math.max(b.width, b.height) / 6);
  const along = Math.abs(dx) >= Math.abs(dy);
  const anim = ghost.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      { transform: `translate(${dx * 0.42}px, ${dy * 0.42}px) scale(${along ? stretch : 0.94}, ${along ? 0.92 : stretch})`, offset: 0.45 },
      { transform: "none" },
    ],
    { duration: Math.round(ms * 1.15), easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" },
  );
  const done = () => {
    ghost.remove();
    for (const [k, v, p] of hidden) v ? to.style.setProperty(k, v, p) : to.style.removeProperty(k);
    for (const [k, v] of restore) v ? group.style.setProperty(k, v) : group.style.removeProperty(k);
  };
  anim.onfinish = done;
  anim.oncancel = done;
}
