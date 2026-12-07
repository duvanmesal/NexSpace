# NexSpace 0.3.0-beta.2 · Diagnóstico y matriz de validación

- Fecha: 2026-12-07
- Rama: `experiment/tauri-nexcore` (base `7209c1e`)
- Build del piloto: `7209c1e8-7aa331db210e4e0e815af06876177ab7`
- Decisión: `docs/decisions/ADR-024-beta2-estabilizacion.md`
- Evidencias: `artifacts/tauri-nexcore/evidence/beta2-*`

Todas las pruebas se hicieron con el piloto aislado (datos en `%TEMP%`, agente en modo DEMO) y con archivos de prueba. La instalación real y sus datos no se tocaron. Los releases publicados tampoco.

## 1. Diagnóstico por problema

### 1.1 NexDock desaparece o queda detrás entre monitores. Causa identificada

- **Reproducción.** Equipo con dos monitores de 1920×1080, la barra de Windows en ocultación automática y NexDock en Companion con «Ocultar en pantalla completa». Basta con maximizar cualquier ventana en cualquier monitor.
- **Componente.** `FullScreen.Check` en `core/TaskbarAgent.cs` y su uso en `src-tauri/src/taskbar.rs`.
- **Causa.**
  - La detección consideraba pantalla completa cualquier ventana en primer plano que cubriera los límites de su monitor.
  - Con la barra en ocultación automática, el área de trabajo es igual a los límites, así que una ventana **maximizada** contaba como pantalla completa.
  - El aviso no indicaba el monitor, y el host ocultaba NexDock aunque estuviera en el otro monitor.
- **Evidencia.** El arnés A/B con ventanas Win32 reales (`bench/Test-DockVisibility.py`) lo confirma:
  - con el agente anterior, `maximized-secondary` y `maximized-primary` dan `fullscreen = true` sin monitor;
  - con el agente nuevo, dan `false`;
  - la pantalla completa real se detecta con su monitor (`[-1920,0,1920,1080]` y `[0,0,1920,1080]`).
- **Corrección.** Ver ADR-024 §1:
  - una política explícita y probada;
  - eventos por monitor;
  - sin temporizadores ni `HWND_BOTTOM`;
  - reserva de espacio en el monitor de NexDock.
- **Hipótesis pendiente.** Además del falso positivo, el usuario podría ver NexDock detrás de alguna aplicación concreta, por ejemplo un juego con su propia ventana siempre encima. No se ha reproducido; queda para la validación manual.

### 1.2 Iconos genéricos. Causa identificada

- **Componentes.** `core/ShellIcons.cs` (contenedores) y `IconFor` en `core/TaskbarAgent.cs` (NexDock).
- **Causa.**
  - En los contenedores, los .exe, .lnk y .url recibían el icono asociado al **tipo** (el mismo para todos), no el del archivo.
  - En NexDock, las aplicaciones empaquetadas devolvían el icono del host (`ApplicationFrameHost`).
  - Los programas anclados sin ventana no tenían icono.
  - El agente no declaraba DPI por monitor y pedía iconos pequeños escalados.
- **Corrección.** Ver ADR-024 §3.

### 1.3 Nombres con extensión. Causa identificada

- **Causa.** La ficha mostraba el nombre de archivo completo cuando el usuario no lo había cambiado.
- **Corrección.** Presentación en `src/engine/labels.ts`, con la opción de Apariencia y el nombre fiable de los .exe (ADR-024 §2). Nada se renombra en disco.

### 1.4 Referencias rotas al borrar el original. Comportamiento esperado, que necesitaba alternativas

- Una referencia apunta al original por diseño: si se borra, la referencia queda sin destino.
- Faltaba lo siguiente:
  - distinguir un acceso directo cuyo destino desapareció;
  - poder localizar el nuevo destino;
  - ofrecer una copia gestionada.
- **Corrección.** Ver ADR-024 §4. Las referencias existentes no se cambian automáticamente.

### 1.5 Latencia de los controles de NexDock. Causa identificada

Herramienta: `bench/Measure-DockLatency.mjs`, 8 aperturas por control.

- **Causa.** Cada apertura del calendario o de la búsqueda destruía y volvía a crear una ventana WebView2. Eso cuesta unos 770 ms hasta el primer fotograma, mientras que el IPC con NexCore tarda ~6 ms.
- **Corrección.** Panel precalentado y reutilizado (ADR-024 §5).
- **Pendiente.** Las ventanas de categoría tienen la misma causa y no se modificaron.

