# ADR-032 · Organizador en cuadrícula: el escritorio por celdas y los organizadores

- Estado: aprobado el 2026-12-17. La persona usuaria aprobó las dos propuestas («Me gustan ambas apliquemos ambas de
  forma que sea fácil de comprender») y después las siete zonas rediseñadas («Confirmo, implementa»).
  Implementación en curso; ver «Validación».
- Fecha: 2026-12-17
- Rama: `experiment/tauri-nexcore`, sin confirmar.
- Mocks aprobados:
  - `docs/reports/mockups-organizador/index.html`: A, la cuadrícula del escritorio, y B, el organizador como contenedor;
  - `docs/reports/mockups-organizador/zonas.html`: las siete zonas que ya existían y cambian.

## Contexto

Con una captura de su escritorio, la persona usuaria dijo que «no se ve bien» y pidió un organizador que permitiera
hacer una cuadrícula y colocar en ella aplicaciones y widgets.

La causa medida es que cada pieza se coloca con reglas distintas:

- Los contenedores tienen su acomodo (`engine/arrange.ts`) y su separación (`spacing.rs`).
- Los widgets (`desk.rs`) y el reproductor (NexDock) solo guardan x,y.

En la captura había cuatro bordes superiores distintos, separaciones de 16, 19 y 20 px, alturas sin relación entre sí
y widgets encima del foco del fondo de pantalla.

## Decisión

### 1. Una cuadrícula por pantalla

- Celdas de 88 px lógicos con 16 px de separación: «Normales», un paso de 104 px. También hay celdas «Compactas»
  (72 px) y «Amplias» (104 px).
- Cada pantalla tiene su cuadrícula sobre el área de trabajo. Se descuenta la franja de NexDock y queda un margen de
  al menos 20 px. La cuadrícula se centra en lo que sobra.
- Un tramo de n celdas mide n·88 + (n−1)·16 px. Así un contenedor estándar de 4 columnas mide 400 px, el ancho de hoy.
- El motor es puro y está en dos sitios con las mismas reglas:
  - `src/engine/grid.ts`: medidas, encaje, zona libre, propuestas;
  - `src-tauri/src/grid.rs`: encaje al soltar, en píxeles físicos.

### 2. Encajar al soltar

- Con «Encajar en la cuadrícula» activo (por defecto), una pieza que se suelta queda en la celda más cercana:
  - los contenedores encajan su posición y su tamaño, también con el tirador y con el teclado;
  - los widgets y el reproductor encajan la esquina superior izquierda de su vidrio.
- Mantener Alt al soltar coloca la pieza a mano, solo esa vez.
- Las piezas bloqueadas no se mueven nunca.
- Solo se mueven ventanas de NexSpace. Los iconos de Windows y los archivos no se tocan.

### 3. Tamaños en celdas

- **Contenedores:** el tamaño se elige en columnas × filas desde «Tamaño en la cuadrícula». El mínimo es 3 × 2.
  - «Ajustar al contenido» es por contenedor y sustituye al modo Adaptativo global: el alto crece por filas enteras.
  - Desaparecen Uniforme, Adaptativo, Personalizado e «Igualar tamaños».
  - Una apariencia guardada con Uniforme o Adaptativo se migra así:
    - Uniforme: todos toman el tamaño de su clase, encajado;
    - Adaptativo: todos pasan a «Ajustar al contenido».
- **Widgets del escritorio:** su vidrio mide un tramo exacto. Cada widget ofrece solo sus tamaños:

  | Widget | Tamaños |
  |---|---|
  | Reloj | 4×1, 2×1 |
  | Temporizador | 4×1, 2×1 |
  | Equipo | 4×2, 2×2, 4×1 |
  | Accesos | 4×2, 4×3 |
  | Nota | 4×2, 2×2, 4×3 |

  El primero de cada lista es el tamaño por defecto.
- **Reproductor:** cada forma ocupa el tramo de la tabla aprobada en la zona 7. El vidrio se ancla arriba a la izquierda
  del tramo:

  | Forma | Tramo | Vidrio (celdas normales) |
  |---|---|---|
  | Píldora | 3 × 1 | 296 × 60 |
  | Actual | 4 × 2 | 400 × 148 |
  | Portada | 2 × 2 | 192 × 192 |
  | Tarjeta | 2 × 3 | 192 × 296 |
  | Letra | 4 × 3 | 400 × 296 |
  | Columna | 1 × 4 | 88 × 400 |

