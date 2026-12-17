# ADR-029 · Estilos minimalistas con identidad propia, olas por estilo y módulo Logo

- Estado: mockups aprobados el 2026-12-16 («Apruebo todo», con las respuestas recomendadas); implementación con pruebas
  automatizadas en verde y validación física en el piloto según «Validación»
- Fecha: 2026-12-16
- Rama: `experiment/tauri-nexcore` (sin confirmar, junto con los cambios de ADR-026 a ADR-028)
- Mockups aprobados: `docs/reports/mockups-estilos-logo/index.html` (capturas reales antes/después, demo de olas en vivo
  sobre la captura y prototipo interactivo del logo)

## Contexto

La persona usuaria pidió mejorar más la interfaz y la experiencia de los estilos Ónix, Cuarzo, Ópalo y Ágata, mejorar las
olas de NexDock en la barra Obsidian y en la clásica, y añadir el logo de NexSpace a la barra: que se pueda mover a
cualquier sitio como el reproductor, que se pueda alargar como él, y que admita una imagen o un GIF propio arrastrado
encima.

El análisis de los mockups encontró:

- en la barra, los cuatro estilos se veían casi iguales;
- las olas eran grises y casi invisibles en los cuatro, porque `cover.ts` los asigna al material «onyx» del reproductor;
- las olas se dibujaban por el borde del rectángulo de la ventana e ignoraban la silueta más fina de Obsidian, así que
  flotaban sobre el escritorio;
- el punto de página actual usaba el acento verde azulado también en Ónix.

## Decisión

1. **Cada estilo, su firma** (`src/ui/minimal.css`). Los cuatro estilos tienen ahora:
   - un punto de página propio;
   - un anillo de foco del color del estilo;
   - el botón «siguiente» resaltado.

   Además, cada uno tiene una firma:
   - **Cuarzo:** una gota de rocío como luz.
   - **Ónix:** el filo y la luz, en tarjetas y en la barra clásica, se concentran donde está el reproductor
     (`--nx-media-x`). En Obsidian, el filo se centra en él (`centred()` en `Obsidian.tsx`).
   - **Ópalo:** punto espectral, haz de prisma y línea espectral bajo la aplicación activa.
   - **Ágata:** vetas concéntricas en la esquina de los contenedores y luz de la barra junto al reproductor, con el botón
     Inicio coloreado. Las vetas no van en la barra, donde parecían arañazos.

   Con colores forzados, ninguna firma se dibuja.
2. **Agua propia por estilo** (`src/taskbar/Waves.tsx`, `MIN_LOOKS`). Sustituye al agua gris de Ónix cuando
   `html[data-min]` es uno de los cuatro, tanto en la barra Obsidian como en la clásica y en el widget del reproductor:
   - **Cuarzo:** agua clara, crestas de luz blanca y gotas de rocío (perla con punto de luz); ágil.
   - **Ónix:** agua negra y pesada, lenta; luz ámbar solo cerca del reproductor, como la luna sobre el agua.
   - **Ópalo:** la luz de la cresta cambia con su altura (cian → violeta → rosa → ámbar) y salpica chispas de colores.
   - **Ágata:** el agua es tinta del color elegido en «Colores y tema» (`--m-c`), con la luz en un tono más claro y gotas
     de tinta; oleaje largo.
3. **Las olas siguen la silueta de Obsidian.** Se lee el contorno real de la barra (`--ob-path`, el mismo recorte que
   pinta el vidrio) con `flatten()` de `engine/obsidian.ts` (curvas en 12 tramos), solo cuando el contorno cambia, y se calcula para cada columna cuánto está el vidrio por debajo
   del borde de la ventana. Ese valor desplaza la cresta, el cuerpo del agua, las gotas y el recorte de los valles. La
   luz se atenúa en los hombros empinados para que no aparezca una raya vertical.
