# NexSpace 0.3.0-beta.2 · Diagnóstico y matriz de validación

- Fecha: 2026-12-07. Cierre de estabilización en la misma fecha.
- Rama: `experiment/tauri-nexcore`. Base `7209c1e` (beta.1) y commit de correcciones `3d83d1c`.
- Build del piloto para el cierre: `3d83d1cf-8438ac2463694467a332746d3e4c4525`, el árbol de trabajo del commit de cierre.
- Build de referencia de beta.1: `7209c1e8-215c4e96f3ad42dea7b70fb5dc788a5d`.
  - Se compiló desde un *worktree* limpio de `7209c1e` con el mismo método y la misma máquina.
  - La build `7209c1e8-b70b…` que se usó al principio no era beta.1 limpia: su hash de fuentes era distinto. Se descartó como referencia.
- Decisión: `docs/decisions/ADR-024-beta2-estabilizacion.md`
- Evidencias: `artifacts/tauri-nexcore/evidence/beta2-*`

Todas las pruebas se hicieron con el piloto aislado: datos en `%TEMP%`, agente en modo DEMO y archivos de demostración creados y borrados por la propia prueba. No se tocó nada de lo siguiente:
- la instalación real y sus datos;
- los releases publicados;
- el canal `updater-beta`;
- la clave privada.

No se compiló el instalador, no se firmó y no se publicó nada.

## 1. Diagnóstico por problema

### 1.1 NexDock desaparece o queda detrás entre monitores. Causa identificada

- **Reproducción.** Basta con lo siguiente:
  - dos monitores de 1920×1080;
  - la barra de Windows en ocultación automática;
  - NexDock en Companion con «Ocultar en pantalla completa»;
  - maximizar cualquier ventana en cualquier monitor.
- **Componente.** `FullScreen.Check` en `core/TaskbarAgent.cs` y su uso en `src-tauri/src/taskbar.rs`.
- **Causa.**
  - La detección consideraba pantalla completa cualquier ventana en primer plano que cubriera los límites de su monitor.
  - Con la barra en ocultación automática, el área de trabajo coincide con los límites del monitor, así que una ventana **maximizada** contaba como pantalla completa.
  - El aviso no indicaba el monitor, y el host ocultaba NexDock aunque estuviera en el otro monitor.
- **Evidencia.** El arnés A/B con ventanas Win32 reales (`bench/Test-DockVisibility.py`) lo confirma:
  - con el agente anterior, `maximized-secondary` y `maximized-primary` dan `fullscreen = true` sin monitor;
  - con el agente nuevo dan `false`, y la pantalla completa real se detecta con su monitor.
  - En el cierre se repitió con la build final (§3, V1–V6).
- **Corrección.** ADR-024 §1.
- **Hipótesis pendiente.** El usuario podría ver NexDock detrás de alguna aplicación concreta, por ejemplo un juego con su propia ventana siempre encima. No se ha reproducido; queda para la validación manual.

### 1.2 Iconos genéricos. Causa identificada, con tres hallazgos más en el cierre

- **Causa original.**
  - En los contenedores, los .exe, .lnk y .url recibían el icono del **tipo**.
  - En NexDock, las aplicaciones empaquetadas recibían el icono del host.
  - Los programas anclados sin ventana no tenían icono.
- **Hallazgos del cierre**, en el piloto con el selector real de Windows y elementos de demostración:
  1. **El selector resolvía los accesos directos.** El selector anterior (`rfd`) devolvía el destino de cada `.lnk`. Al añadir «Roblox Studio.lnk» se guardaba el programa y no el acceso directo, que perdía su nombre e icono. Corregido con un `IFileOpenDialog` propio con `FOS_NODEREFERENCELINKS` (ADR-024 §4).
  2. **Los `.url` salían en blanco.** El controlador de accesos de Internet de Windows solo respeta `IconFile` en un hilo STA, y NexCore extraía los iconos en MTA. Todos los `.url`, con o sin `IconFile`, recibían una página en blanco. Se confirmó aislado con PowerShell `-STA` frente a `-MTA`. Corregido con un hilo STA de corta vida solo para `.url`/`.website`.
  3. **Los iconos de documentos no eran nítidos.** El icono del tipo llegaba a 32 px y se ampliaba a 48 px. Ahora se pide a la lista de imágenes del sistema a 48 px (256 px por encima de 48).
- **Corrección.** ADR-024 §3.

### 1.3 Nombres con extensión. Causa identificada

