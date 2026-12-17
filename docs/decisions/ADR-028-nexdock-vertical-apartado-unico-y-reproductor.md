# ADR-028 · NexDock vertical, un solo apartado y reproductor vivo

- Estado: mockups aprobados el 2026-12-12 («Me convence, apruebo todo»); implementación con pruebas automatizadas en verde y
  validación física en el piloto pendiente (ver «Validación»)
- Fecha: 2026-12-12
- Rama: `experiment/tauri-nexcore` (sin confirmar, junto con los cambios de ADR-026 y ADR-027)
- Mockups aprobados: `docs/reports/mockups-reproductor/integracion.html` (portada a través del material) y
  `docs/reports/mockups-reproductor/reaccion.html` (olas desde el reproductor y moverlo por la barra); revisión de las olas
  aprobada el 2026-12-12 en `docs/reports/mockups-reproductor/olas-v2.html` («Apruebo este mock y implementalo»);
  concepto v3 aprobado el 2026-12-12 en `docs/reports/mockups-reproductor/reproductor-v3.html` («Apruebo todo», incluido
  el análisis de bandas; ver decisión 7)

## Contexto

La persona usuaria pidió, para la próxima versión:

- que los contenedores se aparten solos cuando NexDock está en vertical y ocupa su columna;
- que NexDock tenga un solo apartado en Apariencia y que sus opciones dependan de si se usa el clásico o la barra, «para
  evitar confusiones»;
- un reproductor mejor: la portada como fondo integrada en el estilo, abrirlo con un clic, que el borde de la barra se mueva
  como el mar al ritmo de la canción con las olas naciendo del reproductor, y poder moverlo a cualquier hueco de la barra
  manteniéndolo pulsado.

## Decisión

1. **Contenedores y NexDock vertical** (`src-tauri/src/floating.rs`, `spacing.rs`). El área libre descuenta la columna de
   NexDock (izquierda o derecha); los contenedores no fijados se colocan dentro del área libre en horizontal. Un contenedor
   que queda bajo la banda nueva de NexDock (y no estaba bajo la anterior) se aparta y su sitio nuevo pasa a ser su casa; uno
   que la persona puso ahí a propósito con la banda ya colocada se respeta, y los fijados nunca se mueven.
2. **Un solo apartado «NexDock»** en Apariencia. Arriba se elige el tipo (Clásico o Barra complementaria; Reemplazo sigue
   bloqueado). Debajo solo aparecen las opciones de ese tipo. La orientación (horizontal o vertical) es común; tamaños y
   «Compacto» son del clásico; formas, módulos y reproducción, de la barra. Cada tipo conserva sus ajustes.
3. **Portada a través del material.** En «Fondo del reproductor» la imagen se recorta por la fila con más detalle, se funde
   en los dos extremos y se tiñe hacia el estilo del 12 al 45 % según la distancia de tono (las portadas en blanco y negro
   toman los colores del estilo y los acabados minimalistas se quedan casi monocromos). Tiene un brillo suave del color de la
   canción, los controles van en una lente de vidrio y el aro de reproducir toma el color de la portada solo si combina con
   el estilo (≤ 75°); si no, el acento del estilo. Los valores del material son del estilo: Eléctrico, Aurora, Diamante
   (tema claro), Ónix (acabados minimalistas) y un vidrio neutro para el resto. **Cambio respecto al mockup:** bajo el
   título el velo se mantiene tanto como haga falta (`--pl-keep`, según la claridad de la portada) para no bajar de 4,5:1 con
   una portada blanca (o, en Diamante, oscura).