4. **Módulo Logo** (`engine/taskbar.ts`, `Taskbar.tsx`):
   - **Por defecto:** apagado; se enciende en Personalizar NexDock › Módulos. Cuando se enciende, va justo después de
     Inicio. No tiene variantes Completo/Compacto.
   - **Lente:** la marca de NexSpace (el icono de la app, empaquetado con la página). Con 60 px o más de largo añade la
     palabra «NexSpace». Un clic abre el Espacio de trabajo.
   - **Mover:** igual que el reproductor (el mismo gancho, generalizado): mantener pulsado 0,4 s o arrastrar; con el
     teclado, Espacio, flechas y Espacio (Escape cancela).
   - **Alargar:** con las mismas asas, Mayús+flechas o doble clic para volver al tamaño normal, hasta 196 px más
     (`LOGO_EXTRA_MAX`) y solo con el sitio que sobra en la barra.
   - **Imagen propia:** una imagen o GIF propio llena la lente (cover) con el encuadre elegido. Su «Animación» puede ser
     «Siempre», «Al pasar el puntero» o «Nunca»; con «Nunca» o con movimiento reducido se dibuja el primer fotograma
     quieto.
5. **Imagen o GIF propio** (`src-tauri/src/logo.rs`):
   - **Cómo se elige:** se suelta sobre el logo o se elige en su menú. El diálogo se lleva el foco y el menú se cierra solo
     (como cualquier panel de NexDock), así que el diálogo pertenece a NexDock y el host le dice a NexDock el resultado:
     la guarda o enseña en el logo qué le pasaba al archivo. **Cambio respecto al mockup**, encontrado en el piloto: con
     el aviso dentro del menú, el menú ya se había cerrado y no se veía.
   - **Qué se guarda:** NexSpace guarda una **copia** en su carpeta de datos (`<datos>/logo/logo-<hash>.<ext>`). El
     original solo se lee; nunca se mueve, renombra ni cambia.
   - **Formatos:** PNG, JPEG, WebP y GIF, reconocidos por sus primeros bytes y no por el nombre, de hasta 20 MB.
   - **Una sola copia:** al cambiar de imagen o volver al logo, se borran solo las copias anteriores, reconocidas por el
     patrón de nombre que escribe NexSpace.
   - **Al arrastrar:** mientras se arrastra un archivo sobre NexDock, el host le dice a la barra dónde está y si es una
     sola imagen, y el logo se ilumina («Suelta para usarla» o «Solo una imagen o GIF»). Las rutas se quedan en el host;
     la página solo recibe un token para pedir la que se soltó encima del logo.
   - **Avisos:** el error («Formato no admitido…», «La imagen pasa de 20 MB»…) se ve en la lente y se anuncia. El
     acierto solo se anuncia, para no tapar la imagen nueva.
   - **Registro:** guarda el nombre de la copia y el código del error, nunca la ruta.
6. **Menú del logo** (clic derecho, tecla Menú o Mayús+F10). Es un panel propio (`kind: "logo"`, 300 × 500) con:
   - «Elegir imagen o GIF…»;
   - «Volver al logo de NexSpace»;
   - «Mover con el teclado» (devuelve el foco a NexDock y levanta el logo);
   - «Tamaño normal»;
   - la animación del GIF (opciones marcadas);
   - el encuadre (una fila de cinco);
   - «Quitar de la barra»;
   - «Personalizar NexDock…».

## Consecuencias

- **Seguridad de los datos:** una imagen propia ocupa como mucho 20 MB en la carpeta de datos, y solo hay una. El original
  del usuario no se toca (DEC-03 se mantiene: NexSpace copia solo esta imagen, con aprobación expresa del 2026-12-16).
- **Coste:** el contorno se lee solo cuando cambia, y en microsegundos. La primera versión pedía al SVG 2284 puntos con
  `getPointAtLength` y tardaba **517 ms** por contorno (medido en el banco): congelaba la barra mientras se colocaba y
  hacía fallar de forma intermitente comprobaciones de estilo del banco. `flatten()` tiene una prueba unitaria que lo
  compara con `barPath` y le exige menos de 2 ms.