- La ficha mostraba el nombre de archivo completo cuando el usuario no lo había cambiado.
- Corregido en la presentación (`src/engine/labels.ts`): nada se renombra en disco.

### 1.4 Referencias rotas al borrar el original. Comportamiento esperado, con alternativas

- Una referencia apunta al original por diseño.
- Se añadió:
  - la detección del acceso directo cuyo destino desapareció;
  - «Localizar…»;
  - «Importar a NexSpace».
- **Hallazgo del cierre.** Las copias de seguridad automáticas solo guardaban `floating.db`, no las copias importadas. Ahora se incluyen y se verifican por SHA-256 (ADR-024 §4).

### 1.5 Latencia de NexDock y de las ventanas de categoría (L2). Causa identificada y corregida

- **Causa.**
  - Cada apertura del calendario, de la búsqueda o de una categoría creaba una ventana WebView2 nueva.
  - En beta.1 la ventana ya es **visible a los ~150 ms, pero vacía**: el contenido llega a los ~790–865 ms. El IPC con NexCore tarda ~6 ms.
- **Corrección.** Calendario, búsqueda, menús y categorías comparten una sola ventana emergente precalentada y reutilizada (ADR-024 §5). No hay una WebView2 por categoría.

## 2. Rendimiento y memoria, beta.1 frente a beta.2

### 2.1 Tiempo hasta que la ventana aparece en pantalla

- **Herramienta.** `bench/Measure-Beta2.mjs` (8 aperturas por control; cada apertura de categoría usa una categoría distinta).
- **Qué se mide.** «Aparece» es el último de estos dos instantes:
  - la ventana es visible según Win32: `IsWindowVisible`, sondeado cada ~1 ms por `bench/pilot_probe.py watch`;
  - el contenido está pintado: *First Contentful Paint* en beta.1 y el `requestAnimationFrame` posterior al render en beta.2.

| Control | beta.1: primera / mediana | beta.2: primera / mediana | beta.1: visible / con contenido (mediana) |
|---|---|---|---|
| Ventana de categoría | 863 / 864 ms | **82 / 64 ms** | 151 / 864 ms |
| Calendario | 801 / 788 ms | **75 / 15 ms** | 151 / 790 ms |
| Búsqueda | 783 / 789 ms | **18 / 9 ms** | 150 / 789 ms |

**Capturas de pantalla reales** (no de la página): `evidence/beta2-comparacion/`.
- Se capturó el rectángulo de la ventana de categoría en la pantalla a los 100, 250, 500, 900 y 1500 ms del clic.
- Hoja comparativa: `comparacion-categoria-100-250-500-900-1500ms.png`.
- beta.1 muestra una ventana oscura vacía a los 100, 250 y 500 ms, y el contenido a los 900 ms.
- beta.2 muestra el contenido completo desde los 100 ms.
- La comprobación se repitió con una segunda categoría (`comparacion-categoria2-…`).

El clic se envía por CDP, así que no incluye la latencia del ratón físico. Es igual en ambas builds.

**Builds usadas.**
- La tabla y la memoria (§2.2) se midieron con la build `3d83d1cf-135e66…`.
- Las correcciones posteriores solo tocan NexCore (iconos), el selector de archivos y las copias de seguridad, no la ventana emergente.
- Las capturas se tomaron con la build final `3d83d1cf-8438ac…`: 74 y 62 ms hasta aparecer, en línea con la tabla.

### 2.2 Memoria

- **Método.** Memoria privada (`PrivatePageCount`) de todo el árbol del piloto, recorrido desde el PID del host y filtrado por hora de inicio.
- **Ciclos.** 120 ciclos, cada uno con una apertura y un cierre del calendario y de una categoría.
- **Archivos.** `evidence/beta2-performance/beta1.json` y `beta2.json`.

| Momento | beta.1 total (WebView2) | beta.2 total (WebView2) | Diferencia |
|---|---|---|---|
| Reposo, 8 s después del arranque | 404 MB (342) | 459 MB (392) | +54,5 MB (+13,5 %) |
| Tras usar los paneles | 485 MB (419) | 549 MB (481) | +64 MB |
| Ciclos 20 / 40 / 60 / 80 / 100 | 480 / 486 / 502 / 511 / 516 | 653 / 630 / 614 / 620 / 638 | — |
| Tras 120 ciclos | 513 MB (442) | 640 MB (575) | +126,5 MB (+24,7 %) |
| Working set tras 120 ciclos | 907 MB | 922 MB | +15,3 MB (+1,7 %) |