4. **Ensancharlo arrastrando un borde** (revisado el 2026-12-12: la persona usuaria quería «mantener click y expandirlo
   moviendo el mouse», no un clic). Cada lado del reproductor tiene un asa (cursor ↔, una píldora de luz al pasar por
   encima): se sujeta y se arrastra hacia fuera para ensancharlo o hacia dentro para estrecharlo; sigue al puntero en el
   acto, sin la espera de 0,4 s que levanta el reproductor para moverlo, así que los dos gestos no compiten. Crece hasta
   320 px sin sacar ningún módulo: primero toma el sitio que las aplicaciones pueden ceder y, en las barras que se ajustan
   a su contenido (Centrada y Compacta, horizontales), la propia barra crece más allá de su «Ancho» hasta el borde de la
   pantalla (`planDock` informa de `playerRoom`; la barra comunica ese crecimiento al host con `fit`, que lo suma al ancho
   máximo de la ventana). Como esa barra sigue centrada, crece por los dos lados: el reproductor se ensancha el doble de
   lo arrastrado y su borde sigue al puntero; el arrastre se mide en coordenadas de pantalla porque la ventana se recoloca
   mientras tanto. Motivo: en el piloto la barra real ya estaba en su ancho máximo y el reproductor solo podía ganar 3 px. El ancho se guarda en la configuración (`playerExtra`). Doble clic en un asa vuelve al ancho normal; con el
   teclado, Mayús+flechas en pasos de 40 px, con anuncio. Un clic en el reproductor ya no cambia nada. Desde 60 px de más
   se ve el título entero y el álbum. El ancho no se anima (solo transform y opacidad).
5. **Moverlo por la barra.** Se levanta al arrastrarlo (más de 6 px) o tras mantenerlo pulsado 0,4 s, y se lleva a
   cualquier hueco entre módulos (decide el borde delantero, con histéresis). El orden en pantalla usa la propiedad flex
   `order`; el DOM conserva el orden guardado para que el nodo arrastrado no se mueva y no pierda la captura del puntero,
   y la barra no deja seleccionar texto. Con el teclado: Espacio lo levanta, las flechas lo mueven, Espacio lo suelta y Escape
   cancela; cada paso se anuncia. Los demás módulos se deslizan (transform con los tokens de duración). El orden se guarda
   en la configuración de la barra (`placeModule`) desde la propia ventana de NexDock.
6. **Olas al ritmo** («Olas al ritmo»: Desactivadas / Sutiles, por defecto / Vivas). El ritmo sale de NexCore: el medidor de
   picos que Windows ya mantiene para la sesión de audio del programa que suena (`IAudioMeterInformation`, el del mezclador
   de volumen), unas 30 lecturas por segundo y solo mientras la barra las pide. *(Sustituido en parte por la decisión 7:
   desde v3 también se analizan bandas de la mezcla en memoria.)* **No se captura, graba ni envía sonido:** es
   un número entre 0 y 1. Si no se encuentra la sesión del programa, se usa el medidor de la salida predeterminada. Cada
   golpe suelta un frente desde el reproductor hacia los dos extremos; el oleaje es mayor cerca de él. El borde inferior se
   mueve como mucho 3 px. Con la música en pausa, en silencio, con movimiento reducido, en vertical o desactivadas, el borde
   queda recto y no se dibuja ni se calcula nada.
   **Olas v2** (mockup `olas-v2.html`): el borde es una fila de agua simulada (ecuación de onda con muelle, rozamiento y
   esponjas en los extremos redondeados). Cada golpe empuja el agua bajo el reproductor; la ola nace grande ahí, se parte
   en dos y viaja hacia los extremos más ancha y más baja; dos golpes seguidos se cruzan y se suman. Sin contorno en la
   cresta: la luz va dentro del agua y sigue la altura de la cresta y el agua que sube. Al cambiar de canción los colores
   nuevos salen del reproductor con una ola grande. En pausa el agua se calma en ~1 s. Gotas de espuma solo con «Vivas» y
   nunca en Ónix. El vidrio de la barra recoge un reflejo tenue sobre el reproductor. Cada material tiene su agua
   (Eléctrico rápida y nerviosa, Aurora amplia, Diamante clara con luz blanca, Ónix lenta y casi sin color).
   **Cambios respecto al mockup:** el mockup describía graves, medios y agudos. La app usa el nivel de pico: un nivel suave
   para el oleaje y los golpes, detectados como subidas claras sobre la media. Las olas caben en el margen transparente de
   10 px que la ventana ya tenía, así que la ventana no crece y nada nuevo tapa el ratón; por eso las crestas miden hasta
   9 px y no los 16 px del mockup. En `olas-v2.html` se ofreció un margen de 16 px; sin respuesta, se mantiene 10 px (sin
   cambio en el host).

