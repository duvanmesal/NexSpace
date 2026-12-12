# Carpetas, búsqueda, materiales Liquid Glass y usabilidad · 2026-12-09

Build de laboratorio `2f74afb4-96f1d0b646784841b783363f1767def1` (sin commits, sin firmar, sin publicar).
Evidencia: `artifacts/tauri-nexcore/evidence/beta2-carpetas-materiales-2026-12-09/`.

## Pruebas en la aplicación de laboratorio
| Prueba | Resultado |
|---|---|
| Arrastre OLE de carpeta ficticia (Unicode, subcarpetas): pregunta, copia, hashes iguales, sin `.exe` ni junction | PASS |
| Borrar la fuente ficticia y abrir la copia desde el contenedor | PASS |
| Selector de Windows: misma pregunta y copia verificada | PASS |
| Archivo en uso: falla sin copia parcial y queda como vínculo | PASS |
| Cancelar antes de copiar no añade nada; carpeta ya copiada avisa; vínculo con fuente ausente explica que no hay copia | PASS |
| Iconos en búsqueda (Calculadora, Bloc de notas, Edge, Paint, Configuración, Word, WhatsApp, Spotify, Steam, carpetas) | PASS |
| Tres materiales: selección en Apariencia, contenedores y NexDock, oscuro y claro | PASS |
| Material elegido persiste tras cerrar y abrir la aplicación | PASS |
| Barra propia en Apariencia: rueda y tabulación | PASS |
| Menú contextual de archivos y carpetas, hasta la segunda página: entero y sin desplazamiento | PASS |
| Companion «Apartarse» (ventana de chat de prueba, 10 comprobaciones) | PASS |
| Arnés web (datos de demostración) | PASS 396/396 |
| TS 104/104, integración C# 62/62 | PASS |
| Unitarias C# 177/177 y Rust 39/39 (antes de los últimos retoques, que no tocaron Rust) | PASS |
| Cancelar a mitad de copia en la app; rutas largas y permisos en la app | NOT_TESTED (cubierto solo por pruebas automatizadas) |
| Barra horizontal; Narrador; otros DPI y varios monitores; accesos directos en el menú real | NOT_TESTED |
| Desenfoque del escritorio | BLOCKED: Windows tiene desactivados los efectos de transparencia y no se cambian |

## Fallos hallados al probar
- El índice de Windows daba rutas traducidas que no existen en disco: sin icono y sin poder abrirse. Se usa la ruta real.
- El aviso de error al soltar elementos se borraba antes de poder leerse. Ahora es un aviso temporal de 9 s.
- El panel de búsqueda conservaba el material anterior mientras estaba oculto.
