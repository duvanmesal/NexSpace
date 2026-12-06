# Fase 3 · Liquid Glass 2.0 y experiencia visual premium

Rama `experiment/tauri-nexcore`, base `e1adde0`. Decisión: [ADR-019](../../decisions/ADR-019-liquid-glass-2-materiales-nativos.md).
Dirección visual: se mantiene el **Concepto C** aprobado (vidrio oscuro translúcido, primero el escritorio). La imagen de
referencia de la fase se usó como inspiración de acabado (bordes luminosos, controles en píldora, brillo cenital suave);
sus widgets (calendario, clima, notas) **no** se añadieron: están fuera del alcance de v1.

Todas las capturas de `capturas/` son capturas reales de pantalla del piloto aislado (`Run-Pilot.ps1 -NoExplorer
-DemoDatabase`, copia nueva bajo `%TEMP%\NexSpace-Phase4-pilot-*`) sobre una ventana de fondo de revisión controlada:
degradado oscuro, degradado claro, fondo de Windows incluido en el sistema (`img19.jpg`) y damero de alto contraste. No
contienen archivos ni datos del usuario; las capturas de escritorio se recortan por encima de la barra de tareas.

## 1. Qué cambió

| Área | Antes (`e1adde0`) | Después |
|---|---|---|
| Materiales | Cristal, Reforzado, Sólido, Sistema | **Acrílico de Windows** (DWM), Cristal (predeterminado), Reforzado, Sólido y **Automático** (nativo → cristal → sólido si Windows reduce la transparencia). Respaldo automático con motivo visible en Apariencia. |
| Nativo | — | `src-tauri/src/material.rs`: `DWMWA_SYSTEMBACKDROP_TYPE=TRANSIENTWINDOW`, esquinas `DWMWCP_ROUND`, modo oscuro, marco sin extender; detección **de solo lectura** (compilación ≥ 22621, composición, contraste alto, `EnableTransparency`). Sin dependencias nuevas. |
| Geometría | Anillo transparente de 6 px alrededor de la tarjeta (recibía clics sin nada visible) | La tarjeta ocupa toda la ventana (`--nx-margin: 0`); solo la ventana emergente de categoría conserva 4 px para su cola. |
| Cabecera | 40 px, botones casi invisibles sin hover | 44 px, marca en placa de acento de 28 px, título en peso fuerte, herramientas de 30 px con fondo y borde siempre reconocibles, estados hover/expandido/foco. |
| Búsqueda | Campo sin indicador | Campo de 30 px con apertura animada (transform), **chip con el número de resultados** (neutro si es 0), estado vacío. |
| Paginador | Puntos de 6 px, flechas planas | 36 px, flechas en píldora de 26 px, deshabilitado claramente atenuado, punto activo convertido en píldora (solo `transform`), etiqueta «n / N» en píldora, áreas de clic ≥ 24 × 24 px. |
| NexDock 2.0 | Un único diseño | Mismo material, botones uniformes, indicador de abierto (punto) y activo (placa de acento + barra), hover sutil sin aumento de iconos; **Horizontal / Vertical / Compacto** en Apariencia. |
| Movimiento | Transiciones sueltas | Apertura de ventana por opacidad, menús, página, búsqueda y cambio de material (`background-color`). Sin animaciones permanentes ni desenfoques animados; duración 0 con movimiento reducido; el material sólido acorta las transiciones. |

## 2. Material nativo: qué se verificó y qué no

Este equipo tiene **«Efectos de transparencia» desactivado** y la restricción de la fase prohíbe cambiarlo. Por tanto:

| Comprobación (piloto real aislado) | Resultado |
|---|---|
| Detección: compilación 26300, `EnableTransparency=0`, sin contraste alto → `reason: transparency-off` | PASS |
| Elegir «Acrílico de Windows» con el sistema sin transparencia → todas las ventanas siguen en Cristal, `data-material-fallback=transparency-off`, Apariencia explica el motivo sin ofrecer cambiar Windows ([20](capturas/20-apariencia-acrilico-no-disponible.png)) | PASS |
| Canalización completa con `NEXSPACE_FORCE_NATIVE_MATERIAL=1` (solo piloto; no toca el ajuste): DWM devuelve `backdrop=3`, `corner=2`, sin errores; CSS pasa a `native` en las 5 ventanas; Apariencia dice «activo (forzado…)» ([24](capturas/24-nativo-forzado-escritorio.png)) | PASS |
| Ninguna ventana negra ni transparente de forma inesperada con el nativo forzado (DWM pinta su gris opaco de reserva) | PASS |
| Interacción con nativo activo: clic físico en «siguiente» cambia la página (1/6 → 2/6) | PASS |
| Volver a Cristal: `backdrop=1`, `corner=1`, ventana de nuevo translúcida ([25](capturas/25-vuelta-a-cristal.png)) | PASS |
| **Defecto encontrado y corregido**: con `DwmExtendFrameIntoClientArea(-1)` DWM pintaba botones fantasma de minimizar/maximizar/cerrar sobre la cabecera (las ventanas sin decoración conservan `WS_CAPTION | WS_SYSMENU`). Se eliminó la extensión del marco; el fondo de DWM sigue visible y los botones desaparecen (capturas 22–24 rehechas tras la corrección). | PASS tras corrección |
| Aspecto real del acrílico (desenfoque del escritorio) con transparencia activada | **BLOCKED** (requiere activar un ajuste global de Windows) |
| Acrílico en ventana inactiva (Windows lo sustituye por su color de reserva) | **NOT_TESTED** (depende del anterior) |
| Rendimiento del nativo con transparencia real | **BLOCKED** |

Para validarlo en un equipo con «Efectos de transparencia» activado: abrir el piloto aislado, Apariencia → «Acrílico de
Windows», comprobar desenfoque detrás de contenedores y NexDock, esquinas redondeadas, ausencia de botones fantasma,
foco/desenfoque de ventana, mover y redimensionar, y medir con `bench/Measure-Visual.mjs` antes de aceptar.

## 3. Ventanas

| Comprobación (piloto real, 1920×1080 al 100 %) | Resultado |
|---|---|
| Tarjeta = ventana (`386×272`, rect. Win32 idéntico al de la tarjeta) en contenedores, organizador y NexDock | PASS |
| Cambio de foco (contenedor activo → organizador activo): 0 píxeles distintos en el contenedor con Cristal | PASS |
| Minimizar / restaurar un contenedor del piloto: misma posición y tamaño (24,24 386×272), mismos píxeles | PASS |
| Orden Z: las ventanas siguen siendo FLOATING normales (no topmost, sin `HWND_BOTTOM`) | PASS (sin cambios) |
| Esquinas: fuera del radio CSS de 16 px quedan ≈ 55 px² transparentes por esquina que aún reciben clics del WebView2 | Limitación conocida (antes era un anillo de 6 px en todo el borde) |
| NexDock vertical: conserva la posición existente (borde izquierdo, centrado) y puede quedar sobre un contenedor colocado allí ([17](capturas/17-nexdock-vertical.png)) | Limitación conocida, no introducida en esta fase |
| DPI > 100 %, mixto, multimonitor, lector de pantalla | NOT_TESTED |

## 4. Pruebas automatizadas (resultado real)