7. **Reproductor v3** (aprobado el 2026-12-12 con «Apruebo todo», que incluye expresamente las bandas de audio).
   - **Bandas.** NexCore abre la salida predeterminada en bucle (WASAPI *loopback*, modo compartido) solo mientras la
     barra o el widget piden lecturas. Mezcla los canales a mono en un anillo de 2048 muestras en memoria y aplica una
     FFT (ventana de Hann). Envía graves (30–150 Hz), medios (150–2000 Hz) y agudos (4–12 kHz) junto al pico, entre 0 y 1.
     **El sonido no se graba, no se guarda en disco y no sale del equipo.** El anillo se vacía al parar, y sin muestras
     en 250 ms vuelve el pico solo. Si la salida no es float32 ni PCM16, o falla, NexCore reintenta cada 2 s y la barra
     usa el pico como antes.
   - **Olas.** Los golpes de graves levantan olas grandes desde el reproductor; los agudos rizan la superficie (y lanzan
     espuma en Vivas y Tormenta); el oleaje sigue a medios y volumen. Cada banda tiene su ganancia automática.
     - Nuevo nivel **Tormenta**: los valles entran en el vidrio (recorte `clip-path` del propio elemento) y el borde
       opuesto también se mueve. Todo cabe en los 10 px de margen de la ventana.
     - En vertical las olas van por el borde exterior (barra a la izquierda → borde derecho).
     - Mismo motor para la barra y el widget (`src/taskbar/Waves.tsx`, con marcos por borde).
   - **Vidrio líquido** (Ónix Eclipse y Diamante Nítido, ajuste «Reacción al ratón»: Vidrio líquido, por defecto, o «Luz
     que sigue al ratón»). Cuenta el estilo que se pinta: en tema claro los estilos solo oscuros (Neón, Ónix…) se
     dibujan como Diamante y se comportan igual que él, como ya fijaba la prueba de tema claro. La capa de luz `.nx-lq`
     no se pinta.
     - En la barra y el widget el borde se estira hacia el puntero, se hunde al pulsar y tiembla al soltar. Los iconos
       cercanos crecen hasta 1,085 con la propiedad `scale` (sin mover el diseño).
     - En los contenedores (`src/ui/liquidGlass.ts`) el canto se dobla **hacia dentro**. Con el material nativo Windows
       pinta el desenfoque en todo el rectángulo de la ventana y el contenedor no tiene margen (ADR-021), así que el
       contorno no puede salir hacia fuera. La banda que deja se dibuja como vidrio más grueso, y las fichas cercanas
       crecen hasta 1,06.
   - **Widget propio.** Una ventana FLOATING `player` de 392 × 124 (vidrio de 372 × 104 más 10 px para las olas). No
     está siempre encima ni tiene botón en la barra de Windows. Se crea oculta la primera vez y después solo se muestra,
     mueve u oculta (una WebView2 más, solo mientras se usa).
     - Se saca tirando del reproductor hacia fuera de la barra (a 8 px se estira, a 56 px sale) o desde Ajustes
       («Dónde está el reproductor»: En la barra / Widget; «Sacarlo arrastrando»: Sí / No).
     - Vuelve al soltarlo a menos de 40 px del borde de la barra: la barra se abomba hacia él al acercarse. También
       vuelve con su botón «Devolver a la barra» o al cerrarlo (Alt+F4).
     - Se mueve arrastrándolo o con las flechas (Mayús: más lejos). NexDock guarda su posición en la configuración de la
       barra; si queda fuera de todos los monitores, aparece sobre el principal.
     - Permisos del host: el widget solo lee `manifest` y, de NexCore, `snapshot`, `media` y `levels`. Las operaciones
       `show`, `move` y `hide` vienen de NexDock; `move`, `end` y `dock`, del widget.