- **Procesos.** beta.1 mantiene 14 durante toda la prueba; beta.2, 15 (una WebView2 de *renderer* más). No se acumulan procesos.
- **Ventanas.** beta.1 tiene 5 visibles y 4 ocultas; beta.2, 5 y 5, porque la ventana emergente queda oculta y precalentada. No se acumulan ventanas.
- **Desglose en beta.2.**
  - NexCore: 33 MB en reposo y 27 MB tras los ciclos.
  - TaskbarAgent: de 18 a 23 MB.
  - Host: 13 MB.
- **Crecimiento previo, en ambas builds.** El *renderer* de los contenedores pasa de 32 a 42 MB, y el agente crece unos 7 MB en 120 ciclos.
- **Interpretación.**
  - El coste de beta.2 es la WebView2 de la ventana emergente, que se mantiene viva para reutilizarla.
  - Su memoria privada oscila entre ~114 y 164 MB por la recolección de basura de V8, sin tendencia al alza en 120 ciclos: 653 → 630 → 614 → 620 → 638.
  - La memoria física realmente usada (*working set*) es casi igual a la de beta.1 (+1,7 %).
- **Alternativas medidas y descartadas.**
  - Una ventana de categorías separada del panel: +112 MB en reposo.
  - Una WebView2 por categoría: el coste crece con cada categoría.
  - El objetivo de memoria bajo de WebView2 mientras la ventana está oculta reduce poco (518 frente a 529 MB). Se mantiene porque no tiene coste.
- **Conclusión.** La mejora de latencia (13–60×) cuesta +54,5 MB en reposo, una cantidad acotada y estable. Es una decisión que el usuario debe aceptar en la validación final (§6).

## 3. Matriz de validación

