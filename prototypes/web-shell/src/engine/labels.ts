/**
 * NexSpace 0.3.0-beta.2 · Presentation of reference names. The stored name, the real file and its path never change:
 * this only decides what a tile shows. A name the user typed is shown exactly as typed. A name that is still the
 * file's own name loses the extension of shortcuts and Internet links (.lnk, .url, .website) unless the user asked
 * to see every extension, and a program (.exe) shows the name in its version information when NexCore found a
 * trustworthy one. The full original name stays available in the tooltip and for screen readers.
 */
export type ExtensionMode = "hide-links" | "show";
export interface NamedRow {
  name: string;
  /** Real file name (with extension), when the reference is a local file. */
  file?: string | null;
  /** Trusted program name from the version resource (.exe only). */
  friendly?: string | null;
}
export interface Presented {
  /** What the tile shows. */
  text: string;
  /** Full name for the tooltip / accessible description; null when it adds nothing to `text`. */
  full: string | null;
}

export const LINK_EXTENSIONS = [".lnk", ".url", ".website"];

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 && !/\s/.test(name.slice(dot)) ? name.slice(dot).toLowerCase() : "";
};

export function presentName(row: NamedRow, mode: ExtensionMode = "hide-links"): Presented {
  const name = row.name;
  const file = row.file ?? null;
  // The label is still the file's own name (not chosen by the user): it can be presented.
  const automatic = !!file && name.toLocaleLowerCase() === file.toLocaleLowerCase();
  let text = name;
  if (automatic && mode === "hide-links") {
    const ext = extensionOf(name);
    if (LINK_EXTENSIONS.includes(ext)) text = name.slice(0, -ext.length).trimEnd() || name;
    else if (ext === ".exe" && row.friendly?.trim()) text = row.friendly.trim();
  }
  const full = file && file !== text ? (automatic ? file : `${text} · ${file}`) : null;
  return { text, full };
}