8. **Reproductor v4** (aprobado el 2026-12-13: «apruebo el mock actual», sobre
   `docs/reports/mockups-reproductor/reproductor-v4.html`; origen de la letra elegido: «LRCLIB opcional»).
   - **Reproductor más estrecho que «Completo».** El mismo asa que lo ensancha lo estrecha, de forma continua, hasta
     232 px (`PLAYER_MIN`). `playerExtra` admite valores negativos (hasta −258). Por debajo de 300 px se oculta el
     artista. Compacto y vertical no se estrechan.
   - **Absorción al volver.** Al soltar el widget cerca de la barra (o con su botón, o al cerrarlo), NexDock elige el
     hueco más cercano al centro del widget y lo guarda junto con «En la barra» en un solo cambio. Los demás módulos se
     apartan deslizándose (FLIP, 340 ms) y el hueco queda vacío. NexDock envía al host el rectángulo del hueco en
     pantalla (`absorb`) y el widget se encoge hacia él (solo `transform`) mientras su ventana se desliza (`glide`, 440 ms).
     Al terminar avisa (`absorbed`): el host oculta la ventana y NexDock muestra el reproductor con su llegada
     (escala 0,9 → 1, 360 ms) y una ola grande. Con «Animaciones reducidas» el widget solo se desvanece (120 ms) y no hay
     deslizamientos. Si el widget no responde, el reproductor aparece igual a los 1,6 s.
     - **No implementado:** el «cuello» de vidrio entre el widget y la barra del concepto. Une dos ventanas distintas y
       necesitaría una ventana superpuesta temporal; queda pendiente.
     - Tampoco se apartan los módulos vecinos mientras el widget se acerca; sigue el abombamiento de v3.
   - **Seis formas del widget** («Forma del widget»), cada una con su tamaño de ventana (vidrio + 10 px):
     | Forma | Vidrio | Letra |
     |---|---|---|
     | Actual | 372 × 148 (104 sin letra) | línea actual y siguiente bajo el reproductor |
     | Píldora | 332 × 60 | una línea |
     | Tarjeta | 288 × 372 | tres líneas |
     | Letra | 448 × 272 | escenario de cinco líneas centradas |
     | Disco | 240 × 240 | línea en arco alrededor de la portada, que gira mientras suena |
     | Columna | 164 × 440 | columna de líneas |
   - **Letra sincronizada** («Mostrar la letra», por defecto Sí). Las palabras se encienden repartiendo el 80 % del tiempo
     de la línea según su longitud (un .lrc solo marca líneas). El lector de pantalla recibe la línea actual como texto
     (sin anunciarla en vivo) y la letra completa queda en la descripción emergente.
     - Origen «Archivos .lrc» (por defecto): NexCore busca «Artista - Título.lrc», «Título - Artista.lrc» o «Título.lrc»
       en la carpeta elegida y hasta dos niveles de subcarpetas. Solo lee: como máximo 5000 archivos revisados y
       512 KB por archivo. La carpeta se elige con el selector de Windows desde Ajustes (comando `lyrics_folder`, solo
       desde la ventana de Ajustes).
     - Origen «También en línea» (desactivado por defecto): si no hay archivo, NexCore consulta LRCLIB
       (`lrclib.net/api/get` y, si no hay coincidencia, `/api/search`). Envía título, artista, álbum y duración; nada
       más. Usa un agente de usuario genérico y espera 6 s como máximo. Las letras se guardan solo en memoria (64
       canciones) y nunca en registros ni en disco.
     - Sin letra cada forma lo dice en su espacio: «No hay letra para esta canción», «Instrumental», «No se pudo
       consultar la letra en línea», «Esta letra no tiene tiempos para seguirla» (letra sin marcas de tiempo).
   - **Posición de la canción.** NexCore emite `timeline` (posición, duración, hora del dato, velocidad, si suena) con
     `TimelinePropertiesChanged`. El widget la hace avanzar con el reloj entre avisos.
   - Permisos: el widget y NexDock pueden pedir `lyrics`. El host guarda `timeline` y `lyrics` en la instantánea. El
     widget añade `glide` y `absorbed`; NexDock, `absorb`. `show` acepta el tamaño de la forma (40–900 px).

## Consecuencias

- Nuevos: `src/taskbar/cover.ts` (lectura y pintura de la portada), `src/taskbar/Waves.tsx` (olas),
  `src/ui/player.css`; operación `levels` del agente (lista de permitidas del host) y mensajes `levels`, que solo se envían
  a la ventana de NexDock.
