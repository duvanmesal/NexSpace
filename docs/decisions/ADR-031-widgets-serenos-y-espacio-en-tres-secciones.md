# ADR-031 · Widgets serenos, widgets del escritorio y Espacio de trabajo en tres secciones

- Estado: mock v2 aprobado el 2026-12-17 («Apruebo todo», con las respuestas propuestas en el mock). Implementado con
  pruebas automatizadas en verde. La validación física en el piloto está pendiente (ver «Validación»).
- Fecha: 2026-12-17
- Rama: `experiment/tauri-nexcore`. Sin confirmar, junto con los cambios de ADR-026 a ADR-030.
- Mock aprobado: `docs/reports/mockups-widgets-y-espacio/index.html` (v2). El v1 se rechazó el 2026-12-16 por
  recargado, por su estilo visual y por el botón fijo de recoger.

## Contexto

La persona usuaria pidió tres cosas:

1. Mejorar el diseño del widget flotante del reproductor.
2. Añadir widgets nuevos.
3. Rediseñar el Espacio de trabajo, que también debía responder al modo adaptativo.

El v2 propuso un widget «sereno»:

- un solo vidrio;
- controles que aparecen solo al pasar el ratón o con el teclado;
- el progreso como un hilo fino;
- las opciones en el menú de clic derecho.

También propuso cinco widgets de escritorio y un Espacio de trabajo con tres secciones y la búsqueda arriba.

Respuestas aprobadas a las cinco preguntas del mock:

1. Los controles aparecen solo al pasar el ratón o al enfocar con el teclado.
2. Entran los cinco widgets nuevos: Reloj, Temporizador de enfoque, Equipo, Accesos y Nota rápida.
3. «Disco» pasa a llamarse «Portada».
4. El Espacio de trabajo tiene tres secciones (Mi espacio, Apariencia y Ajustes), con la búsqueda arriba.
5. «Cerrar NexSpace» va a Ajustes y «Recuperar ventanas» a Ayuda y diagnóstico. El pie ya no tiene botones fijos.

## Decisión

### 1. El reproductor sereno

- Las seis formas se reescribieron: Actual, Píldora, Tarjeta, Letra, Portada y Columna (`src/taskbar/PlayerWidget.tsx`
  y `src/ui/widgets.css`, clase `.nx-calm`).
  - Un solo vidrio, teñido con `--ad-tint` cuando «Colores del fondo de pantalla» está encendido.
  - Las esquinas son más tranquilas (`WIDGET_GLASS` en `src/taskbar/widget.ts`).
  - Los controles (`.nx-cw-ctl`) solo se ven con `:hover` o `:focus-within`.
  - El progreso es un hilo de 2 px en el borde inferior. Los tiempos solo se muestran en la forma «Letra».
- Desaparece el botón fijo «Devolver a la barra».
- El menú de clic derecho (también con la tecla Menú o Mayús+F10) usa la ventana compartida `menu`. Tiene tres entradas:
  - «Forma», un submenú con las seis formas;
  - «Devolver a la barra»;
  - «Mover con el teclado».
- Elegir una forma en el menú manda su índice a NexDock (`player-kind` con `to`). Un clic sobre el widget o Intro siguen
  pasando a la forma siguiente.

- *Revisión 2026-12-17* (informe de la persona usuaria con Ónix Eclipse: los widgets tomaban el color del fondo de
  pantalla, pero no el del estilo). El vidrio sereno tenía grises propios. Ahora el reproductor y los widgets llevan la
  misma superficie que un contenedor (`.nx-card.glass`): cada estilo les pone su cuerpo, su filo y su luz, y la tinta y
  el acento salen de sus tokens. Cada widget conserva su radio (la píldora sigue redonda) y su dirección de diseño. Los
  widgets del escritorio usan la apariencia global, como los contenedores, en vez de la de NexDock. La opacidad sigue el
  ajuste global.

### 2. Cinco widgets del escritorio

| Widget | Qué muestra | Qué guarda |
|---|---|---|
| Reloj | La hora y la fecha larga en español | Nada |
| Temporizador de enfoque | Bloques de 15, 25 o 50 min con un anillo y 4 rondas. Descanso de 5 min, y de 15 min tras la cuarta ronda. Al acabar un descanso, la ronda siguiente espera en pausa | La duración elegida |
| Equipo | Procesador, memoria y espacio libre del disco del sistema | Nada |
| Accesos | Los primeros 8 elementos del contenedor elegido, con sus iconos | El identificador del contenedor |
| Nota rápida | Texto libre que se guarda solo | El texto (hasta 24 KB por widget) |

