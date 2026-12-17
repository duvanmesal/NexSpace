/**
 * Registros › Informar de un problema (plan R3). Three steps: what happened and when, exactly what the package will
 * contain, and the package created in a folder the person chooses. Nothing is sent anywhere.
 */
import { useId, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, FileArchive, FolderOpen } from "lucide-react";
import type { Look } from "../engine/look";
import { settingsSummary, type UiFacts } from "../engine/diagnostics";
import { clock } from "../engine/logs";
import type { useShell } from "./primitives";

type Shell = ReturnType<typeof useShell>;
type Preview = { token: string; from: string; to: string; system: any; settings: unknown; lines: string[] };

const WHEN = [
  { id: "5", name: "Hace unos minutos" },
  { id: "15", name: "Hace un cuarto de hora" },
  { id: "60", name: "Hace una hora" },
  { id: "other", name: "Otra hora" },
] as const;
const AROUND_MS = 10 * 60_000;
const SHOWN_LINES = 400;

/** `yyyy-MM-ddTHH:mm` in local time, for a datetime-local field. */
function localInput(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export function ReportPanel({ sh, look, ui, onClose }: { sh: Shell; look: Look; ui: UiFacts; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [when, setWhen] = useState<(typeof WHEN)[number]["id"]>("5");
  const [other, setOther] = useState(() => localInput(Date.now() - 30 * 60_000));
  const [preview, setPreview] = useState<Preview>();
  const [created, setCreated] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const center = () => (when === "other" ? new Date(other).getTime() : Date.now() - Number(when) * 60_000);

  const prepare = () =>
    sh.run(async () => {
      const at = center();
      if (!Number.isFinite(at)) {
        setProblem("Escribe una fecha y una hora válidas.");
        return;
      }
      setProblem("");
      setBusy(true);
      try {
        const p = await invoke<Preview>("report_preview", { from: Math.max(0, at - AROUND_MS), to: at + AROUND_MS, settings: settingsSummary(look, ui) });
        setPreview(p);
      } finally {
        setBusy(false);
      }
    });

  const create = () =>
    sh.run(async () => {
      if (!preview) return;
      setBusy(true);
      try {
        const r = await invoke<{ file: string } | null>("report_create", { token: preview.token, description: text });
        if (r) setCreated(r.file);
        else sh.toast("No se creó el paquete: no elegiste carpeta.");
      } catch (e) {
        if (String(e).includes("preview-expired")) {
          setPreview(undefined);
          setProblem("La vista previa caducó. Vuelve a pulsar «Ver qué se incluirá».");
        } else throw e;
      } finally {
        setBusy(false);
      }
    });

  const sys = preview?.system;
  const monitors = Array.isArray(sys?.monitors) ? sys.monitors.length : 0;
  const local = (iso: string) => clock(iso).slice(0, 5);

  return (
    <section className="nx-report" aria-labelledby={id + "-title"}>
      <header className="nx-report-head">
        <button type="button" className="nx-btn" onClick={onClose}>
          <ArrowLeft aria-hidden="true" />
          Volver a Registros
        </button>
        <h3 id={id + "-title"}>Informar de un problema</h3>
      </header>

      {created ? (
        <div className="nx-report-done">
          <p role="status">
            Paquete creado: <b>{created}</b>
          </p>
          <p className="nx-note">No se ha enviado a ningún sitio. Revísalo antes de compartirlo; puedes adjuntarlo a un correo o a una incidencia.</p>
          <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="nx-btn primary" onClick={() => sh.run(() => invoke("report_reveal"))}>
              <FolderOpen aria-hidden="true" />
              Mostrar en el Explorador
            </button>
            <button type="button" className="nx-btn" onClick={onClose}>
              Volver a Registros
            </button>
          </div>
        </div>
      ) : preview ? (
        <div className="nx-report-preview">
          <p className="nx-note">
            Esto es exactamente lo que irá en el paquete. No se envía nada: se crea un archivo .zip en la carpeta que elijas.
          </p>
          <details className="nx-report-file" open>
            <summary>
              <b>descripcion.txt</b> · {text.trim() ? "tu descripción, tal cual" : "sin descripción"}
            </summary>
            <pre>{text.trim() || "(vacío)"}</pre>
          </details>
          <details className="nx-report-file">
            <summary>
              <b>registro.jsonl</b> · {preview.lines.length} líneas, de {local(preview.from)} a {local(preview.to)}
            </summary>
            {preview.lines.length ? (
              <pre>
                {preview.lines.slice(-SHOWN_LINES).join("\n")}
                {preview.lines.length > SHOWN_LINES ? `\n… y ${preview.lines.length - SHOWN_LINES} líneas anteriores más (también van en el paquete)` : ""}
              </pre>
            ) : (
              <p className="nx-note">No hay líneas del registro en esa franja. El paquete llevará igualmente tu descripción, el sistema y los ajustes.</p>
            )}
          </details>
          <details className="nx-report-file">
            <summary>
              <b>sistema.json</b> · NexSpace {sys?.nexspace?.version}, Windows (compilación {sys?.windows?.build}), WebView2 {sys?.webview2 ?? "desconocido"}, {monitors}{" "}
              {monitors === 1 ? "monitor" : "monitores"}
            </summary>
            <pre>{JSON.stringify(preview.system, null, 2)}</pre>
          </details>
          <details className="nx-report-file">
            <summary>
              <b>ajustes.json</b> · estilo, contenedores y NexDock, sin rutas ni nombres
            </summary>
            <pre>{JSON.stringify(preview.settings, null, 2)}</pre>
          </details>
          <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="nx-btn" disabled={busy} onClick={() => setPreview(undefined)}>
              Atrás
            </button>
            <button type="button" className="nx-btn primary" id="nx-report-create" disabled={busy} onClick={create}>
              <FileArchive aria-hidden="true" />
              {busy ? "Creando…" : "Crear paquete…"}
            </button>
          </div>
        </div>
      ) : (
        <div className="nx-report-form">
          <label className="nx-report-field" htmlFor={id + "-text"}>
            <span>¿Qué pasó?</span>
            <span className="nx-note">Cuenta qué hacías y qué esperabas que pasara. Va tal cual en el paquete.</span>
          </label>
          <textarea id={id + "-text"} className="nx-report-text" rows={5} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Por ejemplo: al devolver el reproductor a NexDock desapareció y no volvió hasta reiniciar." />
          <fieldset className="nx-report-when">
            <legend>¿Cuándo pasó?</legend>
            {WHEN.map((w) => (
              <label key={w.id} className="nx-report-option">
                <input type="radio" name={id + "-when"} value={w.id} checked={when === w.id} onChange={() => setWhen(w.id)} />
                {w.name}
              </label>
            ))}
            {when === "other" && (
              <label className="nx-report-option">
                <span className="nx-sr">Fecha y hora</span>
                <input type="datetime-local" className="nx-report-date" value={other} max={localInput(Date.now())} onChange={(e) => setOther(e.target.value)} />
              </label>
            )}
          </fieldset>
          <p className="nx-note">Se incluyen las líneas del registro de 10 minutos antes y 10 después de esa hora, el sistema y tus ajustes sin rutas ni nombres.</p>
          {problem && (
            <p className="nx-note nx-warn" role="alert">
              {problem}
            </p>
          )}
          <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="nx-btn" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="nx-btn primary" id="nx-report-preview" disabled={busy} onClick={prepare}>
              {busy ? "Preparando…" : "Ver qué se incluirá"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
