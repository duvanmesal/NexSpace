# ADR-025 · NexDock: portada del reproductor, vidrio de la barra y reemplazo bloqueado

- Estado: propuesta para la siguiente beta (pendiente de validación manual y de aceptación humana)
- Fecha: 2026-12-10
- Rama: `experiment/tauri-nexcore` (base `2f74afb` más los cambios sin confirmar de 0.3.0-beta.2)
- Informe: `docs/reports/NexSpace_Siguiente_Beta_NexDock_Resumen.pdf`

## Contexto

Se pidió que NexDock tienda a una barra completa, con vidrio más limpio, portada seleccionable y la posibilidad
futura de reemplazar la barra de tareas de Windows sin riesgo de dejar el equipo sin ella.

## Decisión

1. **Portada.** Nueva preferencia `taskbar.mediaArt`: `thumbnail` (predeterminada) o `cover`. Quien actualiza no nota
   ningún cambio. El velo sobre la imagen es fijo y garantiza el contraste con una portada blanca.
2. **Identidad de la portada.** Se reconoce por su contenido y no por el título: los reproductores cambian primero el
   título y después la imagen. Solo se guarda en memoria la portada actual.
3. **Vidrio.** Sin el desenfoque de Windows, NexDock tiene como mínimo un 86 % de opacidad con un velo azul marino o
   blanco azulado. Se respeta la opacidad elegida por la persona, el material nativo y los tres acabados.
4. **Aplicaciones de la Tienda.** Se fijan por su identificador (`shell:AppsFolder\<AUMID>`), validado en la interfaz y
   en el agente.
5. **Iconos estables.** El orden de las aplicaciones ya no cambia al cambiar el foco.
6. **Bandeja, notificaciones y ajustes rápidos.** Se abren los de Windows con sus atajos. Windows no ofrece una forma
   admitida de mostrar en otra barra los iconos de bandeja de otras aplicaciones.
7. **Reemplazo: bloqueado.** No hay ninguna ruta de código que oculte la barra de Windows. Solo se puede practicar la
   recuperación con una ventana propia (`--taskbar-guard`).

## Condiciones para desbloquear el reemplazo

1. Autorización para ejecutar algo al iniciar sesión: sin ello no se puede restaurar tras un apagón.
2. Una máquina virtual donde probar cierres forzados, apagado brusco y reinicio de sesión.
3. Mecanismo previsto: `SHAppBarMessage(ABM_SETSTATE)` con ocultación automática, guardando antes el estado previo. En
   el peor caso la barra de Windows sigue apareciendo al acercar el puntero al borde. No se usará `ShowWindow` sobre la
   barra de Windows, ni inyección de código, ni cambios en Explorer.
4. Conservar la confirmación explícita, el atajo Ctrl+Alt+Mayús+R y el proceso de guardia ya probados en la práctica.

## Consecuencias

- NexDock sigue en un solo monitor y la barra de Windows sigue siendo necesaria.
- El atajo Ctrl+Alt+Mayús+R también lo usa Lucent Obsidian. Si está ocupado, la práctica se niega a empezar.
