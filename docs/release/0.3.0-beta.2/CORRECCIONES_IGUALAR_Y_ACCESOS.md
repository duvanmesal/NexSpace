# Correcciones · «Igualar tamaños» y accesos administrados (0.3.0-beta.2)

Fecha: 2026-12-08 · Rama `experiment/tauri-nexcore` · HEAD `2f74afb` · **cambios locales sin commit**.
Evidencia: `artifacts/tauri-nexcore/evidence/igualar-y-accesos-2026-12-08/` (resultados JSON, scripts y registros).

Todas las pruebas usaron bibliotecas temporales `%TEMP%\NexSpace-Phase4-*` y archivos ficticios en carpetas temporales. No se tocaron el escritorio real, la instalación personal ni los datos reales.

## 1. «Igualar tamaños»

### Dónde está

- Organizar › Contenedores › «Mismo tamaño para varios»: botones «Igualar tamaños» y «Restablecer estándar», casillas de selección y selector «Tomar como medida».
- Menú de cada contenedor › Vista y tamaño: «Igualar todos a este tamaño» y «Restablecer tamaño estándar».
- No se ofrece con el modo de tamaño «uniforme».
- Código: `src/Organizer.tsx` y `src/Panel.tsx` llaman a `invoke("layout")`, que llega a `equalize()` en `src-tauri/src/floating.rs`. Este redimensiona cada ventana y guarda su posición y tamaño en NexCore.

### Fallos reproducidos

| ID | Pasos | Resultado en beta.2 | Esperado | Causa |
|---|---|---|---|---|
| **F1** | Varios contenedores visibles de tamaños distintos, pulsar «Igualar tamaños» o «Restablecer estándar». | Solo cambia el **primer** contenedor. No se guarda nada y la acción falla en silencio. Al reabrir vuelve el tamaño anterior. | Todos cambian y se guardan. | `equalize` enviaba la altura como `288.0`. NexCore guarda enteros y rechaza el mensaje (`invalid-json`), y el error abortaba el bucle después de redimensionar la primera ventana. El registro del piloto original contiene 17 `invalid-json` entre las 21:56 y las 21:58 del 2026-12-08. |
| **F2** | Contraer un contenedor, igualar a un tamaño mayor y expandirlo. | Al expandirlo recupera la altura antigua. | La altura igualada. El propio comentario del código ya lo prometía. | Se guardaba la altura previa del contraído. |
| **F3** | En Organizar, marcar un contenedor y después ocultarlo; pulsar «Igualar tamaños». | La nota dice «Se aplica a los 1 seleccionados», no cambia nada y aparece «Tamaño estándar aplicado.» | La selección solo cuenta contenedores visibles y el aviso refleja lo que cambió. | La selección guardada en React no se depuraba. El aviso de éxito no dependía del resultado. |
| **F4** | Elegir «Igual que C» como medida y ocultar C; pulsar «Igualar tamaños». | El selector muestra «Tamaño estándar», pero se aplica el tamaño del contenedor oculto (B quedó en 612×436, el tamaño de C). | Se aplica lo que muestra el selector. | El valor de la referencia no se depuraba. |
| **F5** | Con un tamaño que no cabe en pantalla. | Se guardaba la altura pedida, no la mostrada. | Lo guardado coincide con lo mostrado. | Se guardaba `height` en lugar del marco ajustado. |
| **F6** | Contenedor con la posición bloqueada cerca del borde, igualado a un tamaño mayor. | Según el código, se desplazaba para caber (`Rect::fit`). En beta.2 no se pudo observar porque F1 abortaba antes. | Un contenedor bloqueado no se mueve. | Ahora conserva su posición y se ajusta al espacio disponible desde su esquina. |

### Cambios

- `src-tauri/src/floating.rs`:
  - nueva función pura `equalized()`;
  - enteros al guardar (F1);
  - altura expandida del contraído (F2);
  - lo guardado igual a lo mostrado (F5);
  - posición bloqueada respetada (F6);
  - se guarda antes de mover la ventana;
  - la referencia debe estar visible (F4);
  - `layout` devuelve `{ resized: n }`.
- `src/engine/equalize.ts` (nuevo):
  - `equalizeScope()` filtra la selección y la referencia a contenedores visibles (F3, F4);
  - `equalizeMessage()` genera el aviso según los contenedores realmente cambiados.
- `src/Organizer.tsx` y `src/Panel.tsx` usan esas funciones. No cambia el significado de los botones.
- `bench/liquid-glass.tsx`: el doble de NexCore responde `{ resized }` como el host.

