// Release Ready 0.3.0 · verifies that an assembled release is what the installed updater will accept.
//
//   node bench/Verify-UpdateRelease.mjs <release folder> <public key .pub> [--expect-base <url>] [--json <out>]
//
// It reproduces the checks of tauri-plugin-updater 2.x (minisign-verify) with Node's own crypto (Ed25519 and
// BLAKE2b-512); no dependencies and no network. Checks:
//   - latest.json: version, notes, pub_date, platforms windows-x86_64-nsis / windows-x86_64;
//   - every platform url names the installer of the folder (GitHub turns spaces into dots) under the expected base;
//   - the platform signature is the .sig file next to the installer;
//   - the minisign signature verifies the installer bytes with the given public key (key id, Ed25519, global
//     signature over the trusted comment), and the trusted comment binds file name and version (requireSignedVersion);
//   - SHA256SUMS.txt matches the files; build-manifest.json agrees on version, installer hash and public key hash.
// Exit code 0 only when every check passes. Never reads or prints a private key.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";

const [dir, pubPath, ...rest] = process.argv.slice(2);
if (!dir || !pubPath) {
  console.error("uso: node Verify-UpdateRelease.mjs <carpeta de release> <clave .pub> [--expect-base <url>] [--json <salida>]");
  process.exit(2);
}
const opt = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
const checks = [];
const check = (name, ok, detail = "") => checks.push({ name, result: ok ? "PASS" : "FAIL", detail: String(detail) });
const text = (b64) => Buffer.from(b64.trim(), "base64").toString("utf8");
const lines = (s) => s.split(/\r?\n/).filter((l) => l.length);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex").toUpperCase();

// Tauri .pub = base64(minisign public key file): comment line + base64("Ed" | key id (8) | Ed25519 key (32)).
function parsePublicKey(file) {
  const raw = Buffer.from(lines(text(readFileSync(file, "utf8")))[1], "base64");
  if (raw.length !== 42 || raw.subarray(0, 2).toString() !== "Ed") throw new Error("clave pública minisign no válida");
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw.subarray(10)]);
  return { keyId: raw.subarray(2, 10), key: createPublicKey({ key: spki, format: "der", type: "spki" }) };
}
// Tauri .sig = base64(minisign signature file): untrusted comment, base64(alg | key id | sig 64), trusted comment, global sig.
function parseSignature(b64) {
  const l = lines(text(b64));
  const raw = Buffer.from(l[1], "base64");
  const trusted = l[2].replace(/^trusted comment: /, "");
  return { alg: raw.subarray(0, 2).toString(), keyId: raw.subarray(2, 10), sig: raw.subarray(10, 74), trusted, global: Buffer.from(l[3], "base64") };
}
// Tauri writes "timestamp:<n>	file:<name>	version:<v>" (tab separated; file names may contain spaces).
const fields = (trusted) => Object.fromEntries(trusted.split("	").map((kv) => kv.split(/:(.*)/s).slice(0, 2)));

let report = { folder: basename(dir) };
try {
  const pub = parsePublicKey(pubPath);
  report.publicKeyId = pub.keyId.toString("hex").toUpperCase();
  const latest = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(join(dir, "build-manifest.json"), "utf8"));
  const installers = readdirSync(dir).filter((f) => f.endsWith("-setup.exe"));
  check("un único instalador en la carpeta", installers.length === 1, installers.join(", "));
  const installer = installers[0];
  const bytes = readFileSync(join(dir, installer));
  report = { ...report, version: latest.version, installer, bytes: bytes.length, sha256: sha256(bytes) };

  check("latest.json: versión semver", /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(latest.version ?? ""), latest.version);
  check("latest.json: versión = build-manifest", latest.version === manifest.version, `${latest.version} / ${manifest.version}`);
  check("instalador nombrado con la versión", installer.includes(`_${latest.version}_x64-setup.exe`), installer);
  check("latest.json: notas presentes", typeof latest.notes === "string" && latest.notes.trim().length > 0);
  check("latest.json: pub_date RFC 3339", /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(latest.pub_date ?? ""), latest.pub_date);
  const asset = installer.replaceAll(" ", ".");
  const base = opt("--expect-base") ?? `https://github.com/duvanmesal/NexSpace/releases/download/v${latest.version}/`;
  const sigFile = readFileSync(join(dir, `${installer}.sig`), "utf8").trim();
  for (const platform of ["windows-x86_64-nsis", "windows-x86_64"]) {
    const p = latest.platforms?.[platform];
    check(`${platform}: presente`, !!p);
    if (!p) continue;
    check(`${platform}: url = <base>/${asset}`, p.url === base.replace(/\/?$/, "/") + encodeURIComponent(asset), p.url);
    check(`${platform}: url https`, p.url.startsWith("https://") || base.startsWith("http://127.0.0.1"), p.url);
    check(`${platform}: firma = archivo .sig`, p.signature?.trim() === sigFile);
  }
  const s = parseSignature(sigFile);
  const t = fields(s.trusted);
  report.trustedComment = s.trusted;
  check("firma: algoritmo ED (BLAKE2b-512 + Ed25519)", s.alg === "ED", s.alg);
  check("firma: id de clave = clave pública", s.keyId.equals(pub.keyId), s.keyId.toString("hex").toUpperCase());
  const digest = createHash("blake2b512").update(bytes).digest();
  check("firma: verifica los bytes del instalador", verify(null, digest, pub.key, s.sig));
  check("firma: comentario de confianza autenticado", verify(null, Buffer.concat([s.sig, Buffer.from(s.trusted)]), pub.key, s.global));
  check("firma: file = instalador", t.file === installer, t.file);
  check("firma: version = latest.json (requireSignedVersion)", t.version === latest.version, t.version);

  const sums = Object.fromEntries(lines(readFileSync(join(dir, "SHA256SUMS.txt"), "utf8")).map((l) => { const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(l); return m ? [m[2], m[1]] : [l, ""]; }));
  for (const [name, hash] of Object.entries(sums)) {
    check(`SHA256SUMS: ${name}`, existsSync(join(dir, name)) && sha256(readFileSync(join(dir, name))) === hash.toUpperCase());
  }
  check("SHA256SUMS incluye instalador, .sig y latest.json", [installer, `${installer}.sig`, "latest.json"].every((n) => n in sums));
  check("build-manifest: hash del instalador", manifest.hashes?.[installer]?.toUpperCase() === report.sha256);
  check("build-manifest: hash de la clave pública", manifest.updater?.publicKeySha256 === sha256(readFileSync(pubPath)), manifest.updater?.keyKind);
} catch (e) {
  check("lectura de la release", false, e.message);
}
report.checks = checks;
report.result = checks.length && checks.every((c) => c.result === "PASS") ? "PASS" : "FAIL";
if (opt("--json")) writeFileSync(opt("--json"), JSON.stringify(report, null, 2));
for (const c of checks) console.log(`${c.result.padEnd(4)}  ${c.name}${c.detail && c.result === "FAIL" ? `  (${c.detail})` : ""}`);
console.log(`${report.result}: ${report.folder} · ${report.version} · ${report.installer}`);
process.exit(report.result === "PASS" ? 0 : 1);