### 4. Zona libre y celdas reservadas

- **Zona libre «Automática»:** se calcula con la misma muestra de 48 × 27 píxeles del fondo que usa «Colores del fondo de
  pantalla». La muestra no se guarda.
  - Las columnas con más luz y contraste que el resto, cuando destacan con claridad, forman la zona libre.
  - Si nada destaca, no hay zona libre.
- **Zona libre «A mano»:** se pintan las columnas.
- **Zona libre «Ninguna»:** no hay zona libre.
- **Celdas reservadas:** por defecto, la primera columna, donde Windows coloca sus iconos. NexSpace no lee la
  posición de los iconos del Explorador. La persona usuaria marca otras celdas con «Reservar celdas».
- Acomodar nunca coloca piezas en la zona libre ni en las celdas reservadas. Arrastrar a mano sí puede, porque es
  decisión de la persona usuaria.

### 5. Modo organizar y «Acomodar por mí»

- Una ventana FLOATING (`arrange`) cubre el área de trabajo de una pantalla con un velo, la cuadrícula, la zona libre
  y las celdas reservadas.
  - Cada pieza aparece como una tarjeta con su nombre, su tipo y su tamaño, que se arrastra y encaja.
  - Debajo, la pieza real queda atenuada hasta pulsar «Listo».
  - Nada cambia hasta «Listo». «Deshacer» vuelve a como estaba al abrir el modo.
- «Acomodar por mí» propone «Columnas», «Todo a la derecha» y «Todo a la izquierda», con miniatura.
  - Una propuesta que no cabe sin tapar la zona libre aparece deshabilitada con el motivo.
  - Respeta las piezas bloqueadas y el orden de lectura.
- La primera vez aparece una guía de cuatro avisos. Se puede volver a ver desde Mi espacio › Escritorio.
- Teclado: flechas para mover, Mayús + flechas para cambiar el tamaño, Tab para pasar a la siguiente pieza y Esc para
  salir.
- Sin atajo global por ahora. Queda como propuesta: la pregunta 4 del mock no se respondió y registrar una
  tecla del sistema es un cambio nativo aparte.

### 6. Organizadores

> Sustituido por ADR-033 (organizador por secciones). Los organizadores guardados con esta cuadrícula se convierten solos.

- Un organizador es un contenedor con una cuadrícula interior propia.
  - Mezcla accesos (1 × 1), que son las referencias del contenedor, y widgets con su tamaño en celdas interiores.
  - Su disposición (qué hay en cada celda) vive en `organizers.json`, en la carpeta de datos de NexSpace, como
    `widgets.json`. Nunca guarda rutas.
- Cada widget está en un solo sitio a la vez: en el escritorio, dentro de un organizador o sin colocar.
  «Llevar a un organizador» lo quita del escritorio y lo muestra dentro.
- «Convertir en organizador» conserva todos los accesos del contenedor. Volver a contenedor conserva los accesos y
  devuelve los widgets a «sin colocar».
- «Crear…» crea un contenedor o un organizador, con tamaño en celdas, en el primer hueco libre y con vista previa.
- Añadir elementos sigue guardando solo la referencia. El original no se mueve, no se copia y no se renombra.

### 7. Las zonas rediseñadas

1. **Tarjeta de primera vez tras actualizar:** «Tu escritorio ya tiene cuadrícula», con vista previa y tres botones:
   «Alinear mis piezas», «Ver otras formas» o «Ahora no». Nada se mueve sin esa decisión.
2. **Guía del modo organizar.**
3. **Mi espacio › Escritorio:** el mapa de la pantalla, «Organizar el escritorio», «Acomodar por mí», «Deshacer» y
   los cuatro ajustes.
4. **Mi espacio › Piezas:** una lista para contenedores, organizadores y widgets. Sustituye a las pestañas
   Contenedores y Widgets.
