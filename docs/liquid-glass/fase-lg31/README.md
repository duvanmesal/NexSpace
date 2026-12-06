# Liquid Glass 3.1 · Personalización avanzada de apariencia

Rama `experiment/tauri-nexcore`, base `5a64d61`. Decisión: [ADR-020](../../decisions/ADR-020-liquid-glass-3-1-personalizacion.md).
Se mantiene el **Concepto C** y el modo FLOATING; DESKTOP sigue deshabilitado. NexDock Taskbar queda fuera de esta fase.

## 1. Qué se implementó

| Área | Implementación |
|---|---|
| Estilos | Cinco estilos: Liquid Glass, Frosted Glass, Fluent, Minimal y Solid (`src/engine/look.ts` `PRESETS`). Cada uno tiene su propio tinte, opacidad, reflejos, sombra, radio, borde, brillo y controles. En `glass3.css` cada uno tiene además una firma propia: lente especular y píldoras en Liquid, grano lechoso en Frosted, barra de título en Fluent, sin ornamento en Minimal, cabecera en bloque en Solid. Se cambian sin reiniciar. |
| Documento de apariencia | `Look` versionado (`v: 1`), guardado como JSON en `UiPreferences.Look` mediante el mismo `setUi` y SQLite de siempre. TypeScript normaliza (valores fuera de rango se acotan, los desconocidos se descartan y una versión futura cae a los valores por defecto). C# solo valida los límites: objeto JSON, ≤ 60 000 caracteres y profundidad ≤ 8. Las preferencias de Liquid Glass 2.0 (material, movimiento, densidad) se migran. |
| Panel Apariencia | Ocho secciones: Estilos y materiales, Colores y tema, Superficie y efectos, Contenedores, Iconos y distribución, NexDock, Animaciones y accesibilidad, Perfiles visuales. Tiene una vista previa en vivo (tarjeta y dock reales pintados con los tokens del borrador) con fondos Oscuro, Claro, Foto y Contraste. Por debajo de 620 px la navegación se convierte en un selector. |
| Borrador | Los deslizadores solo cambian el borrador; no hay ninguna escritura en SQLite hasta pulsar **Aplicar**. **Cancelar** descarta el borrador, **Restablecer** vuelve a los valores por defecto dentro del borrador, y al cerrar con cambios pendientes se pide confirmación. |
| Controles | Opacidad del 20 al 95 % con compensación automática y aviso; intensidad del vidrio de 0 a 100; reflejos; sombras (ninguna, suave, normal, profunda); radio; acento por muestras, selector, valor hexadecimal, restablecer y «Usar acento de Windows» (lectura de `HKCU\…\DWM\AccentColor`, sin escritura); tema claro, oscuro o automático; densidad; iconos automático, 32, 40, 48 o 64; etiquetas siempre, al pasar u ocultas; cabecera completa o compacta; animaciones reducidas, normales o mejoradas. |
| Contenedores | Herencia global → contenedor → valor efectivo. Se guardan solo las diferencias (`diffOverride`) y hay una opción para volver a la configuración global. Se accede desde el menú del contenedor («Apariencia de este contenedor…»), que abre directamente esa sección. |
| NexDock | Apariencia propia (estilo, opacidad, reflejos, sombra, acento e indicadores) y espaciado de 4 a 20 px (operación `dockSpacing` del host). |
| Perfiles visuales | Separados de los perfiles de escritorio. Se pueden crear, guardar, renombrar, duplicar, aplicar y eliminar (con confirmación), además de exportar al portapapeles e importar. Los cinco perfiles integrados no se pueden borrar. |
| Iconos | Tres estilos: Original, Glass (placa de vidrio) y Minimal. El icono real de Windows nunca se sustituye. Con el tamaño automático, la placa Glass cabe en la celda de 2.0, así que la capacidad de las páginas no cambia. |

## 2. Contraste medido y translucidez (cierre)

WebView2 no puede desenfocar el escritorio. Por eso `minimumAlpha` calcula la opacidad mínima con la que el texto sigue siendo legible sobre el peor fondo posible: blanco detrás de una superficie oscura, negro detrás de una clara. Si el usuario pide menos, se aplica el mínimo y se muestra el aviso «Ajustada a N %…», pero su valor queda guardado.

