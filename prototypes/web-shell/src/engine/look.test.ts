import test from "node:test";
import assert from "node:assert/strict";
import { contrast, mix, parseHex, type Rgb } from "./color.ts";
import {
  BUILTIN_PROFILES, DEFAULT_LOOK, GLASSES, GLASS_IDS, LEGACY_DENSITY, PRESETS, PRESET_IDS, diffOverride, effectiveLook, isMinimal, isNeon, lookTokens, minimalBar, minimalVars,
  minimumAlpha, normalizeLook, platePad, profileBody, serializeLook, tileSpec, liquidPointer, type Look,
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
  assert.equal(BUILTIN_PROFILES.length, 6);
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
  for (const dense of [true, false])
    test(`text stays legible on the worst backdrop at any opacity (${dark ? "dark" : "light"}, ${dense ? "organizer" : "container"})`, () => {
      for (const [id, glass] of [...PRESET_IDS.map((p) => [p, "clear"] as const), ["liquid", "frost"] as const, ["liquid", "reflect"] as const, ["liquid", "neon"] as const, ["liquid", "aurora"] as const])
        for (const opacity of [20, 40, 60, 95])
          for (const intensity of [0, 60, 100]) {
            const t = lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset: id, glass, opacity, intensity }), { dark, material: "glass", dense }, "#7fd1c2");
            const wash = rgba(t.vars["--nx-wash"]);
            const r = rgba(t.vars["--nx-glass-reflection"]).a;
            const ink = parseHex(t.vars["--nx-ink"])!;
            const weak = rgba(t.vars["--nx-ink-3"]).a;
            const backdrop: Rgb = dark ? [255, 255, 255] : [0, 0, 0];
            const card = mix(backdrop, wash.rgb, wash.a);
            // Body: secondary text under the corner glow (r/2); dense surfaces: under the full reflection too.
            for (const veil of dense ? [0, r / 2, 1 - (1 - r) * (1 - r / 2)] : [0, r / 2]) {
              const s = mix(card, [255, 255, 255], veil);
              assert.ok(contrast(mix(s, ink, weak), s) >= 4.5, `${id} ${opacity}% ${intensity} ink-3 veil ${veil}`);
              assert.ok(contrast(mix(s, ink, 0.78), s) >= 3, `${id} ${opacity}% ${intensity} glyph`);
            }
            if (!dense && t.vars["--nx-head-scrim"] !== "transparent") {
              // Header: reading band, then reflection (twice in Liquid), corner glow and the 6 % band.
              const scrim = rgba(t.vars["--nx-head-scrim"]);
              const head = mix(card, scrim.rgb, scrim.a);
              const v = 1 - (1 - r) ** (id === "liquid" ? 2 : 1) * (1 - r / 2) * 0.94;
              const s = mix(head, [255, 255, 255], v);
              assert.ok(contrast(ink, s) >= 4.5, `${id} ${opacity}% ${intensity} title`);
              assert.ok(contrast(mix(s, ink, 0.78), s) >= 3, `${id} ${opacity}% ${intensity} header glyph`);
            }
          }
    });