## 2. Rendimiento antes y después

Misma máquina, mismo piloto aislado y mismo método. «Antes» corresponde a la build `7209c1e8-b70b…` y «después» a la build `7209c1e8-7aa331db…`.

| Control | Antes: clic → contenido pintado | Después: clic → contenido pintado | Después: petición → ventana mostrada (host) |
|---|---|---|---|
| Calendario | 773 ms (primera) / 773 ms (mediana) | 57 ms (primera) / 3 ms (mediana) | — |
| Búsqueda | 772 ms / 775 ms | 13 ms / 5 ms | 47 ms / 41 ms |
| Ventana de categoría | 855 ms / 853 ms | 888 ms / 850 ms (sin cambio) | — |
| IPC `manifest` (mediana) | 5,7 ms | 5,7 ms | — |
| IPC `snapshot` (mediana) | 1,6 ms | 1,5 ms | — |

Notas de método:

- **Antes.** Se mide el *First Contentful Paint* de una página nueva.
- **Después.** Se mide el `requestAnimationFrame` posterior al render del panel reutilizado.
  - WebView2 informa `visibilityState = "visible"` aunque la ventana del host esté oculta, por lo que la página no puede medir cuándo se ve en pantalla.
  - Por eso se añadió la medición del host: el comando `dockpanel` vuelve después de `show()` y `set_focus()`. Su duración es la cota superior de «petición → ventana visible» (41–47 ms).
- **Clic.** Se envía por CDP, así que no incluye la latencia del ratón físico (igual en ambas mediciones).
- **Archivos.** `artifacts/tauri-nexcore/evidence/beta2-latency/antes.json` y `despues.json`.

## 3. Matriz de validación

| # | Prueba | Tipo | Resultado | Evidencia |
|---|---|---|---|---|
| V1 | Maximizar en el monitor secundario no se considera pantalla completa | Ventanas Win32 reales, agente A/B | PASS (antes FAIL) | `beta2-visibility/agent-antes.json`, `agent-despues.json` |
| V2 | Maximizar en el principal no se considera pantalla completa | Ídem | PASS (antes FAIL) | ídem |
| V3 | Pantalla completa detectada con su monitor (principal y secundario) | Ídem | PASS | ídem |
| V4 | Companion + Ocultar: NexDock visible y encima en normal y maximizada (ambos monitores) y en pantalla completa en el otro monitor | Piloto + ventanas reales | PASS | `pilot-hide-despues.json` |
| V5 | Companion + Ocultar: oculto con pantalla completa en su monitor; reaparece al volver a una ventana normal | Ídem | PASS | ídem |
| V6 | Companion + Mantener: visible y no topmost con pantalla completa en su monitor; vuelve a topmost después | Ídem | PASS | `pilot-keep-despues.json` |
| V7 | Política de capas (Clásico, Companion, monitor) | Pruebas unitarias de Rust (5) | PASS | `src-tauri/src/visibility.rs` |
| V8 | Modo Clásico en dos monitores con el piloto | Piloto | NOT_TESTED | cubierto solo por V7 |
| V9 | Juegos y aplicaciones reales en dos monitores, con ratón físico | Manual | NOT_TESTED | pasos en §5 |
| V10 | Escala 125 %/150 % y monitores con distinto DPI | Manual | NOT_TESTED (no se cambia la escala de pantalla del usuario) | — |
| I1 | Icono de programas anclados (op `icon`): 64 px, distinto por programa; rechaza rutas no .exe o relativas | Agente real, programas de Windows en solo lectura | PASS | `beta2-icons/icons.json` y PNG |
| I2 | Iconos de .exe/.lnk/.url en contenedores con elementos reales | Piloto | NOT_TESTED | pasos en §5 |
| I3 | Icono AUMID de aplicaciones empaquetadas abiertas | Manual | NOT_TESTED | — |
| N1 | `.url`/`.lnk` sin extensión; un .exe sin metadatos fiables conserva el nombre; un .exe fiable muestra el nombre del programa | Arnés de interfaz (B1) | PASS | `beta2-ui/b2-juegos-despues.png` |
| N2 | Nombre completo en la descripción emergente y para lectores de pantalla | Arnés (B1) | PASS | — |
| N3 | «Mostrar todas» restaura las extensiones; la opción se guarda | Arnés (B2, B5) | PASS | `b2-juegos-antes-extensiones.png` |
| N4 | Reglas de nombre fiable (`ReferenceNames.Friendly`) | Unitarias .NET (10) | PASS | `Beta2NamingTests.cs` |
| R1 | Importar .lnk: copia verificada; original intacto (hash y fecha); al borrar el original la copia funciona; al borrar el destino se informa rota | Integración .NET | PASS | `Beta2ReferenceTests.cs` |
| R2 | Reglas de importación: programas, carpetas, red, tamaño y ausentes | Integración .NET | PASS | ídem |
| R3 | Fallos de importación sin residuos; `Discard` no toca el original | Integración .NET | PASS | ídem |
| R4 | Localizar: cambia solo ese contenedor; conserva etiqueta, orden y fecha; rechaza duplicados; esquema 3 | Integración .NET | PASS | ídem |
| R5 | Localizar en categorías | Integración .NET | PASS | ídem |
| R6 | Lectura de .lnk/.url sin resolver ni reparar | Integración .NET | PASS | ídem |
| R7 | Interfaz: importar pide confirmación; cancelar no importa; un programa no ofrece importar; una referencia rota ofrece «Localizar…» | Arnés (B3, B4) | PASS | `b2-confirmar-importacion.png`, `b2-menu-referencia-rota.png` |
| R8 | Conservación de datos existentes (sin migración; referencias no modificadas) | Integración (esquema 3) + revisión de código | PASS | R4 |
| R9 | Importar y localizar en el piloto real con el selector de archivos de Windows | Manual | NOT_TESTED | pasos en §5 |
| L1 | Calendario y búsqueda: antes y después | Piloto (CDP) | PASS | §2 |
| L2 | Ventanas de categoría | Piloto (CDP) | FAIL (~0,86 s, sin cambio) | §2 |
| S1 | Suites completas | Automatizadas | PASS | §4 |

