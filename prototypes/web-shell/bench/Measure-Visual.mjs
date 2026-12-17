// Medición reproducible de rendimiento visual del piloto aislado (Liquid Glass).
// Arranca el piloto con una biblioteca de demostración, mide y lo detiene. Repite --runs veces (por defecto 3)
// y guarda el JSON crudo y la mediana. Nada se declara PASS con una sola muestra.
//
//   node bench/Measure-Visual.mjs --demo <db aislada> --label antes|despues [--runs 3] [--out <dir>]
//
// Métricas: arranque (lanzador → todas las ventanas con contenido), memoria privada y working set del árbol de
// procesos (host + WebView2 + NexCore), CPU en reposo (3 × 10 s), latencia de apertura de una ventana
// (organizador desde NexDock), fluidez de cambio de página y de arrastre (huecos entre fotogramas medidos con
// requestAnimationFrame dentro de WebView2) y cambio de material. El puerto 9333 solo observa.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, delay, until } from "./devtools.mjs";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const demo = arg("--demo")?.split(String.fromCharCode(92)).join("/");
const label = arg("--label", "medicion");
const runs = Number(arg("--runs", "3"));
const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(arg("--out", join(root, "../../artifacts/tauri-nexcore/evidence/visual-perf")));
const port = 9333;
if (!demo) { console.error("Falta --demo <biblioteca aislada>"); process.exit(2); }

const ps = (script) => {
  // -EncodedCommand evita que Windows altere comillas y barras invertidas al pasar el script.
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
    encoding: "utf-8", cwd: root, env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  });
  return r.stdout;
};
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const round = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

function tree(hostPid) {
  const json = ps(`$all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CommandLine; $ids = @(${hostPid}); do { $n = $ids.Count; $ids = @($ids + ($all | ? { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | % ProcessId)) } while ($ids.Count -gt $n);
    Get-Process -Id $ids -ErrorAction SilentlyContinue | % { $c = ($all | ? ProcessId -eq $_.Id).CommandLine; $t = if ($c -match '--type=([a-z-]+)') { $Matches[1] } else { 'main' }; [pscustomobject]@{ id = $_.Id; name = $_.ProcessName; type = $t; priv = $_.PrivateMemorySize64; ws = $_.WorkingSet64; cpu = $_.TotalProcessorTime.TotalMilliseconds } } | ConvertTo-Json -Compress`);
  const rows = JSON.parse(json || "[]");
  return Array.isArray(rows) ? rows : [rows];
}
const sum = (rows, key) => rows.reduce((a, r) => a + r[key], 0);
/** Private MB per process kind (host, CorePilot, WebView2 browser/renderer/gpu/utility). */
const breakdown = (rows) => Object.fromEntries(Object.entries(rows.reduce((m, r) => { const k = `${r.name}:${r.type}`; m[k] = (m[k] ?? 0) + r.priv; return m; }, {})).map(([k, v]) => [k, round(v / 2 ** 20)]));

async function pages() {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  return list.filter((t) => t.type === "page");
}
async function open(target) { return connect(target.webSocketDebuggerUrl); }
/** Gaps between animation frames (ms) while `action` runs in the page; returns max gap and frames over 34 ms. */
async function frames(page, action, ms = 800) {
  await page.read(`window.__f = []; (function loop(t) { window.__f.push(t); if (window.__f.length < 2000) requestAnimationFrame(loop); })(performance.now()); true`);
  await action();
  await delay(ms);
  const f = await page.read(`(() => { const f = window.__f; window.__f = [0]; const g = f.slice(2).map((t, i) => t - f[i + 1]); return { max: Math.max(...g), slow: g.filter(x => x > 34).length, n: g.length }; })()`);
  await page.read(`window.__f.length = 5000; true`);
  return f;
}

