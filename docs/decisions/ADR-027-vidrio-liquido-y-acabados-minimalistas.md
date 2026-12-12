# ADR-027 · Vidrio líquido, acabados minimalistas y nombres de la gama

- Estado: mockups minimalistas aprobados el 2026-12-11; mockups de Diamante, Selenita y Zafiro aprobados el mismo día en una segunda ronda; mockup de Neon Aurora aprobado el 2026-12-11; implementación pendiente de validación física
- Fecha: 2026-12-11
- Rama: `experiment/tauri-nexcore` (base `2f74afb` más los cambios sin confirmar de ADR-026)
- Mockups aprobados: `docs/reports/NexSpace_Estilos_Minimalistas_Propuesta.pdf`
- Informes: `docs/reports/NexSpace_Vidrio_Liquido_Iteracion.pdf`, `docs/reports/NexSpace_Gama_Mineral_y_Neon_Aurora.pdf`

## Contexto

La persona usuaria aprobó los cuatro estilos minimalistas y pidió:

- aplicarlos con nombres propios, coherentes con la gama Obsidiana;
- cambiar el nombre de «Obsidiana Nocturna»;
- dar a las pistas un degradado que siga al estilo y no un color fijo;
- que el vidrio se sienta más líquido en todos los estilos: refracción, reflejos que sigan las formas, transiciones suaves y
  profundidad, sin perder legibilidad;
- mockups nuevos para los tres estilos básicos y para Aurora, que apenas se distinguía de Nocturna.

Se mantiene lo de ADR-026: la forma de la barra solo cambia la silueta y el estilo de «Estilos y materiales» vale para las dos
formas.

## Decisión

1. **Una gama mineral.** Cada acabado lleva el nombre de una piedra y un rasgo. Solo cambia el nombre visible: los
   identificadores guardados son los mismos, así que las preferencias existentes no cambian.

   | Id | Antes | Ahora |
   |---|---|---|
   | `clear` | Cristal limpio | Diamante Nítido |
   | `frost` | Vidrio esmerilado claro | Selenita Bruma |
   | `reflect` | Vidrio líquido con reflejos | Zafiro Marea |
   | `neon` | Neon · Obsidiana Nocturna | Neon Eléctrico |
   | `aurora` | Neon · Obsidiana Aurora | Neon Aurora |

2. **Cuatro acabados minimalistas nuevos**, `dew`, `onyx`, `opal` y `agate`: Cuarzo Rocío, Ónix Eclipse, Ópalo Prisma y
   Ágata Tinta. Se suman a los anteriores; no se elimina ninguno. Igual que Neon, son vidrio oscuro: elegirlos pone el tema
   oscuro, y con el tema claro se ve Diamante Nítido. Los pinta `ui/minimal.css` (`data-min`), con los valores de los
   mockups aprobados. Usan los números de lectura de `clear` (`engine/look.ts`). Ágata Tinta toma el color de «Colores y
   tema»: `minimalVars` oscurece ese color hasta que el texto blanco tenga 4.5:1 con la opacidad mínima, sobre un fondo
   blanco. En la barra, NexDock Obsidian dibuja el filo de cada acabado con sus colores (`GlassEdge`).
3. **Los tres básicos con material nuevo.** Tras aprobar sus mockups (todos menos Aurora), Diamante Nítido, Selenita
   Bruma y Zafiro Marea se pintan con `ui/minimal.css` (`data-min="clear|frost|reflect"`, `isMineral` en
   `engine/look.ts`) cuando hay Liquid Glass y tema oscuro. Con tema claro conservan su vidrio anterior y no fuerzan el tema
   oscuro. Diamante es el acabado por defecto, así que quien use tema oscuro verá su material nuevo. Sus números
   (opacidad, reflejos) no cambian; el material usa como mínimo la opacidad de su mockup.