- Cada widget es una ventana FLOATING propia (`widget-<tipo>`, `src-tauri/src/desk.rs`).
  - Se crea solo al ponerlo en el escritorio y se destruye al quitarlo, así que un widget apagado no gasta memoria.
  - No aparece en la barra de tareas.
  - No se usa HWND_BOTTOM ni integración con el escritorio.
- El estado vive en `widgets.json`, en la carpeta de datos de NexSpace: qué widgets están puestos, su posición y lo que
  guarda cada uno.
  - Se normaliza al leerlo: solo tipos conocidos, posiciones finitas y datos de 24 KB como mucho.
  - Se escribe en un archivo temporal y después se renombra.
- Permisos (`may_ask` en `desk.rs`): cada ventana de widget solo puede pedir cosas sobre sí misma, y a la biblioteca
  solo le puede pedir:
  - Accesos: el manifiesto, una página de un contenedor y abrir un elemento;
  - los demás: solo el manifiesto (para la apariencia).
- Accesos no guarda rutas ni copias. Muestra las referencias del contenedor con los iconos de NexCore. Abrir un elemento
  pide un clic explícito y lo abren las asociaciones de Windows, igual que en un contenedor.
- Equipo lee el equipo desde el host cada 2 s, solo mientras está en el escritorio:
  - procesador con `GetSystemTimes` (diferencia entre dos lecturas);
  - memoria con `GlobalMemoryStatusEx`;
  - disco con `GetDiskFreeSpaceExW` sobre `%SystemDrive%`, sin rutas en los registros.

  No depende del agente de NexDock. La primera versión usaba los datos del agente, y el piloto mostró que ese agente
  solo corre con la barra Taskbar: con NexDock clásico el widget se quedaba en «…». Corregido el 2026-12-17. Queda en
  `taskbar.rs` un contador de quién pide los datos (la barra y su panel), para que cerrar uno no corte al otro.
- Cada widget se arrastra con el ratón o se mueve con las flechas («Mover con el teclado»). Su menú de clic derecho
  tiene sus opciones y «Quitar del escritorio».
- Los widgets se ponen y se quitan en Espacio de trabajo › Mi espacio › Widgets. Al arrancar, NexSpace vuelve a mostrar
  los que estaban puestos.

### 3. Espacio de trabajo en tres secciones

- Las siete pestañas se reorganizan:
  - **Mi espacio** (Contenedores, Categorías y Widgets);
  - **Apariencia**, sin cambios;
  - **Ajustes**, con cuatro apartados (Perfiles, Bienvenida y recorrido, Actualizaciones, y Ayuda y diagnóstico) y
    «Cerrar NexSpace» con su explicación.
- La búsqueda está en la cabecera y también se abre con Ctrl+K. Además de las referencias, encuentra secciones, ajustes,
  widgets y apartados de Apariencia, por nombre o por palabras relacionadas.
- Las secciones forman una columna a la izquierda, con el perfil activo abajo (un clic lleva a Perfiles). En Apariencia,
  en la búsqueda y en ventanas de menos de 600 px, la columna se queda en iconos, con el nombre accesible.
- Ya no hay pie. «Recuperar ventanas» está en la cabecera de Ayuda y diagnóstico, junto al título. Los avisos se muestran
  en la cabecera de la ventana, sobre la búsqueda: abajo taparían los controles de Registros y arriba del contenido
  taparían «Simple / Avanzado» de Apariencia.
- Los identificadores de antes (`tab-containers`, `tab-categories`, `tab-profiles`, `tab-logs`, `tab-search`) se
  conservan dentro de sus secciones. NexDock, los contenedores y el recorrido siguen abriendo el sitio exacto. El
  recorrido mantiene sus diez pasos con los textos y los objetivos actualizados.
- El modo adaptativo ya teñía el Espacio de trabajo (ADR-030, revisión). La estructura nueva lo hereda.

## Consecuencias

- Cada widget encendido es una ventana WebView2 más, con su propio proceso: unos 33 MB por widget en el piloto, unos
  164 MB con los cinco. Un widget apagado no cuesta nada. Si hiciera falta, reunir los widgets en una sola ventana sería
  la optimización siguiente.
