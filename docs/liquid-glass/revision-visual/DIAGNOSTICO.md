# Revisión visual y funcional del rediseño Liquid Glass

Base: commit `5e82891` · rama `experiment/tauri-nexcore` · 2026-12-05 · Windows 11 build 26300 (26H2), 1920×1080 al 100 %, dos monitores (el piloto usa el principal).

> **Alcance.** Solo diagnóstico. No se modificó código de la aplicación ni se implementó la segunda iteración. No se tocó la instalación real de NexSpace (siguió ejecutándose sin cambios), la biblioteca del usuario ni resultados de Test Center.

## 1. Método y entorno de la revisión

| Elemento | Detalle |
|---|---|
| Piloto | Build `5e82891e`, lanzado con `Run-Pilot.ps1 -NoExplorer` y una **base temporal aislada** (`%TEMP%\NexSpace-Phase4-pilot-<sesión>`). |
| Datos | Biblioteca de prueba: 60 referencias ficticias (archivos vacíos en `%TEMP%\NexSpace-Phase4-seed-review\recursos\muestra`) repartidas en Archivos (42), Juegos (15) y Aplicaciones (3, sin ampliar), contando las 9 originales de la demo. |
| «Escritorio limpio» | Ventana de fondo propia, sin contenido del usuario, a pantalla completa del monitor principal (oscuro, claro, foto del fondo de Windows `img19.jpg` y patrón ajedrez blanco/negro como peor caso). Las capturas son recortes de ventanas de NexSpace y de ese fondo; no incluyen otras aplicaciones. |
| Interacción | Ratón y teclado **reales** (`mouse_event`/`SendKeys`) sobre las ventanas del piloto. |
| Inspección DOM | Puerto de depuración local de WebView2 (`--remote-debugging-port`) activo solo durante parte de la sesión sobre el piloto aislado; ya cerrado. El parche de `dragstart` de la sección 3.1 vive únicamente en memoria de esa ventana. |
| Ajustes del sistema | **Ninguno modificado.** «Efectos de transparencia» está **desactivado** en esta PC (`EnableTransparency=0`, `prefers-reduced-transparency` activo). |

Capturas: [`capturas/`](capturas/).

## 2. Qué funciona (verificado con entrada real)

| Área | Estado | Observación |
|---|---|---|
| Contenedores uniformes | PASS | Ventana 386×272 lógicos, tarjeta 374×260, margen 6 px en los cuatro lados. |
| Paginación | PASS | 8 por página (4×2), `1 / 6` y `1 / 2`; flechas y puntos de 24×24 px. |
| Búsqueda local | PASS | `factura` → 3 resultados en 2 páginas, con resaltado, categoría, página y «localizar». |
| Organización A–Z | PASS | Vista previa, aplicar (41 reubicados) y aviso con «Deshacer». |
| Búsqueda global (organizador) | PASS | Resultados con contenedor, categoría y tipo. |
| Apariencia | PASS (visual) | Materiales, acento, tamaño de iconos. |
| NexDock | PASS (visual) | Píldora de vidrio centrada abajo, estado seleccionado y puntos de «abierto» coherentes; abre organizador y búsqueda. Sin defectos de alineación observados a 100 %. |
| Rendimiento en reposo | PASS | CPU ≈ 0,08 % del total en 10 s; ver sección 6. |
| Vidrio translúcido | PASS | La tarjeta es un `rgba(20,24,30,.82)` real y deja ver el fondo, **incluso con la transparencia del sistema desactivada** (es composición alfa, no un efecto de DWM). |

## 3. Hallazgos (ordenados por gravedad)

### P0 · Defectos funcionales

**3.1 El arrastre para reordenar no funciona en la app real.** Con ratón físico, el navegador dispara `dragstart` sobre el elemento y cancela los eventos de puntero:
`pointerdown → pointermove → dragstart → pointercancel`. No aparece el fantasma, no cambia de página y no se reordena. El arnés headless no lo detectaba porque sus eventos sintéticos no inician arrastre nativo. Con un parche temporal que anula `dragstart` (solo en memoria), el mismo gesto sí muestra el fantasma, cambia de página sobre la flecha y suelta correctamente.
- Evidencia: [12](capturas/12-arrastre-con-parche-temporal.png). Registro de eventos con y sin parche en la sesión.
- Causa probable: los `<button data-tile>` y su `<img class="nx-art">` son arrastrables por defecto. Falta `draggable={false}` / `-webkit-user-drag: none` / `preventDefault` en `dragstart`.
- Secundario: al mantener 1,5 s sobre «siguiente» saltó de la página 1 a la 3 (primer salto a 550 ms y repetición cada 800 ms): difícil apuntar a la página deseada.

