import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WALLPAPER, FAST_SLIDESHOW_MS, LOWEST_BODY, adaptiveVars, contrastRatio, mixRgb, normalizeWallpaper, paletteFrom, parseRgb, readableTint, samePalette, slideshowSource,
  type Rgb,
} from "./wallpaper.ts";
import { DEFAULT_LOOK, lookTokens, normalizeLook, profileBody } from "./look.ts";
import { DEFAULT_TASKBAR, normalizeTaskbar } from "./taskbar.ts";

/** A generated wallpaper (never a personal picture): `parts` of colours, as RGBA pixels of 48 × 27. */
function picture(parts: Array<[Rgb, number]>): number[] {
  const out: number[] = [];
  const total = 48 * 27;
  for (const [c, share] of parts) for (let i = 0; i < Math.round(total * share); i++) out.push(c[0], c[1], c[2], 255);
  return out;
}
const sunset = picture([[[24, 18, 52], 0.45], [[230, 110, 60], 0.25], [[250, 190, 120], 0.15], [[120, 50, 110], 0.15]]);
const forest = picture([[[16, 40, 26], 0.5], [[40, 110, 60], 0.3], [[200, 220, 150], 0.2]]);
const grey = picture([[[120, 120, 120], 0.6], [[200, 200, 200], 0.4]]);
const whiteOver = (tint: string) => mixRgb([255, 255, 255], parseRgb(tint), LOWEST_BODY);

test("a wallpaper gives a dark tint of its own hue and a vivid accent; always the same for the same picture", () => {
  const p = paletteFrom(sunset, "rgba")!;
  assert.ok(p);
  assert.deepEqual(paletteFrom(sunset, "rgba"), p, "deterministic");
  assert.ok(p.accent && p.accent2);
  const [r, , b] = parseRgb(p.accent!);
  assert.ok(r > b, "the accent comes from the orange of the sunset: " + p.accent);
  assert.equal(p.swatches.length, 4);
  assert.ok(Math.abs(p.swatches.reduce((s, x) => s + x.share, 0) - 1) < 0.02);
});

test("white text keeps 4.5:1 over the tint even at the lowest opacity over a white wallpaper", () => {
  for (const pic of [sunset, forest, grey, picture([[[250, 250, 250], 1]]), picture([[[255, 240, 0], 1]])]) {
    const p = paletteFrom(pic, "rgba")!;
    for (const t of [p.tint, p.tint2]) assert.ok(contrastRatio(whiteOver(t), [255, 255, 255]) >= 4.5, t);
    for (const k of [0, 30, 60, 100]) {
      const v = adaptiveVars(p, k);
      assert.ok(contrastRatio(whiteOver(v["--ad-tint"]), [255, 255, 255]) >= 4.5, `${k}: ${v["--ad-tint"]}`);
    }
    assert.ok(contrastRatio(parseRgb(p.light), [20, 24, 32]) >= 4.5, "light theme: dark text over " + p.light);
  }
  assert.ok(contrastRatio(whiteOver("#" + readableTint([200, 200, 255]).map((v) => v.toString(16).padStart(2, "0")).join("")), [255, 255, 255]) >= 4.5);
});

test("a grey wallpaper only tints the glass: the accent stays the person's", () => {
  const p = paletteFrom(grey, "rgba")!;
  assert.equal(p.accent, null);
  assert.equal(p.accent2, null);
  const v = adaptiveVars(p, 60);
  assert.ok(!("--ad-accent" in v));
});

test("the host's BGRA order is read as such", () => {
  const bgra: number[] = [];
  for (let i = 0; i < sunset.length; i += 4) bgra.push(sunset[i + 2], sunset[i + 1], sunset[i], 255);
  assert.deepEqual(paletteFrom(bgra, "bgra"), paletteFrom(sunset, "rgba"));
  assert.equal(paletteFrom([1, 2, 3, 255]), null, "too few pixels");
});