| Prueba | Resultado |
|---|---|
| `npx tsc --noEmit`, `npm run build` | PASS |
| `npm test` (motor y tokens; nuevos: contraste del nativo modelado, radio DWM, controles visibles, sólido más corto) | PASS · 45/45 |
| `bench/Test-LiquidGlass.mjs` (previas + R1–R9 de `e1adde0` + **G1–G6 de Liquid Glass 2.0**) | PASS · 194/194 |
| `bench/Test-PanelMenus.mjs` (grupo, categoría, dock) | PASS |
| `bench/Test-RealWebView.mjs` — ratón físico sobre el piloto (arrastre sin `dragstart`/`pointercancel`, una página por espera, reordenar entre páginas, persistencia, abrir TXT aislado) | PASS · 10/10 |
| `dotnet test` unitarias (incluye `"native"` como material válido) / integración | PASS · 160/160 · 48/48 |
| `cargo test --release --locked` (incluye 3 pruebas de `material.rs`) | PASS · 11/11 |
| `Build-Pilot.ps1` (C# + Rust + frontend, verificación de iconos) | PASS |

Regresiones nuevas G1–G6 (`bench/liquid-glass-2-regressions.mjs`): geometría sin margen (tarjeta, dock, organizador);
materiales y respaldo (nativo no disponible → cristal con motivo, nativo disponible → `native` con radio 8, Automático,
transparencia reducida → sólido, ventana emergente siempre cristal, estado «activo/forzado», cambio entre materiales y ninguna transición de color permanente en reposo);
jerarquía de cabecera (44 px, herramientas ≥ 28 px reconocibles, placa de marca, icono del organizador conservado), paginador (flecha deshabilitada, punto
activo en píldora, ≤ 38 px, áreas ≥ 24 px), búsqueda (≤ 32 px, chip de resultados); NexDock horizontal/vertical con
botones uniformes y selector de disposición; movimiento (`nx-enter`, reducido → 0 s, sólido más corto); y contraste medido
en píxeles reales por material.

## 5. Rendimiento (antes / después)

Método reproducible: `node prototypes/web-shell/bench/Measure-Visual.mjs --demo <copia aislada> --label <nombre> --runs 3`
(lanza el piloto aislado con `-NoExplorer`, 3 sesiones nuevas, mediana). Mide memoria privada y conjunto de trabajo del
**árbol de procesos** (host, CorePilot y WebView2), CPU en reposo (3 × 10 s tras 15 s de reposo, % del total de 12 núcleos),
arranque hasta que todas las ventanas tienen contenido, apertura del organizador desde NexDock, y huecos entre fotogramas
(`requestAnimationFrame`) al cambiar de página (×5), arrastrar (×3) y cambiar de material Sólido ↔ Cristal (×4). Mismo
equipo, 1920×1080 al 100 %, misma biblioteca de prueba. Los JSON completos están en [`mediciones/`](mediciones/).

| Métrica (mediana de 3) | Antes `e1adde0` | Después (repetición limpia) | Cambio |
|---|---|---|---|
| Arranque hasta contenido | 4463 ms | 4532 ms | +1,5 % |
| CPU en reposo (mediana / máx. muestra) | 0,024 % / 0,229 % | 0,024 % / 0,120 % | = |
| Memoria privada, 4 ventanas | 295,8 MB | 307,9 MB (302,2–311,8) | +12 MB (+4 %) |
| Conjunto de trabajo, 4 ventanas | 687,2 MB | 689,6 MB | +0,3 % |
| Memoria privada, 5 ventanas (con organizador) | 386,8 MB | 390,5 MB | +1 % |
| Apertura del organizador | 227 ms | 214 ms | = |
| Cambio de página: hueco máx. / fotogramas > 34 ms | 4,4 ms / 0 | 4,5 ms / 0 | = |
| Arrastre: hueco máx. / fotogramas > 34 ms | 4,4 ms / 0 | 4,5 ms / 0 | = |
| Cambio de material: aplicado / hueco máx. | 55,8 ms / 4,6 ms | 57,8 ms / 4,4 ms | = |

**Hallazgo y corrección.** La primera versión subía la memoria privada a 326,9 MB (+31 MB, constante en 3 ejecuciones,
[`despues-fase3-v1-borde-mascara.json`](mediciones/despues-fase3-v1-borde-mascara.json)). El desglose por proceso
(añadido a `Measure-Visual.mjs`) lo situó en el proceso GPU de WebView2 (+22 MB). Bisección de una ejecución cada una
([`mediciones/bisect-*.json`](mediciones/)): sin `glass2.css` 303 MB; sin la animación de apertura 325 MB; sin la mitad
inferior 324 MB; sin cabecera 327 MB; **sin la transición permanente de `background-color` de la tarjeta 305 MB**. Ahora esa
transición solo existe durante el cambio de material (clase `nx-material-switch` durante 600 ms); el arnés comprueba que
en reposo no queda. El borde luminoso con máscara se sustituyó por color de borde superior (no era la causa, pero es más
barato).

Una segunda serie de 3 ejecuciones ([`despues-fase3.json`](mediciones/despues-fase3.json)) salió ruidosa: en la ejecución 3
el árbol incluyó un proceso `powershell` ajeno (85 MB) y el equipo tenía actividad de otras aplicaciones (picos de CPU de
1,4 %). Se conserva como evidencia y se repitió la serie completa con el mismo método; la tabla usa la repetición limpia.
Las 6 ejecuciones del build final dan 302–312 MB salvo esas dos contaminadas (365 y 442 MB).

Sin medir (NOT_TESTED/BLOCKED): rendimiento del acrílico nativo con transparencia real (BLOCKED), más de 5 ventanas,
sesiones largas (horas) y DPI distinto del 100 %.

## 6. Legibilidad

El contraste se calcula sin inspeccionar el escritorio: cada material tiene un velo dimensionado para el peor fondo
(blanco, negro, foto y damero) y `npm test` lo comprueba numéricamente (texto principal ≥ 7:1, secundario ≥ 4,5:1). El
arnés G6 mide además píxeles reales de la tarjeta renderizada (Cristal, Reforzado y Sólido) sobre blanco, negro, damero y degradado (texto ≥ 4,5:1, iconos ≥ 3:1); los valores peores quedan en la salida del arnés. Capturas reales por fondo:
contenedor [oscuro](capturas/01-contenedor-dark.png) · [claro](capturas/02-contenedor-light.png) ·
[foto](capturas/03-contenedor-photo.png) · [damero](capturas/04-contenedor-busy.png); NexDock
[oscuro](capturas/05-nexdock-dark.png) · [claro](capturas/06-nexdock-light.png) · [foto](capturas/07-nexdock-photo.png) ·
[damero](capturas/08-nexdock-busy.png); materiales sobre foto: [Reforzado](capturas/14-material-reforzado-foto.png) ·
[Sólido](capturas/15-material-solido-foto.png) · [Cristal](capturas/16-material-cristal-foto.png).

## 7. Comparación visual

Escritorio completo con Cristal: [30](capturas/30-escritorio-cristal.png). Durante la comparación se detectó y corrigió
una regresión propia de esta fase: el organizador perdía su icono de cabecera (la nueva placa de marca ocultaba el icono
sin envolver); ahora usa la misma placa y G3 lo comprueba.

[Contenedor](capturas/40-comparacion-contenedor.png) · [Búsqueda](capturas/41-comparacion-busqueda.png) ·
[Menú](capturas/42-comparacion-menu.png) · [Apariencia](capturas/43-comparacion-apariencia.png) ·
[Paginador](capturas/44-comparacion-paginador.png). Otras: [búsqueda vacía](capturas/11-busqueda-vacia.png),
[NexDock compacto](capturas/18-nexdock-compacto.png), [Apariencia con Cristal](capturas/21-apariencia-cristal.png).

## 8. Limitaciones y pendientes (sin PASS)

- Acrílico nativo real: **BLOCKED** hasta probar en un equipo con «Efectos de transparencia» activado (NexSpace no lo
  cambia). Mientras tanto «Acrílico de Windows» se comporta como Cristal en este equipo y lo explica.
- DWM solo redondea a 8 px: con nativo el radio de la tarjeta baja de 16 a 8 px. `SetWindowRgn` se descartó (bordes sin
  suavizado).
- Las ventanas emergentes de categoría siempre usan Cristal (su cola necesita píxeles transparentes).
- Esquinas transparentes con Cristal/Sólido aún reciben clics (≈ 55 px² por esquina, fuera del radio de 16 px).
- NexDock vertical puede superponerse a contenedores en el borde izquierdo (posición previa a esta fase).
- DPI distinto del 100 %, multimonitor, lector de pantalla y aceptación visual humana: NOT_TESTED.
- No se repitieron las pruebas de instalación/reinicio ya aprobadas.
