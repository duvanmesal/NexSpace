# ADR-033 · Organizador por secciones, inicio con Windows y ventanas fuera de la barra de tareas

- Estado: aprobado e implementado el 2026-12-18. Ver «Validación» para lo que falta.
- Rama: `experiment/tauri-nexcore`, sin confirmar.
- Maqueta aprobada: `docs/reports/mockups-organizador/organizador.html` («me gusta, implementa»).
- Sustituye la sección 6 de ADR-032 (la cuadrícula interior). El escritorio en cuadrícula no cambia.

## Contexto

1. Después de usar ADR-032, la persona usuaria dijo que la cuadrícula del escritorio le gusta mucho y el organizador no:
   «hacerlo mucho más útil y que no sea solo widgets».
2. Antes de la siguiente versión pidió dos cosas más: abrir NexSpace al iniciar Windows, y que sus ventanas no salgan en
   la barra de tareas (en la captura: Juegos, Archivos, Aplicaciones y NexDock).

## Decisión

### 1. El organizador reúne lo de una actividad

| Sección | Qué hace |
|---|---|
| Abrir todo | Un botón que abre, en orden, los accesos que la persona elige. Solo con un clic: nunca por su cuenta ni al iniciar Windows |
| Accesos | Las referencias del contenedor, como iconos o como lista |
| Carpeta en vivo | Lo último que llegó o cambió en una carpeta elegida. Por fila: Abrir, Ver en carpeta y Fijar |
| Pendientes | Una lista corta para marcar |
| Enlaces | Páginas web, solo `http` y `https` |
| Widgets | Reloj, Temporizador, Equipo y Nota, uno por sección |

- **Pestañas:** varios organizadores en el mismo sitio (hasta 8). Con una sola se ve el nombre del contenedor.
- **Plantillas** al crear y en «Nueva pestaña…»: Trabajo, Estudio, Ocio, Descargas y En blanco.
- **«Ordenar por mí»:** separa los accesos por tipo, uso o nombre. Enseña la propuesta y no guarda hasta «Aplicar», que
  se puede deshacer.
- **Se adapta al tamaño:** dos columnas desde 520 px de ancho, una columna más estrecho, y una sección a la vez por
  debajo de 360 px de alto. Contraído conserva las aplicaciones y el botón de empezar.
- **Editar:** arrastrar o usar las flechas para mover secciones, media anchura, cambiar nombres, quitar con «Deshacer» y
  arrastrar accesos de una sección a otra.

### 2. Qué se guarda y qué se lee

- `organizers.json` pasa a la versión 2. Guarda identificadores de las referencias, textos de pendientes y direcciones
  de enlaces, solo en el equipo. **Nunca rutas.**
- La cuadrícula de ADR-032 (versión 1) se convierte al leerla: sus accesos, en orden de lectura, y sus widgets quedan en
  una pestaña.
- La carpeta en vivo es una referencia más del contenedor. NexCore (`LiveFolder`) lee nombres y fechas de esa carpeta, sin
  entrar en subcarpetas y sin abrir archivos. Se saltan los ocultos, los del sistema y las descargas a medias. Se relee al
  volver a la ventana, al pasar el ratón y cada 20 s mientras se ve.
- Abrir, mostrar o fijar un archivo exige que sea un hijo directo de esa carpeta. Los enlaces se abren por su
  identificador, y el host valida la dirección guardada.
- Quitar secciones, pestañas o la conversión nunca quita accesos. La única excepción es la referencia de una carpeta en
  vivo que ya no sale en ningún sitio: se va con su sección. La carpeta no se toca.

### 3. Ventanas fuera de la barra de tareas

- NexDock, contenedores, menús, paneles, widgets y reproductor no tienen botón en la barra de tareas.
- Windows vuelve a poner el botón cada vez que una ventana oculta se muestra. Por eso todo se muestra a través de
  `floating::reveal`, que lo quita en ese momento.
