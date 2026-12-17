# Plan · Registros de NexSpace («LogCat») e «Informar de un problema»

Estado: **R1, R2 y R3 hechos (2026-12-16), sin commit; R4 sin empezar.** De R3 falta la captura opcional de
ventanas. Se usan los valores propuestos (JSONL común,
5 MB por archivo, 7 días o 50 MB, pestaña en el Espacio de trabajo) mientras no se decida otra cosa (ver «Decisiones
pendientes»). Código:
- `src-tauri/src/logs.rs`: el host;
- `src/ui/report.ts`: los errores de la interfaz;
- `src/engine/logs.ts` y `src/ui/LogsTab.tsx`: la pestaña;
- `src-tauri/src/report.rs`, `src/engine/diagnostics.ts` y `src/ui/ReportPanel.tsx`: el informe.

Objetivo: que la persona usuaria pueda ver lo que pasó cuando
algo falla y entregar un paquete de diagnóstico revisado, **sin que salga nada del equipo** salvo que lo pida.

## Qué hay hoy

| Parte | Dónde escribe | Formato | Problemas |
|---|---|---|---|
| Host (Rust, ventanas) | `host.log` en el piloto y trazas sueltas (`trace_drop`, `trace_displays`, `monitors.jsonl`) | Texto libre y JSONL | Solo en el piloto; sin niveles; la beta casi no registra |
| NexCore (biblioteca) | `core.log` (stderr del proceso) y `logs/events.jsonl` (`JsonEventLog`) | Texto con hora ISO y JSON | Dos sitios distintos; sin niveles ni rotación |
| Agente de la barra | `taskbar.log` (stderr) | `hora out/in {json}` y fallos `tipo 0xHRESULT` | Muy detallado (cada ventana en primer plano); sin rotación |
| Interfaz web (React) | Nada | — | Los errores de JavaScript y los avisos de `sh.fail` se pierden |

Ya se cumple una regla útil (`USO_Y_RECUPERACION.md`): los fallos registran tipo, HRESULT y método, **no** mensajes,
argumentos ni contenido de archivos. El plan la mantiene.

## Diseño

### 1. Un formato común

Cada línea es un JSON con:
- `t`: hora UTC;
- `lvl`: `error` | `warn` | `info` | `debug`;
- `src`: `host` | `core` | `taskbar` | `ui:<ventana>`;
- `ev`: nombre corto del evento (`taskbar.media.attach`, `panel.fit`, `ui.error`…);
- `msg`: texto corto escrito por NexSpace, nunca datos de la persona;
- `data`: campos permitidos (códigos, tiempos, tamaños, identificadores internos);
- `session`: identificador del arranque, para separar ejecuciones.

