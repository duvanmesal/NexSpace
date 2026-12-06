import test from "node:test";
import assert from "node:assert/strict";
import { contrast, mix, parseHex, type Rgb } from "./color.ts";
import {
  BUILTIN_PROFILES, DEFAULT_LOOK, LEGACY_DENSITY, PRESETS, PRESET_IDS, diffOverride, effectiveLook, lookTokens,
  minimumAlpha, normalizeLook, serializeLook, tileSpec, type Look,
} from "./look.ts";

const rgba = (text: string): { rgb: Rgb; a: number } => {
  const p = /rgba\(([^)]+)\)/.exec(text)![1].split(",").map(Number);
  return { rgb: [p[0], p[1], p[2]], a: p[3] };
};

test("a missing or broken document normalises to safe defaults", () => {
  assert.deepEqual(normalizeLook(undefined), DEFAULT_LOOK);
  assert.deepEqual(normalizeLook(""), DEFAULT_LOOK);
  assert.deepEqual(normalizeLook("{not json"), DEFAULT_LOOK);
  assert.deepEqual(normalizeLook([1, 2]), DEFAULT_LOOK);
});

test("legacy Liquid Glass 2.0 preferences migrate without losing the user's choices", () => {
  const look = normalizeLook("", { material: "solid", motion: "reduced", tileSize: "large" });
  assert.equal(look.preset, "solid");
  assert.equal(look.motion, "reduced");
  assert.equal(look.density, "large");
  assert.equal(normalizeLook(undefined, { material: "reinforced" }).opacity, 90);
});

test("out-of-range values are clamped and unknown values dropped", () => {
  const look = normalizeLook({ v: 1, preset: "neon", opacity: 300, intensity: -5, radius: 2, iconSize: 50, labels: "x", accent: "red", shadow: "deep", evil: "<script>" });
  assert.equal(look.preset, "liquid");
  assert.equal(look.opacity, 95);
  assert.equal(look.intensity, 0);
  assert.equal(look.radius, 4);
  assert.equal(look.iconSize, "auto");
  assert.equal(look.labels, "always");
  assert.equal(look.accent, null);
  assert.equal(look.shadow, "deep");
  assert.ok(!("evil" in look));
});

test("a document from a newer version is not guessed at", () => {
  assert.deepEqual(normalizeLook({ v: 99, preset: "solid" }), DEFAULT_LOOK);
});

test("normalise → serialise → normalise is stable", () => {
  const look = normalizeLook({ v: 1, preset: "frosted", opacity: 70, containers: { "a-1": { accent: "#336699", iconSize: 48 } }, profiles: [{ id: "mine", name: " Mío ", body: { preset: "minimal" } }], profile: "mine" });
  assert.deepEqual(normalizeLook(serializeLook(look)), look);
  assert.equal(look.profiles[0].name, "Mío");
  assert.equal(look.profile, "mine");
});

test("profiles cannot shadow built-ins and invalid ids are dropped", () => {
  const look = normalizeLook({ v: 1, profiles: [{ id: "liquid", name: "x", body: {} }, { id: "../bad", name: "y", body: {} }, { id: "ok", name: "", body: {} }] });
  assert.equal(look.profiles.length, 0);
  assert.equal(BUILTIN_PROFILES.length, 5);
});

test("inheritance: global → container → effective; reset to global", () => {
  const look = normalizeLook({ v: 1, preset: "liquid", opacity: 60, containers: { c1: { accent: "#ff0000", iconSize: 64 } } });
  const c = effectiveLook(look, { kind: "container", id: "c1" });
  assert.equal(c.accent, "#ff0000");
  assert.equal(c.iconSize, 64);
  assert.equal(c.opacity, 60, "inherited");
  const other = effectiveLook(look, { kind: "container", id: "c2" });
  assert.equal(other.accent, null);
  // A different preset on a container drops the preset-driven numbers it did not set.
  const p = effectiveLook(normalizeLook({ v: 1, opacity: 60, containers: { c1: { preset: "solid" } } }), { kind: "container", id: "c1" });
  assert.equal(p.preset, "solid");
  assert.equal(p.opacity, null);
});

test("overrides store only differences", () => {
  assert.deepEqual(diffOverride({ iconSize: 40, accent: null }, { iconSize: 40, accent: "#123456" }), { accent: "#123456" });
  assert.deepEqual(diffOverride({ iconSize: 40 }, { iconSize: 40 }), {});
});

test("the five presets are visibly different (surface, opacity, reflections, border, radius, controls)", () => {
  const sig = PRESET_IDS.map((id) => {
    const t = lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset: id }), { dark: true, material: id === "solid" ? "solid" : "glass" }, "#7fd1c2");
    return [t.vars["--nx-wash"], t.vars["--nx-r-card"], t.vars["--nx-glass-reflection"], t.vars["--nx-glass-border"], t.vars["--nx-control-lift"], t.vars["--nx-glass-highlight"]].join("|");
  });
  assert.equal(new Set(sig).size, 5, sig.join("\n"));
  for (let i = 0; i < PRESET_IDS.length; i++)
    for (let j = i + 1; j < PRESET_IDS.length; j++) {
      const a = sig[i].split("|"), b = sig[j].split("|");
      assert.ok(a.filter((v, n) => v !== b[n]).length >= 3, `${PRESET_IDS[i]} vs ${PRESET_IDS[j]}`);
    }
});

