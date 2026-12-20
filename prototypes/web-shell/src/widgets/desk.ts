import { invoke } from "@tauri-apps/api/core";

/**
 * widgets-v2 (aprobado 2026-12-17) · Los widgets del escritorio. Cada uno es una ventana FLOATING pequeña que el host
 * crea al ponerlo en el escritorio (Espacio de trabajo › Mi espacio › Widgets) y destruye al quitarlo.
 */
import type { DeskKind } from "./model";
export { DESK_KINDS, type DeskKind } from "./model";

export const DESK_WIDGETS: Record<DeskKind, { name: string; text: string; data: string }> = {
  clock: { name: "Reloj", text: "La hora y la curva del día, un reloj de agujas o el mes entero.", data: "Datos del equipo" },
  timer: { name: "Temporizador de enfoque", text: "Bloques de trabajo y descanso. El agua baja mientras te enfocas y sube al descansar.", data: "Solo en este equipo" },
  stats: { name: "Equipo", text: "Si todo va bien, qué programa usa más memoria y los dos últimos minutos del procesador.", data: "Lo lee mientras está en el escritorio" },
  links: { name: "Accesos", text: "Lo último que abriste de un contenedor y el resto a un clic. Son sus referencias: no se copia ni se mueve nada.", data: "Referencias, como los contenedores" },
  note: { name: "Nota rápida", text: "Varias notas que se guardan solas. Empieza una línea con un guion y será una tarea.", data: "Solo en este equipo" },
};

export { deskKindOf } from "./model";

/** Lo que un widget pide al host, solo sobre sí mismo. */
export const deskWidget = (op: "read" | "save" | "move" | "end" | "close" | "load" | "recent", extra: { data?: object; at?: { x: number; y: number }; kind?: DeskKind } = {}) =>
  invoke("desk_widget", { op, kind: extra.kind ?? null, on: null, x: extra.at?.x ?? null, y: extra.at?.y ?? null, data: extra.data ?? null });

/** ADR-032 · organizadores: cuáles hay y en cuál está cada widget. */
export const listOrganizers = () => invoke<{ ids: string[]; widgets: Partial<Record<DeskKind, string>> }>("organizer", { op: "list", target: null, data: null });
export const organizerCall = (op: "read" | "set" | "save" | "take" | "release" | "folder" | "link" | "used", extra: { target?: string; data?: object } = {}) =>
  invoke<unknown>("organizer", { op, target: extra.target ?? null, data: extra.data ?? null });
/** Widgets que pueden vivir dentro de un organizador (Accesos no: el organizador ya muestra sus accesos). */
export const INSIDE_KINDS: DeskKind[] = ["clock", "timer", "stats", "note"];

/** ADR-032 · el tamaño del widget en celdas: sin argumento lo lee; con [columnas, filas] lo cambia. */
export const deskWidgetSize = (cells?: [number, number]) =>
  invoke<{ cells: [number, number]; sizes: [number, number][] }>("desk_widget", { op: "size", kind: null, on: null, x: cells?.[0] ?? null, y: cells?.[1] ?? null, data: null });

/** Dónde está cada widget encendido: su ventana (px lógicos), su tamaño en celdas y el aire alrededor del vidrio. */
export type DeskPlaced = Partial<Record<DeskKind, { at: { x: number; y: number } | null; cells: [number, number]; window: [number, number]; room: number; sizes: [number, number][] }>>;

/** Desde el Espacio de trabajo: cuáles están en el escritorio, y ponerlos o quitarlos. */
export const listDeskWidgets = () => invoke<{ on: DeskKind[]; placed: DeskPlaced }>("desk_widget", { op: "list", kind: null, on: null, x: null, y: null, data: null });
/** Modo organizar · pone un widget en un sitio (px lógicos de su ventana) y, si se da, en otro tamaño. */
export const placeDeskWidget = (kind: DeskKind, at: { x: number; y: number } | null, cells?: [number, number]) =>
  invoke<{ on: DeskKind[]; placed: DeskPlaced }>("desk_widget", { op: "place", kind, on: null, x: at?.x ?? null, y: at?.y ?? null, data: cells ? { cells } : null });
export const setDeskWidget = (kind: DeskKind, on: boolean) => invoke<{ on: DeskKind[]; placed: DeskPlaced }>("desk_widget", { op: "set", kind, on, x: null, y: null, data: null });
