# 0.3.0-beta.2 · Corrección de taskbar, carpetas, búsqueda, Liquid Glass, animaciones y batería

Fecha: 2026-12-09 · Rama `experiment/tauri-nexcore` · HEAD `2f74afb` (cambios sin confirmar; no se hizo commit ni push).
Build de laboratorio final: `artifacts/tauri-nexcore/builds/2f74afb4-535b2223e03d4c33bfbf159fcbb96964/` (sesión aislada
`6481befe780d492db4c9f1479e2a4e51`, datos en `%TEMP%\NexSpace-Phase4-pilot-6481befe780d492db4c9f1479e2a4e51`).
Evidencia: `artifacts/tauri-nexcore/evidence/beta2-seis-correcciones-2026-12-09/`.

Las dos capturas mencionadas en la petición **no llegaron a la sesión**; el análisis se basa en la descripción y en el código.
WhatsApp no se usó: la prueba de Companion se hizo con una ventana de chat de prueba propia (`--test-window … --chat`).

Leyenda: PASS · FAIL · BLOCKED · NOT_TESTED. «Código» = inspección; «Automático» = pruebas; «App real» = build de laboratorio.

## 1. NexDock Companion tapaba aplicaciones maximizadas

**Causa.** Companion vivía siempre en la capa *topmost* salvo con pantalla completa en su monitor. Una ventana maximizada con
barra de título (WhatsApp) no es pantalla completa, y la barra queda en la franja inferior del área de trabajo, donde esas
aplicaciones tienen el campo de texto y el botón de enviar. La reserva de espacio (AppBar) está desactivada por defecto.

**Cambio (modo «Apartarse», por defecto).**
- El agente informa del marco de la **ventana activa** (`foreground`, `GetForegroundWindow` + `DWMWA_EXTENDED_FRAME_BOUNDS`);
  si una ventana de NexSpace es la activa, nada tapa la barra.
- `visibility::decide_scene`: si la ventana activa se solapa con la barra (≥ 2 px), NexDock pasa **detrás de ella**
  (`Behind`: sin topmost y justo debajo de la activa). Pantalla completa conserva sus reglas.
- **Revelado por el borde:** franja de 2 px (ventana del agente, sin activación) en el borde del área de trabajo; con el puntero
  ~300 ms encima, NexDock sube encima sin robar el foco; al alejar el puntero (≥ 450 ms fuera) vuelve a apartarse; cualquier
  cambio de ventana activa termina el revelado. Detección por sondeo del puntero cada 100 ms (MouseEnter no llega con fiabilidad
  a una ventana casi transparente).
- Al subir encima, el host comprueba el estado real de la ventana (`WS_EX_TOPMOST`) y lo repara con `SetWindowPos` sin
  activación (`ensure_topmost`): sin esto un revelado podía quedar sin efecto tras apartarse.
- Ajustes › NexDock Taskbar: «Si la aplicación activa queda bajo la barra»: **Apartarse (recomendado)** / Mantener encima.
  La nota explica el borde, Ctrl+Mayús+Alt+Inicio y «Recuperar ventanas» de la bandeja. La reserva AppBar sigue opcional.
- No se toca la barra de Windows, ni Explorer, ni HWND_BOTTOM, ni opciones del sistema.

**Evidencia.**
| Comprobación | Tipo | Resultado |
|---|---|---|
| `decide_scene`, `overlaps`, `edge_strip` (5 pruebas nuevas; 39/39 Rust) | Automático | PASS |
| Chat de prueba maximizado: NexDock deja de estar encima; el centro de «Enviar» y del campo de mensaje pertenecen al chat (`WindowFromPoint`) | App real | PASS |
| Minimizar / restaurar / cerrar el chat: NexDock sigue a la siguiente ventana activa | App real | PASS |
| Puntero en el borde inferior: revela en 0,31 s y sigue encima 27/32 muestras; al alejarse se aparta | App real (puntero movido con `SetCursorPos`, no gesto físico) | PASS |
| Captura `companion-chat-maximizado.png`: campo y «Enviar» visibles, sin NexDock encima | App real | PASS |
| WhatsApp real maximizado | — | NOT_TESTED |
| Gesto físico con ratón/táctil sobre el borde | — | NOT_TESTED |
| Varios monitores (este equipo tiene uno) | — | NOT_TESTED |
| Barra de Windows sin ocultación automática (aquí está en ocultación automática) | — | NOT_TESTED |

