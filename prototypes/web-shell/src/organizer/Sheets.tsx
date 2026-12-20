import React, { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { SECTION_INFO, TEMPLATES, type OpenSection, type SectionType, type TemplateId } from "../engine/organizer";
import { DESK_SIZES } from "../engine/grid";
import { DESK_WIDGETS, INSIDE_KINDS, type DeskKind } from "../widgets/desk";
import { ItemArt } from "./Sections";
import { nameOf, type Org } from "./useOrganizer";

/** Miniaturas de las secciones y las plantillas: [izquierda, arriba, ancho, alto, acento] en %. */
type Pv = [number, number, number, number, 1?][];
const SECTION_PV: Record<SectionType, Pv> = {
  open: [[10, 32, 50, 36, 1], [66, 32, 10, 36], [79, 32, 10, 36]],
  apps: [[12, 16, 18, 28], [41, 16, 18, 28], [70, 16, 18, 28], [12, 56, 18, 28], [41, 56, 18, 28], [70, 56, 18, 28]],
  folder: [[10, 16, 9, 18], [24, 20, 50, 9], [84, 20, 7, 9, 1], [10, 42, 9, 18], [24, 46, 60, 9], [10, 68, 9, 18], [24, 72, 42, 9]],
  todo: [[12, 16, 8, 16, 1], [27, 20, 56, 8], [12, 42, 8, 16], [27, 46, 44, 8], [12, 68, 8, 16], [27, 72, 52, 8]],
  links: [[10, 22, 36, 22], [52, 22, 30, 22], [10, 56, 26, 22], [42, 56, 42, 22]],
};
const TEMPLATE_PV: Record<TemplateId, Pv> = {
  work: [[8, 8, 44, 14, 1], [8, 30, 11, 15], [23, 30, 11, 15], [38, 30, 11, 15], [60, 30, 32, 5], [60, 40, 26, 5], [8, 56, 84, 6], [8, 68, 70, 6], [8, 80, 78, 6]],
  study: [[8, 8, 40, 14, 1], [8, 32, 17, 18], [30, 32, 17, 18], [52, 32, 17, 18], [74, 32, 17, 18], [8, 60, 60, 6], [8, 72, 72, 6], [8, 84, 50, 6]],
  play: [[8, 12, 14, 18], [27, 12, 14, 18], [46, 12, 14, 18], [65, 12, 14, 18], [8, 44, 11, 14], [23, 44, 11, 14], [56, 44, 36, 14, 1], [56, 64, 28, 14, 1]],
  download: [[8, 10, 8, 13], [22, 14, 56, 5], [86, 14, 5, 6, 1], [8, 32, 8, 13], [22, 36, 64, 5], [8, 54, 8, 13], [22, 58, 44, 5], [8, 76, 8, 13], [22, 80, 58, 5]],
  blank: [],
};
export function Mini({ pv }: { pv: Pv }) {
  return (
    <span className="nx-os-pv" aria-hidden="true">
      {pv.map(([x, y, w, h, a], i) => <i key={i} data-accent={a} style={{ left: x + "%", top: y + "%", width: w + "%", height: h + "%" }} />)}
    </span>
  );
}

/** Las cinco plantillas, como opciones. La usan «Crear…» (Espacio de trabajo) y «Nueva pestaña». */
export function TemplatePicker({ value, onChange }: { value: TemplateId; onChange: (id: TemplateId) => void }) {
  return (
    <>
    <div className="nx-os-tpl" role="radiogroup" aria-label="Punto de partida">
      {TEMPLATES.map((t) => (
        <button key={t.id} type="button" role="radio" aria-checked={value === t.id} onClick={() => onChange(t.id)}>
          <Mini pv={TEMPLATE_PV[t.id]} />
          <span><b>{t.name}</b><small>{t.text}</small></span>
        </button>
      ))}
    </div>
    <p className="nx-os-tpl-note nx-note">{TEMPLATES.find((t) => t.id === value)?.text}</p>
    </>
  );
}

function Sheet({ title, text, close, children, foot }: { title: string; text?: string; close: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className="nx-os-sheet" role="dialog" aria-modal="true" aria-label={title}
      ref={(el) => {
        if (el && !el.contains(document.activeElement)) el.querySelector<HTMLElement>("button:not(.nx-tool), input")?.focus({ preventScroll: true });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          return close();
        }
        if (e.key !== "Tab") return;
        const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input"));
        const at = all.indexOf(document.activeElement as HTMLElement);
        if ((e.shiftKey && at <= 0) || (!e.shiftKey && at === all.length - 1)) {
          e.preventDefault();
          all[e.shiftKey ? all.length - 1 : 0]?.focus();
        }
      }}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="nx-tool" aria-label="Cerrar" onClick={close}><X /></button>
      </header>
      {text && <p>{text}</p>}
      <div className="nx-os-sheet-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </div>
  );
}