3b. **Neon Aurora nueva** (mockup aprobado). Sigue en la familia Neon (`ui/neon.css`, `data-neon="aurora"`): filo nítido
   y resplandor hacia dentro, pero con vidrio de noche verde azulado y filo verde, turquesa y magenta. En lugar del pliegue
   azul, detrás de la cabecera cruza una cinta de aurora con rayos suaves (`assets/neon/aurora.svg`); lo elegido se
   enciende en verde. La barra usa el mismo dibujo Neon con un filtro de color fijo (`feColorMatrix`, sin animación) que
   lleva el cian y el azul a verde y turquesa. La vista previa y la muestra del selector usan los mismos colores. No
   cambia el color de acento elegido.
4. **La luz del canto** (`ui/liquid.ts`, `ui/liquid.css`). Cada tarjeta de primer nivel lleva una capa decorativa
   (`.nx-lq`, sin eventos ni contenido) con:
   - un reflejo especular en el canto, junto al puntero;
   - la luz refractada que sale por el canto opuesto;
   - un resplandor por dentro del canto, que da grosor;
   - un brillo muy suave en la superficie.

   El filo se dibuja justo por dentro del borde, porque las tarjetas recortan en él (`overflow: hidden`).
   Sigue la forma: el radio de la tarjeta o la silueta esculpida de NexDock Obsidian (máscaras `--ob-ring` y `--ob-band`
   generadas con su mismo trazado). Con el puntero fuera de la ventana descansa en la esquina superior izquierda, más tenue.
   Su fuerza es `--lq`: sale de «Reflejos» e «Intensidad» y vale 0 fuera de Liquid Glass. Cada estilo da sus colores.
   CSS no puede refractar el escritorio: la refracción es luz dibujada sobre el propio vidrio, no una deformación del fondo.
5. **La selección se desliza.** Al cambiar de pestaña, sección, segmento u opción, una copia del fondo de la nueva selección
   viaja desde la anterior, con un leve estiramiento, y desaparece. Solo se anima `transform`. Con movimiento reducido no se
   desliza.
6. **Pistas con degradado.** El reproductor toma el color de la portada (`coverTone`) y lo mezcla con los dos colores del
   estilo (`--nx-track-a`, `--nx-track-b`). Sin portada, usa solo los del estilo. El aro del botón principal lleva el mismo
   degradado. Los colores conservan tono y saturación, pero su luminosidad se limita (OKLCH, L ≤ 0.6) y debajo hay una base
   oscura, así que título y artista conservan 4.5:1 aunque la portada sea blanca. Si el motor no admite esa sintaxis, los
   colores se oscurecen mezclándolos con un fondo oscuro.
7. **Contraste alto**: no se pinta ni la capa de luz ni los acabados minimalistas. Manda Windows.

## Consecuencias

- Cada ventana suma una capa pequeña. Solo se vuelve a pintar mientras el puntero se mueve sobre ella, y cada movimiento
  se agrupa en un fotograma (`requestAnimationFrame`).
- Neon Aurora deja de ser «Eléctrico más claro»: ya no está pensada para fondos luminosos, sino que tiene carácter propio.

## Validación

| Comprobación | Estado | Evidencia |
|---|---|---|
| Pruebas del motor | PASS | `node --test src/engine/*.test.ts`, 125/125 |
| Regresiones de interfaz | PASS | `bench/Test-LiquidGlass.mjs`, 656/656 (incluye `bench/liquido-regressions.mjs`) |
| Laboratorio con ventanas reales | PASS | builds `2f74afb4-77e613d66033486680eaa0d0c025e82e` `2f74afb4-30e08c7ba9b742f985e0f4d86b68fc1c` (básicos) y `2f74afb4-4bb26c335bc54c96ba718a1598fab833` (Neon Aurora); capturas del informe; texto de la pista 5.9–7.2:1 sobre blanco |
| Ratón físico, dos monitores, otras escalas, contraste alto real | NOT_TESTED | — |

Ajustes de la segunda ronda (básicos): con el material nativo de Windows los acabados minerales respetan el radio de DWM
y bajan su opacidad (G2); Diamante usa texto secundario blanco para mantener 4.5:1 con opacidad al 20 % (L2, medida en
píxeles); los tres básicos conservan la placa de iconos «Glass» (L3, M3); los cuatro minimalistas la quitan, como en sus
mockups aprobados.
