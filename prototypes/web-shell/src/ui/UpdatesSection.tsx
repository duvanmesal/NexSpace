/**
 * Configuración › Actualizaciones (Release Ready 0.3.0). The host does the work (official Tauri 2 updater,
 * signature verification, SQLite backup); this view only shows its state and asks for explicit actions:
 * nothing is downloaded or installed without a click, and installing asks for confirmation first.
 */
import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Segmented } from "./AppearancePanel";
import type { useShell } from "./primitives";

export type UpdateState = {
  version: string;
  unavailable: "lab" | "smoke" | "no-key" | null;
  channel: "beta" | "stable";
  endpoint: string;
  keyKind: "production" | "test" | "missing";
  autoCheck: boolean;
  lastCheck: number | null;
  lastResult: string | null;
  status: {
    state: "idle" | "checking" | "none" | "available" | "downloading" | "ready" | "installing" | "postponed" | "error";
    update: { version: string; notes: string; date: number | null; prerelease: boolean } | null;
    downloaded: number;
    total: number | null;
    error: { code: string; message: string } | null;
    backup: string | null;
  };
};

type Fields = { channel?: "beta" | "stable"; auto?: boolean };
export const updatesCall = (op: string, fields: Fields = {}) => invoke<UpdateState>("updates", { op, ...fields });

const UNAVAILABLE: Record<NonNullable<UpdateState["unavailable"]>, string> = {
  lab: "Las actualizaciones solo están disponibles en la versión instalada de NexSpace.",
  smoke: "Las actualizaciones están desactivadas durante las pruebas automáticas.",
  "no-key": "Este paquete no incluye la clave pública de publicación. Las actualizaciones se activarán en la versión publicada.",
};

const when = (ms: number | null) =>
  ms ? new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms)) : "Nunca";
const mb = (n: number) => (n / 1048576).toLocaleString("es", { maximumFractionDigits: 1 }) + " MB";

export function describeStatus(s: UpdateState): string {
  const st = s.status;
  switch (st.state) {
    case "checking":
      return "Buscando actualizaciones…";
    case "none":
      return "NexSpace está actualizado.";
    case "available":
      return `Versión ${st.update?.version} disponible.`;
    case "downloading":
      return st.total ? `Descargando ${mb(st.downloaded)} de ${mb(st.total)}…` : `Descargando ${mb(st.downloaded)}…`;
    case "ready":
      return `Versión ${st.update?.version} descargada y verificada. Lista para instalar.`;
    case "installing":
      return "Preparando la instalación: copia de seguridad y cierre de NexSpace…";
    case "postponed":
      return `Actualización ${st.update?.version ?? ""} pospuesta. Puedes buscarla de nuevo cuando quieras.`;
    case "error":
      return st.error?.message ?? "La actualización falló.";
    default:
      return "Sin comprobar en esta sesión.";
  }
}

