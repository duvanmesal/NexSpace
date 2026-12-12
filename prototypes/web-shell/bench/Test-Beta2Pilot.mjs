// 0.3.0-beta.2 · validation in the ISOLATED pilot with the real Windows file dialogs:
// icons and names of .exe/.lnk/.url/documents in a container, pinned programs in NexDock, «Importar a NexSpace»,
// «Localizar…», cancellations, refusals, leftovers and the backup of imported copies.
//
//   node bench/Test-Beta2Pilot.mjs [--out <dir>]
//
// Every file involved is created by this script in a temporary folder (demo files; copies of Windows programs).
// The pilot library and its data folder live in the pilot session (%TEMP%). Nothing outside them is changed.
// The dialogs are filled through their «File name» box by bench/pilot_probe.py (no mouse, no keyboard hooks).
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, delay, until } from "./devtools.mjs";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const here = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(arg("--out", join(here, "../../artifacts/tauri-nexcore/evidence/beta2-pilot")));
mkdirSync(out, { recursive: true });
const port = 9333;
const ps = (script, cwd = here) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
  encoding: "utf-8", cwd,
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, NEXSPACE_TASKBAR_DEMO: "1" },
}).stdout;
// Asynchronous: the dialog only opens once the page request has been sent, so Node's event loop must keep running.
const py = (...a) => new Promise((done) => {
  const child = spawn("python", ["-X", "utf8", join(here, "bench/pilot_probe.py"), ...a], { stdio: ["ignore", "pipe", "ignore"] });
  let text = "";
  child.stdout.on("data", (d) => (text += d));
  child.on("close", () => done(text));
});
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const pngSize = (b64) => { const b = Buffer.from(b64, "base64"); return b.readUInt32BE(16) + "x" + b.readUInt32BE(20); };
const checks = [];
const check = (id, name, ok, detail = "") => { checks.push({ id, name, result: ok ? "PASS" : "FAIL", detail }); console.log(`${ok ? "PASS" : "FAIL"} ${id} ${name}${detail ? " · " + detail : ""}`); };

