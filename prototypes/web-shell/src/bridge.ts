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
  /** 0.3.0-beta.2 · real file name (with extension) of a local reference; presentation only. */
  file?: string | null;
  /** 0.3.0-beta.2 · trusted program name from the version resource (.exe). */
  friendly?: string | null;
  /** 0.3.0-beta.2 · «reference» depends on its original; «imported» is a copy kept by NexSpace. */
  origin?: "reference" | "imported";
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
const bits = label.split("_");
/**
 * 0.3.0-beta.2 (L2) · NexDock's single popup window («dockpanel») also draws the open category: the host assigns
 * it at each open (setCategoryScope) and clears it when the popup goes back to a Companion panel. Live bindings.
 */
export let role = bits[0];
export let profile = bits[1];
export let target = bits[2];
export function setCategoryScope(p: string, id: string) {
  role = "category";
  profile = p;
  target = id;
}
export function clearCategoryScope() {
  role = bits[0];
  profile = bits[1];
  target = bits[2];
}
/** Per-surface key for remembered UI state (page number…); the dock popup keys it by the category it shows. */
export const surfaceKey = () => (label === "dockpanel" && role === "category" ? `category_${profile}_${target}` : label);
export const panel = role === "group" || role === "category";

export const native = (op: string, extra: object = {}) => invoke("surface", { op, ...extra });
export const request = <T,>(op: string, fields: object) => invoke<T>("library", { request: { op, ...fields } });

export const messages: Record<string, string> = {
  missing: "El recurso ya no está en su ubicación. Usa «Localizar…» en su menú para indicar dónde está ahora, o quita la referencia.",
  "target-missing": "El acceso directo existe, pero el programa o archivo al que apunta ya no está. Usa «Localizar…» para elegir el destino nuevo.",
  "already-imported": "Este elemento ya está importado en NexSpace.",
  "import-folder": "Las carpetas no se importan: se mantienen como referencia a su ubicación original.",
  "import-program": "Los programas no se copian (dejarían de funcionar fuera de su carpeta). Importa su acceso directo en su lugar.",
  "import-too-large": "El archivo supera 25 MB; se mantiene como referencia.",
  "import-network": "Los recursos de red no se importan; se mantienen como referencia.",
  "import-system": "Los recursos del sistema no se importan.",
  "import-failed": "No se pudo copiar el elemento. El original no se modificó.",
  "access-denied": "Windows denegó el acceso al recurso.",
  "invalid-target": "La ruta elegida no es válida.",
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