**3.2 La vista previa de organización no muestra los cambios.** En 260 px de alto la lista «Cambian de posición 41 elementos» queda con ~2 px de altura (solo se ve un glifo de scroll). El usuario aplica sin ver qué se mueve. [05](capturas/05-vista-previa-lista-colapsada.png)

**3.3 Organizador · campo de búsqueda gigante.** `.nx-search` tiene `flex:1`; en el organizador su padre es una columna, así que el campo mide **441×119 px** (contenedor 474×121) y deja el resto de la hoja vacía. [09](capturas/09-organizador-buscar-campo-gigante.png)

**3.4 Organizador · pestañas desbordadas.** La barra mide 525 px de contenido en 506 px: «Apariencia» queda recortada (x 427–532 en una ventana de 520) y sin indicador de desplazamiento. [10](capturas/10-organizador-apariencia-pestana-recortada.png)

**3.5 Menú de opciones recortado por la ventana.** El menú vive dentro de la ventana de 272 px: se ven ~6 de ≥9 acciones, con scroll interno y «Restablecer tamaño estándar» cortado. [03](capturas/03-menu-opciones-recortado.png)

### P1 · UX y alineación

**3.6 Etiquetas que parten palabras.** `word-break: break-word`: «Herramienta/s», «Bibliografía.d/ocx». Además una etiqueta de 3 líneas sube su icono por encima de los de la fila ([01](capturas/01-contenedores-dock-escritorio-limpio.png)).

**3.7 «Opciones» (⋯) invisible hasta pasar el ratón** (`opacity:0` salvo hover/foco en la cabecera). Tras organizar, con el puntero en el paginador, la cabecera solo muestra lupa y chevron. [08](capturas/08-cabecera-sin-boton-opciones.png). Peor descubribilidad que antes del rediseño.

**3.8 El aviso «Orden aplicado» tapa el paginador y la última fila** (≈8 s). Los clics sobre las flechas durante ese tiempo llegan al aviso. [06](capturas/06-aviso-deshacer-tapa-paginador.png)

**3.9 Búsqueda global no encuentra contenedores ni categorías por nombre** (`juegos` → «Sin coincidencias» aunque existe el contenedor «Juegos»).

**3.10 Paginador descentrado.** Flechas, puntos y etiqueta forman un grupo cuyo centro está ≈24 px a la derecha del eje de la tarjeta por el asa de redimensión. Con muchas páginas (6 puntos ya ocupan 130 px) no hay política de reducción a solo `n / N` (sin probar >8 páginas).

**3.11 Tooltips nativos recortados** por el borde de la ventana (`Página siguiente (A…`, `Brief.txt`).

**3.12 Colapsar con la búsqueda abierta** deja una barra colapsada con el campo de búsqueda en lugar del título.

### P2 · Pulido
- Icono de documentos vacíos de la biblioteca de prueba mezcla iconos de aplicaciones asociadas (Chrome para `.pdf`); es comportamiento de las asociaciones de Windows, no del diseño.
- La hoja de «Apariencia» usa un `input[type=color]` nativo muy ancho junto a los selectores redondos.
- El borde luminoso superior es casi invisible sobre fondo claro (ver 4).

## 4. Legibilidad sobre fondos

Captura comparativa: [11](capturas/11-fondos-oscuro-claro-foto-patron.png).

| Fondo | Resultado |
|---|---|
| Degradado oscuro | Muy legible; borde y brillo superior visibles. |
| Degradado claro / blanco | Legible: la tarjeta se mantiene oscura; sombra suave; el borde luminoso casi no se aprecia. |
| Foto (img19, azul) | Legible; el vidrio deja pasar el color sin perder contraste. |
| Ajedrez blanco/negro (peor caso) | Texto principal legible; el patrón se transparenta de forma ruidosa y el texto secundario (`ink-3`) y los puntos del paginador pierden definición sobre las casillas blancas. |