for (const dark of [true, false])
  test(`text stays legible on the worst backdrop at any opacity (${dark ? "dark" : "light"})`, () => {
    for (const id of PRESET_IDS)
      for (const opacity of [20, 40, 60, 95]) {
        const t = lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset: id, opacity, intensity: 100 }), { dark, material: "glass" }, "#7fd1c2");
        const wash = rgba(t.vars["--nx-wash"]);
        const surface = mix(dark ? [255, 255, 255] : [0, 0, 0], wash.rgb, wash.a);
        const ink = parseHex(t.vars["--nx-ink"])!;
        assert.ok(contrast(mix(surface, ink, 0.66), surface) >= 4.5, `${id} ${opacity}% ink-3`);
        assert.ok(contrast(mix(surface, ink, 0.82), surface) >= 3, `${id} ${opacity}% glyph`);
      }
  });

test("a too-low opacity is compensated without changing the stored value", () => {
  const look = { ...DEFAULT_LOOK, opacity: 20 };
  const t = lookTokens(effectiveLook(look), { dark: true, material: "glass" }, "#7fd1c2");
  assert.equal(t.compensated, true);
  assert.ok(t.alpha > 0.2);
  assert.equal(look.opacity, 20);
  assert.equal(lookTokens(effectiveLook({ ...DEFAULT_LOOK, opacity: 95 }), { dark: true, material: "glass" }, "#7fd1c2").compensated, false);
});

test("light theme is designed, not inverted: dark ink, light tint, darker accent", () => {
  const t = lookTokens(effectiveLook(DEFAULT_LOOK), { dark: false, material: "glass" }, "#7fd1c2");
  assert.equal(t.vars["--nx-ink"], "#142033");
  assert.ok(rgba(t.vars["--nx-wash"]).rgb[0] > 200);
  const accent = parseHex(t.vars["--accent"])!;
  assert.ok(contrast(accent, [246, 248, 252]) >= 3, t.vars["--accent"]);
  assert.equal(t.data.theme, "light");
});

test("native acrylic keeps the DWM radius and never raises the wash to opaque", () => {
  const t = lookTokens(effectiveLook({ ...DEFAULT_LOOK, radius: 20 }), { dark: true, material: "native" }, "#7fd1c2");
  assert.equal(t.vars["--nx-r-card"], "8px");
  assert.ok(t.alpha <= 0.5);
});

test("reduced motion zeroes durations; enhanced lengthens them", () => {
  assert.equal(lookTokens(effectiveLook({ ...DEFAULT_LOOK, motion: "reduced" }), { dark: true, material: "glass" }, "#7fd1c2").vars["--nx-dur"], "0ms");
  assert.equal(lookTokens(effectiveLook({ ...DEFAULT_LOOK, motion: "enhanced" }), { dark: true, material: "glass" }, "#7fd1c2").vars["--nx-dur"], "240ms");
});

test("Windows reduced motion always wins, even with enhanced animations", () => {
  assert.equal(lookTokens(effectiveLook({ ...DEFAULT_LOOK, motion: "enhanced" }), { dark: true, material: "glass", reduceMotion: true }, "#7fd1c2").vars["--nx-dur"], "0ms");
});

test("the minimum alpha is monotonic with the reflection veil", () => {
  assert.ok(minimumAlpha(PRESETS.liquid.tint.dark, true, 0.12) >= minimumAlpha(PRESETS.liquid.tint.dark, true, 0));
});

test("tile geometry: auto keeps the 2.0 metrics; explicit sizes and plates grow the tile", () => {
  assert.deepEqual(tileSpec({ iconSize: "auto", density: "comfortable", labels: "always", iconStyle: "original", iconGap: null }), LEGACY_DENSITY.comfortable);
  // The automatic Glass plate fits inside the 2.0 tile: existing containers keep their capacity.
  for (const d of ["compact", "comfortable", "large"] as const)
    assert.deepEqual(tileSpec({ iconSize: "auto", density: d, labels: "always", iconStyle: "glass", iconGap: null }), LEGACY_DENSITY[d]);
  const sizes = [32, 40, 48, 64] as const;
  const heights = sizes.map((s) => tileSpec({ iconSize: s, density: "comfortable", labels: "always", iconStyle: "original", iconGap: null }).tileH);
  assert.deepEqual([...heights].sort((a, b) => a - b), heights);
  const plain = tileSpec({ iconSize: 40, density: "comfortable", labels: "always", iconStyle: "original", iconGap: null });
  const glass = tileSpec({ iconSize: 40, density: "comfortable", labels: "always", iconStyle: "glass", iconGap: null });
  assert.ok(glass.tileH > plain.tileH && glass.tileMinW >= plain.tileMinW);
  const hidden = tileSpec({ iconSize: 40, density: "comfortable", labels: "hidden", iconStyle: "original", iconGap: null });
  assert.ok(hidden.tileH < plain.tileH);
  for (const s of sizes) {
    const t = tileSpec({ iconSize: s, density: "compact", labels: "always", iconStyle: "glass", iconGap: 0 });
    assert.ok(t.tileMinW >= t.art + 16 && t.tileH >= t.art + 12, `${s}`);
  }
});

test("built-in profiles cover the five presets and do not carry container overrides", () => {
  assert.deepEqual(BUILTIN_PROFILES.map((p) => p.body.preset), [...PRESET_IDS]);
  for (const p of BUILTIN_PROFILES) assert.ok(!("containers" in p.body) && !("profiles" in p.body));
});

test("the default look document stays small enough for the host limit", () => {
  const look: Look = normalizeLook({ v: 1, containers: Object.fromEntries(Array.from({ length: 200 }, (_, i) => ["c" + i, { accent: "#123456", iconSize: 48, preset: "frosted" }])) });
  assert.ok(serializeLook(look).length < 60_000);
});