## 2. Carpetas que dejan de abrir al borrar el original

**Causa.** Una carpeta añadida es una referencia; si el original desaparece, no hay nada que abrir. No existía forma de
guardar una copia gestionada.

**Cambio.** «Importar carpeta a NexSpace…» (menú del elemento, solo carpetas disponibles y no importadas):
- Plan previo (`folderPlan`): número de archivos, subcarpetas, tamaño, destino (`…\imported`) y lo que no se copiará;
  confirmación explícita. El original **no** se mueve, modifica ni borra.
- Copia en segundo plano (`folderImport` → `folderJob`, sondeo cada 350 ms, «Cancelar»): staging `<guid>.partial`, hash al leer
  y al releer la copia, recuento, `manifest.json` + `origin.json`, y solo entonces `Directory.Move` atómico y redirección de la
  referencia. Cualquier error borra la copia parcial y deja la referencia en el original.
- Rechazos: unidad, perfil, carpetas de programas/Windows/AppData\Programs/WindowsApps, carpetas con .dll/.sys/.msi/.msix/.appx,
  red, enlaces, > 32 niveles, > 5000 archivos, > 2 GB, sin permiso. Se omiten (y se informa): reparse points/junctions
  (sin ciclos ni salida de la carpeta elegida), archivos ocultos+sistema, ejecutables y scripts.
- Errores mapeados: ruta larga, archivo en uso, origen cambiado durante la copia, sin permiso, copia no coincidente.
- Interfaz: la nota de la referencia lo dice («si borras la carpeta original, este elemento dejará de abrir»); la copia se marca
  como importada. Si el original ya no existe, la importación responde «missing»: no se inventa una restauración.

**Evidencia.**
| Comprobación | Tipo | Resultado |
|---|---|---|
| 5 pruebas de integración nuevas (copia verificada, programas omitidos, ruta > 260, junctions fuera/ciclo, rechazos, en uso, cancelación, origen cambiado, nombres repetidos) · 62/62 | Automático | PASS |
| NexCore aislado: plan, copia, borrar origen → disponible, Unicode, cancelación de 120 MB sin restos, origen ya borrado → `missing` (F0–F6) | Automático (NexCore real) | PASS |
| App real: «Manuales» ficticia (4 archivos en 3 subcarpetas, Unicode, `.exe` falso) → confirmación «4 archivos… 293 KB… No se copian 1 elemento», «Carpeta importada: 4 archivos verificados (1 sin copiar)» | App real | PASS |
| Hash SHA-256 de cada archivo origen = copia; `.exe` no copiado | App real | PASS |
| Borrar la carpeta de prueba original y abrir el elemento: el Explorador abre `…\imported\6ecaf9d3…\Manuales` | App real | PASS |
| Carpetas reales del usuario, OneDrive/archivos en la nube, permisos ACL reales | — | NOT_TESTED |

## 3. La búsqueda de NexDock no encontraba aplicaciones ni archivos

**Causa.** (a) El panel solo buscaba en ventanas abiertas y en elementos de NexSpace. (b) **Error previo:** todas las peticiones
del panel (`searchAll`, abrir, fijar) iban sin el perfil activo y NexCore las rechazaba con `stale-profile`, así que tampoco
aparecían elementos de NexSpace. El doble de pruebas no exigía perfil y por eso no se detectó.

