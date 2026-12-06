# Liquid Glass 3.2 · Refinamiento visual, contenedores adaptativos y preparación de NexDock Taskbar

Rama `experiment/tauri-nexcore`, base `61f3335`. Decisión: [ADR-021](../../decisions/ADR-021-liquid-glass-3-2-tamano-distribucion.md).
Se mantiene el **Concepto C** y el modo FLOATING; DESKTOP sigue deshabilitado. No se generó una beta instalable.

## 1. Qué se implementó

| Área | Implementación | Estado |
|---|---|---|
| Cuadrícula | Densidades retocadas (`AUTO_DENSITY`). En «cómoda»: celda de 84×80, icono de 32 px, separación de 6 px. Tamaño estándar nuevo de 400×288. La placa del icono ocupa el 12,5 % del icono. El relleno interior y el inferior pasan a variables (`--nx-tile-inner`, `--nx-tile-pad-bottom`). | Hecho |
| Modos de tamaño | **Uniforme** (compacto 336×272, estándar 400×288, grande 488×376), **Adaptativo** y **Personalizado** (predeterminado). Se guardan en `Look.sizing`/`Look.frame` y se aplican al momento desde **Organizar › Contenedores**. Los perfiles visuales no los incluyen. | Hecho |
| Adaptativo | `fitHeight`: cabecera, filas ocupadas y paginador, con un mínimo de 132 px y sin pasar del alto guardado. El host fija la esquina y guarda el alto solo en memoria (`Runtime.fitted`). Usa el alto completo con varias páginas, vacío, búsqueda abierta, bloqueado o contraído. La capacidad de cada página se calcula con el alto completo. | Hecho |
| Iconos | Original: el icono real sin placa ni filtros. Glass: placa squircle con gradientes radial y lineal, sombras en capas y variante clara. Las proporciones se conservan (`object-fit: contain`). | Hecho |
| Miniaturas | `ShellIcons` usa `IconOnly` a propósito, por privacidad y rendimiento. | **No implementado** |
| Cabecera | El título y su icono mandan. Buscar, opciones y contraer van en una píldora compacta (`.nx-head-actions`) con botones de 28 px y estados de hover y foco. | Hecho |
| Paginador | Puntos discretos con la página actual alargada y la etiqueta «n / N». Teclado: Inicio, Fin y flechas, sin perder el foco en los extremos. Con más de 7 páginas, un selector de salto directo. Se conservan las pruebas de arrastre entre páginas. | Hecho |
| Material Liquid | Anillo de borde de 1 px enmascarado (`::before`), reflejo especular elíptico solo en la cabecera, banda de reflejo y profundidad inferior (`--nx-depth`). Se mantiene el modelo de contraste por zonas de 3.1. | Hecho |
| Microinteracciones | Aparición breve de menús (`nx-pop`) y foco de localización (`nx-locate`). Se desactivan con reducción de movimiento y no afectan al arrastre. | Hecho |
| Distribución | `src/engine/arrange.ts` (puro): columnas alternas junto a los bordes, centro libre, franja de NexDock reservada, bloqueados como obstáculos, cada contenedor en su monitor y orden de lectura estable (idempotente). En el organizador: vista previa con mapa antes/después, Aplicar, Cancelar, Deshacer la última (`localStorage`) y aviso cuando NexDock tapa un contenedor. | Hecho |
| NexDock Taskbar (preparación) | Geometría pura `dock_frame` con pruebas para la disposición horizontal y la vertical. Zonas `system`, `pinned`, `tasks` y `status`; las dos últimas están reservadas, ocultas y vacías. Atributo `data-orientation`. Sin enumeración de ventanas, sin AppBar y sin Explorer. | Hecho |
| Desenfoque precalculado del fondo | Solo investigado. No hay captura continua ni se cambia la transparencia global de Windows. | **No implementado** |

## 2. Validación en el piloto real

**Entorno.**

