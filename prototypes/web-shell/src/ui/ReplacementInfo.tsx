/**
 * Apariencia › NexDock Taskbar › Modo: what replacing the Windows taskbar would do, why it is blocked, and a practice of
 * its recovery. The practice hides a bar that belongs to NexSpace; the Windows taskbar is never touched.
 */
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { taskbarCall } from "../taskbar/useTaskbar";

type State = { state?: "starting" | "hidden" | "restored" | "refused"; reason?: string };

const RESULT: Record<string, string> = {
  hotkey: "La barra de práctica volvió con Ctrl+Alt+Mayús+R.",
  asked: "La barra de práctica volvió al pulsar «Restaurar ahora».",
  limit: "La barra de práctica volvió sola a los 30 segundos.",
  silence: "La barra de práctica volvió sola: NexSpace dejó de responder.",
  host: "La barra de práctica volvió al cerrarse NexSpace.",
  guard: "El proceso de práctica se cerró y la barra de práctica con él. No hay nada que restaurar.",
  startup: "La práctica anterior quedó a medias. NexSpace lo detectó al abrirse; no hay nada que restaurar.",
};
const REFUSED: Record<string, string> = {
  hotkey: "No empezó: otro programa ya usa Ctrl+Alt+Mayús+R. Sin ese atajo no se oculta nada.",
  journal: "No empezó: no se pudo anotar el estado anterior. Sin esa nota no se oculta nada.",
};

export function ReplacementInfo() {
  const [state, setState] = useState<State>({});
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const on = (e: Event) => setState((e as CustomEvent<State>).detail ?? {});
    window.addEventListener("nx-practice", on);
    taskbarCall("practice", { action: "status" }).then((s) => live && s && setState(s as State)).catch(() => {});
    return () => {
      live = false;
      window.removeEventListener("nx-practice", on);
    };
  }, []);
  const call = (action: "start" | "restore") => {
    setError("");
    setAsking(false);
    taskbarCall("practice", { action }).catch(() => setError("La práctica no pudo empezar. No se ocultó nada."));
  };
  const busy = state.state === "starting" || state.state === "hidden";
  return (
    <details className="nx-more">
      <summary>Reemplazar la barra de tareas de Windows: qué hará y cómo se recupera</summary>
      <div className="nx-practice">
        <p className="nx-note" style={{ margin: 0 }}>
          <strong>Bloqueado en esta versión.</strong> Reemplazarla ocultaría la barra de Windows y dejaría NexDock en su lugar. NexSpace no la oculta hasta poder garantizar que vuelve siempre, también al iniciar sesión.
        </p>
        <ul>
          <li>Nunca se activará solo: pedirá confirmación cada vez que lo actives.</li>
          <li><kbd>Ctrl+Alt+Mayús+R</kbd> devolverá la barra aunque NexDock no responda.</li>
          <li>También volverá al salir de NexSpace, si falla o si deja de responder.</li>
        </ul>
        {!asking && (
          <div className="nx-actions" style={{ justifyContent: "flex-start" }}>
            {busy ? (
              <button type="button" className="nx-btn primary" onClick={() => call("restore")}>Restaurar ahora</button>
            ) : (
              <button type="button" className="nx-btn" onClick={() => setAsking(true)}>Practicar la recuperación</button>
            )}
          </div>
        )}
        {asking && (
          <div role="group" aria-label="Confirmar la práctica">
            <p className="nx-note" style={{ margin: "0 0 4px" }}><TriangleAlert aria-hidden="true" style={{ width: 14, verticalAlign: -2 }} /> Es una simulación. La barra de Windows no cambia.</p>
            <ol>
              <li>Aparece en pantalla una barra de práctica y se oculta a los 2 segundos.</li>
              <li>Pulsa <kbd>Ctrl+Alt+Mayús+R</kbd> para devolverla, o espera: vuelve sola a los 30 segundos.</li>
            </ol>
            <div className="nx-actions" style={{ justifyContent: "flex-start", marginTop: 8 }}>
              <button type="button" className="nx-btn primary" onClick={() => call("start")}>Empezar la práctica</button>
              <button type="button" className="nx-btn" onClick={() => setAsking(false)}>Cancelar</button>
            </div>
          </div>
        )}
        <p className="nx-note" role="status" style={{ margin: 0 }}>
          {error ||
            (state.state === "starting" ? "La barra de práctica está en pantalla. Se oculta enseguida…" :
            state.state === "hidden" ? "Oculta. Pulsa Ctrl+Alt+Mayús+R para devolverla." :
            state.state === "restored" ? RESULT[state.reason ?? ""] ?? "La barra de práctica volvió." :
            state.state === "refused" ? REFUSED[state.reason ?? ""] ?? "La práctica no empezó." : "")}
        </p>
      </div>
    </details>
  );
}
