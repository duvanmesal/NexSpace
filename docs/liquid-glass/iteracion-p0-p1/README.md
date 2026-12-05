# Iteración P0/P1 · Corrección del rediseño Liquid Glass

Rama `experiment/tauri-nexcore`. Parte del diagnóstico de [`../revision-visual/DIAGNOSTICO.md`](../revision-visual/DIAGNOSTICO.md).
Todas las capturas de esta carpeta son capturas reales de pantalla del piloto aislado sobre un fondo de revisión
controlado (sin contenido del usuario, sin la barra de tareas). Datos: `%TEMP%\NexSpace-Phase4-seed-review` (archivos de prueba).

## 1. Causa raíz y corrección de cada defecto

| # | Defecto (diagnóstico) | Causa | Corrección | Antes | Después |
|---|---|---|---|---|---|
| P0-1 | Arrastrar no reordenaba | WebView2 lanzaba `dragstart` nativo sobre el botón/`img` de la ficha; el navegador cambiaba el flujo de punteros por `pointercancel` y el gesto moría. Un arnés con eventos CDP sintéticos no lo reproduce. | Fichas e imágenes no arrastrables (`draggable=false`, `-webkit-user-drag: none`), `dragstart` cancelado en captura (`blockNativeDrag`, salvo campos de texto) y `pointercancel` tratado como cancelación sin confirmar nada. | `capturas` previas 12 | [12](capturas/12-arrastre-fantasma.png) · [13](capturas/13-arrastre-pagina-siguiente.png) |
| P0-2 | Saltos de varias páginas al arrastrar | Temporizador por cada `pointermove` sobre la flecha. | `DwellGate`: una activación por entrada, espera de 650 ms, enfriamiento de 450 ms, sin repetición mientras el puntero sigue encima; salir y volver a entrar rearma. | — | 13 (una sola página tras mantener 1,2 s) |
| P1-3 | Vista previa de ~2 px de alto | La lista se reducía a lo que sobraba en la hoja. | Hoja con rejilla (cabecera / lista `minmax(64px,1fr)` / pie), lista con desplazamiento, botones siempre dentro. | previas 05 | [05](capturas/05-vista-previa.png) |
| P1-4 | Campo gigante y pestaña «Apariencia» recortada | `.nx-search` global con `flex:1` aplicado también en el cuerpo; pestañas sin desplazamiento. | Regla de búsqueda acotada a la cabecera; pestañas con scroll, `container query` a solo icono ≤ 460 px y `scrollIntoView` de la activa. | previas 09, 10 | [08](capturas/08-organizador-busqueda-global.png) · [10](capturas/10-organizador-apariencia.png) |
| P1-5 | Menús recortados por la ventana de 386×272 | Menú con posición fija y todas las acciones en una lista. | Menús en submenús (raíz ≤ 6 filas), `placeMenu` (debajo/encima/lado mayor + desplazamiento), teclado completo y devolución del foco. | previas 03, 04 | [03](capturas/03-menu-opciones.png) · [04](capturas/04-menu-organizar.png) |
| P1-6 | «Opciones» invisible, aviso sobre el paginador, palabras partidas, búsqueda sin contenedores | Opacidad 0 sin hover; aviso abajo; `word-break`; búsqueda solo de elementos. | Botón siempre visible; aviso bajo la cabecera; cortes solo en `. _ - /`; fichas con 2 px de relleno lateral; `ItemSearch.ScoreName` + `LibrarySearchService.Owners`. | previas 06, 08 | [06](capturas/06-aviso-deshacer.png) · [08](capturas/08-organizador-busqueda-global.png) |
| 7 | Contraste | Cristal demasiado transparente sobre fondos claros. | Velo más opaco (.88; reforzado .94), `--nx-glyph`, sombra de etiqueta. No se toca ningún ajuste de transparencia de Windows. | previas 11 | [11 oscuro](capturas/11-fondo-dark.png) · [claro](capturas/11-fondo-light.png) · [foto](capturas/11-fondo-photo.png) · [damero](capturas/11-fondo-busy.png) |

## 2. Pruebas ejecutadas (resultado real)

