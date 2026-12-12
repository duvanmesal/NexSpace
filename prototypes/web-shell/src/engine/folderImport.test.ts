import { test } from "node:test";
import assert from "node:assert/strict";
import { folderPlanFacts, folderProgressText, folderResultText, size } from "./folderImport.ts";

test("carpeta: el aviso previo dice cuánto, dónde y qué se omite", () => {
  const f = folderPlanFacts({ name: "Proyecto", refusal: null, files: 5, folders: 3, bytes: 2_500_000, skipped: 2, skippedSample: [{ path: "a.exe", reason: "program" }, { path: "x", reason: "link" }], destination: "C:/D/imported" });
  assert.deepEqual(f.map((x) => x.label), ["Tamaño", "Destino", "No se copia"]);
  assert.equal(f[0].value, "2,4 MB · 5 archivos en 3 subcarpetas");
  assert.equal(f[1].value, "C:/D/imported");
  assert.match(f[2].value, /2 elementos: programas o scripts, enlaces a otras carpetas/);
});
test("carpeta: progreso, resultado verificado, cancelación y fallo con el archivo causante", () => {
  assert.equal(folderProgressText({ state: "copying", copied: 2, total: 4, bytes: 512, totalBytes: 1024 }).percent, 50);
  assert.equal(folderProgressText({ state: "copying", copied: 0, total: 0, bytes: 0, totalBytes: 0 }).percent, 100);
  assert.match(folderResultText({ state: "done", files: 5, folders: 3, bytes: 10, skipped: 0, path: "p" }, String).text, /5 archivos verificados/);
  assert.equal(folderResultText({ state: "cancelled" }, String).ok, false);
  const f = folderResultText({ state: "failed", code: "import-file-busy", file: "Docs\informe.md" }, () => "un archivo está en uso.");
  assert.match(f.text, /en uso\. \(Docs\informe\.md\) No se guardó ninguna copia parcial/);
  assert.equal(size(900), "900 B");
  assert.equal(size(3 * 1024 ** 3), "3,0 GB");
});