// ---- demo files -------------------------------------------------------------------------------------------------
const F = join(tmpdir(), "NexSpace-beta2-demo-" + Date.now().toString(36));
mkdirSync(F, { recursive: true });
const win = process.env.WINDIR || "C:\\Windows";
copyFileSync(join(win, "System32", "charmap.exe"), join(F, "Mapa de prueba.exe"));          // .exe with version info
copyFileSync(join(win, "System32", "notepad.exe"), join(F, "plutonium.exe"));               // name kept if not trusted
writeFileSync(join(F, "Notas.txt"), "Documento de prueba aislado de NexSpace.\r\n");
writeFileSync(join(F, "World War Z.url"), "[InternetShortcut]\r\nURL=steam://rungameid/699130\r\nIconFile=" + join(F, "Mapa de prueba.exe") + "\r\nIconIndex=0\r\n");
writeFileSync(join(F, "The Forest.url"), "[InternetShortcut]\r\nURL=https://example.com/\r\n");
const big = Buffer.alloc(26 * 1024 * 1024, 1);
writeFileSync(join(F, "Grande.bin"), big);
mkdirSync(join(F, "Carpeta"));
mkdirSync(join(F, "temporal"));
writeFileSync(join(F, "temporal", "app.txt"), "destino temporal");
writeFileSync(join(F, "Mover.txt"), "Este archivo se moverá durante la prueba.");
const markers = join(F, "markers");
mkdirSync(markers);
// Shortcuts: one opens a hidden PowerShell that only writes a marker file in the demo folder (proves «open» works
// without leaving a window); one whose destination is removed afterwards (broken shortcut).
const lnk = (name, target, args = "", icon = "") => ps(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${join(F, name)}');$s.TargetPath='${target}';$s.Arguments='${args.replace(/'/g, "''")}';$s.WindowStyle=7;${icon ? `$s.IconLocation='${icon}';` : ""}$s.Save()`);
const pwsh = join(win, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
lnk("Roblox Studio.lnk", pwsh, `-NoProfile -WindowStyle Hidden -Command "Set-Content -LiteralPath (Join-Path '${markers}' ((Get-Date).Ticks.ToString() + '.txt')) 'abierto'"`);
lnk("Juego antiguo.lnk", join(F, "temporal", "app.txt"));
lnk("Calculadora.lnk", join(win, "System32", "calc.exe"));
check("P0", "archivos de demostración creados", ["Roblox Studio.lnk", "Juego antiguo.lnk", "Calculadora.lnk"].every((n) => existsSync(join(F, n))), F);

const launch = ps(`./Run-Pilot.ps1 -NoExplorer 2>$null | Out-String`);
const session = /"id":\s*"([0-9a-f]+)"/.exec(launch)?.[1];
const hostPid = Number(/"hostPid":\s*(\d+)/.exec(launch)?.[1]);
const database = /"database":\s*"([^"]+)"/.exec(launch)?.[1]?.replace(/\\\\/g, "\\");
const build = /"build":\s*"([^"]+)"/.exec(launch)?.[1];
if (!session) { console.error("BLOCKED el piloto no arrancó"); process.exit(2); }
const data = dirname(database);
const result = { session, build, demoFolder: F, data, checks };
const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
const floatingOf = (url) => { try { return new URL(url).searchParams.get("floating") ?? ""; } catch { return ""; } };
const find = async (test) => { const t = (await pages().catch(() => [])).find((p) => test(floatingOf(p.url))); return t ? connect(t.webSocketDebuggerUrl) : null; };
const importedDirs = () => existsSync(join(data, "imported")) ? readdirSync(join(data, "imported")) : [];

try {
  const dock = await until(() => find((f) => f === "dock"), "No apareció NexDock.", 30_000);
  const manifest = await until(() => dock.read(`window.__TAURI_INTERNALS__.invoke("library", { request: { op: "manifest" } })`), "Sin manifiesto.", 20_000);
  const group = manifest.groups.find((g) => g.shown) ?? manifest.groups[0];
  const page = await until(() => find((f) => f === `group_${manifest.profile}_${group.id}`), "No apareció el contenedor.", 20_000);
  const owner = { profile: manifest.profile, target: group.id, category: false };
  const rows = async (limit = 60) => page.read(`window.__TAURI_INTERNALS__.invoke("library", { request: { op: "page", ...${JSON.stringify(owner)}, offset: 0, limit: ${limit} } })`);
  const call = (op, fields) => page.read(`window.__TAURI_INTERNALS__.invoke("library", { request: { op: ${JSON.stringify(op)}, ...${JSON.stringify(owner)}, ...${JSON.stringify(fields)} } }).then(() => "ok", (e) => String(e))`);
  // A picker call returns when the dialog closes; the dialog is driven meanwhile by the probe.
  const pick = async (fields, steps) => {
    const pending = page.read(`window.__TAURI_INTERNALS__.invoke("pick", ${JSON.stringify(fields)}).then(() => "ok", (e) => String(e))`);
    const driven = JSON.parse((await py("dialog", String(hostPid), steps)) || "{}");
    return { reply: await pending, driven };
  };
  const before = await rows();

  // ---- cancel without changes ----------------------------------------------------------------------------------
  const cancel = await pick({ folder: false }, "cancel");
  const afterCancel = await rows();
  check("R10", "cancelar «Añadir» en el selector de Windows no cambia nada", cancel.driven.ok && afterCancel.total === before.total, `diálogo «${cancel.driven.title}»`);

  // ---- add demo items through the real dialog ------------------------------------------------------------------
  const names = ["Mapa de prueba.exe", "plutonium.exe", "Notas.txt", "World War Z.url", "The Forest.url", "Roblox Studio.lnk", "Juego antiguo.lnk", "Calculadora.lnk", "Grande.bin", "Mover.txt"];
  const added = await pick({ folder: false }, F + "|" + names.map((n) => `"${n}"`).join(" "));
  // Folder picker: typing the path opens the folder; «Select folder» then selects it.
  const folderAdd = await pick({ folder: true }, join(F, "Carpeta") + "|=ok");
  // Break one shortcut (its destination is a demo file) after it was added.
  unlinkSync(join(F, "temporal", "app.txt"));
  await delay(800);
  let now = await rows();
  // The demo container may already hold fixture rows with the same file name: prefer the rows added by this run.
  const known = new Set(before.rows.map((r) => r.id));
  const byFile = (file) => now.rows.find((r) => (r.file ?? r.name) === file && !known.has(r.id)) ?? now.rows.find((r) => (r.file ?? r.name) === file);
  writeFileSync(join(out, "filas-tras-anadir.json"), JSON.stringify(now.rows.map((r) => ({ name: r.name, file: r.file, kind: r.kind, status: r.status, icon: now.art[r.key] ? pngSize(now.art[r.key]) : null })), null, 2));
  check("I4", "el selector real de Windows añade .exe, .lnk, .url, documentos y carpeta", added.driven.ok && folderAdd.driven.ok && names.every((n) => byFile(n)) && now.rows.some((r) => r.kind === "Folder"),
    `${now.total - before.total} elementos nuevos`);

  // ---- icons ---------------------------------------------------------------------------------------------------
  const icon = (file) => { const r = byFile(file); const b = r && now.art[r.key]; return b ? { size: pngSize(b), hash: createHash("sha1").update(b).digest("hex").slice(0, 12) } : null; };
  const icons = Object.fromEntries([...names, "Carpeta"].map((n) => [n, n === "Carpeta" ? (() => { const r = now.rows.find((x) => x.kind === "Folder"); const b = r && now.art[r.key]; return b ? { size: pngSize(b) } : null; })() : icon(n)]));
  result.icons = icons;
  for (const [n, i] of Object.entries(icons)) if (i?.size) writeFileSync(join(out, `icono-${n.replace(/[^\w.-]+/g, "_")}.png`), Buffer.from(now.art[(n === "Carpeta" ? now.rows.find((x) => x.kind === "Folder") : byFile(n)).key], "base64"));
  const own = ["Mapa de prueba.exe", "plutonium.exe", "Roblox Studio.lnk", "Calculadora.lnk", "The Forest.url"];
  check("I2a", "cada .exe/.lnk/.url recibe su propio icono (no el genérico del tipo)", own.every((n) => icons[n]) && new Set(own.map((n) => icons[n].hash)).size === own.length,
    own.map((n) => `${n}: ${icons[n]?.hash}`).join(", "));
  // A .url's IconFile must be honoured (the Shell's handler needs STA): the link shows the program's icon, not the
  // blank page of a plain .url. The plain .url is in I2a instead (its own browser icon).
  check("I2b", "el .url con IconFile usa el icono indicado (el del programa, no el del .url genérico)", !!icons["World War Z.url"] && icons["World War Z.url"].hash === icons["Mapa de prueba.exe"]?.hash && icons["World War Z.url"].hash !== icons["The Forest.url"]?.hash,
    `World War Z.url ${icons["World War Z.url"]?.hash} · The Forest.url ${icons["The Forest.url"]?.hash} · programa ${icons["Mapa de prueba.exe"]?.hash}`);
  check("I2c", "documentos y carpetas tienen icono del sistema", !!icons["Notas.txt"] && !!icons["Carpeta"]);
  const sizes = [...new Set(Object.values(icons).filter(Boolean).map((i) => i.size))];
  check("I2d", "nitidez: los iconos llegan al tamaño pedido para la escala actual (sin reescalar)", sizes.length === 1, `tamaños: ${sizes.join(", ")}`);

  // ---- names ---------------------------------------------------------------------------------------------------
  result.names = now.rows.map((r) => ({ name: r.name, file: r.file, friendly: r.friendly, status: r.status, origin: r.origin }));
  check("N5", "nombres reales: .exe con descripción fiable muestra el nombre del programa", !!byFile("Mapa de prueba.exe")?.friendly, `friendly=${byFile("Mapa de prueba.exe")?.friendly}`);
  check("N6", "acceso directo roto (destino eliminado) se informa como «target-missing»", byFile("Juego antiguo.lnk")?.status === "target-missing");

  // ---- import --------------------------------------------------------------------------------------------------
  const lnkRow = byFile("Roblox Studio.lnk");
  const lnkHash = sha(join(F, "Roblox Studio.lnk"));
  const lnkTime = statSync(join(F, "Roblox Studio.lnk")).mtimeMs;
  // Since the beta.2 fix, adding a shortcut already keeps NexSpace's own copy: importing it again is refused as such.
  check("R11", "un acceso directo añadido queda importado al añadirlo", lnkRow.origin === "imported" && (await call("import", { item: lnkRow.id })) === "already-imported", `origen ${lnkRow.origin}`);
  check("R12", "el original no cambió (hash y fecha)", sha(join(F, "Roblox Studio.lnk")) === lnkHash && statSync(join(F, "Roblox Studio.lnk")).mtimeMs === lnkTime);
  check("R13", "importar un documento pequeño", (await call("import", { item: byFile("Notas.txt").id })) === "ok");
  const dirsAfterOk = importedDirs();
  const refusals = {
    program: await call("import", { item: byFile("plutonium.exe").id }),
    folder: await call("import", { item: now.rows.find((r) => r.kind === "Folder").id }),
    large: await call("import", { item: byFile("Grande.bin").id }),
    broken: await call("import", { item: byFile("Juego antiguo.lnk").id }),
  };
  result.refusals = refusals;
  check("R14", "rechaza programas, carpetas, archivos grandes y accesos rotos", refusals.program === "import-program" && refusals.folder === "import-folder" && refusals.large === "import-too-large" && refusals.broken === "target-missing", JSON.stringify(refusals));
  check("R15", "los rechazos no dejan residuos", JSON.stringify(importedDirs()) === JSON.stringify(dirsAfterOk), `${dirsAfterOk.length} copias`);
  now = await rows();
  const imported = now.rows.filter((r) => r.origin === "imported").map((r) => r.file);
  check("R16", "la referencia apunta a la copia gestionada (origen «importado»), con el mismo nombre", imported.includes("Roblox Studio.lnk") && imported.includes("Notas.txt"));
  // The copy's contents match the original document byte for byte.
  const copies = dirsAfterOk.flatMap((d) => readdirSync(join(data, "imported", d)).filter((f) => f !== "origin.json").map((f) => join(data, "imported", d, f)));
  check("R17", "la copia es idéntica al original (SHA-256)", copies.some((c) => basename(c) === "Notas.txt" && sha(c) === sha(join(F, "Notas.txt"))));

  // ---- open the imported shortcut, remove the demo original, open again ----------------------------------------
  const openedBefore = readdirSync(markers).length;
  const opened = await call("open", { item: byFile("Roblox Studio.lnk").id });
  await until(() => readdirSync(markers).length > openedBefore, "El elemento importado no se abrió.", 15_000).catch(() => 0);
  check("R18", "abrir el elemento importado funciona", opened === "ok" && readdirSync(markers).length > openedBefore);
  renameSync(join(F, "Roblox Studio.lnk"), join(F, "Roblox Studio.lnk.retirado")); // the test «tidies the desktop»
  await delay(500);
  now = await rows();
  const second = await call("open", { item: byFile("Roblox Studio.lnk").id });
  await until(() => readdirSync(markers).length > openedBefore + 1, "El importado no abrió tras retirar el original.", 15_000).catch(() => 0);
  check("R19", "tras retirar el original de prueba, el importado sigue disponible y abre", byFile("Roblox Studio.lnk")?.status !== "missing" && second === "ok" && readdirSync(markers).length > openedBefore + 1);

  // ---- locate ----------------------------------------------------------------------------------------------------
  mkdirSync(join(F, "nuevo"));
  renameSync(join(F, "Mover.txt"), join(F, "nuevo", "Mover.txt"));
  await delay(500);
  now = await rows();
  const moved = byFile("Mover.txt");
  check("R20", "un documento movido aparece como no disponible", moved?.status === "missing", moved?.status);
  const locCancel = await pick({ folder: false, item: moved.id }, "cancel");
  const stillMissing = (await rows()).rows.find((r) => r.id === moved.id);
  check("R21", "cancelar «Localizar…» no cambia la referencia", locCancel.driven.ok && stillMissing?.status === "missing");
  const loc = await pick({ folder: false, item: moved.id }, join(F, "nuevo", "Mover.txt"));
  await delay(500);
  now = await rows();
  const fixed = now.rows.find((r) => (r.file ?? r.name) === "Mover.txt");
  check("R22", "«Localizar…» con el selector real repara la referencia y conserva nombre y posición", loc.driven.ok && fixed?.status === "available" && fixed?.index === moved.index && fixed?.name === moved.name, `estado ${fixed?.status}, posición ${moved.index}→${fixed?.index}`);
  check("R23", "los archivos de prueba no se renombraron, copiaron ni borraron por NexSpace", existsSync(join(F, "nuevo", "Mover.txt")) && existsSync(join(F, "plutonium.exe")) && existsSync(join(F, "Notas.txt")));

  // ---- NexDock: pinned programs ----------------------------------------------------------------------------------
  const pinned = [{ path: join(F, "Mapa de prueba.exe"), name: "Mapa" }, { path: join(win, "System32", "notepad.exe"), name: "Bloc de notas" }];
  await dock.read(`(async () => { const i = window.__TAURI_INTERNALS__.invoke; const m = await i("library", { request: { op: "manifest" } });
    const look = (() => { try { return JSON.parse(m.ui.look || "{}"); } catch { return {}; } })();
    look.v = 1; look.taskbar = { ...(look.taskbar || {}), mode: "companion", pinned: ${JSON.stringify(pinned)} };
    await i("library", { request: { op: "setUi", profile: m.profile, ui: { ...m.ui, look: JSON.stringify(look) } } }); return true; })()`);
  await delay(3000);
  const bar = await until(() => find((f) => f === "dock"), "NexDock no volvió.", 15_000);
  const pinImages = await until(() => bar.read(`(() => { const imgs = [...document.querySelectorAll(".nx-tb-apps img, [data-app] img, .nx-tb-app img")].map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, alt: i.closest("[aria-label]")?.getAttribute("aria-label") || "" })); return imgs.length >= 2 ? imgs : null; })()`), "Sin iconos anclados.", 15_000).catch(() => []);
  result.pinned = pinImages;
  check("I5", "NexDock muestra el icono real de los programas anclados (sin ventana abierta)", pinImages.length >= 2 && pinImages.every((i) => i.w >= 48), JSON.stringify(pinImages));
  await bar.send("Page.captureScreenshot", { format: "png" }).then((s) => writeFileSync(join(out, "nexdock-anclados.png"), Buffer.from(s.data, "base64"))).catch(() => 0);
  await page.send("Page.captureScreenshot", { format: "png" }).then((s) => writeFileSync(join(out, "contenedor-demo.png"), Buffer.from(s.data, "base64"))).catch(() => 0);
} finally {
  ps(`./Run-Pilot.ps1 -StopSession ${session} 2>$null | Out-String`);
}

// ---- after the session: backup includes the imported copies; icon sizes for other display scales ---------------
const core = join(dirname(dirname(database)), "..");
const buildDir = join(here, "../../artifacts/tauri-nexcore/builds", build, "core", "NexSpace.CorePilot.exe");
const backup = spawnSync(buildDir, ["--backup-beta", data, "0.3.0-beta.1", "0.3.0-beta.2", "version-change"], { encoding: "utf-8" });
let manifestB = null;
try {
  const folder = JSON.parse(backup.stdout.trim().split("\n").at(-1)).folder;
  manifestB = JSON.parse(readFileSync(join(data, "backups", folder, "manifest.json"), "utf-8"));
  const ok = manifestB.imported?.files >= 4 && manifestB.imported.entries.every((e) => sha(join(data, "backups", folder, "imported", e.Path)).toUpperCase() === e.Sha256 && sha(join(data, "imported", e.Path)).toUpperCase() === e.Sha256);
  check("R24", "la copia de seguridad incluye las importaciones, verificadas por SHA-256", ok, `${manifestB.imported?.files} archivos, ${manifestB.imported?.bytes} bytes`);
} catch (e) {
  check("R24", "la copia de seguridad incluye las importaciones", false, String(e) + " " + backup.stdout + backup.stderr);
}
result.backup = manifestB && { files: manifestB.imported.files, bytes: manifestB.imported.bytes, userVersion: manifestB.userVersion, quickCheck: manifestB.quickCheck };
void core;
writeFileSync(join(out, "resultado.json"), JSON.stringify(result, null, 2));
rmSync(F, { recursive: true, force: true });
const failed = checks.filter((c) => c.result !== "PASS").length;
console.log(`${checks.length - failed}/${checks.length} comprobaciones correctas`);
process.exit(failed ? 1 : 0);
