import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contrast, mix, type Rgb } from "./color.ts";

const css = readFileSync(new URL("../ui/tokens.css", import.meta.url), "utf8");

/** Reads `--name: rgba(r,g,b,a)` or #rrggbb from the block that follows `selector {`. */
function token(selector: string, name: string): { rgb: Rgb; alpha: number } {
  const start = css.indexOf(selector + " {");
  assert.ok(start >= 0, selector);
  const block = css.slice(start, css.indexOf("}", start));
  const line = new RegExp(`${name}:\\s*([^;]+);`).exec(block);
  assert.ok(line, `${name} in ${selector}`);
  const value = line![1].trim();
  const rgba = /rgba?\(([^)]+)\)/.exec(value);
  if (rgba) {
    const p = rgba[1].split(",").map(Number);
    return { rgb: [p[0], p[1], p[2]], alpha: p[3] ?? 1 };
  }
  const n = parseInt(value.slice(1), 16);
  return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: 1 };
}
const over = (surface: { rgb: Rgb; alpha: number }, backdrop: Rgb): Rgb => mix(backdrop, surface.rgb, surface.alpha);
const ink = (alpha: number, onto: Rgb): Rgb => mix(onto, [244, 247, 251], alpha);

const materials: Array<[string, string]> = [
  ["glass", ":root"],
  ["reinforced", ':root[data-material="reinforced"]'],
  ["solid", ':root[data-material="solid"]'],
];
// Worst cases for a translucent window: pure white, pure black and a busy mid-tone photo.
const backdrops: Rgb[] = [[255, 255, 255], [0, 0, 0], [180, 190, 200]];

for (const [name, selector] of materials) {
  test(`${name}: text stays legible over white, black and photo backdrops`, () => {
    const wash = token(selector, "--nx-wash");
    for (const backdrop of backdrops) {
      const surface = over(wash, backdrop);
      assert.ok(contrast([244, 247, 251], surface) >= 7, `${name} ink on ${backdrop}`);
      // Secondary text (78 % ink) and tertiary (64 %) must still pass WCAG AA for normal text.
      assert.ok(contrast(ink(0.78, surface), surface) >= 4.5, `${name} ink-2 on ${backdrop}`);
      assert.ok(contrast(ink(0.64, surface), surface) >= 4.5, `${name} ink-3 on ${backdrop}`);
    }
  });
}

test("the default glass is never so transparent that a white desktop washes it out", () => {
  const glass = token(":root", "--nx-wash");
  assert.ok(glass.alpha >= 0.78, "alpha too low");
  const reinforced = token(':root[data-material="reinforced"]', "--nx-wash");
  assert.ok(reinforced.alpha > glass.alpha);
});

test("every motion token collapses to zero in the reduced-motion blocks", () => {
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*--nx-dur: 0ms/);
  assert.match(css, /data-motion="reduced"\][\s\S]*--nx-dur-slow: 0ms/);
});

test("the stylesheet defines every token family the components rely on", () => {
  for (const family of ["--nx-r-", "--nx-sp-", "--nx-fs-", "--nx-shadow-", "--nx-dur", "--nx-ink", "--nx-wash", "--nx-edge"]) {
    assert.ok(css.includes(family), family);
  }
});

test("floating surfaces (menus, sheets, toasts) are opaque enough to cover the content below", () => {
  for (const [, selector] of materials) {
    const float = token(selector, "--nx-float");
    assert.ok(float.alpha >= 0.96, `${selector} alpha ${float.alpha}`);
    for (const backdrop of backdrops) {
      const surface = over(float, backdrop);
      assert.ok(contrast([244, 247, 251], surface) >= 12, `${selector} over ${backdrop}`);
    }
  }
});

test("los puntos del paginador (glifo al 70 %) se distinguen del vidrio sobre cualquier fondo", () => {
  for (const [name, selector] of materials) {
    const wash = token(selector, "--nx-wash");
    const glyph = token(":root", "--nx-glyph");
    for (const backdrop of backdrops) {
      const surface = over(wash, backdrop);
      const dot = mix(surface, glyph.rgb, 0.7 * glyph.alpha);
      assert.ok(contrast(dot, surface) >= 3, `${name} punto sobre ${backdrop}`);
    }
  }
});

// ───────── Liquid Glass 2.0 ─────────
// The native material is modelled conservatively: a dark acrylic layer (luminosity 0.80 of #2C2C2C, below the
// 0.96 of the Fluent dark-acrylic recipe) over the worst backdrops, then NexSpace's own wash on top.
// The real DWM output cannot be measured on a machine with "Transparency effects" off; see ADR-019.
const ACRYLIC = { rgb: [44, 44, 44] as Rgb, alpha: 0.8 };
test("native: text stays legible over the modelled system acrylic on every backdrop", () => {
  const wash = token(':root[data-material="native"]', "--nx-wash");
  assert.ok(wash.alpha < token(":root", "--nx-wash").alpha, "native must be lighter than the standard glass");
  for (const backdrop of [...backdrops, [255, 255, 255] as Rgb]) {
    const surface = over(wash, over(ACRYLIC, backdrop));
    assert.ok(contrast([244, 247, 251], surface) >= 7, `ink on ${backdrop}`);
    assert.ok(contrast(ink(0.78, surface), surface) >= 4.5, `ink-2 on ${backdrop}`);
    assert.ok(contrast(ink(0.64, surface), surface) >= 4.5, `ink-3 on ${backdrop}`);
  }
});

test("native uses the DWM corner radius; the other materials keep the larger glass radius", () => {
  assert.match(css, /data-material="native"\][^}]*--nx-r-card:\s*8px/);
  assert.match(css, /:root \{[^}]*--nx-r-card:\s*1\dpx/);
});

test("header and pager controls are recognisable without hover", () => {
  const bg = token(":root", "--nx-control-bg");
  const edge = token(":root", "--nx-control-edge");
  assert.ok(bg.alpha >= 0.05 && edge.alpha >= 0.08, `${bg.alpha} / ${edge.alpha}`);
});

test("the solid material shortens transitions", () => {
  assert.match(css, /data-material="solid"\][^}]*--nx-dur-slow:\s*1[0-4]\dms/);
});