**Mejora del cierre: modelo por zonas de lectura.** El mínimo anterior (0,87 en Liquid oscuro) suponía dos cosas muy conservadoras:

- texto secundario al 66 % de tinta en toda la ventana;
- el reflejo completo encima de todo el texto.

Ahora el cálculo sigue la geometría real:

- **Cabecera.** El reflejo, y en Liquid el brillo especular, solo cubren esta banda (`--nx-reflection-h`). Dentro solo están el título, con tinta completa, y los glifos, al 78 %. La cabecera tiene además su propia **banda de lectura** (`--nx-head-scrim`, el mismo tinte al 30 %), que se suma a la opacidad de la tarjeta.
- **Cuerpo.** Solo recibe el brillo de esquina a la mitad. Todo el texto del cuerpo usa al menos 78 % de tinta (`--nx-ink-3` sube del 66 % al 78 % en contenedores y NexDock).
- **Superficies de lectura densa** (organizador y ventanas emergentes de búsqueda). Conservan el modelo estricto.

| Liquid Glass | Antes | Ahora (contenedores) | Organizador |
|---|---|---|---|
| Tema oscuro | 0,87 | **0,73** | 0,86 |
| Tema claro | 0,87 | **0,68** | 0,87 |

En todos los casos el texto mantiene un contraste de al menos 4,5:1 y los glifos de al menos 3:1.

Las pruebas `look.test.ts` recorren los 5 estilos × 4 opacidades × 3 intensidades × 2 temas × 2 superficies y comprueban la cabecera con su velo doble y el cuerpo con el brillo de esquina. El arnés lo comprueba además en píxeles.

Se descartó un halo de acento permanente que tenía Liquid en el borde inferior: no entraba en el modelo y contradecía la regla de no usar halos de color.

**Investigación del desenfoque nativo.**

- En este equipo, con «Efectos de transparencia» desactivado, DWM pinta opacos el acrílico, Mica y blur-behind. Ya estaba medido en `revision-visual/DIAGNOSTICO.md` §5. Probar el desenfoque real exige cambiar un ajuste global de Windows, así que queda **BLOCKED**.
- Fluent pide acrílico mediante «Automático»; aquí cae a sólido, que es el comportamiento correcto.
- No se usan capturas continuas del escritorio.
- La siguiente vía eficiente, sin capturas, es un desenfoque precalculado del fondo de pantalla (opción D del diagnóstico). Queda propuesta, no implementada.

Cuando Windows pide reducir el movimiento, esa preferencia siempre manda. Con colores forzados (contraste alto de Windows) se retiran los tokens en línea.

## 3. Correcciones del cierre

| Defecto | Causa | Corrección | Prueba |
|---|---|---|---|
| Letras descendentes recortadas (`png`, `py`) | La etiqueta se encogía dentro de la celda flex. Además, Segoe UI mide ≈ 1,33 em de ascendente a descendente y su trazo inferior salía de la caja con `overflow:hidden`. | `flex-shrink: 0`, interlineado de 1,25 y 2 px de relleno inferior compensado con margen negativo, así que la geometría y la capacidad no cambian. En la densidad compacta, 12 px. | L3: posición real de la tinta medida con las métricas de la fuente (canvas), 3 densidades × 3 tamaños |
| La separación de NexDock se guardaba en SQLite con cada movimiento del deslizador | `onChange` llamaba al host en cada evento `input` | El deslizador con `commit` guarda una sola vez, al soltar (puntero, tecla o pérdida del foco) | L7: 0 envíos durante el arrastre y 1 al soltar |
| Ajustes inmediatos poco visibles | Solo una nota pequeña | La disposición, el tamaño y la separación de NexDock, y los atajos, van en un grupo marcado «Se aplica al momento · no depende de Aplicar ni Cancelar». Restablecer explica qué conserva. | L7 y piloto |
| Minimal (o Liquid o Frosted) salía opaco tras elegir Fluent (piloto real) | El estilo heredaba el material «Automático» que deja Fluent, y sin transparencia de Windows ese material es sólido | `presetMaterial`: los estilos de vidrio nunca heredan Sólido ni Automático | L6: secuencia de 6 estilos; piloto: Minimal a 0,9 |

## 4. Validación en el piloto real (Tauri + WebView2 + NexCore)

