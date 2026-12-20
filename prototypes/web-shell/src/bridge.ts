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
  /** The host found no room to keep this container apart from the others. */
  crowded?: boolean;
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
/** Opened by Windows when the session started (not by the person): no welcome, no first-run card. */
export const quiet = new URLSearchParams(location.search).get("quiet") === "1";
export const panel = role === "group" || role === "category";

export const native = (op: string, extra: object = {}) => invoke("surface", { op, ...extra });
export const request = <T,>(op: string, fields: object) => invoke<T>("library", { request: { op, ...fields } });

export const messages: Record<string, string> = {
  missing: "El original ya no está en su ubicación y este elemento era un vínculo: NexSpace no tiene una copia. Usa «Localizar…» en su menú si lo moviste, recupéralo (por ejemplo, de la Papelera) o quita la referencia.",
  "already-copied": "NexSpace ya guarda una copia de esta carpeta en este contenedor.",
  "target-missing": "El acceso directo existe, pero el programa o archivo al que apunta ya no está. Usa «Localizar…» para elegir el destino nuevo.",
  "already-imported": "Este elemento ya está importado en NexSpace.",
  "import-folder": "Las carpetas se importan con «Importar carpeta a NexSpace…» en su menú.",
  "import-not-folder": "Este elemento no es una carpeta.",
  "import-program-folder": "Parece la carpeta de instalación de un programa (o una carpeta del sistema): no se copia, porque dejaría de funcionar fuera de su sitio. Se mantiene como referencia.",
  "import-system-folder": "No se puede importar una unidad completa, tu carpeta de usuario ni una carpeta que contiene los datos de NexSpace.",
  "import-link-folder": "La carpeta es un enlace a otra ubicación; importa la carpeta real.",
  "import-too-many": "La carpeta tiene más de 5000 archivos; se mantiene como referencia.",
  "import-too-deep": "La carpeta tiene demasiados niveles de subcarpetas; se mantiene como referencia.",
  "import-file-busy": "un archivo está en uso por otro programa o no se pudo leer.",
  "import-source-changed": "la carpeta original cambió durante la copia (se borró o movió un archivo).",
  "import-path-too-long": "una ruta es demasiado larga para Windows.",
  "import-busy": "Ya hay una carpeta importándose. Espera a que termine.",
  "copy-mismatch": "la copia no coincidía con el original al verificarla.",
  "unknown-job": "La importación ya no está en curso.",
  "import-program": "Los programas no se copian (dejarían de funcionar fuera de su carpeta). Importa su acceso directo en su lugar.",
  "import-too-large": "Es demasiado grande para importarlo (archivos: 25 MB; carpetas: 2 GB); se mantiene como referencia.",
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
  "taskbar-agent": "Los cambios se guardaron, pero el servicio de NexDock que habla con Windows no responde, así que no están activos. Pulsa Aplicar otra vez o reinicia NexSpace.",
  "taskbar-not-applied": "Los cambios se guardaron, pero NexDock no confirmó que los aplicó. Reinicia NexSpace si la barra sigue igual.",
  "autostart-read": "No se pudo consultar el inicio de Windows.",
  "autostart-write": "Windows no dejó cambiar el inicio automático. No se cambió nada.",
  "autostart-foreign": "Ya hay otro programa registrado como «NexSpace» en el inicio de Windows. No se ha tocado.",
  "autostart-path": "Esta copia de NexSpace no está en una ubicación que Windows pueda abrir al iniciar.",
  "open-failed": "Windows no pudo abrirlo.",
  "live-missing": "Esa carpeta ya no está donde estaba.",
  "live-gone": "Ese archivo ya no está en la carpeta.",
  "folder-slow": "La carpeta tarda demasiado en responder (puede ser una unidad de red).",
  "invalid-profile": "El texto pegado no es un perfil visual exportado por NexSpace.",
};
/** A drop of several items reports «<failures> · <code>»: the last code explains it. */
export const describe = (e: unknown) => messages[String(e)] || messages[String(e).replace(/^\d+ · /, "")] || "No se pudo completar la operación (" + String(e) + ").";