## 4. Pruebas automatizadas

| Suite | Resultado |
|---|---|
| `dotnet test tests/NexSpace.UnitTests` | 177/177 PASS |
| `dotnet test tests/NexSpace.IntegrationTests` | 54/54 PASS |
| `cargo test --release` (host Tauri) | 28/28 PASS |
| `npm test` (motor TypeScript) | 87/87 PASS |
| `tsc --noEmit` | sin errores |
| `node bench/Test-LiquidGlass.mjs` (arnés de interfaz, incluye beta.2 B1–B5) | 332/332 PASS |
| `bench/Test-AgentIcons.py` | 6/6 PASS |

Las capturas `b2-*.png` proceden del arnés de interfaz: datos DEMO e iconos simulados. No son capturas del escritorio real.

## 5. Validación manual pendiente (pasos)

Hacerla con el piloto aislado (`./Run-Pilot.ps1 -NoExplorer`) o con la beta.2 instalada en un usuario de prueba, nunca sobre los datos personales.

1. **Visibilidad (V9).**
   1. Activar Companion con «Ocultar en pantalla completa».
   2. Abrir un juego o un vídeo en pantalla completa (F11) en el monitor de NexDock: NexDock debe ocultarse.
   3. Repetirlo en el otro monitor: NexDock debe seguir visible.
   4. Maximizar un navegador en cada monitor y hacer clic alternando entre ambos: NexDock no debe desaparecer.
   5. Repetirlo con «Mantener».
2. **Iconos (I2, I3).**
   1. Crear un contenedor de prueba con un .exe, un .lnk, un .url y un documento (copias de prueba).
   2. Comprobar que cada icono es el propio y no el genérico.
   3. Abrir una aplicación de la Tienda (Calculadora) y comprobar su icono en NexDock.
3. **Referencias (R9).**
   1. En una copia de prueba de un acceso directo, elegir «Importar a NexSpace», confirmar y borrar la copia original: la ficha debe seguir abriendo.
   2. En una referencia rota, elegir «Localizar…» y elegir el nuevo archivo.

## 6. Riesgos

- Un juego con su propia ventana siempre encima puede tapar NexDock. Es el comportamiento esperado de Windows; no se fuerza.
- Las copias importadas ocupan espacio dentro de la carpeta de datos (límite de 25 MB por archivo).
- El panel precalentado mantiene una WebView2 oculta en modo Companion. Su memoria no se ha perfilado.
- Las ventanas de categoría siguen lentas (L2).