- El Espacio de trabajo sí tiene botón mientras está abierto: es una ventana normal a la que se vuelve.
- Los contenedores siguen en Alt+Tab.

### 4. Inicio con Windows (opción A de `PLAN_INICIO_CON_WINDOWS.md`)

- **Apagado de fábrica**, en Ajustes › Inicio con Windows, con confirmación.
- Un solo valor, `NexSpace`, en `HKCU\…\Run`. Se respeta la desactivación hecha desde Windows, que solo se lee, y no se
  toca un valor ajeno con el mismo nombre. El desinstalador generado por Tauri ya borra ese valor.
- Con `--autostart` espera a la barra de tareas (30 s como máximo) y tres segundos más. Abre NexDock y los contenedores que
  estaban en pantalla, sin tomar el teclado, sin bienvenida y sin Espacio de trabajo.
- El piloto y el banco no escriben en el registro: usan una clave en memoria.

## Fuera de esta versión

- Secciones Imágenes y Continuar.
- Arrastrar una sección desde la biblioteca: se añade con un clic, entra al final y luego se mueve.

## Validación

### Pruebas automáticas (2026-12-18)

| Comprobación | Resultado |
|---|---|
| `tsc --noEmit` | PASS |
| `npm test` (8 nuevas del organizador) | PASS 175/175 |
| `cargo test` (formato nuevo, conversión desde ADR-032, enlaces, registro en memoria) | PASS 90/90 |
| `dotnet test` IntegrationTests (`LiveFolder`: orden, ocultos, solo hijos directos) | PASS 72/72 |
| Banco `--only cuadricula` | PASS 130/130 |
| Banco completo | 955/956. El fallo era una lista de Ajustes que aún no esperaba «Inicio con Windows»; actualizada, `widgetsV2` pasa 109/109 |

### Piloto aislado real (2026-12-18, dos pantallas, 100 %, datos de prueba)

| Comprobación | Resultado |
|---|---|
| Arranque simulado de Windows: en 22 s (220 lecturas) ninguna ventana de NexSpace fue la activa; sin bienvenida ni Espacio de trabajo | PASS |
| Botones de la barra de tareas, leídos con UI Automation: con NexDock y tres contenedores, los mismos 20 que sin NexSpace | PASS |
| Control positivo: al abrir el Espacio de trabajo aparece su botón, y desaparece al cerrarlo | PASS |
| La barra sigue sin botones después de usar un contenedor y abrir su menú | PASS |
| Crear un organizador 6 × 6 con la plantilla Trabajo desde Mi espacio | PASS |
| Elegir la carpeta en vivo y añadir tres accesos con los selectores reales de Windows | PASS |
| Un archivo nuevo sale el primero, con su punto; «Fijar» lo añade a los accesos y no lo mueve | PASS |
| «Abrir todo» ejecuta el acceso elegido (un `.cmd` de prueba que deja una marca) | PASS con un acceso; con tres, en el banco |
| «Ordenar por mí» y «Cancelar» dejan todo igual | PASS |
| Contraer deja las aplicaciones y el botón (52 px), y se vuelve a expandir | PASS |
| `organizers.json` no contiene rutas | PASS |
| Después de las pruebas, `HKCU\…\Run` del equipo no tiene ningún valor `NexSpace` | PASS |

Defectos encontrados y corregidos: al soltar una sección muy rápido se perdía el último movimiento, y las hojas de
«Añadir una sección» dejaban ver lo de debajo.

### Queda para la persona usuaria (NOT_TESTED)

- Inicio con Windows en la aplicación instalada: reinicio real, cerrar y abrir sesión, y apagarlo desde Windows.
- Arrastrar secciones y accesos con el ratón físico, y soltar archivos del Explorador encima.
- «Abrir todo» con sus aplicaciones.
- Carpetas de red o muy grandes, escalas distintas de 100 % y lector de pantalla.