**Cambio.**
- `core/SystemSearch.cs`: aplicaciones de Inicio (`shell:AppsFolder`, caché 2 min, precarga al abrir el panel); archivos del
  **índice de Windows Search** (ADODB/Search.CollatorDSO, ámbito perfil del usuario, TOP 20, 2 s, consulta saneada); y como
  alternativa un barrido **acotado** de Escritorio, Descargas y Documentos (profundidad 3, ≤ 4000 entradas, 250 ms). Sin
  barrido ilimitado del disco. Plegado de acentos y mayúsculas, sin duplicados, consultas < 2 caracteres no consultan.
- Panel: grupos «Aplicaciones», «Archivos y carpetas» (con «Mostrar en su carpeta»), ventanas y elementos de NexSpace; ↑/↓,
  Intro abre el primero, Esc vuelve al campo; «Buscando…», «Sin resultados para «…»», nota de fuentes y aviso honesto si el
  índice no responde.
- Las peticiones del panel llevan el perfil activo; `findSystem`/`openFound` no dependen de perfil.
- El doble (`bench/liquid-glass.tsx`) ahora rechaza peticiones sin perfil y simula `findSystem` (DEMO); nueva regresión T3b.

**Evidencia.**
| Comprobación | Tipo | Resultado |
|---|---|---|
| NexCore aislado S1–S11: nombre parcial, acentos (nandu→Ñandú), subcarpeta, Calculadora vía Inicio, caché 27–37 ms, 1 carácter omitido, sin resultados, sin duplicados, token desconocido, comillas, índice «ok» | Automático (NexCore real) | PASS |
| T3b: sin `stale-profile`; NexSpace + aplicaciones + archivos | Automático | PASS (y FAIL al quitar la corrección: la prueba detecta el error) |
| App real: «Calculadora» → grupo Aplicaciones | App real | PASS |
| App real: «Inventario» → «Elementos de NexSpace» y archivos del índice | App real | PASS |
| App real: nombre inexistente → «Sin resultados para «…»» | App real | PASS |
| Abrir un resultado de aplicación o archivo desde el panel con el ratón/teclado físico | — | NOT_TESTED |
| Índice de Windows desactivado (aviso + barrido acotado) | Solo código y prueba de NexCore | NOT_TESTED en app real |

**Límites.** Solo se buscan archivos en ubicaciones indexadas del perfil del usuario y en Escritorio/Descargas/Documentos
(barrido acotado); unidades externas o carpetas no indexadas no aparecen. Alternativa: añadir esas carpetas al índice de
Windows (Configuración › Privacidad › Buscar en Windows) o añadirlas a un contenedor.

## 4. Liquid Glass parecía solo transparencia

**Causa.** En este equipo «Efectos de transparencia» está desactivado (`EnableTransparency = 0`), así que no hay acrílico nativo
y WebView2 no puede desenfocar el escritorio: el vidrio era un tinte uniforme y el fondo se leía nítido detrás del contenido.

**Cambio** (solo `[data-preset="liquid"]`, `glass32.css`; sin cambio de tema ni rediseño):
- canto grueso: línea luminosa de 1 px + línea de espesor oscura que separa el vidrio del fondo;
- luz interior: resplandor cenital, cáustica inferior y laterales suaves;
- lente de contenido más densa que el canto (el centro oculta el detalle del fondo, el borde lo deja ver);
- grano 2,5 % estático; NexDock (clásico y Taskbar) recibe la misma lente como capa adicional.
- Solo añade opacidad o luz: el contraste del texto no baja. `forced-colors` elimina las capas. Todas las capas son estáticas
  (sombras y degradados, sin `backdrop-filter` animado): sin coste por fotograma.

**Evidencia.** Capturas reales de la app de laboratorio (ventana real de NexSpace sobre un fondo de prueba propio, no el
escritorio): `antes-contenedor.png`/`antes-nexdock.png` (build verificada `2f74afb4-394c3f51…`) y `despues-contenedor.png`/
`despues-nexdock.png` (build final). Test-LiquidGlass 338/338 (contraste, fondos, menús) PASS.
NOT_TESTED: aspecto con «Efectos de transparencia» activado (no se cambió la configuración de Windows); perfilado de memoria/GPU.

## 5. Animaciones que salían de su contenedor

