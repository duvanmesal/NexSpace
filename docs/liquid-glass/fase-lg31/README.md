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

## 2. Contraste medido, no supuesto

WebView2 no puede desenfocar el escritorio, así que `minimumAlpha` calcula la opacidad mínima con la que el texto sigue siendo legible sobre el fondo más desfavorable: blanco detrás de una superficie oscura, negro detrás de una clara. Esa opacidad mínima garantiza:

- texto secundario (tinta al 66 %) con un contraste de al menos 4,5:1;
- glifos con un contraste de al menos 3:1.

En el cálculo se incluye el velo del reflejo. Si el usuario pide menos opacidad, se aplica el mínimo y se muestra el aviso «Ajustada a N %…», pero el valor que eligió se conserva guardado.

Cuando Windows pide reducir el movimiento, esa preferencia siempre manda. Con colores forzados (contraste alto de Windows) se retiran los tokens en línea.

## 3. Pruebas

| Suite | Resultado |
|---|---|
| `node --test src/engine/look.test.ts` (dentro de `npm test`) | 20/20 PASS |
| `npm test` (todas las pruebas TS) | 65/65 PASS |
| `node bench/Test-LiquidGlass.mjs` (Edge sin interfaz + doble de NexCore; incluye L1–L9 de 3.1) | 246/246 PASS |
| `dotnet test` NexSpace.UnitTests (incluye `UiPreferencesLookTests`) | 167/167 PASS |
| `dotnet test` NexSpace.IntegrationTests | 48/48 PASS |
| `cargo test` (host Tauri, incluye `accent_is_converted_from_dwm_byte_order`) | 12/12 PASS |
| `tsc --noEmit`, `vite build` | PASS |

## 4. Evidencia visual (`capturas/`)

Las capturas son renderizados reales del código de la interfaz en Edge sin interfaz (el motor de WebView2), generados por el arnés con datos de demostración. **No son capturas del piloto nativo**, de modo que:

- el acrílico real de DWM no aparece;
- la fotografía de fondo es un degradado sintético.

| Contenido | Archivos |
|---|---|
| Los cinco estilos en tema oscuro | `lg31-preset-{liquid,frosted,fluent,minimal,solid}.png` |
| Los estilos en tema claro | `lg31-preset-claro-*.png` |
| Temas claro y oscuro | `lg31-tema-claro.png`, `lg31-tema-oscuro.png` |
| Matriz de fondos (oscuro, claro, foto y contraste, en los dos temas) | `lg31-fondo-*.png` |
| Panel Apariencia | `lg31-apariencia-{estilos,superficie,contenedor,nexdock,perfiles,estrecha}.png` |
| Contenedor personalizado y NexDock personalizado | `lg31-contenedor-personalizado.png`, `lg31-nexdock-personalizado.png` |
| Iconos | `lg31-iconos-{original,glass,minimal}.png` |

Las capturas del piloto nativo aislado (`Run-Pilot.ps1 -DemoDatabase`) quedan **NOT_TESTED** en esta fase.

## 5. Rendimiento

| Medida | Valor |
|---|---|
| Normalizar el documento y calcular los tokens de un contenedor (50 contenedores personalizados) | 0,20 ms |
| Tokens de un estilo | 0,12 ms |
| Documento con 50 contenedores personalizados | 2,4 kB |
| Escrituras en SQLite mientras se mueve un deslizador | 0 (solo al pulsar **Aplicar**) |
| Paquete de producción | CSS 61,2 kB (12,1 kB gzip); JS 331 kB (104,6 kB gzip) |

La comparación de memoria, CPU y arranque del piloto contra 2.0 (`bench/Measure-Visual.mjs`) queda **NOT_TESTED**.

## 6. Limitaciones conocidas

- **Translucidez limitada por la legibilidad.** Sin desenfoque real, Liquid en tema oscuro necesita al menos unos 0,87 de opacidad. Los estilos se distinguen por su luz, borde, cabecera y controles más que por su transparencia.
- **Sombras.** La tarjeta ocupa toda la ventana, así que la profundidad es una sombra interior; las sombras exteriores solo se ven en menús, hojas y la vista previa.
- **Acrílico nativo.** DWM fija un radio de 8 px y, en tema claro, mantiene el modo oscuro inmersivo.
- **Cambios inmediatos.** La orientación, el tamaño y el espaciado de NexDock y los atajos de teclado se aplican al momento, sin pasar por el borrador, porque los gestiona el host.
- **Acento de Windows.** Se copia una sola vez; no se sigue en vivo.
- **Vista previa.** Usa iconos genéricos de muestra, no miniaturas reales.
- **Recorte de etiquetas.** Las etiquetas de dos líneas recortan levemente los trazos descendentes (`png`). Ya ocurría en 2.0.