| # | Prueba | Tipo | Resultado | Evidencia |
|---|---|---|---|---|
| V1 | Maximizar en el monitor secundario no se considera pantalla completa | Ventanas Win32 reales, agente de la build final | PASS (antes FAIL) | `beta2-visibility/agent-cierre.json` (`agent-antes.json` para la comparación) |
| V2 | Maximizar en el monitor principal no se considera pantalla completa | Ídem | PASS (antes FAIL) | ídem |
| V3 | Pantalla completa detectada con su monitor (principal y secundario) | Ídem | PASS | ídem |
| V4 | Companion + Ocultar: NexDock visible y encima en ventana normal y maximizada en ambos monitores, y con pantalla completa en el otro monitor | Piloto + ventanas reales | PASS | `pilot-hide-cierre.json` |
| V5 | Companion + Ocultar: oculto con pantalla completa en su monitor; reaparece al volver a una ventana normal | Ídem | PASS | ídem |
| V6 | Companion + Mantener: visible y no topmost con pantalla completa en su monitor; vuelve a topmost después | Ídem | PASS | `pilot-keep-cierre.json` |
| V7 | Política de capas (Clásico, Companion, monitor) | Pruebas unitarias de Rust | PASS | `src-tauri/src/visibility.rs` |
| V8 | Modo Clásico en dos monitores con el piloto | Piloto | NOT_TESTED | cubierto solo por V7 |
| V9 | Juegos y aplicaciones reales en dos monitores, con ratón físico | Manual | NOT_TESTED | pasos en §5 |
| V10 | Escala de 125 % o 150 % y monitores con distinto DPI | Manual | NOT_TESTED (no se cambia la escala de pantalla del usuario) | — |
| I1 | Icono de programas anclados (op `icon`): 64 px y distinto por programa; rechaza rutas que no son .exe o son relativas | Agente real, programas de Windows en solo lectura | PASS (6/6) | `beta2-icons/` |
| I2a | Cada .exe, .lnk y .url recibe su propio icono, no el genérico | Piloto, selector real de Windows, elementos de demostración | PASS | `beta2-pilot/resultado.json`, `icono-*.png` |
| I2b | Un .url con `IconFile` muestra el icono del programa indicado (el mismo hash), no la página en blanco | Ídem | PASS (antes FAIL: STA) | ídem |
| I2c | Documentos y carpetas tienen el icono del sistema | Ídem | PASS | ídem |
| I2d | Nitidez: todos los iconos llegan a 48×48, el tamaño pedido | Ídem | PASS (antes FAIL: documentos a 32 px) | `filas-tras-anadir.json` |
| I3 | Icono AUMID de aplicaciones de la Tienda (Calculadora y Bloc de notas) | Sonda de solo lectura con la misma API y en MTA, como el agente | PASS (iconos distintos; una AUMID inexistente falla limpiamente) | — |
| I3b | Icono AUMID de una aplicación de la Tienda **abierta** en NexDock | Manual | NOT_TESTED | pasos en §5 |
| I4 | El selector real de Windows añade .exe, .lnk, .url, documentos y una carpeta | Piloto | PASS (11 elementos) | `beta2-pilot/contenedor-demo.png` |
| I5 | NexDock muestra el icono real de los programas anclados sin ventana abierta | Piloto | PASS (64×64) | `nexdock-anclados.png` |
| I6 | Iconos a 64/96 px (escalas de 125 % y 150 %) | — | NOT_TESTED | — |
| N1–N4 | Nombres sin extensión, nombre fiable de los .exe y opción «Mostrar todas» | Arnés de interfaz y unitarias .NET | PASS | `beta2-ui/b2-*.png`, `Beta2NamingTests.cs` |
| N5 | Un .exe con descripción fiable muestra el nombre del programa | Piloto | PASS («Character Map») | `resultado.json` |
| N6 | Un acceso directo cuyo destino se borró se informa como «target-missing» | Piloto | PASS (antes FAIL: el selector resolvía el .lnk) | ídem |
| R1–R8 | Importar, localizar, reglas, ausencia de residuos y esquema 3 | Integración .NET y arnés | PASS | `Beta2ReferenceTests.cs` |
| R10 | Cancelar «Añadir» en el selector de Windows no cambia nada | Piloto, diálogo real | PASS | `resultado.json` |
| R11–R12 | Importar un acceso directo; el original de prueba queda intacto (hash y fecha) | Piloto | PASS | ídem |
| R13 | Importar un documento pequeño | Piloto | PASS | ídem |
| R14 | Rechaza programas, carpetas, archivos de más de 25 MB y accesos rotos | Piloto | PASS | ídem |
| R15 | Los rechazos no dejan residuos | Piloto | PASS | ídem |
| R16–R17 | La referencia apunta a la copia gestionada; la copia es idéntica al original (SHA-256) | Piloto | PASS | ídem |
| R18–R19 | Abrir el importado funciona, también después de retirar el original de prueba | Piloto (abre un .lnk de demostración que escribe un marcador) | PASS | ídem |
| R20 | Un documento movido aparece como no disponible | Piloto | PASS | ídem |
| R21 | Cancelar «Localizar…» no cambia la referencia | Piloto, diálogo real | PASS | ídem |
| R22 | «Localizar…» con el selector real repara la referencia y conserva el nombre y la posición | Piloto, diálogo real | PASS (posición 12→12) | ídem |
| R23 | NexSpace no renombró, copió ni borró los archivos de prueba | Piloto | PASS | ídem |
| R24 | La copia de seguridad incluye las importaciones, verificadas por SHA-256 (copia y fuente) | Piloto + `--backup-beta` sobre los datos de la sesión | PASS (4 archivos; antes no se incluían) | ídem |
| R25 | Las importaciones sobreviven a una actualización o reinstalación compatible | Instalador | BLOCKED (compilar el instalador no está autorizado) | ver §6 |
| L1 | Calendario y búsqueda en pantalla | Piloto | PASS (15 ms y 9 ms de mediana) | §2.1 |
| L2 | Ventanas de categoría en pantalla | Piloto, Win32 y capturas reales | PASS (64 ms de mediana; antes 864 ms) | §2.1 y `beta2-comparacion/` |
| M1 | Memoria: sin acumulación de procesos ni ventanas en 120 ciclos | Piloto | PASS | §2.2 |
| M2 | Memoria: coste de beta.2 frente a beta.1 | Piloto | Medido: +54,5 MB en reposo, +126,5 MB privados (+15,3 MB de working set) tras los ciclos; requiere aceptación | §2.2 |
| P1 | Permisos de la ventana compartida: sin categoría, solo los del panel; con la categoría A, solo A | Pruebas unitarias de Rust (2) | PASS | `dock_popup_tests` en `floating.rs` |
| S1 | Suites completas | Automatizadas | PASS | §4 |

## 4. Pruebas automatizadas (build final del cierre)