5. **Crear…:** sustituye a «Nuevo contenedor».
6. **Menú del contenedor:**
   - «Ordenar elementos» sustituye a «Organizar y ordenar»;
   - «Tamaño en la cuadrícula» sustituye a «Vista y tamaño»;
   - se añaden «Organizar el escritorio…» y «Convertir en organizador».
   - Ajuste al implementar: «Convertir en organizador» va en el submenú «Contenedor» (junto a Renombrar y Bloquear),
     para que el menú quepa entero en contenedores pequeños. Cuando el menú es estrecho, el selector de columnas ×
     filas se muestra como una fila «Ancho − n + · Alto − n +», con la misma función.
   - Mi espacio se abre en «Piezas». Solo «Escritorio» lee el fondo de pantalla (en memoria, 48 × 27 píxeles, nunca
     se guarda), y solo si la zona libre es «Automática».
7. **Menú de widgets y reproductor:**
   - widgets: «Tamaño» y «Llevar a un organizador»;
   - widgets y reproductor: «Mover con el teclado» avanza de celda en celda.

## Límites

- FLOATING siempre. DESKTOP sigue deshabilitado.
- No se lee ni se cambia nada del Explorador: ni posiciones de iconos, ni opciones, ni visibilidad.
- Sin HWND_BOTTOM y sin inicio con Windows.
- Dentro de un organizador solo caben Reloj, Temporizador, Equipo y Nota. Accesos (el organizador ya muestra sus
  accesos) y el reproductor (su ventana sigue a NexDock) se quedan en el escritorio. Queda pendiente.
- Un organizador muestra como mucho una pantalla de accesos: si no caben, avisa con «+N que no caben» en vez de paginar.
- Una compilación correcta no es verificación. Cada parte se registra como PASS, FAIL, BLOCKED o NOT_TESTED.

## Validación

Registro del 2026-12-18 (rama `experiment/tauri-nexcore`, sin confirmar en Git).

### Pruebas automáticas

| Prueba | Resultado |
|---|---|
| Motor TS (`grid.test.ts`, 12) y suite `npm test` completa (167, incluye la migración del documento de apariencia) | PASS |
| Host Rust `cargo test` (85: 4 de `grid.rs`, 3 de `organizer.rs`, tamaño por contenedor) | PASS |
| .NET `dotnet test` (177; mínimo de contenedor 240 × 150 para 3 × 2 celdas compactas) | PASS |
| Banco de la interfaz, batería nueva `--only cuadricula` (97: mapa, ajustes, Piezas, Crear…, menú, organizador, modo organizar, tarjetas opacas) | PASS |
| Banco completo antes de los últimos ajustes | 911/920: los 9 fallos se corrigieron (ver abajo) |
| Baterías afectadas tras corregir (`beta2Uso`, `widgetsV2`, `bienvenida`, `apariencia`, `gifAdaptativo`, `taskbar`) | PASS |
| Banco completo tras las correcciones del piloto | 922/923. El fallo (W5: el reloj de 272 px no cabía) se debía a que «sin cortar línea» también se aplicaba en el escritorio. Ahora solo se aplica dentro del organizador, y `widgetsV2` (109/109) y `cuadricula` (97/97) vuelven a pasar |

Fallos del banco y su corrección:

- **U4 (real).** El menú no cabía en contenedores pequeños. «Convertir en organizador» pasó al submenú «Contenedor» y,
  en un menú estrecho, el selector pasa a «Ancho − n + · Alto − n +».
- **W10 (real).** Mi espacio leía el fondo al abrirse. Ahora se abre en Piezas, y solo Escritorio lee el fondo, con la
  zona libre en «Automática».
- **W4 widgets (real).** El interruptor de Piezas no se actualizaba al encender un widget.
- **Encontrados por la batería nueva (reales).** «Acomodar por mí» abierto desde el Espacio de trabajo se cerraba
  solo, y la guía tapaba la hoja.
- **T13, A5 y el recorrido (esperados).** Las pruebas tenían los tamaños, los nombres o el menú anteriores al
  rediseño aprobado.

### Piloto aislado (2026-12-17, compilación de piloto, datos aislados, sin Explorer)

Piloto controlado por CDP en dos pantallas reales (1920 × 1080 cada una, escala 100 %). Las capturas están en la carpeta temporal de la sesión. Se borró una captura de las dos pantallas porque mostraba contenido personal del segundo monitor.