Limitación: no se midió contraste sobre los píxeles reales; las pruebas de tokens calculan el peor caso teórico (fondo blanco). Pendiente: medición sobre captura y revisión con tema claro de Windows, contraste alto y escalas > 100 %.

## 5. Desenfoque real del escritorio

### 5.1 Qué probamos en esta PC
Se crearon ventanas de prueba propias (WinForms + DWM, sin tocar ajustes) sobre el patrón ajedrez, con: `DWMWA_SYSTEMBACKDROP_TYPE` acrílico (3), Mica (2), `SetWindowCompositionAttribute` acrylic (4) y blur-behind (3), más una referencia sin efecto. Con «Efectos de transparencia» desactivado **todas** salen opacas y planas, **sin desenfoque**, activas o no. [13](capturas/13-prueba-dwm-sin-efectos-transparencia.png)

Conclusión medida: en una PC con esa opción desactivada (la del desarrollador) el desenfoque del sistema **no existe**; solo funciona la translucidez alfa propia. Probar el caso «activado» exige cambiar un ajuste del sistema; no se hizo sin autorización (**NOT_TESTED**).

### 5.2 Opciones compatibles con Tauri/Windows

| # | Opción | Desenfoca el escritorio y ventanas | Requisitos / límites | Veredicto |
|---|---|---|---|---|
| A | **DWM acrílico** (`DWMWA_SYSTEMBACKDROP_TYPE`, Win11 ≥ 22621). Se puede llamar con `windows-sys`/FFI (el host ya enlaza `dwmapi`) o con `window-vibrancy` (0.8.1 ya está en `Cargo.lock` y en la caché offline como dependencia transitiva de Tauri). | Sí, lo gestiona el sistema | Exige «Efectos de transparencia» activo. Rellena **todo el rectángulo** de la ventana: hoy la tarjeta (374×260) está dentro de una ventana 386×272 con margen transparente de 6 px y radio 18 px, así que habría que hacer la ventana igual a la tarjeta y redondear (`DWMWA_WINDOW_CORNER_PREFERENCE` solo da ~8 px; `SetWindowRgn` da bordes sin antialias) y se perdería la sombra. El acrílico puede atenuarse en ventanas inactivas (NexSpace nunca tiene foco) → **requiere medición**. | **Candidata**, solo opt-in y con detección |
| B | Mica / Mica Alt | No (tiñe con el fondo de pantalla) | Sin lag de arrastre, más barata | Útil como variante «tintada»; no es «blur real» |
| C | `SetWindowCompositionAttribute` (acrylic/blur-behind legacy) | Sí en teoría | API no documentada; mismo requisito de transparencia (comprobado opaco aquí) | Descartada |
| D | **Falso desenfoque con el fondo de pantalla** (leer el wallpaper, desenfocar una vez y posicionarlo en CSS según las coordenadas de la ventana) | Solo el fondo, no las ventanas | Funciona aunque la transparencia del sistema esté off; hay que seguir el movimiento y el cambio de fondo; no sirve con presentación/color sólido | **Candidata como alternativa universal** |
| E | Captura del escritorio (`Windows.Graphics.Capture`/duplicación) | Sí | Pesado, captura contenido de otras apps (privacidad), realimentación con sus propias ventanas | Descartada para v1 |
| F | Composition API (`CreateBackdropBrush`) | Sí | Exige alojar WebView2 en un visual de composición; fuera de la arquitectura Tauri actual | Descartada |