- Se retiran las reglas antiguas del fondo del reproductor (velo fijo y portada nítida de canto a canto en Neon).
- Los bancos de regresión cuentan ocho secciones en Apariencia.
- v3: nuevos `src/taskbar/widget.ts`, `src/taskbar/PlayerWidget.tsx`, `src/ui/liquidGlass.ts`, el comando `player_widget`
  del host y la clase `Spectrum` de NexCore (`IAudioClient` / `IAudioCaptureClient`). Configuración nueva de la barra:
  `playerPlace`, `playerPull`, `playerWidget` y `pointer`; `waves` admite `storm`. Los mensajes `levels` llegan a
  NexDock y al widget (solo si están visibles).
- La nota de Ajustes ya no dice que solo se lee el volumen: explica que el sonido se analiza en memoria sin grabarlo,
  guardarlo ni enviarlo.
- Las pruebas de la luz en Ónix y Diamante (L2, L3) eligen ahora «Luz que sigue al ratón»; L2 comprueba además que con
  «Vidrio líquido» la luz no se pinta.

## Validación

- Automatizada: `npm test` (129), `cargo test` del host (50, incluidas las pruebas del NexDock vertical y del crecimiento
  por el reproductor) y `bench/Test-LiquidGlass.mjs` (704/704 tras olas v2, ensanchar arrastrando y el arreglo de mover; 703/703 antes de ese arreglo; antes 701/701, con las nuevas T9 de contraste y T11 de portada, apertura, movimiento por teclado
  y ratón, y olas, con datos DEMO).
- Agente: `CorePilot --taskbar` probado aislado con una canción real: unas 21 lecturas por segundo con picos reales.
- Piloto aislado (`Run-Pilot.ps1 -NoExplorer`, compilación 4c269614-bf72cd20, sesión multimedia real, sin modo DEMO), 2026-12-12:

  | Comprobación | Resultado |
  |---|---|
  | NexDock vertical: «Archivos» y «Juegos» (x = 24, en su columna) pasan a x = 108; «Aplicaciones» no se mueve; al volver a horizontal se quedan en su sitio nuevo | PASS (rectángulos de las ventanas reales) |
  | Portada a través del material Eléctrico con la canción real (tinte 0,19–0,26, aro con el color de la portada cuando combina) | PASS (captura real GDI) |
  | Niveles reales: ~21 por segundo; olas de 2 a 9 px en el margen transparente; borde recto con la música en pausa | PASS (sondeo del lienzo y capturas reales) |
  | La primera petición de niveles se perdía si NexCore aún arrancaba | FAIL → corregido (reintento cada 3 s mientras suena sin lecturas) y PASS tras recompilar |
  | Mover el reproductor con el teclado en la ventana real y guardarlo (ida y vuelta) | PASS (eventos CDP dentro de la página) |
  | Abrir/cerrar con un clic en la ventana real (sustituido después por el arrastre del borde) | PASS (eventos CDP); con la barra en su ancho máximo no hay sitio libre y el ancho no cambia |
  | Arrastre con el ratón físico, lector de pantalla real, varios monitores y DPI distintos, contraste alto | NOT_TESTED |
  | Aspecto de las olas con otros estilos (Aurora, Diamante, Ónix) en el escritorio real | NOT_TESTED |

- Segundo piloto (olas v2 y ensanchar arrastrando; compilaciones 4c269614-5a4af1e5 y 4c269614-90a1836b), 2026-12-12:

  | Comprobación | Resultado |
  |---|---|
  | Olas v2 con niveles reales: 65 lecturas en 3 s, crestas de 4 a 9 px dentro del margen de 10 px | PASS (sondeo del lienzo, sesión multimedia real) |
  | Reflejo en el vidrio de la barra sobre el reproductor (opacidad 0,11–0,54 según el ritmo) | PASS (sondeo) |
  | Ensanchar con la barra en su ancho máximo: en la primera compilación el reproductor solo podía ganar 3 px | FAIL → corregido (la barra crece por el reproductor) |
  | Arrastrar el asa derecha en la ventana real: reproductor 490 → 580 px, ventana de NexDock 1449 → 1540 px, sigue centrada, ancho guardado (90) | PASS (eventos CDP; canción y niveles DEMO inyectados en la página porque no sonaba nada) |
  | Doble clic en el asa: vuelve a 490 px y la ventana a 1449 px | PASS (CDP) |
  | Arrastre con el ratón físico, cambio de canción real con ola de color, Diamante y Ónix en el escritorio real | NOT_TESTED (piloto abierto para la persona usuaria) |