### Pruebas automatizadas añadidas

- Rust (`size_tests`), 4 nuevas:
  - alturas enteras aceptadas por NexCore;
  - contraído guarda la altura nueva;
  - lo guardado coincide con lo mostrado;
  - bloqueado no se mueve.
- TypeScript (`src/engine/equalize.test.ts`), 6 nuevas: selección y referencia caducas, ningún visible, avisos sin falso éxito.

### Matriz ejecutada en la aplicación real (WebView2 + NexCore, copia paralela aislada, 1 monitor a escala 100 %)

Script `equalize.mjs`. Llama a los mismos comandos que la interfaz; la selección y la referencia del Organizador se manejan haciendo clic en el DOM.

| Caso | beta.2 original | Build de laboratorio |
|---|---|---|
| E00 partida con 4 tamaños distintos (redimensionar con teclado) | PASS | PASS |
| E01 estándar a todos | **FAIL** (solo A) | PASS |
| E02 igualar a A tras agrandarla a mano | **FAIL** | PASS |
| E03 repetir 3 veces sin deriva | PASS (trivial: nada cambiaba) | PASS |
| E04 selección parcial B y C | **FAIL** | PASS |
| E05 «Igualar todos a este tamaño» desde el menú | **FAIL** | PASS |
| E06 «Restablecer tamaño estándar» desde el menú, solo ese | **FAIL** | PASS |
| E07 redimensionar a mano después de igualar: solo ese, y se guarda | **FAIL** | PASS |
| E08 contenedor en vista de lista | **FAIL** | PASS |
| E09a contraído: cambia el ancho sin expandirse | **FAIL** | PASS |
| E09b contraído: al expandirlo tiene la altura igualada | **FAIL** | PASS |
| E10 bloqueado junto al borde: no se mueve y sí cambia de tamaño | no concluyente | PASS |
| E11 ocultar y volver a mostrar conserva el tamaño | PASS (trivial) | PASS |
| E12 tamaño máximo: lo guardado coincide con lo mostrado | **FAIL** | PASS |
| E13 tamaño mínimo: todos iguales al mínimo de B | **FAIL** | PASS |
| E15 seleccionado y luego ocultado: no anuncia éxito sin cambios | **FAIL** | PASS |
| E16 referencia oculta: se aplica lo que muestra el selector | **FAIL** (reevaluado) | PASS |
| E17 sin contenedores visibles: botón deshabilitado | PASS | PASS |
| E18 un solo contenedor visible | **FAIL** | PASS |

En total se ejecutaron **19 comprobaciones** en cada build.

Notas sobre la ejecución:

- La primera versión del script tenía un error propio: comparaba con un tamaño estándar de dos valores. Ese error afectaba a E04, E06, E08 y E18, y E10, E13 y E16 estaban mal planteados. Se corrigió y se repitió en la build de laboratorio (`eq-despues-v2.json`).
- Para beta.2 original no se repitió con el script corregido. Su build ya no supera la comprobación de fuentes una vez cambiado el código, y para relanzarla habría que saltarse esa comprobación.
- Los resultados de beta.2 en la tabla salen de la primera ejecución, reinterpretada con su registro de tamaños (`eq-antes.json`). Muestra F1 en todos los casos que dependen de guardar más de un contenedor.
- E16 se marcó PASS en esa primera ejecución por una condición demasiado estricta. Sus datos muestran que B tomó el tamaño del contenedor oculto, así que se reevaluó como FAIL.
- Observación: el mínimo real de una ventana de contenedor fue 480×220 px. Ese es el límite que aplica la ventana, mientras que el mínimo lógico del código es 320×220. No se considera un fallo de «Igualar tamaños».

### Límites no probados (`NOT_TESTED`)

- Varios monitores y escalas mixtas: una referencia en un monitor al 150 % y destinos al 100 %. Solo están cubiertos por pruebas unitarias de escala.
- Modo de tamaño «adaptativo» combinado con igualar.
- Cambiar de perfil con una selección hecha en Organizar. La lógica pura está cubierta: una selección de otro perfil no cuenta.
- Reiniciar la aplicación completa. Solo se probó ocultar y mostrar, que recrea la ventana desde lo guardado.
- Interacción física con el ratón: los clics se hicieron por DevTools y el redimensionado con la vía de teclado del propio panel.
- No se afirma haber probado todas las combinaciones.

## 2. Accesos del escritorio y contenedores

### Cómo funcionaba en beta.2

