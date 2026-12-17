import { invoke } from "@tauri-apps/api/core";

/**
 * widgets-v2 (aprobado 2026-12-17) · Los widgets del escritorio. Cada uno es una ventana FLOATING pequeña que el host
 * crea al ponerlo en el escritorio (Espacio de trabajo › Mi espacio › Widgets) y destruye al quitarlo.
 */
import type { DeskKind } from "./model";
export { DESK_KINDS, type DeskKind } from "./model";

export const DESK_WIDGETS: Record<DeskKind, { name: string; text: string; data: string }> = {
  clock: { name: "Reloj", text: "La hora grande y la fecha. Nada más.", data: "Datos del equipo" },
  timer: { name: "Temporizador de enfoque", text: "Bloques de trabajo con un anillo que se vacía y la cuenta de rondas. Un clic lo pausa.", data: "Solo en este equipo" },
  stats: { name: "Equipo", text: "Procesador, memoria y espacio libre del disco del sistema, con barras finas.", data: "Lo lee mientras está en el escritorio" },
  links: { name: "Accesos", text: "Los primeros ocho elementos de un contenedor, a un clic. Son sus referencias: no se copia ni se mueve nada.", data: "Referencias, como los contenedores" },
  note: { name: "Nota rápida", text: "Escribes y se guarda sola. Sin formato ni carpetas.", data: "Solo en este equipo" },
};

export { deskKindOf } from "./model";

/** Lo que un widget pide al host, solo sobre sí mismo. */
export const deskWidget = (op: "read" | "save" | "move" | "end" | "close" | "load", extra: { data?: object; at?: { x: number; y: number } } = {}) =>
  invoke("desk_widget", { op, kind: null, on: null, x: extra.at?.x ?? null, y: extra.at?.y ?? null, data: extra.data ?? null });

/** Desde el Espacio de trabajo: cuáles están en el escritorio, y ponerlos o quitarlos. */
export const listDeskWidgets = () => invoke<{ on: DeskKind[] }>("desk_widget", { op: "list", kind: null, on: null, x: null, y: null, data: null });
export const setDeskWidget = (kind: DeskKind, on: boolean) => invoke<{ on: DeskKind[] }>("desk_widget", { op: "set", kind, on, x: null, y: null, data: null });