- Build de `Build-Pilot.ps1` verificado, lanzado con `Run-Pilot.ps1 -NoExplorer -DemoDatabase`.
- Copia nueva de la biblioteca de prueba `NexSpace-Phase4-seed-review` en `%TEMP%`.
- Ventana de fondo controlada con fondos de serie de Windows: `img19` (oscuro), `img0` (claro) y un paisaje de `ThemeC` (foto).
- Pantalla de 1920×1080 al 100 %.

Los controles se pulsan por CDP en la interfaz real y el arrastre se hace con el ratón físico. Cada captura se guarda solo si un muestreo de 25×15 puntos confirma que en la zona no hay ventanas ajenas.

| Comprobación | Resultado |
|---|---|
| 5 estilos × 2 temas aplicados a contenedores y NexDock | PASS (10/10) |
| Adaptativo: «Aplicaciones» (3 elementos) pasa de 272 a 142 px con la esquina fija; los de varias páginas conservan su alto y cambiar de página no lo cambia | PASS |
| Adaptativo con búsqueda: alto completo mientras busca y vuelta a 142 al cerrar | FAIL del guion → repetido **PASS** |
| Bloquear devuelve el alto guardado; desbloquear lo reajusta | FAIL del guion → repetido **PASS** |
| El modo se guarda y se relee desde NexCore | PASS |
| Uniforme estándar (400×288, sin tirador) y compacto (336×272); Personalizado restaura los tamaños | PASS |
| Distribución: la vista previa no mueve nada; sin solapes, dentro del área de trabajo y fuera de NexDock; sin cambios de tamaño ni de contenido | PASS |
| Deshacer la distribución desde el organizador reabierto | FAIL (defecto real) → corregido → **PASS** |
| NexDock vertical y vuelta a horizontal | PASS |
| Con NexDock vertical, el organizador avisa de que tapa «Juegos», y tras distribuir ningún contenedor queda debajo | PASS |
| Iconos Original y Glass | PASS |
| Arrastre con el ratón físico (`Test-RealWebView.mjs`), también entre páginas | PASS (10/10) |
| Desenfoque real con «Efectos de transparencia» | **BLOCKED** (ajuste global de Windows) |
| DPI > 100 %, mixto o multimonitor; Narrador | NOT_TESTED |

**Origen de los FAIL.**

- **Dos FAIL del guion.** El guion enviaba dos Escape sintéticos en el mismo instante y la búsqueda quedaba abierta. Se repitieron con pausas y pasaron.
- **FAIL de deshacer.** Era un defecto real: las posiciones anteriores se guardaban en `sessionStorage`, que es propio de cada ventana. Ahora se guardan en `localStorage`, se añadió una prueba al arnés y se repitió en el piloto.

Todos los resultados, incluidos los FAIL originales, están en [`mediciones/validacion-piloto.json`](mediciones/validacion-piloto.json).

## 3. Pruebas automatizadas

| Suite | Resultado |
|---|---|
| `npm test` (incluye `arrange.test.ts`, `fitHeight` y clases de tamaño) | 76/76 PASS |
| `node bench/Test-LiquidGlass.mjs` (Edge sin interfaz + doble de NexCore; incluye M1–M5 de 3.2) | 273/273 PASS |
| `bench/Test-RealWebView.mjs` (ratón físico, piloto real) | 10/10 PASS |
| `cargo test --release` (host Tauri: `sizing_tests`, `dock_tests`) | 15/15 PASS |
| `dotnet test` NexSpace.UnitTests / NexSpace.IntegrationTests | 167/167 · 48/48 PASS |
| `tsc --noEmit`, `vite build`, `Build-Pilot.ps1` | PASS |

## 4. Evidencia visual

| Carpeta | Contenido | Origen |
|---|---|---|
| `piloto/` | Los 5 estilos en tema oscuro y claro; Liquid sobre fondo oscuro, claro y foto; modos Personalizado, Adaptativo y Uniforme; pocos elementos, varias páginas y búsqueda; vista previa de la distribución y escritorio distribuido (dock horizontal y vertical, con aviso); NexDock horizontal y vertical; iconos Original y Glass; organizador (Apariencia y Contenedores) | **Piloto real** (WebView2 + DWM). Las de escritorio completo van en JPEG. |
| `capturas/` | Contenedor Liquid y organizador con la distribución | **Arnés**: Edge sin interfaz con datos de demostración. No son del piloto. |

