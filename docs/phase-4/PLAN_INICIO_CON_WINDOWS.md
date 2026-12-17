# Plan · Abrir NexSpace al iniciar Windows

Estado: **propuesta (2026-12-15)**. Nada de esto está implementado ni activado. AGENTS.md prohíbe habilitar el inicio
con Windows sin autorización adicional, y `USO_Y_RECUPERACION.md` exige que sea *opt-in* y que no se active durante las
pruebas. Este plan necesita aprobación expresa antes de escribir código y otra antes de probarlo en el equipo real.

## Qué verá la persona usuaria

- En **Espacio de trabajo › General**: «Abrir NexSpace al iniciar Windows», **desactivado por defecto**.
  - Al activarlo se pide confirmación: «NexSpace se abrirá solo al iniciar sesión. Puedes desactivarlo aquí o en el
    Administrador de tareas › Aplicaciones de arranque».
  - El ajuste muestra el estado real. Si se desactivó desde el Administrador de tareas, lo dice («Desactivado en
    Windows») en vez de mostrarse como activo.
- Al iniciar sesión, NexSpace aparece **en silencio**:
  - Solo se abren NexDock y los contenedores que estaban abiertos (según «Restaurar la sesión»).
  - No hay ventana de bienvenida, no se roba el foco y no se abre el Espacio de trabajo.

## Cómo se registra

| Opción | A favor | En contra |
|---|---|---|
| **A. Valor en `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`** (p. ej. con `tauri-plugin-autostart`) | Sin permisos de administrador, solo afecta a la cuenta. Aparece en el Administrador de tareas, que puede desactivarlo (`StartupApproved\Run`). Es lo habitual. | Es una clave del registro del usuario: requiere la aprobación expresa de AGENTS.md. |
| B. Acceso directo en `shell:startup` | Visible y fácil de quitar a mano. | Más frágil: se rompe si cambia la ruta y es más fácil dejarlo huérfano. |
| C. Tarea programada | Permite retrasar el arranque. | Más compleja, más permisos y más difícil de diagnosticar. |

**Recomendación: A.**
- Un solo valor `NexSpace` con la ruta de la instalación (`%LOCALAPPDATA%\NexSpace\NexSpace.exe`) y el argumento
  `--autostart`.
- Solo se escribe ese valor y nunca se tocan las entradas de otras aplicaciones.
- La ruta es estable entre actualizaciones (el actualizador sustituye los binarios en el mismo sitio).

## Arranque con `--autostart`

1. **Una sola instancia:** si NexSpace ya está abierto, el segundo proceso sale sin hacer nada.
2. **Esperar al escritorio:** antes de crear ventanas, esperar a que Explorer tenga la barra de tareas
   (`Shell_TrayWnd`), con un límite de unos 30 s. El agente de la barra y el AppBar dependen de ella.
3. **Retraso suave:** unos 3–5 s tras el inicio de sesión, con prioridad normal-baja, para no competir con el resto
   del arranque.
4. **Abrir solo lo necesario:** NexDock y los contenedores de la sesión. Las demás WebView2 (Ajustes, menús, widget)
   se crean al usarlas, como ahora.
5. **Sin foco:** ninguna ventana se activa.
6. **Si algo falla al arrancar:** se escribe en `logs/startup-error.txt` (ya existe) y no se muestra ningún diálogo
   bloqueante. La próxima vez que se abra a mano, se avisa en el Espacio de trabajo.

## Desinstalar y desactivar

- El desinstalador borra el valor `NexSpace` de `Run` (y su marca en `StartupApproved`) si existe.
- Desactivar el ajuste borra el valor. No se toca nada más.
- Retirar los binarios no borra la biblioteca (`DISTRIBUCION.md`).

## Pruebas y piloto

- El piloto aislado, el banco y las compilaciones de prueba **nunca** escriben en el registro: el registro va detrás
  de una interfaz y en las pruebas se usa un doble en memoria.
- Pruebas automatizadas:
  - el ajuste refleja los tres estados (no registrado, activo, desactivado en Windows);
  - `--autostart` no abre la bienvenida ni roba el foco;
  - segunda instancia;
  - espera de Explorer con límite.
- Validación manual, **solo con autorización** y en una cuenta o máquina de prueba:
  - reiniciar e iniciar sesión, cerrar sesión y volver a iniciarla;
  - Inicio rápido de Windows activado;
  - desactivarlo desde el Administrador de tareas y comprobar que el ajuste lo refleja;
  - desinstalar y comprobar que no queda el valor;
  - varios monitores y DPI distintos;
  - medir el tiempo hasta que NexDock es visible y la memoria tras 5 minutos.

## Riesgos

- Explorer tarda o se reinicia: hace falta la espera y que la barra se reubique cuando aparezca (ya hay reubicación al
  cambiar los monitores).
- El coste de WebView2 en frío retrasa el arranque de Windows: medirlo y abrir solo NexDock al principio.
- Datos dañados o una versión de la base de datos que no se entiende: arrancar en modo seguro sin bucles de reintento.
- La función no debe activarse sola tras una actualización ni al restaurar una copia de seguridad.

## Decisiones pendientes

1. Aprobar la opción A (valor de `HKCU\…\Run`) o elegir otra.
2. Si NexSpace debe arrancar con los contenedores abiertos o solo con NexDock.
3. Autorizar la validación en el equipo real (reinicios incluidos) cuando esté implementado.