- Hay menos botones visibles a la vez. Mover el widget del reproductor con el teclado y devolverlo a la barra exige
  abrir el menú. Los dos caminos son accesibles.
- `widgets.json` es un archivo nuevo de datos locales. No guarda rutas ni datos personales más allá del texto de la nota
  y el identificador de un contenedor.

## Validación

Fecha: 2026-12-17. Rama `experiment/tauri-nexcore`, sin confirmar.

### Pruebas automatizadas

| Prueba | Resultado |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npm test`, incluido `src/widgets/model.test.ts`: tipos de widget, reloj en español y temporizador (sin cambios antes de tiempo ni en pausa, descanso corto y largo, ronda siguiente en pausa) | PASS 154/154 |
| `cargo check --release` con `desk.rs` | PASS |
| `cargo test --release`, con las 4 pruebas nuevas de `desk.rs` (normalización, límites y tipos) | PASS 78/78 |
| Banco `--only widgetsV2` (`bench/widgets-v2-regressions.mjs`): tres secciones, Ctrl+K, búsqueda de ajustes, Ajustes, Ayuda, Widgets, los cinco widgets y las seis formas serenas | PASS 99/99 |
| Banco completo `bench/Test-LiquidGlass.mjs`, con las pruebas antiguas adaptadas a las tres secciones (pestañas dentro de sus secciones, «Portada», devolver el reproductor desde su menú) | PASS 892/892 (antes de la corrección de Equipo; después, `--only widgetsV2` 99/99 y `--only taskbar` 209/209) |
| `Build-Pilot.ps1` | PASS, «Release verificada 4c269614-4219016c…» |

El banco usa Edge sin interfaz y el doble `bench/liquid-glass.tsx` con datos DEMO. El host de widgets del doble es una
simulación en memoria: no escribe archivos ni crea ventanas.

### Piloto aislado

| Comprobación | Resultado |
|---|---|
| Poner y quitar widgets por la misma orden que usa Mi espacio › Widgets (CDP en el piloto): las cinco ventanas reales se crean; quitar el Temporizador destruye su ventana y volver a ponerlo la crea | PASS |
| Mover la Nota y guardar su texto: `widgets.json` de la sesión guarda la posición (1580, 640) y el texto | PASS |
| Volver a mostrar los widgets al reiniciar (cada sesión del piloto empieza con datos nuevos, así que no se puede probar con un reinicio) | NOT_TESTED |
| Arrastrar con el ratón de verdad | NOT_TESTED |
| Memoria (`bench/pilot_probe.py memory`): sin widgets, 15 procesos y 481,9 MB privados; con los cinco, 20 procesos y 645,7 MB. Cada widget suma un proceso de WebView2 de unos 33 MB, que se libera al quitarlo | PASS, medido |
| Equipo con NexDock clásico: «Procesador 7 %», «Memoria 12 de 31,9 GB», «Disco C: 288 GB libres» (antes de la corrección mostraba «…») | PASS |
| Accesos abre un elemento real de un contenedor de prueba | NOT_TESTED |
| Menú de clic derecho del reproductor: Forma, Devolver a la barra y Mover con el teclado | NOT_TESTED |
| Varios monitores y DPI distintos | NOT_TESTED |

### Pasos para la validación manual

1. Abrir Espacio de trabajo › Mi espacio › Widgets y encender los cinco. Cada uno debe aparecer a la derecha de la
   pantalla principal, sin entrada en la barra de tareas.
2. Arrastrar cada widget con el ratón: debe seguir al puntero y quedarse donde se suelta. Volver a su sitio tras un
   reinicio solo se puede ver con datos que se conservan; cada sesión del piloto empieza de cero.
3. En el Temporizador, pulsar el anillo, pausar y elegir otra duración en su menú.
4. En Accesos, elegir un contenedor de prueba en su menú y abrir un elemento con un clic.
5. Escribir en Nota rápida, quitarla y volver a ponerla desde Mi espacio › Widgets: el texto debe seguir ahí.
6. Con el reproductor fuera de la barra, abrir su menú de clic derecho, cambiar de forma y devolverlo a la barra.
7. En el Espacio de trabajo, pulsar Ctrl+K y buscar «cerrar», «reloj» y «perfiles».