**Entorno.** Build `ddb5e4bc-22517a1d…` (`Build-Pilot.ps1` verificado), lanzado con `Run-Pilot.ps1 -NoExplorer -DemoDatabase`:

- copia nueva de la biblioteca de prueba `NexSpace-Phase4-seed-review` en `%TEMP%`;
- ventana de fondo controlada `bench/Backdrop.ps1`, con el fondo de serie `img19.jpg`;
- pantalla de 1920×1080 al 100 %.

Los controles se pulsan por CDP en la interfaz real y el arrastre se hace con el ratón físico (`Test-RealWebView.mjs`).

**Capturas.** Cada captura es de píxeles compuestos por DWM y se guarda solo si, antes de tomarla, un muestreo de 25×15 puntos confirma que en la zona no hay ninguna ventana ajena al piloto o al fondo controlado. La comprobación se verificó con un caso negativo. Una ronda anterior sin esta comprobación recogió una ventana ajena: esas capturas se borraron sin usarse.

| Comprobación | Resultado |
|---|---|
| Los 5 estilos × 2 temas se aplican con Aplicar a los contenedores y a NexDock, sin reiniciar | PASS (10/10) |
| Búsqueda en «Archivos»: filtra y muestra los resultados de todas las páginas | PASS |
| Paginación: «siguiente» avanza una página; con el ratón físico, mantener ~3 s cambia exactamente una | PASS |
| Arrastre con el ratón físico: fantasma, sin `dragstart` ni `pointercancel`, reordenar entre páginas, sin pérdidas ni duplicados, persistencia tras recargar, abrir un TXT aislado | PASS (10/10) |
| El borrador solo cambia el organizador y la vista previa; los contenedores siguen igual | PASS |
| Cancelar vuelve al aspecto guardado | PASS |
| Cerrar con cambios pendientes pide confirmación | PASS |
| Restablecer carga los predeterminados en el borrador sin guardarlos | PASS |
| Perfiles: crear, aplicar, persistir tras recargar y eliminar con confirmación; los predeterminados no se pueden eliminar | PASS |
| «Apariencia de este contenedor…» abre Contenedores; «Juegos» pasa a Solid y 48 px y «Archivos» conserva el global | PASS |
| NexDock con estilo propio (Frosted) y sus ajustes inmediatos marcados | PASS |
| Iconos Original, Glass y Minimal, sin sustituir nunca el icono real | PASS |
| Desenfoque real con «Efectos de transparencia» activado | **BLOCKED** (ajuste global de Windows) |
| DPI > 100 %, mixto o multimonitor; Narrador | NOT_TESTED |

El detalle está en [`mediciones/validacion-piloto.json`](mediciones/validacion-piloto.json): 25 PASS y 0 FAIL, sin contar los 10 de la prueba con ratón físico.

## 5. Comparación con la referencia (Concepto C)

| Aspecto | Referencia `03_C_sistema_hibrido_APROBADO.png` | Piloto (Liquid, tema oscuro) |
|---|---|---|
| Composición | Paneles en las esquinas superiores, centro libre y dock abajo en el centro | Igual |
| Material | Vidrio oscuro casi opaco sobre un fondo oscuro de textura | Vidrio oscuro con tinte azulado al 73 % que deja ver el fondo; sin desenfoque real |
| Cabecera | Icono, título y solo una flecha | Icono en placa, título, buscar, opciones y flecha: más controles |
| Alto de panel | Se ajusta al contenido, sin paginador | Tamaño estándar de 386×272 con paginador; un panel con pocos elementos deja espacio vacío |
| Iconos | 3 columnas, unos 36 px, sin placa | 4 columnas, 30 px, con placa Glass, configurable (Original, Glass, Minimal; 32 a 64 px) |
| NexDock | 8 botones con halo de acento bajo el activo | 5 botones con indicador de punto; sin halo permanente (decisión de diseño) |
| Marca | Logotipo NexSpace abajo a la izquierda | Sin logotipo en el escritorio |

## 6. Pruebas automatizadas