Añadir un elemento, ya sea con el selector o arrastrándolo, guardaba siempre una **referencia** a la ruta original. «Importar a NexSpace» existía, pero había que pedirlo a mano para cada elemento. Si se borraba el `.lnk` del escritorio, el elemento del contenedor quedaba como «No se encuentra el original».

### Fallos reproducidos

Se probó con un NexCore real sobre una biblioteca aislada y un «escritorio» ficticio en `%TEMP%`. Script: `repro_refs.py`.

| ID | Pasos | beta.2 | Laboratorio | Causa y corrección |
|---|---|---|---|---|
| **A1** | Añadir `Mi App.lnk` (destino `app.cmd` con argumentos, carpeta de trabajo e icono), borrar el `.lnk` y abrir desde NexSpace. | **FAIL**: `missing`, no abre | PASS: abre (marcador escrito) | Añadir creaba una referencia al `.lnk`. Ahora los accesos directos (`.lnk`, `.url`, `.website`, `.appref-ms`) se **importan al añadirlos**: copia verificada por SHA-256 en `<datos>\imported\<id>\`, con `origin.json`. |
| **A2** | Añadir `Juego Steam.url` y borrarlo. | **FAIL**: `missing` | PASS: disponible | La misma causa. |
| **A3** | Acceso directo cuyo programa se desinstala **después** de verlo en el contenedor. | **FAIL**: sigue «disponible» | PASS: «target-missing» | La caché de NexCore guardaba «roto o no» según la fecha del `.lnk`, que no cambia al desinstalar. Ahora guarda lo que dice el acceso y comprueba el destino cada vez. |
| **A4** | Abrir ese acceso roto. | Se entregaba a Windows, que muestra su propio diálogo y puede buscar un sustituto (no se ejecutó en beta.2 para no provocarlo). | PASS: error `target-missing` sin lanzar nada | Comprobación previa en `open`. |

Otros resultados en ambas builds:

- **Duplicados:** añadir dos veces el mismo acceso es duplicado y no deja copias extra (PASS).
- **Original intacto:** el original del escritorio no se toca (PASS).
- **Copia completa (laboratorio):** la copia conserva destino, argumentos, carpeta de trabajo e icono. Solo se copia el `.lnk` y `origin.json`, nunca la carpeta del programa (PASS).

### Comportamiento por tipo (laboratorio)

| Tipo | Al añadir | Si se borra, mueve o renombra el original | Interfaz |
|---|---|---|---|
| `.lnk`, `.url` | **Copia administrada** del acceso directo, no del programa. El original no se mueve ni se borra. | Sigue funcionando. Si se desinstala el programa al que apunta: «target-missing» y no se abre. | «Administrado por NexSpace: guarda su propia copia; puedes quitar el original del escritorio.» |
| Acceso roto al añadirlo | Referencia, igual que antes; no se copia algo que no funciona. | — | «El destino de este acceso directo ya no existe.» y «Localizar…» |
| Aplicación (`.exe` y otros programas) | Referencia: nunca se copian programas. | Si se mueve o desinstala: «No se encuentra el original» y «Localizar…». | «Referencia: depende del original.» Sin opción de importar. |
| Documento o archivo | Referencia. «Importar a NexSpace» sigue siendo **explícito** y pide confirmación; hasta 25 MB. | Movido, renombrado o borrado: `missing` y «Localizar…». Abrir devuelve error, nunca un falso éxito. | «Referencia: depende del original.» |
| Carpeta | Referencia; nunca se copia. | Igual que un documento. | Igual. |
| Ya importado | Copia propia; volver a importar responde «ya importado». | Independiente del original. | «Administrado por NexSpace…» |

NexSpace **nunca borra el original**: ni al añadir ni al importar. Quitar el acceso del escritorio lo hace el usuario cuando quiera, después de que la copia esté verificada.

Los elementos añadidos con beta.2 como referencia y cuyo original ya se borró **no se pueden recuperar**: no existe copia. Solo «Localizar…» o volver a añadirlos.

### Cambios

- `src/NexSpace.Application/ReferenceImport.cs`: `ReferenceImportRules.ImportOnAdd()` (solo accesos directos locales).
- `src/NexSpace.Infrastructure/ManagedReferenceStore.cs`: `HasCopyOf()` detecta duplicados del original o de su copia.
- `prototypes/web-shell/core/FloatingLibrary.cs`:
  - importación al añadir, con recurso a la referencia si la copia falla;
  - la copia se descarta si no se puede guardar la referencia;
  - caché de accesos rotos corregida;
  - `open` rechaza accesos rotos.
- `src/Panel.tsx`: texto del menú del elemento administrado.
- `bench/Test-Beta2Pilot.mjs` (R11) y `bench/beta2-regressions.mjs` (B4) se adaptaron al nuevo comportamiento.

### Pruebas añadidas

`tests/NexSpace.IntegrationTests/Beta2ReferenceTests.cs`, 3 nuevas:

- reglas de importación al añadir;
- copia de un acceso con argumentos, carpeta e icono que sigue funcionando tras borrar el original, sin copiar el programa;
- duplicados.

## 3. Resultados de las suites

| Suite | Resultado |
|---|---|
| Rust `cargo test` (todo) | PASS 34/34 |
| TypeScript `npm test` | PASS 93/93 · `tsc --noEmit` sin errores |
| C# NexSpace.UnitTests | PASS 177/177 |
| C# NexSpace.IntegrationTests | PASS 57/57 |
| Interfaz sin cabecera `bench/Test-LiquidGlass.mjs` (doble de NexCore) | PASS 332/332 |
| `bench/Test-Beta2Pilot.mjs` completo (selector real de Windows) | NOT_TESTED tras el cambio de R11 |
| Arrastrar desde el escritorio real con ratón físico | NOT_TESTED (no se usó el escritorio real) |
| Menú del elemento administrado en la app real | NOT_TESTED: cubierto por B4 con el doble |

## 4. Builds

- **beta.2 original:** `artifacts/tauri-nexcore/builds/3d83d1cf-8438ac2463694467a332746d3e4c4525/` (build sobre 3d83d1c, fuentes idénticas a HEAD 2f74afb antes de estos cambios).
- **Laboratorio (con correcciones, sin firmar, no es instalador):** `artifacts/tauri-nexcore/builds/2f74afb4-41e5d6adadf74a81b2d6030e51e97b98/`. Huella de fuentes `5a819fd0…`. `build-status.json` apunta ahora a esta build.

## 5. Mejora visual de Organizar › Contenedores (2026-12-08, pendiente de revisión humana)

Solo presentación: `src/Organizer.tsx` (`ContainersTab` y el botón de vista previa de `ArrangeGroup`, que pasa a secundario) y una sección acotada al final de `src/ui/glass32.css` (clases `nx-cl-*` y `nx-eq-*`). La lógica, la persistencia, `equalizeScope` y `equalizeMessage`, las llamadas `invoke` y los atributos que usan las pruebas (`aria-label="Seleccionar …"` y `data-action="equalize"`) no cambian.

Cambios:

- **Lista:** recuento en la cabecera («N visibles · M ocultos · K seleccionados») y «Quitar selección».
- **Selección:** la fila seleccionada se resalta con fondo y barra de acento.
- **Mostrar u ocultar:** es un interruptor propio con icono de ojo y `aria-pressed`, separado de la casilla de selección. Si está oculto, aparece con borde discontinuo y texto atenuado, y la casilla queda desactivada con una explicación al pasar el ratón.
- **Muchos contenedores:** a partir de 9 la lista se desplaza por dentro, para que las herramientas sigan a la vista.
- **Orden:** «Mismo tamaño para varios» va justo después de la lista, porque usa su selección; detrás, «Tamaño de los contenedores» y «Organizar el escritorio».
- **Destino en palabras:** «Se aplica a 2 contenedores seleccionados» o «a todos los visibles (9)».
- **Referencia:** «Tamaño estándar · 400 × 288» y un grupo «Igual que el contenedor» con los nombres tal cual, sin «Igual que «…»». Una nota explica qué tamaño se tomará.
- **Acciones:** una sola acción principal por bloque, y los secundarios con contorno.
- **Ventana estrecha (≤ 480 px):** el selector va debajo de su etiqueta, los botones ocupan todo el ancho, el interruptor muestra solo su icono y los nombres largos se recortan con su texto completo al pasar el ratón.
- **Colores forzados:** contorno de la selección y de los bloques.

Comprobado en la app real (`comportamiento-ui.json`), U1–U6 PASS:

- recuento y resaltado;
- nombres limpios en el selector;
- «Igualar tamaños» aplica la referencia solo a los seleccionados;
- «Quitar selección»;
- el interruptor oculta y muestra;
- el foco con teclado es visible.

Pruebas: `npm test` 93/93, `tsc` sin errores, `Test-LiquidGlass.mjs` 332/332. La batería falló tres veces seguidas con «No cargó la página» justo después de la build; la página cargaba en 1 s en una reproducción manual y la cuarta ejecución pasó sin cambios.

Evidencia: `artifacts/tauri-nexcore/evidence/contenedores-visual-2026-12-08/`.