test("containers are more translucent than the organizer, never below the measured floor", () => {
  const clear: Look = { ...DEFAULT_LOOK, glass: "clear" };
  const c = lookTokens(effectiveLook(clear), { dark: true, material: "glass" }, "#7fd1c2");
  const o = lookTokens(effectiveLook(clear), { dark: true, material: "glass", dense: true }, "#7fd1c2");
  assert.ok(c.alpha < o.alpha && c.alpha <= 0.75, `${c.alpha} < ${o.alpha}`);
  assert.equal(rgba(c.vars["--nx-ink-3"]).a, 0.78);
  assert.equal(rgba(o.vars["--nx-ink-3"]).a, 0.66);
  assert.equal(o.vars["--nx-head-scrim"], "transparent");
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

test("tile geometry: auto keeps one footprint per density for every icon style; explicit sizes grow the tile", () => {
  for (const d of ["compact", "comfortable", "large"] as const) {
    const glass = tileSpec({ iconSize: "auto", density: d, labels: "always", iconStyle: "glass", iconGap: null });
    const original = tileSpec({ iconSize: "auto", density: d, labels: "always", iconStyle: "original", iconGap: null });
    const { padTop: _p, inner: _i, ...auto } = LEGACY_DENSITY[d];
    assert.deepEqual(glass, auto);
    // Original uses the plate's room for a larger icon: same tile, same capacity, nothing deformed.
    assert.equal(original.tileH, glass.tileH);
    assert.equal(original.art, glass.art + 2 * platePad(glass.art, true));
  }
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

test("built-in profiles cover Neon and the five presets, and do not carry container overrides", () => {
  assert.deepEqual(BUILTIN_PROFILES.map((p) => p.body.preset), ["liquid", ...PRESET_IDS]);
  assert.deepEqual(BUILTIN_PROFILES.map((p) => p.body.glass), ["neon", ...PRESET_IDS.map(() => "clear")]);
  for (const p of BUILTIN_PROFILES) assert.ok(!("containers" in p.body) && !("profiles" in p.body));
});

test("the default look document stays small enough for the host limit", () => {
  const look: Look = normalizeLook({ v: 1, containers: Object.fromEntries(Array.from({ length: 200 }, (_, i) => ["c" + i, { accent: "#123456", iconSize: 48, preset: "frosted" }])) });
  assert.ok(serializeLook(look).length < 60_000);
});

test("3.2 sizing: validated, global only and never carried by a visual profile", () => {
  assert.equal(normalizeLook({ v: 1, sizing: "adaptive", frame: "large" }).sizing, "adaptive");
  assert.equal(normalizeLook({ v: 1, sizing: "adaptive", frame: "large" }).frame, "large");
  const bad = normalizeLook({ v: 1, sizing: "huge", frame: 7 });
  assert.equal(bad.sizing, DEFAULT_LOOK.sizing);
  assert.equal(bad.frame, DEFAULT_LOOK.frame);
  const body = profileBody(normalizeLook({ v: 1, sizing: "uniform" })) as Record<string, unknown>;
  assert.ok(!("sizing" in body) && !("frame" in body));
  for (const p of BUILTIN_PROFILES) assert.ok(!("sizing" in p.body));
});

test("the Liquid Glass finishes have the agreed names, are saved, and are clearly different in both themes", () => {
  assert.deepEqual(GLASS_IDS.map((g) => GLASSES[g].name), ["Diamante Nítido", "Selenita Bruma", "Zafiro Marea", "Neon Eléctrico", "Neon Aurora", "Cuarzo Rocío", "Ónix Eclipse", "Ópalo Prisma", "Ágata Tinta"]);
  assert.equal(new Set(GLASS_IDS.map((g) => GLASSES[g].name)).size, GLASS_IDS.length);
  for (const g of GLASS_IDS) assert.equal(normalizeLook(serializeLook({ ...DEFAULT_LOOK, glass: g })).glass, g);
  assert.equal(normalizeLook({ v: 1, glass: "lava" }).glass, "clear");
  for (const dark of [true, false]) {
    // Neon and the minimal finishes are dark glass painted by their own sheets: see the next tests.
    const ids = GLASS_IDS.filter((g) => !isMinimal(g) && (dark || !isNeon(g)));
    const t = ids.map((glass) => lookTokens(effectiveLook({ ...DEFAULT_LOOK, glass }), { dark, material: "glass" }, "#7fd1c2"));
    assert.equal(new Set(t.map((x) => x.vars["--nx-wash"])).size, ids.length);
    // Dark: the three basic ones, Neon Eléctrico and Neon Aurora (its own aurora layers, ADR-027).
    assert.equal(new Set(t.map((x) => x.vars["--nx-mat-gloss"])).size, dark ? 5 : 3);
    assert.deepEqual(t.map((x) => x.data.glass), [...ids]);
    assert.ok(t[1].alpha >= 0.9 && t[0].alpha < t[2].alpha, t.map((x) => x.alpha).join(" "));
  }
});

test("Neon paints only with a dark theme; a light one keeps the clean crystal, and older documents keep what they had", () => {
  for (const glass of ["neon", "aurora"] as const) {
    const tokens = (dark: boolean, g: "neon" | "aurora" | "clear", preset: "liquid" | "fluent" = "liquid") => lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset, glass: g }), { dark, material: "glass" }, "#7fd1c2");
    assert.equal(tokens(true, glass).data.neon, glass);
    assert.deepEqual(tokens(false, glass), tokens(false, "clear"));
    assert.ok(!("neon" in tokens(true, glass, "fluent").data) && !("neon" in tokens(true, "clear").data));
  }
  assert.equal(normalizeLook(undefined).glass, "neon");
  assert.equal(normalizeLook({ v: 1, preset: "liquid" }).glass, "clear");
  // The default accent becomes the cyan of the edge; one the person chose is never replaced.
  const accent = (chosen: string) => lookTokens(effectiveLook(DEFAULT_LOOK), { dark: true, material: "glass" }, chosen).vars["--accent"];
  assert.equal(accent("#7fd1c2"), "#62dcff");
  assert.equal(accent("#e0a07e"), "#e0a07e");
  // «Reflejos» and «Intensidad» dim the neon; «Opacidad» still rules the glass.
  const light = (patch: Partial<Look>) => +lookTokens(effectiveLook({ ...DEFAULT_LOOK, ...patch }), { dark: true, material: "glass" }, "#7fd1c2").vars["--nx-neon-glow"];
  assert.ok(light({}) === 1 && light({ reflections: 0 }) === 0 && light({ intensity: 30 }) === 0.5);
  assert.equal(lookTokens(effectiveLook({ ...DEFAULT_LOOK, opacity: 95 }), { dark: true, material: "glass" }, "#7fd1c2").alpha, 0.95);
});

test("the minimal finishes paint only with a dark theme, and Ágata Tinta keeps white text legible with any accent", () => {
  for (const glass of ["dew", "onyx", "opal", "agate"] as const) {
    const tokens = (dark: boolean, g: Look["glass"]) => lookTokens(effectiveLook({ ...DEFAULT_LOOK, glass: g }), { dark, material: "glass" }, "#7fd1c2");
    assert.equal(tokens(true, glass).data.min, glass);
    assert.ok(!("neon" in tokens(true, glass).data));
    assert.deepEqual(tokens(false, glass), tokens(false, "clear"));
    assert.equal(minimalBar({ preset: "liquid", glass, theme: "dark" }), glass);
    assert.equal(minimalBar({ preset: "liquid", glass, theme: "light" }), undefined);
    assert.equal(minimalBar({ preset: "fluent", glass, theme: "dark" }), undefined);
  }
  for (const accent of ["#7fd1c2", "#ffffff", "#ffe14d", "#4a7fd6", "#000000"]) {
    const v = minimalVars(accent, 1);
    for (const key of ["--m-c-top", "--m-c-bot"]) {
      const over = mix([255, 255, 255], parseHex(v[key])!, 0.84);
      assert.ok(contrast(mix(over, [255, 255, 255], 0.84), over) >= 4.5, `${accent} ${key}`);
    }
  }
});

test("a finish only changes the material: geometry, and the other styles, stay as they were", () => {
  const geometry = (glass: Look["glass"]) => {
    const look = { ...DEFAULT_LOOK, glass };
    const v = lookTokens(effectiveLook(look), { dark: true, material: "glass" }, "#7fd1c2").vars;
    return JSON.stringify([tileSpec(effectiveLook(look)), v["--nx-surface-radius"], v["--nx-dock-gap"], look.sizing, look.frame]);
  };
  assert.equal(new Set(GLASS_IDS.map(geometry)).size, 1);
  const solid = (glass: "clear" | "reflect") => JSON.stringify(lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset: "solid", glass }), { dark: true, material: "solid" }, "#7fd1c2").vars);
  assert.equal(solid("clear"), solid("reflect"));
});

