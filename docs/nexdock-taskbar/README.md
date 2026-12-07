# NexDock Taskbar 1.0

Fase de NexSpace sobre la rama `experiment/tauri-nexcore` (base `61025e6`). Convierte NexDock en una barra modular de vidrio que acompaña a la barra de tareas de Windows sin sustituirla.

- Decisión de arquitectura: [ADR-022](../decisions/ADR-022-nexdock-taskbar-1-0.md).
- Evidencia: [fase-1.0/](fase-1.0/) (capturas reales del piloto, capturas del arnés identificadas, resultados, latencias, recursos y benchmark).
- Informe: [docs/reports/NexSpace_NexDock_Taskbar_1.0_Resumen.pdf](../reports/NexSpace_NexDock_Taskbar_1.0_Resumen.pdf).

## Modos

| Modo | Estado | Qué hace |
|---|---|---|
| A · Clásico | Predeterminado, sin cambios | NexDock de siempre: categorías y accesos. No arranca el agente de ventanas. |
| B · Barra complementaria | Implementado | Barra de módulos. La barra de tareas de Windows sigue visible y sin tocar. |
| C · Reemplazo | Desactivado («Todavía no disponible») | Solo diseño y requisitos de recuperación (ADR-022). |

Se elige en **Organizar › Apariencia › NexDock Taskbar › Modo** y se guarda con **Aplicar**.

## Forma de la barra

- **Ajustada al contenido** (predeterminada): una píldora centrada abajo que mide solo lo que ocupan sus módulos. Deja ver el escritorio a ambos lados.
  - Con más aplicaciones o controles crece, hasta el **ancho máximo** (80 % del área de trabajo por defecto, ajustable del 40 al 100 %).
  - Lo que no cabe se recorre con los botones **anterior** y **siguiente** de la lista de aplicaciones; la barra no se estira más.
  - Al cerrar aplicaciones vuelve a acortarse.
- **Compacta**: igual, con todos los módulos en su forma compacta.
- **Extendida**: ocupa el ancho del área de trabajo.
- **Vertical** (NexDock › Disposición): borde izquierdo, ajustada a su contenido y centrada en altura.
- **Arriba o abajo**, altura, separación, tamaño de iconos, radio y separadores se pueden configurar.

Cómo funciona: la barra mide su longitud natural (contenido sin recortar, sin contar las flechas) y la comunica al host (`taskbar{op:"fit"}`). El host coloca la ventana con esa longitud más 20 px de margen para la sombra, sin pasar del máximo. Solo se reubica si la longitud cambia 2 px o más, así que no hay bucles de redimensionado.

## Módulos

Cada módulo tiene identificador, activación, orden, tamaños completo y compacto, prioridad de compactación, estado vacío, aislamiento de errores (`ModuleBoundary`) y nombre accesible. Se guardan en `Look.taskbar` (documento de apariencia, sin migración de SQLite).

| Módulo | Fuente real | Estado vacío o sin proveedor |
|---|---|---|
| Inicio y búsqueda | Acción configurable: lanzador de NexSpace, Inicio de Windows o búsqueda | — |
| Categorías | Categorías del perfil | «Sin categorías» |
| Aplicaciones abiertas | `EnumWindows` + `SetWinEventHook` en el agente | «Sin aplicaciones abiertas» / «Lista de ventanas no disponible» |
| Reproducción | GSMTC (sesión multimedia de Windows) | «Sin reproducción» / «Multimedia no disponible» |
| Sistema | `PowerStatus`, `NetworkInformation`, Core Audio | Sin batería no hay porcentaje; red local no se anuncia como Internet |
| Fecha y hora | Reloj del sistema, formato regional, 12/24 h | — (el calendario se abre al pulsar) |

Si falta espacio, primero se compactan y luego se ocultan los módulos de menor prioridad (categorías, reproducción, sistema). Inicio, aplicaciones y fecha y hora siempre quedan visibles.

## Aplicaciones abiertas

- Estados: activa, abierta, minimizada, varias ventanas y fijada sin abrir.
  - Se distinguen por la forma, no solo por el color: barra larga, barra corta, barra hueca, barra partida y sin indicador.
  - Además cada aplicación tiene un nombre accesible con su estado.
- Pulsar una aplicación activa su ventana. Pulsar la activa la minimiza (configurable). Pulsar una minimizada la restaura.
- Si hay varias ventanas, se abre la lista. Clic derecho o Mayús+F10 abren el menú: abrir otra ventana, fijar o desfijar, cerrar ventana.
- Agrupadas por aplicación o una por ventana. Iconos reales con caché; cada icono se envía una sola vez.
- Fijar guarda solo la ruta del ejecutable, nunca títulos. No se duplican entradas.

## Privacidad y seguridad

- El agente es un proceso aparte (`NexSpace.CorePilot.exe --taskbar <pid>`). Termina al cerrarse su entrada estándar y libera los ganchos.
- No envía nada a servidores externos.
- No escribe títulos de ventanas en registros ni en evidencias. Solo guarda el historial de reproducción necesario para mostrar la sesión actual.
- No oculta, modifica ni reemplaza la barra de tareas de Windows. Tampoco reinicia Explorer ni toca el registro.
- No pide permisos elevados.
- **Clima:** no implementado. No hay fuente adecuada sin API key incrustada ni geolocalización precisa.

## Validación

- Pasos y evidencias en [fase-1.0/](fase-1.0/).
- Piloto: base aislada, `NEXSPACE_TASKBAR_DEMO=1`.
  - El agente solo lista ventanas de procesos de prueba: `NexSpace.CorePilot --test-window`, Mapa de caracteres, Calculadora y `NexSpace.TestApp`.
  - Solo lista sesiones multimedia con «NexSpace» en su AUMID.
- Los datos de demostración llevan «DEMO».