| Prueba | Resultado |
|---|---|
| `npm test` (motor: layout, texto, color, tokens, **dwell**, **placement**) | PASS · 41/41 |
| `npx tsc --noEmit`, `npm run build` | PASS |
| `bench/Test-LiquidGlass.mjs` (Edge sin interfaz; 70 previas + 81 regresiones R1–R9) | PASS · 151/151 |
| `bench/Test-PanelMenus.mjs` (grupo, categoría, dock) | PASS |
| `dotnet test` unitarias (incluye `ScoreName`) | PASS · 159/159 |
| `dotnet test` integración (incluye `Owners`) | PASS · 48/48 |
| `bench/Test-Floating.py`, `bench/Test-Pilot-Tools.py` | PASS · PASS (20/20) |
| **`bench/Test-RealWebView.mjs`: ratón físico sobre el piloto aislado en WebView2 real** | **PASS · 10/10** |
| `Build-Pilot.ps1` (compila C# + host Rust + frontend) | PASS |
| `cargo test --locked --offline` | NOT_TESTED en esta iteración: el host Rust no cambió y `cargo` no está en el PATH del shell; lo cubre la compilación de `Build-Pilot.ps1` |
| `bench/Test-Core.py` | Fallo previo conocido, no relacionado |

Las regresiones R1–R9 cubren: `dragstart` cancelado y fichas no arrastrables; una sola página tras 2,8 s sobre la flecha,
otra al volver a entrar y ninguna al cruzar rápido; reordenar entre páginas sin perder ni duplicar referencias y con una sola
orden `moveTo`; lista de la vista previa ≥ 80 px a 386×272 y ≥ 48 px a 320×220 con botones visibles; menús raíz y submenús
dentro de la ventana, todas las opciones alcanzables y teclado (Enter, flechas, Inicio/Fin, derecha/izquierda, Escape y foco);
organizador a 520×540 y 400×420 sin desbordes; botón Opciones visible; aviso que no tapa el paginador; etiquetas con
`?labels=1`; búsqueda global por nombre de contenedor (ocultos solo si se piden); y legibilidad medida en píxeles reales
(PNG decodificado) sobre blanco, negro, damero y degradado (≥ 4,5:1).

**Verificación real (no sintética).** `Test-RealWebView.mjs` usa `mouse_event` (cursor físico) y el puerto de depuración
solo para observar. Resultado: el gesto produce fantasma, **0 `dragstart` y 0 `pointercancel`**, una sola página tras
mantener ~3 s sobre «siguiente», el elemento aterriza en la posición soltada de la página 2, ninguna referencia se pierde ni
se duplica, el orden persiste tras recargar y un clic sin mover abre el TXT aislado con la aplicación asociada (el proceso
abierto por la prueba se cierra). Cómo repetirla:

1. Abrir la ventana de fondo (`Backdrop`) **antes** que el piloto.
2. `$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9333'`
3. `Run-Pilot.ps1 -NoExplorer -DemoDatabase <biblioteca aislada bajo %TEMP%\NexSpace-Phase4-*>`
4. `node prototypes/web-shell/bench/Test-RealWebView.mjs`

## 3. Limitaciones y pendientes (sin declarar PASS)

- **Desenfoque real del sistema (DWM)**: sigue sin implementarse. Con «Efectos de transparencia» desactivado Windows pinta
  acrílico/mica opacos (medido en el diagnóstico). Queda como opción experimental futura que requiere autorización para
  cambiar o probar con ese ajuste. Se mantiene el vidrio simulado con velo más opaco; no se activó ningún efecto con riesgo
  de rendimiento.
- El arrastre real se verificó en un monitor primario 1920×1080 al 100 %. DPI > 100 %, mixto y multimonitor: NOT_TESTED.
- Lector de pantalla (Narrador), contraste alto de Windows y tema claro del sistema: NOT_TESTED (solo reglas `forced-colors`
  y atributos ARIA comprobados en el arnés).
- Más de 8 páginas (reducción de puntos del paginador) y memoria/CPU frente a la versión anterior: NOT_TESTED.
- La legibilidad por píxeles usa Edge sin interfaz y degradados controlados; sobre el escritorio real de un usuario puede
  diferir con fondos muy detallados (se prueba con damero como peor caso).
- Las capturas 08–10 del organizador se tomaron en la sesión previa del mismo build; las demás, en esta.

## 4. Entorno
Piloto aislado detenido (`remaining: []`), ventana de fondo y puerto 9333 cerrados. La instalación real de NexSpace
(`NexSpace.exe`, `NexSpace.CorePilot.exe`) no se tocó. No se movió ni borró ningún archivo personal; los TXT de prueba son temporales.