- Fallo informado por la persona usuaria tras el segundo piloto: «no lo puedo cambiar de lugar» (se seleccionaba el título).
  Causas: pulsar y mover enseguida superaba 6 px antes de 0,4 s y cancelaba la pulsación; al pasar a la derecha, React movía
  el nodo arrastrado y se perdía la captura tras un hueco. Corregido (levantar al arrastrar, orden visual con `order`,
  `user-select: none`); nueva prueba T11 «pulsar y arrastrar enseguida mueve el reproductor sin seleccionar el título»:
  falló antes del arreglo (703/704) y pasa después: `bench/Test-LiquidGlass.mjs` 704/704, `npm test` 129. Arrastre con el
  ratón físico en el piloto recompilado: NOT_TESTED (piloto abierto para la persona usuaria).
- **v3 implementado (2026-12-12).** Las pruebas automatizadas usan datos DEMO; el piloto, los datos aislados del piloto.

  | Comprobación | Resultado |
  |---|---|
  | `npm test` | 131 PASS |
  | `cargo test --release` | 51 PASS (nueva: permisos del widget) |
  | `bench/Test-LiquidGlass.mjs` | 729/729 PASS |
  | `dotnet build core -c Release` | PASS |
  | Build-Pilot | release verificada `4c269614-3d6fd8c5437349368bef37010a77fc67` |
  | NexCore aislado con música real (Spotify) | PASS: 65 lecturas en 3 s con bandas, p. ej. `peak 0,506 · bass 0,405 · mid 0,169 · high 0,061` |
  | Piloto: widget real por el host | PASS |
  | Piloto: vidrio líquido en Ónix | PASS |
  | Gesto físico de sacar el reproductor fuera de NexDock | NOT_TESTED |
  | Bandas en el piloto | NOT_TESTED |
  | Olas con música en el piloto | NOT_TESTED |

  Detalle:
  - La batería incluye las nuevas T12 sobre:
    - sacar el reproductor tirando (estira, sale, se guarda) y devolverlo (soltándolo cerca, con su botón o al cerrarlo);
    - «Sacarlo arrastrando: No»;
    - Tormenta con borde interior, y olas en vertical por el borde exterior;
    - Ónix líquido (estira el canto, lente ≤ 1,085, sin luz) y la luz con «Luz que sigue al ratón»;
    - contenedor en Diamante (canto hundido al pulsar, ficha con lente);
    - el widget (vidrio 372 × 104 con 10 px, olas arriba y abajo, arrastre, botón, flechas);
    - los ajustes nuevos.
  - Piloto, widget real por el host:
    - Aparece la ventana «Reproductor» de 392 × 124 con su vidrio en (10, 10, 372, 104), la portada y el título real.
    - «Soltado lejos» guarda `playerPlace: widget` y su posición, y quita el reproductor de la barra.
    - «Soltado junto a la barra» y el botón «Devolver a la barra» lo devuelven; Windows confirma la ventana oculta
      (`IsWindowVisible` = false).
    - El widget no puede guardar ajustes (`setUi` → `invalid-window`).
  - Piloto, vidrio líquido: con Ónix puesto de forma temporal (después se restauró el `ui` exacto y se comprobó)
    aparece `data-pointer=liquid`, la luz `.nx-lq` queda oculta, el canto se estira sobre la app bajo el puntero (235 px
    pintados) y la lente llega a 1,034 con el puntero en el borde.
  - Gesto físico (NOT_TESTED): CDP no entrega el ratón fuera de la ventana (en el banco se simula con un margen mayor).
  - Bandas y olas en el piloto (NOT_TESTED): la música estaba en pausa y no se reprodujo nada en nombre de la persona
    usuaria.
