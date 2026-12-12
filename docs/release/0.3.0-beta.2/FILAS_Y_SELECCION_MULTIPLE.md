# Filas antes de paginar y selección múltiple · 2026-12-09

Build de laboratorio `2f74afb4-b833855096c54d4fadef390388503a02`, sin commits ni publicación.
Evidencia: `artifacts/tauri-nexcore/evidence/beta2-seleccion-filas-2026-12-09/`.

## Filas antes de paginar
- Opciones (⋯) › Vista y tamaño › «Filas antes de paginar»: 2 a 8; por defecto, 4. Solo en modo Adaptativo.
- Se guarda por contenedor en el documento de apariencia (`rows`), sin cambiar la base de datos. Aplicar o restablecer la
  apariencia lo conserva.
- En lista, una fila es un elemento. Si la pantalla no da más, pagina antes.

## Selección
- Un clic selecciona, Ctrl + clic añade o quita, doble clic o Entrar abre. Esc o un clic en vacío borran la selección.
- Las categorías de NexDock siguen abriendo con un clic.
- Con dos o más, la cabecera muestra cuántos hay y «Quitar N». También Supr y el menú contextual. Siempre confirma.
- Solo se quitan referencias (`removeItems`): ni los originales ni las copias de NexSpace se borran.

## Corregido de paso
Bloquear un contenedor justo después de moverlo podía devolverle su alto antiguo.

## Pruebas
| Prueba | Resultado |
|---|---|
| `bench/Test-SeleccionFilas.mjs`, app real (22) | PASS |
| `bench/Test-ContainerFlow.mjs`, app real (41) | PASS |
| Reinicio: límites por contenedor, originales y copias intactos | PASS |
| Companion «Apartarse» (10) | PASS |
| Arnés 443 · TS 109 · Rust 46 · integración .NET 62 | PASS |
| Reordenar arrastrando | PASS solo en el arnés |
| Ratón y teclado físicos, desplegable con el ratón, soltar desde el Explorador | NOT_TESTED |
| Escalas DPI distintas | NOT_TESTED |