- **Pendiente:** la barra vertical solo recibe el logo sin alargar, y las olas no se dibujan en vertical (como antes).

## Hallazgos de la prueba manual (2026-12-16)

El usuario probó el piloto aislado y reportó dos fallos con capturas:

1. **Apariencia › NexDock se salía del panel.** Las tarjetas «Miniatura» y «Fondo del reproductor» pedían 300 px cada una
   (610 px juntas) en una columna de 557 px. Además, la descripción del nuevo módulo Logo (599 px) no se partía en
   líneas y ensanchaba todo el grupo. **Corrección:** las tarjetas van una debajo de otra cuando no caben enteras
   (`minmax(min(100%, 340px), 1fr)`) y las descripciones de los módulos se parten en líneas.
2. **El reproductor quedaba compacto (solo ⏸ y ⏭) estando en «Completo»; no se podía alargar y cambiar entre Completo
   y Compacto no hacía nada.** No era un fallo de dibujo: `planDock` reservaba sitio para 4 iconos de aplicaciones y
   compactaba el reproductor si no cabía. Con «Fondo del reproductor» en Obsidian el reproductor mide 490 px (370 px
   con «Miniatura»); en una pantalla de 1920 px al 80 % bastaban 4 aplicaciones abiertas. Compacto no tiene bordes
   para alargarlo, y el plan pasaba por encima del ajuste sin avisar. **Corrección:**
   - antes de compactar el reproductor, la tira de aplicaciones se desplaza antes (sitio para 2 iconos y sus flechas
     en vez de 4) y una barra que se ajusta a su contenido crece por encima de su «Ancho» hasta la pantalla (el host ya
     lo admitía para el reproductor alargado: `past`);
   - si aun así no cabe, se compacta, y Personalizar NexDock lo dice junto al módulo: «Compacto en NexDock por falta
     de espacio» (también «Oculto…» si hubo que quitarlo);
   - el cambio se escribe en el registro común como `ui.dock.squeezed` (módulos, largo y número de aplicaciones),
     para que un paquete de «Informar de un problema» lo muestre.

## Validación

Fecha: 2026-12-16. Rama `experiment/tauri-nexcore`, sin confirmar.

### Pruebas automatizadas

| Prueba | Resultado |
|---|---|
| `npm test` (motor: módulo apagado por defecto, nombres de copia seguros, plan con `logoRoom`, `flatten` frente a `barPath`) | PASS 141/141 |
| `cargo test --release` (formatos por contenido, nombres estrictos, base64, copia sin tocar el original y una sola copia) | PASS 68/68 |
| Banco `--only estilosLogo` (`bench/estilos-logo-regressions.mjs`, con S1 y S2 de los hallazgos) | PASS 111/111 |
| Banco completo `bench/Test-LiquidGlass.mjs` | PASS 824/824 |

El banco usa Edge sin interfaz y el doble `bench/liquid-glass.tsx` (datos DEMO; la imagen «propia» es un degradado
generado por el doble).

### Piloto aislado

Piloto con `Run-Pilot.ps1 -NoExplorer` y `NEXSPACE_TASKBAR_DEMO=1`. El material de prueba son archivos generados en la
carpeta temporal de la sesión: un GIF de dos fotogramas (`ondas-prueba.gif`) y un texto con extensión `.png`. No se
usó ningún archivo personal. El diálogo nativo se contestó con `bench/pilot_probe.py dialog`.