export function UpdatesSection({ sh }: { sh: ReturnType<typeof useShell> }) {
  const [s, setS] = useState<UpdateState>();
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    updatesCall("state").then((v) => live && setS(v), sh.fail);
    const on = (e: Event) => live && setS((e as CustomEvent<UpdateState>).detail);
    window.addEventListener("nx-updater", on);
    return () => {
      live = false;
      window.removeEventListener("nx-updater", on);
    };
  }, [sh.fail]);

  if (!s) return <p role="status">{isTauri() ? "Cargando…" : "Abre NexSpace para consultar las actualizaciones."}</p>;
  const st = s.status;
  const busy = ["checking", "downloading", "installing"].includes(st.state);
  const off = !!s.unavailable;
  const run = (op: string, fields?: Fields) => sh.run(async () => setS(await updatesCall(op, fields)));
  const pct = st.total ? Math.min(100, Math.round((st.downloaded / st.total) * 100)) : null;

  const install = () =>
    sh.ask({
      title: `¿Instalar NexSpace ${st.update?.version} ahora? Se hará una copia de seguridad de la biblioteca, NexSpace se cerrará y el instalador se abrirá. Al terminar, NexSpace se volverá a abrir.`,
      confirm: "Instalar y reiniciar",
      // On success NexSpace closes; on failure the dialog closes and the panel shows why (nothing was installed).
      apply: async () => {
        try {
          setS(await updatesCall("install"));
        } catch {
          setS(await updatesCall("state"));
        }
      },
    });

  return (
    <>
      <div className="nx-group">
        <h3 id="nx-h-up-state">Actualizaciones</h3>
        <dl className="nx-facts">
          <dt>Versión instalada</dt>
          <dd>{s.version}</dd>
          <dt>Canal</dt>
          <dd>{s.channel === "beta" ? "Beta" : "Estable"}</dd>
          <dt>Última búsqueda</dt>
          <dd>{when(s.lastCheck)}</dd>
          <dt>Firma</dt>
          <dd>{s.keyKind === "production" ? "Verificada con la clave de NexSpace" : s.keyKind === "test" ? "Clave de PRUEBA (solo entorno aislado)" : "Clave pública pendiente"}</dd>
        </dl>
        <p className={"nx-note" + (st.state === "error" ? " nx-warn" : "")} role="status" aria-live="polite">
          {off ? UNAVAILABLE[s.unavailable!] : describeStatus(s)}
        </p>
        {st.state === "downloading" && (
          <progress className="nx-progress" max={100} value={pct ?? undefined} aria-label="Progreso de la descarga" />
        )}
        {st.update && ["available", "downloading", "ready", "postponed"].includes(st.state) && (
          <div className="nx-update-notes">
            <strong>
              NexSpace {st.update.version}
              {st.update.prerelease ? " · beta" : ""}
              {st.update.date ? ` · ${when(st.update.date)}` : ""}
            </strong>
            {st.update.notes ? <p>{st.update.notes}</p> : <p>Sin notas de versión.</p>}
          </div>
        )}
        <div className="nx-actions">
          {(st.state === "available" || st.state === "postponed") && (
            <button type="button" className="nx-btn primary" disabled={off || busy} onClick={() => run("download")}>
              Descargar
            </button>
          )}
          {st.state === "ready" && (
            <button type="button" className="nx-btn primary" disabled={off || busy} onClick={install}>
              Instalar…
            </button>
          )}
          {(st.state === "available" || st.state === "ready") && (
            <button type="button" className="nx-btn" disabled={busy} onClick={() => run("postpone")}>
              Posponer
            </button>
          )}
          <button type="button" className="nx-btn" disabled={off || busy} onClick={() => run("check")}>
            {st.state === "error" ? "Reintentar" : "Buscar actualizaciones"}
          </button>
        </div>
      </div>
      <div className="nx-group">
        <h3>Preferencias</h3>
        <Segmented
          label="Canal"
          id="nx-h-up-channel"
          value={s.channel}
          options={[
            { value: "beta", name: "Beta", hint: "Versiones beta y estables posteriores" },
            { value: "stable", name: "Estable", hint: "Solo versiones estables" },
          ]}
          onChange={(channel) => !busy && run("settings", { channel })}
        />
        <Segmented
          label="Buscar al iniciar"
          id="nx-h-up-auto"
          value={s.autoCheck ? "on" : "off"}
          options={[
            { value: "on", name: "Sí", hint: "Como máximo una vez al día. Solo avisa: no descarga ni instala" },
            { value: "off", name: "No" },
          ]}
          onChange={(v) => run("settings", { auto: v === "on" })}
        />
        <p className="nx-note">
          Nada se descarga ni se instala sin tu confirmación. Antes de instalar se guarda una copia de seguridad de la biblioteca en la carpeta de datos de
          NexSpace; desinstalar o actualizar no borra tus perfiles, contenedores ni preferencias.
        </p>
      </div>
    </>
  );
}