| Suite | Resultado |
|---|---|
| `npm test` (incluye 23 de `look.test.ts`) | 68/68 PASS |
| `node bench/Test-LiquidGlass.mjs` (Edge sin interfaz + doble de NexCore; incluye L1–L9 de 3.1) | 249/249 PASS |
| `bench/Test-RealWebView.mjs` (ratón físico, piloto real) | 10/10 PASS |
| `dotnet test` NexSpace.UnitTests / NexSpace.IntegrationTests | 167/167 · 48/48 PASS |
| `cargo test` (host Tauri) | 12/12 PASS |
| `tsc --noEmit`, `vite build`, `Build-Pilot.ps1` | PASS |

En el cierre no cambiaron ni C# ni Rust. Las suites .NET y cargo se ejecutaron sobre `46eaa01` y el piloto se compiló de nuevo con todo.

## 7. Evidencia visual

| Carpeta | Contenido | Origen |
|---|---|---|
| `piloto/` | Los 5 estilos en tema oscuro y claro sobre el escritorio, escritorio con «Juegos» personalizado y NexDock en Frosted, panel Apariencia (estilos, superficie, contenedores, NexDock, perfiles), confirmación al cerrar, búsqueda, iconos Original, Glass y Minimal | **Capturas reales del piloto** (JPEG de calidad 86 para el escritorio completo, PNG para los recortes) |
| `capturas/` | Matriz de estilos, temas y fondos (oscuro, claro, foto y contraste) y todas las secciones del panel | **Arnés**: Edge sin interfaz con datos de demostración. No son del piloto. |

## 8. Rendimiento (`bench/Measure-Visual.mjs`, mediana de 3 sesiones nuevas)

Misma metodología que en 2.0: misma biblioteca, mismo equipo, 1920×1080 y `-NoExplorer`. Los JSON están en [`mediciones/`](mediciones/).

| Métrica | 2.0 (`despues-fase3-repeticion`) | 3.1 (`despues-lg31`) | Cambio |
|---|---|---|---|
| Arranque hasta mostrar contenido | 4532 ms | 4509 ms | = |
| CPU en reposo (mediana / máx. muestra) | 0,024 % / 0,120 % | 0,012 % / 0,169 % | = |
| Memoria privada, 4 ventanas | 307,9 MB | 299,0 MB | −8,9 MB |
| Conjunto de trabajo, 4 ventanas | 689,6 MB | 693,5 MB | +0,6 % |
| Memoria privada, 5 ventanas | 390,5 MB | 387,0 MB | = |
| Apertura del organizador | 214 ms | 231 ms | +17 ms |
| Cambio de página: hueco máx. / fotogramas > 34 ms | 4,5 ms / 0 | 4,4 ms / 0 | = |
| Arrastre: hueco máx. / fotogramas > 34 ms | 4,5 ms / 0 | 4,5 ms / 0 | = |
| Cambio de material: aplicado / hueco máx. | 57,8 ms / 4,4 ms | 114 ms / 4,5 ms | No comparable* |

\* En 3.1 el material se cambia con borrador. El tiempo incluye abrir la sección, pulsar el material, pulsar **Aplicar** y el viaje `setUi` → host → NexCore → SQLite → todas las ventanas. En 2.0 el material se aplicaba al pulsarlo. Los fotogramas no empeoran.

Coste del motor: 0,20 ms por cálculo completo (normalizar y calcular tokens) con 50 contenedores personalizados, y 0 escrituras en SQLite mientras se mueve un deslizador.

## 9. Limitaciones conocidas

- **Sin desenfoque real del escritorio** en equipos con «Efectos de transparencia» desactivado. La translucidez es alfa y su límite lo marca la legibilidad (Liquid: 0,73 en oscuro y 0,68 en claro).
- **Fluent** queda sólido en este equipo, porque «Automático» cae a sólido sin transparencia de Windows. Es correcto, pero no se ve translúcido.
- **Sombras.** La tarjeta ocupa toda la ventana, así que la profundidad es interior.
- **Acrílico nativo.** Radio de 8 px y modo oscuro inmersivo de DWM también en tema claro.
- **Organizador.** Al ser una superficie densa, es menos translúcido que los contenedores.
- **Acento de Windows.** Se copia una sola vez, sin seguirlo en vivo.
- **Vista previa.** Usa iconos de muestra.
- **Apertura del organizador.** Tarda 17 ms más (231 ms); no es perceptible, pero hay que vigilarlo.