| Comprobación | Resultado | Evidencia |
|---|---|---|
| Logo encendido: marca de NexSpace, 52 px, nombre accesible | PASS | `evidencia/piloto-p1-logo-obsidian-onyx.png` |
| Menú del logo con clic derecho, panel 300 × 500 sin desplazamiento | PASS | contenido 491 px |
| «Elegir imagen o GIF…» → diálogo nativo → copia `logo-<hash>.gif` en la carpeta de datos del piloto → la lente la muestra | PASS | `evidencia/piloto-p3-logo-gif.png` |
| Alargar 120 px (52 → 172 px) con la imagen | PASS | `evidencia/piloto-p4-logo-gif-largo.png` |
| Un `.png` que no es imagen: rechazado, sin copia, aviso «Formato no admitido…» en el logo y anunciado | PASS (tras la corrección del diálogo) | `evidencia/piloto-p6-logo-formato-no-admitido.png` |
| «Volver al logo de NexSpace» borra la copia | PASS | carpeta `logo` vacía |
| Los originales no cambian (SHA-256 igual) y siguen en su sitio | PASS | |
| Los cuatro estilos en Obsidian y en la clásica (`data-min`, luz junto al reproductor `--nx-media-x`) | PASS | `evidencia/piloto-p5-*.png`, `evidencia/piloto-p7-obsidian-opal-gif.png` |
| Olas con música real en el piloto | NOT_TESTED | El modo demo no crea sesión de reproducción («Sin reproducción»). Cubierto en el banco: `evidencia/banco-w1-olas-*.png` y `banco-w2-olas-obsidian.png`. |
| Arrastrar una imagen desde el Explorador y soltarla sobre el logo | NOT_TESTED | Necesita arrastre físico. El banco cubre la parte de la página con eventos simulados. |
| GIF «Al pasar el puntero» y «Nunca» en el piloto; consumo de un GIF grande | NOT_TESTED | |
| Barra vertical con el logo | NOT_TESTED | |

### Corrección 2026-12-16 · el logo no se podía mover con el ratón

Prueba manual del usuario: el logo (con o sin GIF) se alargaba, pero no se movía como el reproductor. Causa: el
logo entero es un botón (abre el Espacio de trabajo) y el gesto de mover ignoraba cualquier pulsación que empezara
en un botón, para no robar los clics de Reproducir o Siguiente. El banco solo movía el logo con el teclado, por eso
no lo detectó. Ahora la lente del logo sí inicia el gesto; los demás botones siguen fuera. El clic que cierra un
arrastre se anula en la fase de captura, para que soltar el logo no abra el Espacio de trabajo.

| Prueba | Resultado |
|---|---|
| G3b (nueva, `bench/estilos-logo-regressions.mjs`): arrastrar el logo con el ratón, con la marca de NexSpace y con una imagen propia; soltarlo no abre el Espacio de trabajo; un clic sin arrastrar sí lo abre | PASS 5/5 (`--only estilosLogo` 116/116). Sin la corrección, las dos de arrastre fallan. |
| Arrastre con el ratón en el arnés (panel del navegador) | PASS: el logo quedó detrás de las apps y se guardó |
| Arrastre físico en el piloto | NOT_TESTED |

### Pasos para la validación manual

1. Activar el logo en Personalizar NexDock › Módulos. Comprobar que aparece después de Inicio y que un clic abre el
   Espacio de trabajo.
2. Mantenerlo pulsado y llevarlo a otro hueco. Con el teclado: Tab hasta el logo, Espacio, flechas y Espacio.
3. Arrastrar uno de sus bordes para alargarlo. Hacer doble clic en el borde para que vuelva a su tamaño.
4. Desde el Explorador, arrastrar sobre el logo un GIF de prueba (no uno personal que no se quiera copiar). Debe
   iluminarse con «Suelta para usarla». Al soltarlo lejos del logo, debe decir «Suelta la imagen encima del logo».
5. En su menú, probar «Animación» (Al pasar el puntero, Nunca), «Encuadre» y «Volver al logo de NexSpace».
6. Con música sonando, cambiar entre Cuarzo, Ónix, Ópalo y Ágata en las dos formas de la barra:
   - Cuarzo: luz blanca y gotas;
   - Ónix: luz ámbar solo junto al reproductor;
   - Ópalo: colores que cambian con la altura;
   - Ágata: el color de «Colores y tema».

   En Obsidian, el agua debe ir pegada al vidrio en la parte fina.
