/**
 * A panel's menu is drawn in a window of its own (label «menu»), so the edges of the container never cut it. The
 * panel stays the owner: it keeps rendering its menu, out of sight, and sends a description of it; the menu window
 * draws that description and reports which control was used, by its position. Every action runs in the panel.
 */
export type MenuNode = string | { tag: string; attrs: Record<string, string>; value?: string; children: MenuNode[] };
export type MenuPayload = {
  serial: number;
  label: string;
  /** Look of the owner (variables, data attributes), so the menu belongs to its container. */
  look: { style: string; data: Record<string, string> };
  nodes: MenuNode[];
};
export type MenuEvent = { serial: number; type: "click" | "change" | "escape" | "back" | "closed"; n?: number; value?: string };

/** Controls in reading order: their position identifies them on both sides. */
export const CONTROLS = "button, select";

const SVG = new Set(["svg", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "g"]);
const HTML = new Set(["button", "span", "strong", "div", "label", "select", "option"]);
const ATTR = /^(class|title|role|disabled|value|aria-[a-z]+|data-[a-z-]+|viewBox|width|height|fill|stroke|stroke-[a-z]+|d|cx|cy|r|rx|ry|x|y|x1|x2|y1|y2|points)$/;

export function describeMenu(root: Element): MenuNode[] {
  const nodes: MenuNode[] = [];
  root.childNodes.forEach((child) => {
    if (child instanceof Text) nodes.push(child.data);
    else if (child instanceof Element) {
      const attrs: Record<string, string> = {};
      for (const a of Array.from(child.attributes)) if (ATTR.test(a.name)) attrs[a.name] = a.value;
      nodes.push({ tag: child.tagName.toLowerCase(), attrs, value: child instanceof HTMLSelectElement ? child.value : undefined, children: describeMenu(child) });
    }
  });
  return nodes;
}

/** Only known elements and attributes are created, and text is always text. */
export function buildMenu(nodes: MenuNode[]): Node[] {
  return nodes.flatMap((node): Node[] => {
    if (typeof node === "string") return [document.createTextNode(node)];
    const svg = SVG.has(node.tag);
    if (!svg && !HTML.has(node.tag)) return [];
    const el: Element = svg ? document.createElementNS("http://www.w3.org/2000/svg", node.tag) : document.createElement(node.tag);
    for (const [name, value] of Object.entries(node.attrs)) if (ATTR.test(name)) el.setAttribute(name, value);
    if (el instanceof HTMLButtonElement) el.type = "button";
    el.append(...buildMenu(node.children));
    if (el instanceof HTMLSelectElement && node.value !== undefined) el.value = node.value;
    return [el];
  });
}

export function ownLook(): MenuPayload["look"] {
  const root = document.documentElement;
  return { style: root.getAttribute("style") ?? "", data: Object.fromEntries(Object.entries(root.dataset).map(([k, v]) => [k, v ?? ""])) };
}