export function AddSection({ o, homes, add, addWidget }: { o: Org; homes: Partial<Record<DeskKind, string>>; add: (t: SectionType) => void; addWidget: (k: DeskKind) => void }) {
  const inside = new Set(o.org.tabs.flatMap((t) => t.sections).flatMap((s) => (s.type === "widget" ? [s.kind] : [])));
  return (
    <Sheet title="Añadir una sección" text="Entra al final. Luego la arrastras a su sitio." close={() => o.setSheet(null)}>
      {(Object.keys(SECTION_INFO) as SectionType[]).map((t) => (
        <button key={t} type="button" className="nx-os-lib" onClick={() => add(t)}>
          <Mini pv={SECTION_PV[t]} />
          <span><b>{SECTION_INFO[t].name}</b><small>{SECTION_INFO[t].text}</small></span>
        </button>
      ))}
      <h3>Widgets</h3>
      <div className="nx-os-libw">
        {INSIDE_KINDS.map((k) => (
          <button key={k} type="button" className="nx-btn" disabled={inside.has(k)} title={inside.has(k) ? "Ya está en este organizador" : homes[k] ? "Está en otro organizador: vendrá aquí" : DESK_WIDGETS[k].text} onClick={() => addWidget(k)}>
            <Plus size={14} /> {DESK_WIDGETS[k].name}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
export const widgetSize = (k: DeskKind) => DESK_SIZES[k][0];

export function NewTab({ o, add }: { o: Org; add: (id: TemplateId, name: string) => void }) {
  const [id, setId] = useState<TemplateId>("study");
  const [name, setName] = useState("");
  const shown = name.trim() || TEMPLATES.find((t) => t.id === id)!.name;
  return (
    <Sheet title="Nueva pestaña" text="Otro organizador en el mismo sitio." close={() => o.setSheet(null)}
      foot={<>
        <input value={name} maxLength={40} placeholder={id === "blank" ? "Nombre" : shown} aria-label="Nombre de la pestaña" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add(id, shown)} />
        <button type="button" className="nx-btn primary" onClick={() => add(id, shown)}>Crear</button>
      </>}>
      <TemplatePicker value={id} onChange={setId} />
    </Sheet>
  );
}

/** Qué abre «Abrir todo»: se eligen accesos que ya están en el organizador, en el orden en que se marcan. */
export function PickItems({ o, s }: { o: Org; s: OpenSection }) {
  const [picked, setPicked] = useState<string[]>(() => s.items.filter((i) => o.rows.has(i)));
  const rows = [...o.rows.values()];
  return (
    <Sheet title={`Qué abre «${s.name}»`} text={rows.length ? "Se abren en el orden en que los marcas, y solo cuando pulsas el botón." : undefined} close={() => o.setSheet(null)}
      foot={<>
        <button type="button" className="nx-btn" onClick={() => o.pick()}><Plus size={14} /> Añadir accesos…</button>
        <button type="button" className="nx-btn primary" onClick={() => { o.edit(s.id, (x) => (x.type === "open" ? { ...x, items: picked } : x)); o.setSheet(null); }}>Guardar</button>
      </>}>
      {rows.length === 0 && <p className="nx-os-note">Este organizador aún no tiene accesos. Añade tus apps y carpetas, y márcalas aquí.</p>}
      {rows.map((r) => {
        const at = picked.indexOf(r.id);
        return (
          <button key={r.id} type="button" role="checkbox" aria-checked={at >= 0} className="nx-os-pick" onClick={() => setPicked((p) => (p.includes(r.id) ? p.filter((i) => i !== r.id) : [...p, r.id]))}>
            <span className="nx-os-check">{at >= 0 && <Check aria-hidden="true" />}</span>
            <span className="nx-os-mini"><ItemArt o={o} row={r} /></span>
            <span className="nx-os-name">{nameOf(r)}</span>
            {at >= 0 && <small>{at + 1}.º</small>}
          </button>
        );
      })}
    </Sheet>
  );
}