| Comprobación | Resultado | Captura |
|---|---|---|
| La tarjeta de primera vez se abre sola al terminar la bienvenida, nunca durante ella | PASS (tras corregir el temporizador) | `r1-primera-vez` |
| «Ver otras formas» abre la hoja sin la guía encima; tarjetas opacas sobre velo oscuro | PASS (tras corregir) | `r2-acomodar`, `r3-columnas-vista-previa` |
| «Columnas» + «Listo»: contenedores alineados a la rejilla, columna 0 libre, reloj bajo «Aplicaciones» | PASS | `r4-tras-listo` |
| «Mi espacio › Piezas»: tipo, celdas y sitio de cada pieza | PASS | `r4-tras-listo` |
| Convertir «Juegos» en organizador; llevar el Reloj dentro; la ventana del widget desaparece del escritorio | PASS | `r5-organizador` |
| Reloj 4 × 1 dentro del organizador en una sola línea | PASS (tras corregir) | `r5-organizador` |
| «Devolver al escritorio»: el reloj vuelve a un hueco libre, no encima de un contenedor | PASS (tras corregir) | `r6-escritorio` |
| «Mi espacio › Escritorio»: mapa con 3 contenedores, organizador punteado, reloj y columna reservada | PASS | `r6-escritorio` |
| Modo organizar en la segunda pantalla («Otra pantalla»): rejilla de 180 celdas y aviso de pantalla vacía | PASS (solo lectura; sin capturas guardadas) | — |

Defectos que solo aparecieron en el piloto real (corregidos):

1. **Tarjetas transparentes.** La regla general de botones de la app (`.nx-app button`) anulaba el fondo de las tarjetas del modo organizar, y se veía la ventana real debajo. Los selectores de `arrange.css` ahora llevan el prefijo `.nx-arr`, el fondo es un color fijo y el velo pasa de 0,62 a 0,8. El banco C5 comprueba la opacidad con la clase `nx-app` puesta.
2. **La tarjeta de primera vez no volvía a abrirse.** Al terminar la bienvenida, el manifiesto se relee y la condición parpadea. Eso cancelaba el temporizador, que ya se había marcado como usado. Ahora la marca se pone cuando la tarjeta se abre.
3. **Widget devuelto encima de un contenedor.** Al encender o devolver un widget sin sitio guardado, ahora se busca el primer hueco libre de contenedores, widgets y reproductor, empezando arriba a la derecha. `list` informa de dónde está la ventana de verdad.
4. **Reloj partido en dos líneas dentro del organizador.** El widget incrustado escala su tipografía con el tamaño de su celda (container queries) y la hora no se parte.

### Prueba física de la persona usuaria (2026-12-18)

- **FAIL, corregido:** un organizador contraído no se podía volver a expandir. El tablero sustituye a la lista, la medida de la lista quedaba en 0 y el panel dejaba de leer su estado: la base de datos decía «contraído» y el panel se creía abierto. Por el mismo motivo, «Volver a contenedor» dejaba el contenedor vacío. `Panel.tsx` lee ahora el estado también con el tablero y vuelve a medir al cambiar. Tres comprobaciones nuevas en C4, que fallaban antes del arreglo (`cuadricula` 100/100).
- **La cuadrícula del escritorio gusta.** El organizador no: parece hecho solo para widgets. Propuesta nueva por secciones, aprobada el mismo día (ADR-033): `docs/reports/mockups-organizador/organizador.html`.

### Queda para la persona usuaria (NOT_TESTED)

- Arrastre físico con el ratón: encajar al soltar y Alt para colocar a mano.
- Varias pantallas: arrastrar piezas entre pantallas y comprobar el modo organizar en la segunda con piezas reales.
- Escalas distintas de 100 %.
- Widgets dentro de un organizador durante varios días.

## Corrección posterior (2026-12-18)

«Ajustar al contenido» fallaba siempre con `invalid-id`: el comando `layout` validaba su valor («on»/«off») como si fuera
el identificador de un contenedor. La persona propietaria lo encontró en el piloto; el banco no lo veía porque simula esa
llamada.

| Comprobación | Resultado |
|---|---|
| `cargo test`, con una prueba nueva de los argumentos de `layout` | PASS 91/91 |
| Piloto real, pulsando la opción en el menú de los tres contenedores: de 288 a 192 px, sin error | PASS |
| Piloto real, apagarla en uno: vuelve a 288 px | PASS |
