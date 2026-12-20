/**
 * Guided tour of the manager window: which section each step opens, what it highlights there and, when the feature
 * lives in another window (containers, NexDock), which windows mark themselves. Only sections that exist.
 */
import type { TaskbarMode } from "./taskbar.ts";

export type TourTab = "search" | "desk" | "containers" | "categories" | "profiles" | "look" | "settings";
export type TourSpot = "group" | "dock";
/** Part of a container to outline besides its frame. */
export type TourPart = "options" | "items" | "grip";
export interface TourStep {
  id: string;
  tab: TourTab;
  /** Section of Apariencia to open. */
  section?: "dock" | "styles";
  /** Candidates to highlight; the first one that is visible wins (the layout changes with the window's width). */
  targets: string[];
  /** Windows of this kind outline themselves while the step is shown. */
  spot?: TourSpot;
  part?: TourPart;
  title: string;
  text: string;
  how: string;
}

const CLASSIC: TourStep = {
  id: "dock", tab: "look", section: "dock", targets: ["#look-dock", ".nx-look-pick select"], spot: "dock", title: "NexDock clásico",
  text: "Es la barra con tus categorías. Sus dos primeros botones abren esta ventana y la búsqueda.",
  how: "Cambia su aspecto, tamaño y posición en Apariencia › NexDock.",
};
const COMPANION: TourStep = {
  id: "dock", tab: "look", section: "dock", targets: ["#look-dock", ".nx-look-pick select"], spot: "dock", title: "NexDock Taskbar (experimental)",
  text: "Reúne módulos: inicio y búsqueda, categorías, aplicaciones abiertas, reproducción, sistema y hora.",
  how: "Elige los módulos y si la barra se aparta en Apariencia › NexDock. Ahí mismo puedes volver a «Clásico».",
};

/** The steps, in order. The one about NexDock depends on the mode in use. */
export const tourSteps = (mode: TaskbarMode): TourStep[] => [
  {
    id: "containers", tab: "containers", targets: ["#tab-containers"], spot: "group", title: "Contenedores",
    text: "Son los paneles de tu escritorio: agrupan archivos, carpetas y programas. Los originales no se mueven de su sitio.",
    how: "En Mi espacio › Piezas los creas, muestras u ocultas.",
  },
  {
    id: "add", tab: "containers", targets: ["#tab-containers"], spot: "group", part: "options", title: "Añadir archivos y carpetas",
    text: "Arrástralos sobre un contenedor o pulsa su botón «Opciones» (…) y elige «Añadir».",
    how: "Se guarda un vínculo al original. Para tener una copia de una carpeta: clic derecho › «Importar carpeta a NexSpace…».",
  },
  {
    id: "select", tab: "containers", targets: ["#tab-containers"], spot: "group", part: "items", title: "Abrir y seleccionar",
    text: "Doble clic abre un elemento. Un clic lo selecciona y Ctrl+clic suma otros.",
    how: "Con Supr quitas los seleccionados del contenedor; los originales se conservan.",
  },
  {
    id: "size", tab: "desk", targets: [".nx-desk", "#tab-desk"], spot: "group", part: "grip", title: "Cuadrícula y tamaño",
    text: "Todo encaja en celdas: contenedores, widgets y el reproductor. La esquina inferior de un contenedor lo hace crecer de celda en celda.",
    how: "En Mi espacio › Escritorio, «Organizar el escritorio» muestra la cuadrícula y «Acomodar por mí» propone tres formas.",
  },
  {
    id: "categories", tab: "categories", targets: ["#tab-categories"], title: "Categorías",
    text: "Son los accesos de NexDock. Cada una abre un contenedor o su propia lista de elementos.",
    how: "Créalas y ordénalas en Mi espacio › Categorías; ábrelas con un clic en NexDock.",
  },
  {
    id: "profiles", tab: "profiles", targets: [".nx-ws-profile", "#tab-settings"], title: "Perfiles",
    text: "Guardan espacios distintos, por ejemplo trabajo y casa, cada uno con sus contenedores y su apariencia.",
    how: "El perfil activo está abajo a la izquierda: púlsalo para crear otro o cambiar.",
  },
  {
    id: "search", tab: "search", targets: ["#tab-search"], title: "Búsqueda",
    text: "Encuentra cualquier elemento de tus contenedores por nombre, extensión o categoría.",
    how: "Está arriba en esta ventana (Ctrl+K) y en el botón de buscar de NexDock. También encuentra ajustes.",
  },
  {
    id: "look", tab: "look", section: "styles", targets: ["#tab-look"], title: "Apariencia",
    text: "Cambia el tema, los materiales, los colores y los iconos, con vista previa.",
    how: "Elige una sección y pulsa «Aplicar»: hasta entonces no se guarda nada.",
  },
  mode === "classic" ? CLASSIC : COMPANION,
  {
    id: "settings", tab: "settings", targets: ["#set-welcome", "#tab-settings"], title: "Ajustes",
    text: "Aquí están los perfiles, las actualizaciones, la ayuda y la opción de repetir esta bienvenida.",
    how: "Abre «Bienvenida y recorrido» cuando quieras.",
  },
];

/** Step to show when the person opens a section themselves: the current one if it belongs there, else the first. */
export function stepForTab(steps: TourStep[], tab: string, current: number): number {
  if (steps[current]?.tab === tab) return current;
  const at = steps.findIndex((s) => s.tab === tab);
  return at < 0 ? current : at;
}

/** Other windows hear about the highlight through shared storage ("group.options:<time>"), as NexDock does to open a tab. */
export const SPOT_KEY = "nx-tour-spot";
/** A highlight goes out by itself, in case the manager window disappeared without saying so. */
export const SPOT_MS = 60_000;
export function spotOf(value: string | null): { spot: TourSpot; part: TourPart | null } | null {
  const [spot, part] = value?.split(":")[0].split(".") ?? [];
  if (spot !== "group" && spot !== "dock") return null;
  return { spot, part: part === "options" || part === "items" || part === "grip" ? part : null };
}