**Causa.** El cambio de página animaba `.nx-items` con `nx-slide-*` (desplazamiento de 13 px fuera de la tarjeta en el primer
fotograma); `nx-pop` estaba definido dos veces y el realce de «localizar» escalaba en exceso.

**Cambio.** La página anima la rejilla/lista interior (`nx-page-next/prev`, 8 px; 12 px en movimiento mejorado, curva
`cubic-bezier(0.16,1,0.3,1)`); `nx-locate-in` a escala 1,05; menús con `nx-menu-in` único; reducción de movimiento sin animación.

**Evidencia.**
| Comprobación | Tipo | Resultado |
|---|---|---|
| Arnés: peor desbordamiento en el primer fotograma 13 px → 0 px (`animaciones-arnes-antes/despues.json`) | Automático | PASS |
| B6 (nuevo, normal y mejorado): RePág/AvPág ≤ 0,5 px fuera y animación `nx-page-*` presente | Automático | PASS |
| App real, tres contenedores: menú contextual 0 px fuera de la ventana en el primer fotograma; con movimiento reducido, 0 animaciones (`anim-real.json`) | App real | PASS |
| Cambio de página en la app real (los contenedores de laboratorio caben en una página) | — | NOT_TESTED (cubierto por B6) |
| Redimensionado y reorganización con arrastre físico | — | NOT_TESTED |

## 6. Error de batería en un PC de sobremesa

**Causa.** `core/TaskbarAgent.cs` (`SystemStatus`) y `src/taskbar/Taskbar.tsx`: sin batería, la barra mostraba igualmente un
botón de energía con icono de enchufe y «Sin batería · conectado a la corriente»; si la consulta fallaba (`catch`), se mostraba
lo mismo, así que un error no se distinguía de «sin batería»; y un estado `Unknown` con porcentaje < 1 se trataba como batería
presente con un porcentaje sin sentido.

**Cambio.** El agente clasifica lo que **Windows** informa (`SystemInformation.PowerStatus`, no el tipo de chasis):
`none` (sin batería), `unknown`, `present` (porcentaje y carga) y `error` (la consulta falló). La barra oculta el botón con
`none`/`unknown` y muestra «No se pudo leer el estado de la batería» con `error`. Diagnóstico: `NexSpace.CorePilot.exe --power-probe`
(lectura real) o con tres argumentos para simular.

**Evidencia.** Este PC: `--power-probe` → `{"state":"none"}`; app real en Companion: sin botón de batería (PASS). Valores
simulados de portátil (cargando, descargando, desconocido) correctos y 3 pruebas TS nuevas (PASS). Portátil real: NOT_TESTED.

## Resumen de pruebas automáticas

TS 99/99 · Test-LiquidGlass 338/338 · Rust 39/39 · C# integración 62/62 · C# unitarias 177/177 · NexCore aislado 18/18.

## Builds, sesiones y datos

- Sesión del usuario (PID 24800, build `2f74afb4-394c3f51…`): no se tocó. **Hacia las 07:38 ya no estaba en ejecución**, igual
  que una sesión de laboratorio propia; los registros muestran un cierre ordenado de WebView2 y Windows no registró fallos. No se
  relanzó para no sustituirla.
- Builds intermedias creadas en `builds/` durante el diagnóstico (no borradas): `d4de0955…`, `db1a3481…`, `18c478a3…`,
  `8b3ad37c…`, `801e3acf…`, `6510f234…`, `493ee239…`; la final es `535b2223…`. Las sesiones propias anteriores se cerraron.
- En sesiones de piloto, el agente escribe en `evidence/taskbar.log` la traza de ventana activa, pantalla completa y revelado
  (stderr; fuera del piloto se descarta).
- Instalación personal (`%LOCALAPPDATA%\com.duvanmesal.nexspace`): última escritura 2026-12-07 20:02; sin cambios. No se
  compiló ni firmó instalador, no se publicó beta.2 y no se cambiaron versiones, dependencias, claves, hooks ni skills.
