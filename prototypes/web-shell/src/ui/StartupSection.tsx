/**
 * ADR-033 · Ajustes › Inicio con Windows. Apagado de fábrica. El host registra o borra un solo valor de la cuenta
 * (Run\NexSpace); aquí se pide confirmación y se enseña el estado real, también si se desactivó desde Windows.
 */
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { useShell } from "./primitives";

type Startup = { state: "off" | "on" | "blocked" | "foreign"; pilot: boolean; failed: boolean };
const call = (op: "state" | "set" | "settings", on?: boolean) => invoke<Startup>("autostart", { op, on: on ?? null });

const SAYS: Record<Startup["state"], string> = {
  off: "Apagado. NexSpace solo se abre cuando tú lo abres.",
  on: "Encendido. NexSpace se abrirá al iniciar sesión en Windows.",
  blocked: "Desactivado en Windows. Lo apagaste en el Administrador de tareas o en Configuración, y NexSpace respeta esa decisión.",
  foreign: "Otro programa ya está registrado como «NexSpace» en el inicio de Windows. No se ha tocado.",
};

export function StartupSection({ sh }: { sh: ReturnType<typeof useShell> }) {
  const [s, setS] = useState<Startup>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const read = () =>
      void call("state")
        .then((v) => {
          if (!live) return;
          setS(v);
          if (v.failed) setFailed(true);
        })
        .catch((e) => live && sh.fail(e));
    read();
    // Al volver de la Configuración de Windows, el estado puede haber cambiado.
    addEventListener("focus", read);
    return () => {
      live = false;
      removeEventListener("focus", read);
    };
  }, [sh.fail]);
  if (!s) return <p role="status">Cargando…</p>;
  const on = s.state === "on" || s.state === "blocked";
  const toggle = () =>
    on
      ? sh.run(async () => {
          setS(await call("set", false));
          sh.toast("NexSpace ya no se abre al iniciar Windows.");
        })
      : sh.ask({
          title: "¿Abrir NexSpace al iniciar Windows?",
          text: "Se abrirá solo al iniciar sesión, con NexDock y los contenedores que tengas en pantalla. Puedes apagarlo aquí o en el Administrador de tareas › Aplicaciones de arranque.",
          confirm: "Activar",
          apply: async () => {
            setS(await call("set", true));
          },
        });
  return (
    <div className="nx-group nx-immediate">
      <div className="nx-line setting">
        <span className="grow">
          <b>Abrir NexSpace al iniciar Windows</b>
          <small className="nx-note" role="status">{SAYS[s.state]}</small>
        </span>
        <button type="button" role="switch" className="nx-switch" id="nx-startup" aria-label="Abrir NexSpace al iniciar Windows" aria-checked={on} disabled={s.state === "foreign"} onClick={toggle} />
      </div>
      {s.state === "blocked" && (
        <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="nx-btn" onClick={() => sh.run(async () => setS(await call("settings")))}>Abrir Aplicaciones de arranque</button>
        </div>
      )}
      {failed && <p className="nx-note nx-warn">La última vez que Windows abrió NexSpace, no pudo terminar de arrancar. Mira Ayuda y diagnóstico si se repite.</p>}
      <p className="nx-note" style={{ margin: 0 }}>
        Solo para tu cuenta de Windows y sin permisos de administrador. Ninguna ventana toma el teclado, y los organizadores no abren nada por su cuenta.
        {s.pilot && " Esta es una versión de prueba: aquí no se registra nada en Windows."}
      </p>
    </div>
  );
}