test("the light of each finish (sheens and colour glows) keeps the text legible over any backdrop", () => {
  for (const dark of [true, false])
    for (const glass of GLASS_IDS) {
      const t = lookTokens(effectiveLook({ ...DEFAULT_LOOK, glass }), { dark, material: "glass" }, "#7fd1c2");
      const wash = rgba(t.vars["--nx-wash"]), ink = parseHex(t.vars["--nx-ink"])!;
      for (const backdrop of [[255, 255, 255], [0, 0, 0], [128, 128, 128]] as Rgb[]) {
        const card = mix(backdrop, wash.rgb, wash.a);
        for (const m of t.vars["--nx-mat-gloss"].matchAll(/rgba\([^)]+\)/g)) {
          const c = rgba(m[0]);
          const s = mix(card, c.rgb, c.a);
          // Neon has its own, brighter, secondary ink; under its strongest lights (corners) there are only titles and labels.
          const weak = isNeon(glass) && dark ? ink : mix(s, ink, 0.78);
          assert.ok(contrast(weak, s) >= 4.5, `${glass} ${dark} ${m[0]} on ${backdrop}`);
        }
      }
    }
});

test("rows per container: valid values survive, the default and invalid ones are dropped", () => {
  const id = "11111111-1111-1111-1111-111111111111";
  assert.deepEqual(normalizeLook({ v: 1, rows: { [id]: 6 } }).rows, { [id]: 6 });
  assert.deepEqual(normalizeLook(serializeLook(normalizeLook({ v: 1, rows: { [id]: 2 } }))).rows, { [id]: 2 });
  for (const bad of [1, 9, 2.5, "3", 4]) assert.deepEqual(normalizeLook({ v: 1, rows: { [id]: bad } }).rows, {});
  assert.deepEqual(normalizeLook({ v: 1 }).rows, {});
});

