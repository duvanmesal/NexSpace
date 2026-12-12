/**
 * 0.3.0-beta.2 · Texts of «Importar carpeta a NexSpace» (pure, unit-tested). NexCore plans the copy, the user confirms
 * with the estimate in front of them, the copy runs in the background and is verified before the element changes.
 */
export interface FolderPlan {
  name: string;
  refusal: string | null;
  files: number;
  folders: number;
  bytes: number;
  skipped: number;
  skippedSample: { path: string; reason: string }[];
  destination: string;
}
export type FolderJobStatus =
  | { state: "copying"; copied: number; total: number; bytes: number; totalBytes: number }
  | { state: "done"; files: number; folders: number; bytes: number; skipped: number; path: string }
  | { state: "failed"; code: string; file: string | null }
  | { state: "cancelled" };

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0).replace(".", ",")} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0).replace(".", ",")} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace(".", ",")} GB`;
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const reasons: Record<string, string> = { program: "programas o scripts", link: "enlaces a otras carpetas", unreadable: "carpetas sin permiso de lectura", system: "archivos del sistema" };

/** 0.3.0-beta.2 · Facts of the copy shown before confirming, one per line (add flow and «Importar carpeta»). */
export function folderPlanFacts(p: FolderPlan): { label: string; value: string }[] {
  const facts = [
    { label: "Tamaño", value: `${size(p.bytes)} · ${plural(p.files, "archivo", "archivos")}${p.folders ? ` en ${plural(p.folders, "subcarpeta", "subcarpetas")}` : ""}` },
    { label: "Destino", value: p.destination },
  ];
  if (p.skipped) {
    const kinds = [...new Set(p.skippedSample.map((s) => reasons[s.reason] ?? s.reason))];
    facts.push({ label: "No se copia", value: `${plural(p.skipped, "elemento", "elementos")}: ${kinds.join(", ")}` });
  }
  return facts;
}

export function folderProgressText(s: Extract<FolderJobStatus, { state: "copying" }>): { text: string; percent: number } {
  const percent = s.totalBytes > 0 ? Math.min(100, Math.round((s.bytes / s.totalBytes) * 100)) : s.total > 0 ? Math.round((s.copied / s.total) * 100) : 100;
  return { text: `Copiando y verificando: ${s.copied} de ${s.total} archivos · ${size(s.bytes)} de ${size(s.totalBytes)}`, percent };
}

export function folderResultText(s: Exclude<FolderJobStatus, { state: "copying" }>, describe: (code: string) => string): { text: string; ok: boolean } {
  switch (s.state) {
    case "done":
      return { ok: true, text: `Carpeta importada: ${plural(s.files, "archivo verificado", "archivos verificados")}${s.skipped ? ` (${s.skipped} sin copiar)` : ""}. Ya puedes quitar el original del escritorio.` };
    case "cancelled":
      return { ok: false, text: "Copia cancelada. No se guardó nada: el elemento queda como vínculo a la carpeta original." };
    case "failed":
      return { ok: false, text: `No se importó la carpeta: ${describe(s.code)}${s.file ? ` (${s.file})` : ""} No se guardó ninguna copia parcial: el elemento queda como vínculo a la carpeta original.` };
  }
}