**Riesgos conocidos de A.** La documentación de `window-vibrancy` avisa de que `apply_acrylic` va lento al redimensionar/arrastrar en Windows 10 1903+ y Windows 11 build 22000 y `apply_blur` en la 22621 ([README](https://github.com/tauri-apps/window-vibrancy)); NexSpace arrastra y redimensiona con su propio gesto (`frame` begin/update/end), por lo que habría que cambiar a fondo sólido durante el gesto. Las notas del proyecto indican además que cada acrílico añade ≈3 handles por apertura y que el cromo no debe volver a `SetBorderAndTitleBar(true,false)`; hay que repetir el arnés de GDI. Referencia del atributo: [DWM_SYSTEMBACKDROP_TYPE](https://learn.microsoft.com/windows/win32/api/dwmapi/ne-dwmapi-dwm_systembackdrop_type).

### 5.3 Recomendación
Mantener el cristal alfa actual como material por defecto y añadir, en la segunda iteración, un material **«Cristal real (experimental)»** opt-in con puertas de seguridad: Windows ≥ 22621, transparencia activa (leer, no cambiar), ventana = tarjeta, desactivar durante arrastre/redimensión y regreso automático a alfa. En paralelo, evaluar la opción D como alternativa cuando A no esté disponible. Validar A solo con una autorización explícita para alternar y restaurar «Efectos de transparencia» y repitiendo el arnés de GDI/arrastre.

## 6. Rendimiento medido (5 ventanas: 3 contenedores, dock y organizador)

| Medida | Resultado |
|---|---|
| Memoria privada total (host + WebView2 + NexCore) | ≈ 293 MB (WS agregado 679 MB, incluye páginas compartidas) |
| Un renderer WebView2 por ventana | 24–37 MB privados cada uno; proceso navegador ≈ 97 MB |
| CPU en reposo (10 s) | ≈ 0,08 % del total |
| GDI / USER del host | 42 / 56; NexCore 43 / 7; renderers 0–19 GDI |
| Línea base previa al rediseño | **No medida** en esta revisión; no se puede afirmar regresión ni mejora |

## 7. Mejoras propuestas, priorizadas

| Prioridad | Mejora | Impacto | Esfuerzo | Riesgo |
|---|---|---|---|---|
| 1 | Arreglar arrastre nativo (3.1) + prueba de regresión con entrada física/`Input.dispatchDragEvent` en WebView2 real; suavizar el cambio de página (retardo único, sin saltos dobles, indicador de progreso) | Muy alto | Bajo | Bajo |
| 2 | Vista previa legible (3.2): lista con altura mínima y scroll, o ampliar temporalmente la ventana; mostrar ≥ 4 cambios | Alto | Bajo | Bajo |
| 3 | Organizador (3.3, 3.4): campo de altura fija; pestañas con scroll/iconos o ventana más ancha | Alto | Bajo | Bajo |
| 4 | Menú de opciones (3.5) sin recorte: agrupar en secciones/submenús de 2 niveles o abrir en una ventana popup temporal | Alto | Medio | Medio |
| 5 | Etiquetas (3.6): sin cortes a mitad de palabra, 2 líneas con elipsis, iconos alineados | Medio | Bajo | Bajo |
| 6 | «Opciones» siempre visible (opacidad .6) y aviso que no cubra el paginador (3.7, 3.8) | Medio | Bajo | Bajo |
| 7 | Búsqueda global que incluya contenedores/categorías (3.9) y paginador centrado/compacto (3.10) | Medio | Bajo | Bajo |
| 8 | Cristal real experimental (sección 5.3) y alternativa por fondo de pantalla | Alto (visual) | Alto | Medio-alto |
| 9 | Medición automatizada de contraste sobre píxeles reales y matriz de fondos en el arnés | Medio | Medio | Bajo |
| 10 | Evaluar compartir proceso/renderer entre ventanas para reducir ≈ 25–35 MB por ventana | Medio | Alto | Alto |

## 8. Estado de pruebas de esta revisión

| Prueba | Estado |
|---|---|
| Contenedores, dock, paginación, búsqueda local/global, organizar y deshacer con ratón/teclado reales | PASS (con los defectos de la sección 3) |
| Arrastrar y soltar físico para reordenar | **FAIL** (3.1) |
| Desenfoque real del sistema con transparencia desactivada | FAIL (no existe; medido) |
| Desenfoque real con transparencia activada | NOT_TESTED (requiere autorización para cambiar un ajuste) |
| DPI > 100 %, mixto o multimonitor con esta UI | NOT_TESTED |
| Lector de pantalla, contraste alto, tema claro de Windows | NOT_TESTED |
| Memoria/CPU frente a la versión anterior | NOT_TESTED (sin línea base) |
| Más de 8 páginas (reducción de puntos) | NOT_TESTED |

## 9. Cierre del entorno
Piloto detenido (`remaining: []`), fondo de revisión cerrado, puerto de depuración cerrado, `NexSpace.exe` de la instalación real intacto. Los archivos de prueba quedan en `%TEMP%\NexSpace-Phase4-seed-review` (temporales). Los cambios locales ajenos al rediseño (`ACCIONES_PILOTO.md`, `ACEPTACION_BETA.md`, `tools/test-center/accepted-scenarios.json`) no se tocaron.