- **v4 implementado (2026-12-13).** Pruebas automatizadas con datos DEMO y letra inventada; piloto con la sesión
  multimedia real y una carpeta .lrc de prueba aislada (en el directorio temporal de la sesión, con texto inventado).

  | Comprobación | Resultado |
  |---|---|
  | `npm test` | 135 PASS (nuevas: estrechar el reproductor y motor de la letra) |
  | `cargo test --release` | 51 PASS |
  | `dotnet build core -c Release` | PASS |
  | `bench/Test-LiquidGlass.mjs` | 744/744 PASS. La T12 «soltar junto a la barra» falló (728/729) porque esperaba que la ventana se ocultase al instante; se actualizó a la absorción aprobada. Nuevas T11 v4 (estrechar con el asa hasta 232 px) y T13 (seis formas, línea actual con palabras encendidas, sin letra, ajustes y su nota de privacidad) |
  | Build-Pilot | release verificada `4c269614-a0cbd284cf64432794aebbf0bf2d7303` |
  | Piloto: posición real (`timeline`) desde NexCore | PASS (posición 108 s de 125 s, sonando) |
  | Piloto: letra desde la carpeta .lrc de prueba | PASS: la línea actual y 3 palabras encendidas; 3 s después, la línea siguiente |
  | Piloto: tamaño real de la ventana de las seis formas | PASS: 392×168, 352×80, 308×392, 468×292, 260×260, 184×460 |
  | Piloto: «Devolver a la barra» con absorción | PASS: la ventana se desliza de (806, 596) hasta que su centro queda a 1 px del centro del hueco (891, 1034 frente a 890, 1034); el vidrio se encoge a 0,41 × 0,16; el reproductor aterriza con su ola (`player-arrived` y `nx-splash`) |
  | Piloto: canción sin .lrc | PASS: «No hay letra para esta canción» (captura real `docs/reports/mockups-reproductor/captura-piloto-v4-letra.png`) |
  | Estrechar el reproductor con el ratón físico | NOT_TESTED (solo eventos CDP en el banco) |
  | Soltar el widget junto a la barra con el ratón físico | NOT_TESTED |
  | LRCLIB en línea | NOT_TESTED: activarlo enviaría a un servicio externo los datos de la canción de la persona usuaria |
  | Lector de pantalla real, contraste alto y «Animaciones reducidas» en el piloto | NOT_TESTED (cubiertos solo por reglas CSS y el banco) |

- **Ajustes tras probarlo (2026-12-13).**
  - La persona usuaria vio «No hay letra para esta canción» con una canción que sí tiene letra. Causa: el origen era
    «Archivos .lrc» (el valor por defecto) y en la carpeta de prueba no había archivo de esa canción; no es un fallo de
    la búsqueda. El aviso ahora dice dónde se buscó y cómo encontrarla, por ejemplo «Elige una carpeta o activa
    “También en línea”».
  - Nuevo: un clic en el widget (sin arrastrar), o Intro con el widget enfocado, pasa a la forma siguiente.
    - El widget no puede guardar ajustes, así que pide `kind` al host. NexDock elige la forma y conserva el centro.
  - Pruebas:

    | Comprobación | Resultado |
    |---|---|
    | `npm test` | 135 PASS |
    | `cargo test` | 51 PASS |
    | `bench/Test-LiquidGlass.mjs` | 747/747 PASS |
    | Build-Pilot | `4c269614-b0deb522d04e4aa2be4ce239ba1e54ca` |
    | Piloto: dos clics en el widget real | PASS: Letra → Disco → Columna con el centro fijo en (961, 842) y el aviso nuevo |
    | Clic con el ratón físico | NOT_TESTED |

- Concepto aprobado: `docs/reports/mockups-reproductor/reproductor-v3.html`. Incluye
  el widget propio que se saca de la barra arrastrando o desde Ajustes, las olas por bandas (graves, medios, agudos y
  volumen), el nivel «Tormenta» y el vidrio líquido que reacciona al ratón en Ónix y Diamante, en los nueve estilos, en
  horizontal y en vertical. Las bandas necesitarían capturar en bucle la mezcla de salida (WASAPI) y analizarla con una
  FFT en memoria. Eso contradecía el «no se captura sonido» de la decisión 6: aprobado expresamente con «Apruebo todo»
  (decisión 7).
- Ajustes hechos tras el piloto: ganancia automática del nivel (el medidor va después del volumen de cada programa: una
  canción a volumen bajo daba picos de 0,2 y olas casi planas) y portada visible en el reproductor compacto.