test("reproductor-v3: only Ónix and Diamante (liquid preset) get the liquid mouse reaction, unless «luz» is chosen", () => {
  for (const glass of GLASS_IDS) {
    const look = { preset: "liquid", glass, taskbar: { pointer: "liquid" } };
    assert.equal(liquidPointer(look), glass === "onyx" || glass === "clear", glass);
  }
  assert.equal(liquidPointer({ preset: "liquid", glass: "onyx", taskbar: { pointer: "light" } }), false);
  assert.equal(liquidPointer({ preset: "liquid", glass: "clear" }), true);
  assert.equal(liquidPointer({ preset: "solid", glass: "onyx" }), false);
  const t = lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset: "liquid", glass: "onyx" }), { dark: true, material: "glass" }, "#7fd1c2");
  assert.equal(t.data.pointer, "liquid");
  const n = lookTokens(effectiveLook({ ...DEFAULT_LOOK, preset: "liquid", glass: "aurora" }), { dark: true, material: "glass" }, "#7fd1c2");
  assert.equal(n.data.pointer, undefined);
});

test("ADR-032 · a document without a grid keeps its old sizing; a grid is normalised and survives a round trip", () => {
  const old = normalizeLook(JSON.stringify({ v: 1, sizing: "adaptive" }));
  assert.equal(old.grid, undefined, "no grid until the user (or the first-run card) saves one");
  assert.equal(old.sizing, "adaptive");
  const raw = { v: 1, sizing: "custom", grid: { snap: false, cell: "huge", free: "manual", freeCols: { M1: [9, 5] }, fit: ["a", 3, "b"], intro: "done", guide: true } };
  const look = normalizeLook(JSON.stringify(raw));
  assert.ok(look.grid);
  assert.equal(look.grid.snap, false);
  assert.equal(look.grid.cell, "normal", "unknown cell sizes fall back to Normales");
  assert.deepEqual(look.grid.fit, ["a", "b"]);
  assert.equal(normalizeLook(serializeLook(look)).grid?.cell, "normal");
  assert.equal(normalizeLook(JSON.stringify({ v: 1, grid: "x" })).grid, undefined);
});