async function once(index) {
  const result = { run: index + 1 };
  const t0 = performance.now();
  const launch = ps(`./Run-Pilot.ps1 -NoExplorer -DemoDatabase '${demo}' 2>$null | Out-String`);
  const session = /"session":\s*"([0-9a-f]+)"/.exec(launch)?.[1];
  const hostPid = Number(/"hostPid":\s*(\d+)/.exec(launch)?.[1]);
  if (!session || !hostPid) throw new Error("El piloto no arrancó: " + launch.slice(-400));
  try {
    await until(async () => {
      const list = await pages().catch(() => []);
      if (list.filter((t) => t.url.includes("floating=group_")).length < 3) return false;
      for (const t of list) { const p = await open(t); const ok = await p.read(`!!document.querySelector("[data-tile], .nx-dock-btn")`).catch(() => false); p.close(); if (!ok) return false; }
      return true;
    }, "Las ventanas no mostraron contenido.", 30_000);
    result.startupMs = Math.round(performance.now() - t0);
    await delay(15_000);
    const idle = [];
    for (let i = 0; i < 3; i++) {
      const a = tree(hostPid); const ta = performance.now();
      await delay(10_000);
      const b = tree(hostPid); const tb = performance.now();
      idle.push((sum(b, "cpu") - sum(a, "cpu")) / (tb - ta) / navigatorCores() * 100);
    }
    const base = tree(hostPid);
    result.idleCpuPct = idle.map((x) => round(x, 3));
    result.windows4 = { privateMB: round(sum(base, "priv") / 2 ** 20), workingSetMB: round(sum(base, "ws") / 2 ** 20), processes: base.length, byProcess: breakdown(base) };

    const list = await pages();
    let files;
    for (const t of list) { const p = await open(t); if ((await p.read(`document.querySelector(".nx-pagelabel") ? Number(document.querySelector(".nx-pagelabel").textContent.split("/")[1]) : 0`)) > 2) { files = p; break; } p.close(); }
    const dock = await open(list.find((t) => t.url.includes("floating=dock")));

    // Apertura del organizador desde NexDock (ventana nueva).
    const openStart = performance.now();
    await dock.read(`[...document.querySelectorAll("button")].find(b => /Organizar espacio/.test(b.getAttribute("aria-label") || ""))?.click(); true`);
    const orgTarget = await until(async () => (await pages()).find((t) => t.url.includes("floating=organize")), "El organizador no abrió.", 10_000);
    const org = await open(orgTarget);
    await until(() => org.read(`!!document.querySelector(".nx-organizer [role=tab]")`).catch(() => false), "Organizador vacío.", 10_000);
    result.openOrganizerMs = Math.round(performance.now() - openStart);
    await delay(3000);
    const five = tree(hostPid);
    result.windows5 = { privateMB: round(sum(five, "priv") / 2 ** 20), workingSetMB: round(sum(five, "ws") / 2 ** 20), processes: five.length };

    // Cambio de página: 5 repeticiones.
    const nav = [];
    for (let i = 0; i < 5; i++) {
      nav.push(await frames(files, () => files.read(`document.querySelector('[data-pager-go="next"]').click(); true`), 700));
      await files.read(`document.querySelector('.nx-dot[aria-label="Ir a la página 1"]')?.click(); true`);
      await delay(400);
    }
    result.pageChange = { maxGapMs: round(median(nav.map((f) => f.max))), slowFrames: median(nav.map((f) => f.slow)) };

    // Arrastre dentro de la ventana (fluidez; la corrección del gesto la cubre Test-RealWebView.mjs).
    const drag = [];
    for (let i = 0; i < 3; i++) {
      const r = await files.read(`(() => { const a = document.querySelectorAll("[data-tile]")[0].getBoundingClientRect(), b = document.querySelectorAll("[data-tile]")[6].getBoundingClientRect(); return { ax: a.x + a.width / 2, ay: a.y + a.height / 2, bx: b.x + b.width / 2, by: b.y + b.height / 2 }; })()`);
      const m = (type, x, y, buttons) => files.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
      drag.push(await frames(files, async () => {
        await m("mouseMoved", r.ax, r.ay, 0); await m("mousePressed", r.ax, r.ay, 1);
        for (let s = 1; s <= 24; s++) { await m("mouseMoved", r.ax + (r.bx - r.ax) * s / 24, r.ay + (r.by - r.ay) * s / 24, 1); await delay(16); }
        await files.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await m("mouseReleased", r.bx, r.by, 0);
      }, 300));
    }
    result.drag = { maxGapMs: round(median(drag.map((f) => f.max))), slowFrames: median(drag.map((f) => f.slow)) };

    // Cambio de material desde Apariencia (Sólido ↔ Cristal), medido en la ventana del contenedor.
    await org.read(`document.getElementById("tab-look")?.click(); true`);
    await org.read(`document.getElementById("look-view-advanced")?.click(); true`); // 0.3.0-beta.3: Apariencia abre en Simple
    await delay(400);
    const material = [];
    for (const name of ["Sólido", "Cristal", "Sólido", "Cristal"]) {
      const before = await files.read(`document.documentElement.dataset.material`);
      const start = performance.now();
      // Liquid Glass 3.1: Apariencia trabaja con borrador; el cambio se aplica al pulsar «Aplicar» (incluido en el tiempo).
      const f = await frames(files, () => org.read(`(async () => { document.getElementById("look-styles")?.click(); await new Promise(r => setTimeout(r, 0)); [...document.querySelectorAll('[aria-labelledby="nx-h-material"] [role="radio"]')].find(b => b.textContent.trim().startsWith(${JSON.stringify(name)}))?.click(); await new Promise(r => setTimeout(r, 0)); [...document.querySelectorAll(".nx-look-bar button")].find(b => b.textContent.trim() === "Aplicar")?.click(); return true; })()`), 50);
      await until(async () => (await files.read(`document.documentElement.dataset.material`)) !== before, "El material no cambió.", 5000);
      const applied = performance.now() - start;
      await delay(600);
      material.push({ appliedMs: applied, ...f });
    }
    result.materialSwitch = { appliedMs: round(median(material.map((m) => m.appliedMs))), maxGapMs: round(median(material.map((m) => m.max))) };
    files.close(); dock.close(); org.close();
  } finally {
    ps(`./Run-Pilot.ps1 -StopSession ${session} 2>$null | Out-Null`);
    await delay(2000);
  }
  return result;
}
function navigatorCores() { return Number(process.env.NUMBER_OF_PROCESSORS || 1); }

