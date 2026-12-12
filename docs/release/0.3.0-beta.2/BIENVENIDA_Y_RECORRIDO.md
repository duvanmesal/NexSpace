# 0.3.0-beta.2 · Configuración inicial y recorrido guiado (2026-12-10)

Amplía la bienvenida del 2026-12-09 en el mismo flujo: **Tema → NexDock → Recorrido**.

## Comportamiento
- **Cuándo:** solo en una biblioteca recién creada. NexCore la marca al crearla (`welcome` dentro de `UiPreferences.Look`, sin cambios en la base de datos). Una biblioteca que ya existía no lleva la marca y no la muestra al actualizar.
- **Reanudar:** la marca guarda el paso (`pending`, `dock`, `offer`). Si la aplicación se cierra a medias, el siguiente inicio retoma ahí; un recorrido a medias vuelve a ofrecerse desde el principio. Lo elegido sin confirmar no se guarda.
- **Fin:** terminar o saltar el recorrido, `Esc` o cerrar con la X quitan la marca.
- **Tema:** Claro, Oscuro y Automático, más los cinco estilos existentes. Se prueba solo en la ventana de bienvenida; «Continuar» guarda y «Omitir por ahora» conserva el actual.
- **NexDock:** clásico o Taskbar (experimental). Las vistas previas usan los componentes reales de cada barra, con las categorías del perfil y, en Taskbar, aplicaciones y valores de ejemplo. «Continuar» escribe `look.taskbar.mode` y usa la misma confirmación que Apariencia › «Aplicar». Si NexDock o su servicio no responden, se restaura el modo anterior, se explica y se deshabilita Taskbar durante esa bienvenida.
- **Recorrido (10 pasos):** Contenedores, Añadir archivos y carpetas, Abrir y seleccionar, Tamaño y orden, Categorías, Perfiles, Búsqueda, Apariencia, NexDock (clásico o Taskbar, según el modo en uso) y Configuración.
- **Repetir:** Configuración › Bienvenida y recorrido.

## Evidencia (`artifacts/tauri-nexcore/evidence/beta2-configuracion-inicial-2026-12-10/`)
| Prueba | Resultado |
|---|---|
| Unitarias TypeScript | PASS 114/114 |
| Arnés con doble del host (`bienvenida-regressions.mjs`: 59) | PASS 532/532 |
| Aplicación real (`bench/Test-Bienvenida.mjs`), entrada por DevTools | PASS 59/59 |
| «Apartarse» con Taskbar activado desde la bienvenida (Win32) | PASS 10/10 |
| NexDock se oculta con una ventana a pantalla completa y vuelve al cerrarla | PASS |
| Opciones de NexDock Taskbar (`bench/Test-TaskbarConfig.mjs`) | PASS |
| Taskbar no disponible | PASS solo en el arnés; NOT_TESTED en la aplicación real |
| Ratón y teclado físicos, lector de pantalla, otras escalas, varios monitores, contraste alto | NOT_TESTED |