test("a fast slideshow uses one palette for the whole folder unless the person chose otherwise", () => {
  const fast = { on: true, tickMs: 60_000 }, slow = { on: true, tickMs: FAST_SLIDESHOW_MS }, none = { on: false, tickMs: 0 };
  assert.equal(slideshowSource("auto", fast), "carousel");
  assert.equal(slideshowSource("auto", slow), "follow");
  assert.equal(slideshowSource("auto", none), "follow");
  assert.equal(slideshowSource("follow", fast), "follow");
  assert.equal(slideshowSource("carousel", slow), "carousel");
  assert.equal(slideshowSource("carousel", none), "follow", "no slideshow: the picture on screen");
  assert.equal(slideshowSource("auto", null), "follow");
});

test("the setting is off by default, repaired when broken, and not part of visual profiles", () => {
  assert.deepEqual(normalizeWallpaper(undefined), DEFAULT_WALLPAPER);
  assert.equal(DEFAULT_WALLPAPER.on, false);
  const p = paletteFrom(forest, "rgba")!;
  const w = normalizeWallpaper({ on: true, strength: 140, slideshow: "nope", fixed: p });
  assert.deepEqual(w, { on: true, strength: 100, slideshow: "auto", fixed: p, from: null });
  // «Tomar colores de una imagen…»: the mark survives only with a frozen palette.
  assert.equal(normalizeWallpaper({ on: true, fixed: p, from: "image" }).from, "image");
  assert.equal(normalizeWallpaper({ on: true, fixed: null, from: "image" }).from, null);
  assert.equal(normalizeWallpaper({ on: true, fixed: p, from: "otra" }).from, null);
  assert.equal(normalizeWallpaper({ on: true, fixed: { tint: "red" } }).fixed, null);
  const look = normalizeLook(JSON.stringify({ ...DEFAULT_LOOK, wallpaper: { on: true, strength: 30, slideshow: "carousel", fixed: null } }));
  assert.deepEqual(look.wallpaper, { on: true, strength: 30, slideshow: "carousel", fixed: null, from: null });
  assert.ok(!("wallpaper" in profileBody(look)));
  assert.ok(samePalette(p, { ...p }));
  assert.ok(!samePalette(p, paletteFrom(sunset, "rgba")));
});

test("lookTokens: the wallpaper tints the glass and gives the accent, and the opacity floor still holds", () => {
  const e = { ...DEFAULT_LOOK, preset: "liquid" as const, glass: "clear" as const, spacing: 6, indicators: "dot" as const };
  const env = { dark: true, material: "glass" as const };
  const plain = lookTokens(e, env, "#7fd1c2");
  const p = paletteFrom(sunset, "rgba")!;
  const tinted = lookTokens(e, { ...env, wall: { palette: p, strength: 100 } }, "#7fd1c2");
  assert.notEqual(tinted.vars["--nx-glass-tint"], plain.vars["--nx-glass-tint"]);
  assert.equal(tinted.vars["--nx-glass-tint"], p.tint);
  assert.notEqual(tinted.vars["--accent"], plain.vars["--accent"]);
  assert.ok(tinted.alpha >= 0.5, "the floor is computed for the new tint");
  const none = lookTokens(e, { ...env, wall: { palette: p, strength: 0 } }, "#7fd1c2");
  assert.equal(none.vars["--nx-glass-tint"], plain.vars["--nx-glass-tint"]);
  // An accent the surface chose itself wins over the wallpaper's.
  const own = lookTokens({ ...e, accent: "#ff5577" }, { ...env, wall: { palette: p, strength: 100 } }, "#7fd1c2");
  assert.equal(own.vars["--accent"], lookTokens({ ...e, accent: "#ff5577" }, env, "#7fd1c2").vars["--accent"]);
});

test("the logo picture blends into the bar by default: «Automático» with the aura", () => {
  assert.equal(DEFAULT_TASKBAR.logoBlend, "auto");
  assert.equal(DEFAULT_TASKBAR.logoAura, true);
  const t = normalizeTaskbar({ logoBlend: "light", logoAura: false });
  assert.equal(t.logoBlend, "light");
  assert.equal(t.logoAura, false);
  assert.equal(normalizeTaskbar({ logoBlend: "sticker" }).logoBlend, "auto");
  assert.equal(normalizeTaskbar({}).logoAura, true);
});