Para comparar con el «antes», las capturas de 3.1 están en [`../fase-lg31/piloto/`](../fase-lg31/piloto/): misma biblioteca, mismo fondo `img19` y misma posición.

## 5. Rendimiento

`bench/Measure-Visual.mjs` se ejecutó con la misma metodología que en 3.1: 3 sesiones nuevas y su mediana, la misma biblioteca, el mismo equipo, 1920×1080 y `-NoExplorer`. El JSON está en [`mediciones/despues-lg32.json`](mediciones/despues-lg32.json).

| Métrica | 3.1 (`despues-lg31`) | 3.2 (`despues-lg32`) | Cambio |
|---|---|---|---|
| Arranque hasta mostrar contenido | 4509 ms | 4626 ms | +117 ms (+2,6 %) |
| CPU en reposo (mediana / máx. muestra) | 0,012 % / 0,169 % | 0,012 % / 0,242 % | = (ruido) |
| Memoria privada, 4 ventanas | 299,0 MB | 307,4 MB | +8,4 MB |
| Conjunto de trabajo, 4 ventanas | 693,5 MB | 695,1 MB | = |
| Memoria privada, 5 ventanas | 387,0 MB | 403,6 MB | +16,6 MB |
| Apertura del organizador | 231 ms | 221 ms | −10 ms |
| Cambio de página: hueco máx. / fotogramas > 34 ms | 4,4 ms / 0 | 10,0 ms / 0 | peor, dentro de un fotograma |
| Arrastre: hueco máx. / fotogramas > 34 ms | 4,5 ms / 0 | 4,4 ms / 0 | = |
| Cambio de material: aplicado / hueco máx. | 114 ms / 4,5 ms | 114,3 ms / 4,4 ms | = |

Lectura honesta:

- **No hay mejora de rendimiento que declarar.**
- **Arranque y memoria.** Suben un poco (+117 ms y +8,4 MB con 4 ventanas). Lo explican los nuevos efectos (anillo de borde, reflejo, placas con sombras en capas) y la consulta de geometría del organizador.
- **Cambio de página.** El hueco máximo apareció en 2 de las 3 sesiones (10 ms), por debajo de un fotograma de 16,7 ms y sin fotogramas lentos. Hay que vigilarlo.

## 6. Limitaciones

- **Sin desenfoque real del escritorio.** La translucidez es alfa, limitada por la legibilidad. `backdrop-filter` en WebView2 no desenfoca el escritorio externo. El desenfoque precalculado del fondo de pantalla está solo investigado.
- **Miniaturas no implementadas.**
- **Modo adaptativo.** Solo reduce el alto con una página y nunca crece por encima del tamaño guardado.
- **Distribución.** Con DPI mixto y varios monitores está calculada, pero sin validar.
- **NexDock Taskbar.** Es solo preparación de geometría y zonas.
- **Sin validar:** Narrador, DPI de 125 a 200 % y monitores mixtos.

## 7. Checklist de aceptación humana

- [ ] Cambiar entre Uniforme (las tres clases), Adaptativo y Personalizado desde Organizar › Contenedores; comprobar que no hay saltos al paginar.
- [ ] Bloquear un contenedor adaptativo y comprobar que recupera su alto guardado.
- [ ] Vista previa, Aplicar y Deshacer de la distribución, con NexDock horizontal y vertical.
- [ ] Revisar las capturas reales de `piloto/` frente a las de `../fase-lg31/piloto/`.
- [ ] Navegar el paginador con el teclado (Inicio, Fin y flechas) y, con más de 7 páginas, con el selector.
- [ ] Confirmar que los iconos Original no llevan placa ni filtros.
