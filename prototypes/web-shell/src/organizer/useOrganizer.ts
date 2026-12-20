import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { describe, request, type Page, type Row } from "../bridge";
import { presentName } from "../engine/labels";
import { activeTab, adopt, editSection, editTab, makeSection, sortTab, unplaced, type OpenSection, type OrganizerLayout, type OrgTab, type Section, type SortMode } from "../engine/organizer";
import type { useShell } from "../ui/primitives";
import { organizerCall } from "../widgets/desk";

export type Shell = ReturnType<typeof useShell>;
export type Org = NonNullable<ReturnType<typeof useOrganizer>>;
export const nameOf = (row: Row) => presentName(row).text;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ADR-033 · lo que comparten la cabecera, la tira contraída y el tablero de un organizador. `null`: es un contenedor. */
export function useOrganizer({ layout, profile, target, sh, total }: { layout: OrganizerLayout | null; profile: string; target: string; sh: Shell; total: number }) {
  const [org, setOrg] = useState<OrganizerLayout | null>(layout);
  const now = useRef(org);
  now.current = org;
  // Lo que se edita aquí manda mientras se guarda: las lecturas intermedias no lo pisan.
  const saving = useRef(0);
  useEffect(() => {
    if (!saving.current || !layout) setOrg(layout);
  }, [layout]);

  // Los accesos del contenedor, con su dibujo. Son sus referencias: aquí no se copia ni se mueve nada.
  const [page, setPage] = useState<Page | null>(null);
  const on = !!layout;
  useEffect(() => {
    if (!on) return setPage(null);
    let live = true;
    request<Page>("page", { profile, target, category: false, offset: 0, limit: 200 })
      .then((p) => live && setPage(p))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [on, profile, target, total, sh.tick]);
  const rows = useMemo(() => new Map((page?.rows ?? []).map((r) => [r.id, r])), [page]);

  const save = async (next: OrganizerLayout) => {
    setOrg(next);
    now.current = next;
    saving.current++;
    try {
      await organizerCall("save", { data: next });
    } catch {
      sh.toast("No se pudo guardar el organizador.", { kind: "error" });
    } finally {
      saving.current--;
    }
  };

  // Lo recién añadido o soltado encima va a la sección desde la que se pidió, o a la primera de accesos de la pestaña.
  const into = useRef<string | undefined>(undefined);
  const leaving = useRef(new Set<string>());
  const choosing = useRef(false);
  useEffect(() => {
    if (!page || !org || choosing.current) return;
    const next = adopt(org, page.rows.map((r) => r.id).filter((id) => !leaving.current.has(id)), into.current);
    if (next) {
      into.current = undefined;
      void save(next);
    }
  }, [page, org?.tab]);

  const [editing, setEditing] = useState(false);
  const [sort, setSort] = useState<{ mode: SortMode; tab: OrgTab } | null>(null);
  const [sheet, setSheet] = useState<"section" | "tab" | { pick: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!org) return null;
  const saved = activeTab(org);
  const tab = sort?.tab ?? saved;
  const info = (page?.rows ?? []).map((r) => ({ id: r.id, category: r.category, name: nameOf(r) }));

  // Cuántas veces se abre cada acceso, para «Por uso». Lo guarda el host; aquí se lleva la misma cuenta.
  const used = (id: string) => {
    const uses = { ...now.current?.uses, [id]: (now.current?.uses?.[id] ?? 0) + 1 };
    if (now.current) setOrg((now.current = { ...now.current, uses }));
    void organizerCall("used", { target: id }).catch(() => {});
  };
  const open = (row: Row) =>
    sh.run(async () => {
      await request("open", { profile, target, category: false, item: row.id });
      used(row.id);
    });
  /** «Abrir todo»: solo con un clic, en el orden de la lista. Lo que falle se dice, y lo demás se abre. */
  const openAll = async (s: OpenSection) => {
    const list = s.items.map((id) => rows.get(id)).filter((r): r is Row => !!r);
    if (busy || !list.length) return;
    setBusy(true);
    const bad: string[] = [];
    let why = "";
    for (const row of list) {
      try {
        await request("open", { profile, target, category: false, item: row.id });
        used(row.id);
      } catch (e) {
        bad.push(nameOf(row));
        why = describe(e);
      }
      await wait(160);
    }
    setBusy(false);
    if (bad.length) sh.toast(bad.length === 1 ? `No se abrió «${bad[0]}». ${why}` : `No se abrieron ${bad.length}: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? "…" : ""}`, { kind: "error", ms: 9000 });
  };

  const edit = (id: string, f: (s: Section) => Section) => void save(editSection(now.current!, id, f));
  const editThisTab = (f: (t: OrgTab) => OrgTab) => void save(editTab(now.current!, saved.id, f));
  const go = (id: string) => {
    if (id === org.tab) return;
    setSort(null);
    void save({ ...now.current!, tab: id });
  };
  /** Quitar una sección nunca quita accesos: los de una sección de accesos pasan a otra o quedan «sin colocar». */
  const removeSection = (s: Section) => {
    const before = now.current!;
    const folder = s.type === "folder" ? s.item : null;
    if (folder) leaving.current.add(folder);
    void save(editTab(before, saved.id, (t) => ({ ...t, sections: t.sections.filter((x) => x.id !== s.id) })));
    let undone = false;
    sh.toast(s.type === "apps" && s.items.length ? "Sección quitada. Sus accesos siguen en el organizador." : "Sección quitada.", {
      action: {
        label: "Deshacer",
        run: () => {
          undone = true;
          if (folder) leaving.current.delete(folder);
          void save({ ...before, uses: now.current?.uses });
        },
      },
    });
    // La carpeta en vivo es una referencia del contenedor: si ya no sale en ningún sitio, se va con su sección.
    if (folder)
      setTimeout(() => {
        if (!undone && now.current && unplaced(now.current, [folder]).length) void request("removeItems", { profile, target, category: false, items: [folder] }).catch(() => {});
        leaving.current.delete(folder);
      }, 7600);
  };
  const pick = (section?: string, folder = false) =>
    sh.run(async () => {
      into.current = section;
      await invoke("pick", { folder });
      setTimeout(() => (into.current = undefined), 3000);
    });
  const pickLive = (id: string) =>
    sh.run(async () => {
      const old = now.current?.tabs.flatMap((t) => t.sections).find((s) => s.id === id);
      const before = old?.type === "folder" ? old.item : null;
      // Mientras se elige, lo recién añadido no se coloca solo: es la carpeta de esta sección.
      choosing.current = true;
      try {
        const r = (await organizerCall("folder")) as { item?: string } | null;
        if (!r?.item) return;
        if (before && before !== r.item) leaving.current.add(before);
        edit(id, (s) => (s.type === "folder" ? { ...s, item: r.item!, seen: Date.now() } : s));
      } finally {
        choosing.current = false;
      }
      if (before && now.current && unplaced(now.current, [before]).length) await request("removeItems", { profile, target, category: false, items: [before] });
    });

  const loose = page && !sort ? unplaced(org, page.rows.map((r) => r.id).filter((id) => !leaving.current.has(id))) : [];
  const placeLoose = () => editThisTab((t) => ({ ...t, sections: [...t.sections, makeSection("apps", { items: loose } as Partial<Section>)] }));

  const starter = tab.sections.find((s): s is OpenSection => s.type === "open" && s.items.some((i) => rows.has(i))) ?? null;
  const firstApps = tab.sections.flatMap((s) => (s.type === "apps" ? s.items : []));
  /** Contraído: las apps de «Abrir todo» o, si no hay, las primeras de la pestaña. */
  const strip = (starter?.items ?? firstApps).map((i) => rows.get(i)).filter((r): r is Row => !!r);

  return {
    org, tab, saved, page, rows, info, profile, target, sh,
    save, edit, editTab: editThisTab, go, removeSection, open, openAll, busy, pick, pickLive, loose, placeLoose, starter, strip,
    editing, setEditing: (v: boolean) => { setEditing(v); setSheet(null); setSort(null); },
    sheet, setSheet,
    sort, trySort: (mode: SortMode) => { setEditing(false); setSort({ mode, tab: sortTab(saved, info, mode, org.uses) }); },
    applySort: () => {
      if (!sort) return;
      const before = now.current!;
      const made = sort.tab;
      setSort(null);
      void save(editTab(before, made.id, () => made));
      sh.toast("Accesos ordenados. Tus archivos no se han movido.", { action: { label: "Deshacer", run: () => void save({ ...before, uses: now.current?.uses }) } });
    },
    cancelSort: () => setSort(null),
  };
}
