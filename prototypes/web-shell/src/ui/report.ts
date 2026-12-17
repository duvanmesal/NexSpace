import { invoke } from "@tauri-apps/api/core";

/**
 * Errores de la interfaz al registro común (plan R1). Solo el tipo, un mensaje corto y el sitio del código empaquetado:
 * el host vuelve a quitar rutas y correos, limita el tamaño y admite 20 líneas cada 10 s por ventana.
 */
const recent = new Map<string, number>();

/** Last part of a script URL with its line: `index-3f9a.js:12:345`. */
export function codeSite(stack: string | undefined): string | undefined {
  const frame = stack?.split("\n").find((line) => /\.(js|tsx?|mjs)(\?[^:]*)?:\d+:\d+/.test(line));
  const match = frame?.match(/([\w.-]+\.(?:js|tsx?|mjs))(?:\?[^:]*)?:(\d+):(\d+)/);
  return match ? `${match[1]}:${match[2]}:${match[3]}` : undefined;
}

export function describeError(error: unknown): { msg: string; site?: string } {
  if (error instanceof Error) return { msg: `${error.name}: ${error.message}`.slice(0, 300), site: codeSite(error.stack) };
  return { msg: String(error ?? "desconocido").slice(0, 300) };
}

export function reportError(ev: "ui.error" | "ui.rejection" | "ui.module", error: unknown, data: Record<string, unknown> = {}) {
  const { msg, site } = describeError(error);
  const key = `${ev}|${msg}|${site}`;
  const now = Date.now();
  if (now - (recent.get(key) ?? 0) < 5000) return; // the same error in a loop is written once
  recent.set(key, now);
  if (recent.size > 50) recent.clear();
  void invoke("log", { lvl: "error", ev, msg, data: { ...data, site } }).catch(() => {});
}

let installed = false;
export function installErrorReporting() {
  if (installed) return;
  installed = true;
  window.addEventListener("error", (e) => reportError("ui.error", e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportError("ui.rejection", e.reason));
}