Todas las partes escriben en `%LOCALAPPDATA%\NexSpace\logs\` (en el piloto, en su carpeta `evidence`):
- `nexspace-YYYYMMDD.jsonl`, rotado por día y por tamaño (5 MB);
- se conservan 7 días o 50 MB en total.

El host es el único que escribe el archivo:
- NexCore y el agente siguen usando stderr;
- el host añade `src` y vuelca las líneas en el archivo común;
- la interfaz envía sus errores con un comando nuevo (`log`), limitado en tamaño y frecuencia.

### 2. Qué se registra

- **error:**
  - excepciones;
  - fallos de IPC y tiempos agotados;
  - ventanas que no se crean;
  - errores de JavaScript (`window.onerror`, `unhandledrejection`) y de los `ModuleBoundary`.
- **warn:**
  - reintentos, como los niveles de audio o NexCore al arrancar;
  - material nativo no disponible;
  - letra en línea que falla.
- **info:**
  - arranque y cierre con su versión;
  - cambios de monitor o DPI;
  - aplicar ajustes, con los nombres de los campos y no sus valores personales.
- **debug:** solo con «Registro detallado» activado y durante 30 minutos. Incluye el rastro actual de primer plano y
  revelado del agente, que hoy siempre se escribe.

### 3. Privacidad

Nunca se registran:
- rutas de archivos de la persona usuaria, ni nombres de sus archivos o contenedores;
- títulos de ventanas, títulos de canciones o letras;
- texto escrito en búsquedas.

Cuando hace falta distinguir un elemento, se usa un hash corto (`ref:3f9a…`). Una prueba automática recorre los
registros de la batería y falla si aparece una ruta `C:\Users\…`, un correo o un texto de los datos DEMO.

### 4. Visor «Registros» en el Espacio de trabajo

Una pestaña nueva, **Registros**, al estilo de LogCat:
- lista en vivo, de lo más reciente a lo más antiguo, con lista virtual: miles de líneas sin crear miles de nodos;
- filtros por nivel, por parte (Host, NexCore, Barra, Interfaz) y por texto;
- botón «Pausar»;
- cada línea se puede expandir para ver `data`;
- «Copiar» una línea o la selección.

El visor lee el archivo por el host, solo cuando la pestaña está abierta. Para lo nuevo se suscribe a un evento con
un límite de líneas por segundo. Accesible: tabla navegable con el teclado, niveles con texto y no solo color, y
contraste alto.

### 5. «Informar de un problema»

En la misma pestaña:
1. Un recuadro para describir qué pasó y una hora aproximada («hace 5 minutos», o elegirla).
2. **Vista previa** de todo lo que irá en el paquete, antes de crearlo:
   - las líneas de esa franja (±10 min) de las tres partes;
   - la versión de NexSpace, la compilación de Windows, la versión de WebView2;
   - los monitores con su escala;
   - el estilo, el material y los ajustes de NexDock, sin rutas.
3. Casilla opcional «Incluir una captura de las ventanas de NexSpace» (solo sus ventanas, no el escritorio).
4. «Crear paquete»: un `.zip` en una carpeta que elige la persona usuaria, abierto después en el Explorador. **No se
   envía nada.** Más adelante, y solo si se aprueba, un botón para abrir un correo o una incidencia de GitHub con el
   texto rellenado y el zip para adjuntar a mano.

### 6. Rendimiento

- El registro no bloquea: un canal con cola acotada. Si se llena, se descartan las líneas `debug` primero y se anota
  cuántas.
- Medir con `bench/Measure-Beta2.mjs` y `pilot_probe.py memory`, antes y después: el coste de un uso normal debe
  quedar por debajo de 1 % de CPU y 5 MB de memoria.

## Fases

| Fase | Contenido | Validación |
|---|---|---|
| R1 | Formato común, archivo rotado y escritor del host; NexCore y el agente pasan por él; errores de la interfaz con el comando `log` | Pruebas de Rust (rotación, límites, formato); prueba de privacidad sobre la batería |
| R2 | Visor «Registros» con filtros y modo en vivo | Banco: filtros, teclado, 10 000 líneas sin bloquear la ventana |
| R3 | «Informar de un problema» con vista previa y paquete local | Banco: contenido del zip y ausencia de datos personales; piloto real |
| R4 (opcional) | Abrir correo o incidencia con el paquete | Requiere aprobación aparte (sale del equipo) |

## R1 · Lo hecho y su evidencia (2026-12-16)

Qué hay:
- **Host.** `src-tauri/src/logs.rs` escribe todos los archivos: cola acotada y un hilo propio, rotación por día y por
  5 MB, y limpieza de 7 días o 50 MB. La limpieza solo borra `nexspace-*.jsonl` de su carpeta.
  - Pasa todos los textos por `scrub` (quita rutas y correos) y los recorta.
  - Registra `host.start` y `host.exit`, el fallo de arranque y la parada del agente de la barra.
- **NexCore y el agente.** Su stderr pasa por el host: se conserva en `core.log` y `taskbar.log` (las pruebas los leen)
  y se añade una copia con nivel. El rastro de primer plano del agente es `debug`: solo se escribe con
  `NEXSPACE_LOG=debug`, o más adelante con «Registro detallado».
- **Interfaz.** `src/ui/report.ts` envía al comando `log` los errores de JavaScript, las promesas rechazadas y los
  fallos de módulos de NexDock.
  - Se envía tipo, mensaje corto y `archivo.js:línea:columna`.
  - El mismo error se repite como mucho una vez cada 5 s; el host admite 20 líneas cada 10 s por ventana.

| Prueba | Resultado |
|---|---|
| Rust `logs::tests`: 9 pruebas (hora UTC, `scrub`, recortes, rotación, limpieza que no toca otros archivos, clasificación de líneas, límites por ventana, escritura con cola) | PASS; `cargo test` 60/60 |
| `src/engine/report.test.ts` (sitio del código y mensaje corto) | PASS; `npm test` 136/136 |
| Banco Liquid Glass | PASS, 750/750 |
| Piloto real, compilación `4c269614-e703e942…`: arranque | PASS. Se crea `evidence/nexspace-20261216.jsonl` con `host.start` |
| Piloto real: errores forzados en NexDock (CDP) | PASS. Un `TypeError` con una ruta de prueba quedó como `<ruta>`; ráfaga de 31 errores → 20 líneas (límite) |
| Piloto real: `taskbar.log` | PASS. Sigue recibiendo el rastro a través del host; ese rastro no entra en el registro común sin modo detallado |
| Fallo real de NexCore o del agente reflejado en el registro común | NOT_TESTED: no se forzó ningún fallo nativo |
| Beta instalada (`logs` de la carpeta de datos) | NOT_TESTED: no se instaló nada |
| Coste de CPU y memoria | NOT_TESTED: falta medir con `Measure-Beta2.mjs` y `pilot_probe.py memory` |

## R2 · Lo hecho y su evidencia (2026-12-16)

La pestaña **Registros** está en el Espacio de trabajo.
- **Lectura.** Al abrir lee las últimas 3000 líneas de los archivos y después, cada segundo, solo las nuevas de esta
  ejecución. Estas salen de la memoria del host: las 5000 últimas, cada una con su número `n`.
  - Las líneas no se repiten.
  - Si se perdió alguna de la memoria, se vuelve a leer el archivo.
  - Con la ventana oculta no se lee nada.
- **Filtros.** Por nivel (con su cuenta), por parte (Ventanas, NexCore, Barra, Interfaz) y por texto. El texto no
  distingue acentos ni mayúsculas y busca también en los datos.
- **Pausa.** «Pausar» congela la lista y cuenta las líneas que esperan; «Reanudar» las añade. Quien lee líneas antiguas
  no pierde el sitio cuando llegan nuevas.
- **Lista.** Es virtual (filas fijas de 30 px) y tiene el rol `listbox`. Se maneja con flechas, RePág/AvPág,
  Inicio/Fin y Esc; Ctrl+C copia la línea elegida. El detalle muestra todos los campos de la línea.
- **Botones.**
  - «Copiar lo visible»: hasta 2000 líneas.
  - «Abrir carpeta»: el Explorador, en la carpeta de registros.
  - «Registro detallado»: 30 minutos; el host admite como máximo 60.
- **Comandos.** `logs_read`, `logs_verbose` y `logs_folder` solo los acepta la ventana del Espacio de trabajo.
- **Tamaño de la ventana.** Por debajo de 780 px el detalle pasa debajo de la lista. Si la lista es estrecha, se
  ocultan primero la columna Parte y después Evento.

| Prueba | Resultado |
|---|---|
| `src/engine/logs.test.ts` (lectura, filtros, sin repetidos, límite, texto copiado) | PASS; `npm test` 137/137 |
| Rust: lectura del final de los archivos en orden de día y parte, y líneas nuevas desde memoria | PASS; `cargo test` 61/61 |
| Banco `registros-regressions.mjs`: 23 comprobaciones con 2400 líneas simuladas (lista virtual, en vivo, posición al llegar líneas, pausa, filtros, teclado, Ctrl+C, modo detallado, carpeta, nombres accesibles, 720 px y ventana estrecha) | PASS |
| Banco completo (incluye el recuento de pestañas de la bienvenida, que pasa de 6 a 7) | PASS, 773/773 |
| Piloto real, compilación `4c269614-65c73a4d…`: la pestaña lee `host.start`, y un error forzado en NexDock aparece en vivo con su detalle | PASS. Captura (720 × 600): `docs/reports/mockups-reproductor/captura-piloto-registros.png` |
| «Abrir carpeta» en el piloto real (abre el Explorador) | NOT_TESTED: no se pulsó para no abrir ventanas en tu escritorio |
| Lector de pantalla real (Narrador) | NOT_TESTED |
| Colores forzados y movimiento reducido en la pestaña | NOT_TESTED en el piloto. Hay reglas `forced-colors` en `logs.css` |

## R3 · Lo hecho y su evidencia (2026-12-16)

**Registros › Informar de un problema** tiene tres pasos.
1. **Qué pasó y cuándo.** Un campo de texto de hasta 4000 caracteres, que va tal cual, y la hora: hace unos minutos,
   hace un cuarto de hora, hace una hora u otra hora.
2. **Vista previa** de los cuatro archivos, cada uno desplegable con su contenido exacto.
   - El registro de 10 minutos antes y después.
   - El sistema: versión y compilación de NexSpace, compilación de Windows, transparencia, contraste alto, versión de
     WebView2, y tamaño y escala de cada monitor.
   - Los ajustes.
   - La descripción.
3. **«Crear paquete…».** Se elige la carpeta y se escribe un `.zip` con `LEEME.txt`, `descripcion.txt`,
   `sistema.json`, `ajustes.json` y `registro.jsonl`. Después, «Mostrar en el Explorador» lo señala.

Garantías:
- **Lo que se escribe es lo que se vio.** El host guarda la vista previa bajo una clave; si caduca, pide repetirla.
- **No se sobrescribe nada:** si el nombre existe, se añade `-2`, `-3`…
- **No se envía nada.**
- **Ajustes sin datos personales.** `settingsSummary` usa una lista de campos permitidos. Las apps ancladas y la
  carpeta de letras solo aparecen como número y como sí/no; el acento propio, como sí/no; nunca nombres de
  contenedores ni de perfiles. Además, el host vuelve a pasar los ajustes por `scrub`.
- **Sin dependencias nuevas:** el `.zip` se escribe sin compresión con código propio (CRC-32 y nombres UTF-8).

| Prueba | Resultado |
|---|---|
| Rust `report::tests`: CRC-32 de referencia, `.zip` leído de vuelta, franja horaria, contenido y nombre libre | PASS; `cargo test` 64/64 |
| Lector independiente: Python `zipfile` abre el `.zip` de la prueba (`testzip` sin errores, tildes en nombre y contenido) | PASS |
| `src/engine/diagnostics.test.ts`: los ajustes no llevan rutas, nombres, colores ni ids de contenedores | PASS; `npm test` 138/138 |
| Banco `registros-regressions.mjs`: 12 comprobaciones R3 (formulario con etiquetas, «Otra hora», franja de ±10 min, ajustes sin rutas, 4 archivos, descripción tal cual, mismo token al crear, Explorador, nombres accesibles, volver, selector cancelado) | PASS |
| Banco completo | PASS, 784/784 |
| Piloto real, compilación `4c269614-0f2ff6c3…`: vista previa con datos reales (2 líneas de la franja, con un error forzado; Windows 26300, WebView2 159, 2 monitores) | PASS. Captura: `docs/reports/mockups-reproductor/captura-piloto-informe.png` |
| Crear el paquete en el piloto real (selector de carpeta nativo) y «Mostrar en el Explorador», compilación `4c269614-0f2ff6c3…` | PASS: evidencia manual informada por la persona usuaria (2026-12-16) |
| Captura opcional de las ventanas de NexSpace | No implementada: pendiente de decidir si se quiere |

## Decisiones pendientes

1. Aprobar el formato JSONL común y que el host sea el único que escribe el archivo.
2. Retención: 7 días o 50 MB (o cambiar las cifras).
3. Si la pestaña va en el Espacio de trabajo (propuesto) o en una ventana propia.
4. Si R4 (enviar desde la app) entra o queda fuera de la v1.
