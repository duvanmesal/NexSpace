import { invoke } from "@tauri-apps/api/core";

export type Row = {
  id: string;
  name: string;
  key: string;
  kind: string;
  status: string;
  /** Absolute position in the container's ordered list. */
  index: number;
  category: string;
};
export type Ui = {
  material: "native" | "glass" | "reinforced" | "solid" | "system";
  motion: "system" | "reduced" | "full";
  accent: string;
  tileSize: "compact" | "comfortable" | "large";
  searchShortcut: string;
  globalSearchShortcut: string;
  /** Liquid Glass 3.1 appearance document (JSON, see engine/look.ts). Empty = derived from the fields above. */
  look?: string;
};
export const DEFAULT_UI: Ui = {
  material: "glass",
  motion: "system",
  accent: "system",
  tileSize: "comfortable",
  searchShortcut: "Ctrl+F",
  globalSearchShortcut: "Ctrl+Shift+F",
  look: "",
};
export type Page = {
  multipleDisplays?: boolean;
  vertical: boolean;
  name: string;
  rows: Row[];
  art: Record<string, string | null>;
  total: number;
  offset?: number;
  list: boolean;
  collapsed: boolean;
  locked: boolean;
  ui?: Ui;
  canUndo?: boolean;
  organizable?: boolean;
};
export type SearchResult = { query: string; total: number; rows: Row[]; art: Record<string, string | null> };
export type GlobalHit = { row: Row; ownerId: string; owner: string; isCategory: boolean };
export type OwnerHit = { id: string; name: string; isCategory: boolean; count: number };
export type GlobalResult = { query: string; total: number; rows: GlobalHit[]; owners: OwnerHit[]; art: Record<string, string | null> };
export type Plan = {
  mode: string;
  rules: string[];
  moved: number;
  changes: Array<{ id: string; name: string; from: number; to: number }>;
  applied: boolean;
  canUndo: boolean;
};
export type Group = { id: string; name: string; shown: boolean };
export type Category = { id: string; name: string; glyph: string; containerId: string | null };
export type Manifest = {
  profile: string;
  profiles: Group[];
  groups: Group[];
  categories: Category[];
  vertical: boolean;
  selected: string | null;
  hotkey: boolean;
  ui?: Ui;
  dock?: { size: number; spacing: number };
};
export type Fields = {
  name?: string;
  offset?: number;
  target?: string;
  item?: string;
  link?: string | null;
  flag?: boolean;
  limit?: number;
  query?: string;
  mode?: string;
  index?: number;
  capacity?: number;
  ui?: Ui;
};

export const label = new URLSearchParams(location.search).get("floating") || "dock";
export const [role, profile, target] = label.split("_");
export const panel = role === "group" || role === "category";

export const native = (op: string, extra: object = {}) => invoke("surface", { op, ...extra });
export const request = <T,>(op: string, fields: object) => invoke<T>("library", { request: { op, ...fields } });

export const messages: Record<string, string> = {
  missing: "El recurso ya no está en su ubicación.",
  "unknown-reference": "La referencia ya no está disponible.",
  "stale-profile": "Cambió el perfil. Recarga esta ventana.",
  disconnected: "Se perdió la conexión con NexCore.",
  timeout: "NexCore tardó demasiado en responder.",
  "duplicate-reference": "Esta referencia ya está en el grupo.",
  "invalid-workspace": "Comprueba el nombre, vínculo u orden de la categoría.",
  "invalid-preferences": "Esa combinación de preferencias no es válida.",
  "nothing-to-undo": "No hay una reorganización que deshacer.",
  "not-organizable": "Esta lista se ordena desde su contenedor enlazado.",
  "not-found": "El contenedor está oculto o ya no existe.",
  "invalid-profile-name": "Escribe un nombre para el perfil visual.",
  "duplicate-profile-name": "Ya existe un perfil visual con ese nombre.",
  "invalid-profile": "El texto pegado no es un perfil visual exportado por NexSpace.",
};
export const describe = (e: unknown) => messages[String(e)] || "No se pudo completar la operación (" + String(e) + ").";
