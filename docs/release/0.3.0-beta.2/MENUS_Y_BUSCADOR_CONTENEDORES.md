# Buscador y menús flotantes de los contenedores · 2026-12-09

Build de laboratorio `2f74afb4-9189fb6b98a9414b838ce2119835b278`, sin commits ni publicación.
Evidencia: `artifacts/tauri-nexcore/evidence/beta2-menus-buscador-2026-12-09/`.

## Buscador persistente
- **Causa:** la cabecera dibujaba el buscador sin mirar si el contenedor estaba contraído, y al contraer nadie borraba ese
  estado. Por eso seguía visible contraído y reaparecía al expandir. Ocultar y mostrar no fallaba: la ventana se crea de nuevo.
- **Corrección:** contraer, por cualquier vía, cierra el buscador, borra su texto y cierra el menú abierto. La búsqueda con
  el contenedor abierto no cambia.

## Menús fuera del contenedor
- Los menús se dibujan en una ventana propia («menu»), reutilizada y siempre encima. El contenedor sigue siendo el dueño:
  describe su menú, la ventana lo muestra y le dice qué control se usó. Las acciones son las mismas.
- Debajo del ancla; si no cabe, encima; si tampoco, se desliza hasta caber entero. Solo se desplaza si es más alto que la
  pantalla. Se cierra con Escape, al perder el foco, al contraer u ocultar el contenedor.
- Si esa ventana no estuviera disponible, el menú se dibuja dentro del contenedor, como antes.

## Pruebas
| Prueba | Resultado |
|---|---|
| `bench/Test-MenusContenedores.mjs`, app real (67) | PASS |
| `bench/Test-SeleccionFilas.mjs`, app real (22) | PASS |
| `bench/Test-ContainerFlow.mjs`, app real (41) | PASS |
| Companion «Apartarse» (10) y menú por encima de NexDock | PASS |
| Segunda pantalla y categorías de NexDock | PASS |
| Arnés 473 · TS 109 · Rust 49 | PASS |
| Ratón y teclado físicos; clic en el escritorio u otra aplicación | NOT_TESTED |
| Desplegable de filas con ratón físico; escalas distintas del 100 % | NOT_TESTED |
