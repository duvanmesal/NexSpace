/**
 * «Igualar tamaños» (Organizar › Contenedores). Pure: what the buttons apply to and what the result says.
 * The selection and the reference live in React state, so they can name containers that were hidden, deleted or
 * belong to another profile since they were picked; only visible containers ever count.
 */
export interface EqualizeScope {
  /** Containers the action is sent for. */
  targets: string[];
  /** Containers of the selection that are still visible (0 → «todos los visibles»). */
  selected: string[];
  /** Reference container id, or "" for the standard size. */
  reference: string;
}

export function equalizeScope(visible: readonly string[], selected: readonly string[], reference: string): EqualizeScope {
  const shown = new Set(visible);
  const live = selected.filter((id, i) => shown.has(id) && selected.indexOf(id) === i);
  return {
    targets: live.length ? live : [...visible],
    selected: live,
    reference: shown.has(reference) ? reference : "",
  };
}

/** Message after the native call, from the number of containers it really resized. */
export function equalizeMessage(op: "standard" | "match", resized: number | undefined): { text: string; changed: boolean } {
  if (!resized) return { text: "No se cambió ningún contenedor: no hay contenedores visibles en la selección.", changed: false };
  const what = resized === 1 ? "1 contenedor" : `${resized} contenedores`;
  return { text: op === "standard" ? `Tamaño estándar aplicado a ${what}.` : `Tamaños igualados (${what}).`, changed: true };
}