| Suite | Resultado |
|---|---|
| `dotnet test tests/NexSpace.UnitTests` | 177/177 PASS |
| `dotnet test tests/NexSpace.IntegrationTests` | 54/54 PASS |
| `cargo test --release` (host Tauri) | 30/30 PASS |
| `npm test` (motor TypeScript) | 87/87 PASS |
| `tsc --noEmit` | sin errores |
| `node bench/Test-LiquidGlass.mjs` (arnés de interfaz) | 332/332 PASS |
| `bench/Test-AgentIcons.py` | 6/6 PASS |
| `bench/Test-Beta2Pilot.mjs` (piloto, selector real de Windows, elementos de demostración) | 24/24 PASS |
| `bench/Test-DockVisibility.py` (agente, Ocultar y Mantener) | 6/6 escenarios en cada modo, según lo esperado |

Notas sobre el origen de las capturas:
- Las capturas `beta2-ui/*.png` proceden del arnés de interfaz: datos DEMO e iconos simulados.
- Las capturas `beta2-pilot/*.png` y `beta2-comparacion/*.png` proceden del piloto real con elementos de demostración. Solo contienen la ventana de NexSpace.

## 5. Validación manual pendiente (pasos)

Hacerla con el piloto aislado (`./Run-Pilot.ps1 -NoExplorer`) o con beta.2 instalada en un usuario de prueba de Windows. **Nunca sobre los datos personales.** Registrar cada paso como PASS o FAIL.

1. **Multimonitor (V9).** Requiere dos monitores.
   1. En Apariencia › NexDock, elegir Companion y «Ocultar en pantalla completa».
   2. Abrir un vídeo del navegador en pantalla completa (F11) en el monitor de NexDock. Esperado: NexDock se oculta en menos de 1 s.
   3. Salir con F11. Esperado: NexDock reaparece.
   4. Repetir el paso 2 en el otro monitor. Esperado: NexDock sigue visible y encima.
   5. Maximizar un navegador en cada monitor y hacer clic alternando entre ambos diez veces. Esperado: NexDock no desaparece ni queda detrás.
   6. Abrir un juego en ventana sin bordes en el monitor de NexDock, si hay uno disponible. Anotar si NexDock queda detrás; es aceptable si el juego se declara siempre encima.
   7. Cambiar a «Mantener» y repetir los pasos 2 y 3. Esperado: NexDock queda debajo del vídeo y vuelve encima al salir.
   8. Arrastrar una ventana normal de un monitor al otro con NexDock visible. Esperado: sin parpadeo ni ocultación.
2. **DPI (V10, I6).** Requiere permiso para cambiar la escala, en un usuario de prueba.
   1. Poner un monitor al 150 % y abrir un contenedor con .exe, .lnk, .url y un documento.
   2. Esperado: iconos nítidos, sin bordes borrosos.
3. **Aplicación de la Tienda abierta (I3b).**
   1. Abrir Calculadora.
   2. Esperado: NexDock muestra el icono de Calculadora, no el de `ApplicationFrameHost`.
4. **Ventanas de categoría con ratón físico (L2).**
   1. Pulsar diez veces seguidas categorías distintas de NexDock.
   2. Esperado: cada una aparece sin ventana vacía y sin parpadeo; al pulsar la misma, se cierra.
   3. Pulsar Escape y hacer clic fuera. Esperado: se cierra.
5. **Actualización compatible (R25).** Solo cuando se autorice compilar el instalador, y en un usuario de prueba.
   1. Instalar beta.1, importar un acceso directo de prueba y actualizar a beta.2.
   2. Esperado:
      - el importado sigue abriendo;
      - existe `%LOCALAPPDATA%\com.duvanmesal.nexspace\backups\<fecha>-version-change-0.3.0-beta.1-to-0.3.0-beta.2\imported\…`;
      - `manifest.json` lista el archivo con su SHA-256.

## 6. Riesgos y decisiones para la aceptación

- **Memoria.** Una WebView2 oculta y precalentada: +54,5 MB en reposo y hasta +126,5 MB privados tras un uso intenso, estables y con un working set casi igual. Debe aceptarse a cambio de la latencia de 64 ms.
- **Desinstalación.** Si se elige «borrar datos de la aplicación», se borran también las copias importadas. Las copias de seguridad están en la misma carpeta de datos.
- **Juegos.** Un juego con su propia ventana siempre encima puede tapar NexDock. Es el comportamiento esperado de Windows y no se fuerza.
- **Espacio.** Las copias importadas ocupan espacio en la carpeta de datos (límite de 25 MB por archivo).
- **Selector de archivos nativo.** Es código COM propio (`IFileOpenDialog`). Está cubierto por R10, R21, R22 e I4 con el diálogo real, pero no con lectores de pantalla.
