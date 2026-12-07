# ADR-022 · NexDock Taskbar 1.0: barra complementaria modular, agente de ventanas y diseño del reemplazo

- Estado: aceptada para el piloto (pendiente de la aceptación humana de la fase)
- Fecha: 2026-12-06
- Rama: `experiment/tauri-nexcore` (base `61025e6`)

## Contexto

NexDock debe poder funcionar como una barra de tareas de vidrio con estos módulos:

- inicio y búsqueda;
- aplicaciones abiertas;
- reproducción;
- sistema;
- fecha y hora.

Restricciones:

- No ocultar ni modificar la barra de Windows, no reiniciar Explorer ni tocar el registro.
- No inventar datos del sistema.
- El modo clásico debe quedar intacto.

## Decisión

### 1. Tres modos en `Look.taskbar`

- La configuración vive en `Look.taskbar` (`TaskbarConfig`) y se normaliza en `engine/taskbar.ts`. Va en el documento de apariencia y queda fuera de los perfiles visuales. No requiere migración.
- `mode`:
  - `classic` (predeterminado);
  - `companion`;
  - `replacement`, que se normaliza a `companion` y en la interfaz aparece desactivado como «Todavía no disponible».

### 2. Agente nativo en un proceso aparte

`NexSpace.CorePilot.exe --taskbar <hostPid> [--demo]`, con el código en `core/TaskbarAgent.cs`.

- **Ventanas**: `EnumWindows` y `SetWinEventHook` en un hilo STA.
  - Eventos: foreground, minimize start/end, create, destroy, show, hide, name change, cloak y uncloak; todos `OUTOFCONTEXT | SKIPOWNPROCESS`.
  - Antirrebote de 70 ms y reconciliación cada 15 s.
  - Filtros:
    - visibles;
    - sin `TOOLWINDOW` ni `NOACTIVATE`, y sin propietario salvo que tengan `APPWINDOW`;
    - no ocultas (cloaked) y con título;
    - se excluyen las clases del shell y las ventanas de tamaño cero;
    - `ApplicationFrameWindow` se resuelve a su `CoreWindow`;
    - se excluyen el host y el propio agente.
- **Multimedia**: GSMTC. **Sistema**: `PowerStatus`, `NetworkInformation` y `IAudioEndpointVolume` con callback.
- **Protocolo**: líneas JSON por stdout; comandos con número de secuencia y acuse por stdin.
- El agente termina al cerrarse stdin, así que no quedan ganchos huérfanos.
- **Activación**: el host llama a `AllowSetForegroundWindow(agentPid)`, que es la vía soportada. El agente restaura la ventana si está minimizada y llama a `SetForegroundWindow`. No se usan trucos de robo de foco.
- Los datos llegan a las ventanas `dock` y `dockpanel` mediante un evento DOM `nx-taskbar`. El host guarda una instantánea, con caché de imágenes, para las recargas.

### 3. Barra ajustada al contenido (revisión de diseño, 2026-12-06)

La barra no ocupa todo el ancho.

- Con `centered` (predeterminada) y `compact`:
  - la interfaz planifica los módulos para el ancho máximo permitido (`width` %, por defecto 80);
  - mide su longitud natural y la comunica al host con `taskbar{op:"fit"}`;
  - el host coloca la ventana centrada con esa longitud más 20 px de margen, entre un mínimo de 240 px y el máximo.
- **Medida**: abarca del primer al último hijo de la barra (incluye huecos y márgenes de los separadores), más el relleno y el borde, más lo que recorta la lista de aplicaciones, menos el espacio de las flechas.
- Solo se reubica la ventana si el cambio es de 2 px o más. Comprobado en el arnés y en el piloto: no hay bucles.
- Si se supera el máximo, la lista de aplicaciones se desplaza con los botones anterior y siguiente.
- `extended` conserva el ancho completo.
- En vertical, la misma lógica se aplica a la altura y la barra queda centrada en el borde izquierdo.

### 4. Panel compartido `dockpanel`

Una única ventana flotante ligera para el calendario, la lista de ventanas, el menú de aplicación y la búsqueda.

- Se descarta al perder el foco.
- Permisos:
  - el dock puede abrirlo;
  - el panel solo puede usar `manifest`, `searchAll`, `open`, `setUi` y `taskbar`.

### 5. AppBar opcional y aislada

- «Reservar espacio» registra la barra con `SHAppBarMessage` (`ABM_NEW`, `QUERYPOS`, `SETPOS`) desde un formulario propietario oculto del agente.
- Se libera con `ABM_REMOVE` al desactivarla o al cerrar.
- Está desactivada por defecto y no se probó en esta sesión (NOT_TESTED).
- `ABN_FULLSCREENAPP` y una comprobación propia ocultan la barra cuando hay una aplicación a pantalla completa (configurable).

### 6. Modo Reemplazo: solo diseño

**No está implementado** y no se habilita sin una aprobación explícita posterior. Requisitos previos:

1. **Recuperación garantizada**:
   - restaurar la barra de Windows al salir, al fallar o al terminar el proceso: vigilante externo y tarea de recuperación al iniciar sesión;
   - atajo de emergencia;
   - herramienta «Recuperar barra de Windows» independiente de NexSpace.
2. **Sin cambios persistentes en Explorer ni en el registro** sin consentimiento y sin reversión probada.
3. **Paridad mínima** antes de ocultar nada:
   - bandeja (área de notificación);
   - menú Inicio;
   - Win+número, Alt+Tab y la vista de tareas;
   - multimonitor;
   - notificaciones;
   - accesibilidad (Narrador).
4. **Validación en máquina virtual** antes que en el equipo real, con evidencia de recuperación tras matar el proceso.

## Consecuencias

- El modo clásico no cambia: el arnés (T1) y el piloto lo verifican, y el benchmark no muestra regresión.
- La barra depende de un proceso nativo más: unos 21 MB privados y 0,035 % de CPU con multimedia en reproducción. Si falla, los módulos muestran «no disponible» y la barra sigue funcionando.
- Las ventanas de consola de un proceso aparecen como ventanas propias, igual que en la barra de Windows.
- Quedan pendientes:
  - clima;
  - pruebas de AppBar, pantalla completa, volumen, Inicio de Windows y cambio regional en caliente;
  - multimonitor;
  - Narrador.
