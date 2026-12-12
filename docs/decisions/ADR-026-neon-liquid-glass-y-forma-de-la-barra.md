# ADR-026 · Neon Liquid Glass y las dos formas de la barra

- Estado: dirección aprobada por la persona usuaria el 2026-12-10; implementación pendiente de validación física
- Fecha: 2026-12-10
- Rama: `experiment/tauri-nexcore` (base `2f74afb` más los cambios sin confirmar de 0.3.0-beta.2, dada por cerrada)
- Propuesta: `docs/reports/NexSpace_Neon_Liquid_Glass_Propuesta.pdf`
- Informe: `docs/reports/NexSpace_Neon_Liquid_Glass_Implementacion.pdf`

## Contexto

Se aprobó Neon Liquid Glass para toda la aplicación. Para la barra se pidió una opción con dos formas, NexDock
Obsidian y Taskbar clásica, que no modifique el contenido ni la organización del espacio de trabajo.

## Decisión

1. **Dos acabados nuevos, ninguno eliminado.** `neon` (Obsidiana Nocturna) y `aurora` (Obsidiana Aurora) se suman a
   los de Liquid Glass. Solo se pintan con tema oscuro: con tema claro se usa el cristal limpio. Elegir uno pone el
   tema oscuro.
2. **Se conservan las preferencias.** Una biblioteca nueva empieza con Neon; una que ya tiene ajustes sigue igual hasta
   que se elija. «Restablecer» pasa a cargar Neon. Los cinco perfiles visuales de antes no cambian.
3. **El neón vive dentro del canto.** La ventana mide lo mismo que la tarjeta, así que no hay halo por fuera. «Reflejos»,
   «Intensidad» y «Opacidad» siguen mandando sobre el resultado.
4. **`taskbar.shape`: `obsidian` o `classic`.** Se guarda al pulsar, sin «Aplicar» y sin perder otros cambios a medias.
   Una barra configurada antes de esta opción sigue siendo la clásica.
5. **Forma y estilo son independientes** (corregido el 2026-12-11 a petición de la persona usuaria). La forma solo
   cambia la silueta y las medidas de la barra; el estilo es siempre el elegido en «Estilos y materiales», también con
   tema claro. Con Neon o Aurora la barra es vidrio oscuro en las dos formas. La silueta de NexDock Obsidian se calcula
   con la posición real de los módulos (`src/engine/obsidian.ts`), por lo que sirve con cualquier orden, altura,
   orientación y contenido.
6. **Taskbar clásica conserva su forma anterior,** una cápsula lisa, y lleva el estilo elegido.
7. **El contraste alto de Windows manda:** sin neón y con el aspecto clásico.

## Consecuencias

- El reproductor de NexDock Obsidian mide 30 px más (con miniatura) o 90 px más (con portada de fondo) que en la
  clásica. En pantallas estrechas pasará antes a su versión compacta.
- El reemplazo de la barra de Windows sigue bloqueado (ADR-025).

## Validación (2026-12-10)

| Comprobación | Resultado | Evidencia |
|---|---|---|
| Cambio de forma: en SQLite solo varían `taskbar.shape` y el número de revisión | PASS | Laboratorio, volcado antes y después |
| Contenedores, referencias, categorías, módulos y posiciones idénticos tras 4 cambios | PASS | Laboratorio |
| La forma elegida sigue tras cerrar y abrir | PASS | Laboratorio |
| El cambio se ve en 104–113 ms | PASS | Laboratorio, 4 cambios |
| Contraste de 624 medidas sobre blanco, negro y fotografía (≥ 4,5:1) | PASS | Laboratorio, mínimo 4,55:1 |
| Consumo en reposo: Obsidian 0,21–0,42 %, clásica 0,23 % de un núcleo | PASS | Laboratorio, 60 s por medida |
| Regresiones de interfaz | PASS | `bench/Test-LiquidGlass.mjs`, 608/608 (2026-12-11) |
| Pruebas del motor | PASS | 124/124 |
| Compilación del piloto | PASS | `2f74afb4-d85685920ee54bfc93ce137282eb41cf` |
| Las dos formas siguen los cinco estilos al aplicarlos desde «Estilos y materiales» (2026-12-11) | PASS | Laboratorio, 10 combinaciones |
| Contraste alto | Simulado: PASS · en Windows: NOT_TESTED | Regresiones |
| Barra vertical y alturas 48 y 96 | Simulado: PASS · en ventana real: NOT_TESTED | Regresiones |
| Dos monitores y otras escalas | NOT_TESTED | |
| Uso físico con ratón y teclado | NOT_TESTED | Los clics fueron automatizados |
| Actualización de una instalación real | NOT_TESTED | |
| Pruebas de Rust y .NET | NOT_TESTED | Este cambio no toca el host ni NexCore |