const all = [];
for (let i = 0; i < runs; i++) {
  const r = await once(i);
  console.log(JSON.stringify(r));
  all.push(r);
}
const pick = (f) => median(all.map(f).filter((x) => x != null));
const summary = {
  label, runs, cores: navigatorCores(), date: new Date().toISOString(),
  startupMs: pick((r) => r.startupMs),
  idleCpuPct: round(pick((r) => median(r.idleCpuPct)), 3),
  idleCpuMaxPct: round(Math.max(...all.flatMap((r) => r.idleCpuPct)), 3),
  privateMB4: pick((r) => r.windows4.privateMB), workingSetMB4: pick((r) => r.windows4.workingSetMB),
  privateMB5: pick((r) => r.windows5.privateMB), workingSetMB5: pick((r) => r.windows5.workingSetMB),
  openOrganizerMs: pick((r) => r.openOrganizerMs),
  pageChangeMaxGapMs: pick((r) => r.pageChange.maxGapMs), pageChangeSlowFrames: pick((r) => r.pageChange.slowFrames),
  dragMaxGapMs: pick((r) => r.drag.maxGapMs), dragSlowFrames: pick((r) => r.drag.slowFrames),
  materialAppliedMs: pick((r) => r.materialSwitch.appliedMs), materialMaxGapMs: pick((r) => r.materialSwitch.maxGapMs),
};
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${label}.json`), JSON.stringify({ summary, runs: all }, null, 2));
console.log("MEDIANA", JSON.stringify(summary));
