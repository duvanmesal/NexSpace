# ADR-036 · Las vistas comparten un proceso de WebView2 y se recuperan solas

- Estado: implementado el 2026-12-21 en la build de prueba aislada (`NexSpacePrueba.exe`, identidad
  `com.duvanmesal.nexspace.webviewtest`). La persona usuaria eligió «B por defecto con recuperación ante caídas, vigía
  de bloqueos y arranque del core con más margen». Falta su visto bueno tras probarlo.
- Rama: `experiment/tauri-nexcore`, sin confirmar.
- El aspecto no cambia: mismas ventanas, mismos dibujos. El único texto nuevo es el aviso de arranque fallido.

## Contexto

Cada ventana de NexSpace (NexDock, menú, contenedores, widgets…) tenía su propio proceso de renderizado de WebView2:
16 procesos y unos 800–885 MB de memoria privada en reposo. Las pruebas A/B del 2026-12-20 mostraron que compartir un
solo proceso de renderizado (B) ahorra unos 270 MB sin cambiar la fluidez, pero también sus riesgos:

1. Si se cae el renderizador compartido, todas las vistas quedan en blanco (en A, solo una).
2. Si una vista se bloquea en un bucle, todas se congelan, porque comparten el hilo del renderizador.
3. Independiente de A/B: si el núcleo .NET tarda más de 5 s en contestar la primera vez (Defender tras una
   actualización, inicio de sesión cargado), NexSpace se cerraba sin avisar.

## Decisión

1. **B por defecto** (`webview_process.rs`). Todas las vistas se crean con los argumentos por defecto de wry más
   `--process-per-site --renderer-process-limit=1`. Vía de escape: `NEXSPACE_WEBVIEW_PROCESS=separate` vuelve a A.
2. **Recuperación siempre activa, en A y en B** (`webview_watch.rs`, evento `ProcessFailed`):
   - renderizador caído → cada vista se recarga en su sitio (la ventana nativa es de NexSpace: posición, tamaño y
     visibilidad no cambian);
   - proceso principal de WebView2 caído → se guardan las posiciones de los widgets visibles y NexSpace se reinicia
     una vez; si el último reinicio fue hace menos de 60 s, no se reinicia otra vez (se anota como error);
   - GPU y auxiliares → WebView2 se recupera solo; se anota.
   `NEXSPACE_WEBVIEW_RECOVER=off` lo desactiva (solo para medir).
3. **Vigía de bloqueos, solo con proceso compartido.** Cada 2 s pide a cada vista que ejecute `0`. Si ninguna vista
   contesta en 6 s, termina el renderizador y la regla anterior recarga las vistas. Para no actuar sin motivo:
   - si alguna vista contestó en los últimos 6 s, el renderizador está vivo y no se toca;
   - si el hilo de ventanas de NexSpace lleva más de 4 s sin dar señales, el retraso es suyo, no del renderizador;
   - si el propio vigía durmió el doble de lo previsto (suspensión, CPU saturada), se olvida lo medido;
   - tras actuar, 15 s sin juzgar. Cada actuación queda en el registro (`webview.hung`, vistas, ms, procesos).
4. **Arranque del núcleo.** La primera petición (`startup`) tiene 30 s en vez de 5; si falla el canal (no arrancó, no
   contestó, respuesta inválida), se intenta una vez más con un núcleo nuevo. Las demás peticiones siguen en 5 s. Si
   al final falla, se muestra un aviso nativo («NexSpace no pudo iniciarse porque su núcleo no respondió. Vuelve a
   abrirla. Si sigue pasando, reinicia el equipo e inténtalo otra vez.») y NexSpace se cierra al aceptarlo. La prueba
   de humo (sin nadie delante) se sigue cerrando sin aviso.

## Medidas

Equipo de prueba, pantalla a 240 Hz, copia aislada de los datos (`NexSpace-Prueba\datos-A|B`), olas suaves sonando.

Memoria (2 rondas, 2026-12-20, `medicion\resultados.jsonl`):

| | A (uno por ventana) | B (compartido) |
|---|---|---|
| Memoria privada en reposo | 801–885 MB | 541–597 MB |
| Procesos de WebView2 | 15–16 | 6 |
| Todas las vistas listas | 2,3–3,3 s | 2,3–3,3 s |

Fallos, antes (prototipo sin recuperación, `medicion\fallos`) y ahora (`medicion\definitivo`):

| Escenario | Antes | Ahora |
|---|---|---|
| s1 · se cae el renderizador, B | 0 de 10 vistas responden; en blanco hasta reiniciar a mano | 10 de 10 en 1 s; olas a 240 fps |
| s1 · se cae el renderizador, A | 9 de 10 (la afectada en blanco) | 10 de 10 en 1 s |
| s1 · se cae la GPU, B | 10 de 10 | 10 de 10 (WebView2 se recupera solo) |
| s1c · se cae el proceso principal, B | NexSpace abierta sin ninguna vista | se reinicia sola en 0,4 s; 10 de 10 |
| s2 · una vista bloqueada 30 s, B | NexDock congelado 26–30 s | NexDock vuelve en 7,5 s; la música no se corta |
| s2 · una vista bloqueada 30 s, A | NexDock responde (0,3 s) | igual |
| s3 · carga pesada, B (2 rondas) | sin cortes | sin cortes; el vigía no actúa (0 eventos) |
| Arranque en frío (copia nueva, CPU ocupada, tibio) | arranca | arranca; en B sin ninguna variable |
| Núcleo ausente al arrancar | se cerraba sin avisar | reintenta, muestra el aviso y se cierra al aceptar |

Con la CPU al 100 %, WebView2 abrió 2 renderizadores en vez de 1: `--renderer-process-limit` es un límite orientativo.

## Validación

| Comprobación | Resultado |
|---|---|
| `cargo test` | PASS, 109 (12 nuevas: modo por defecto, acciones por fallo, sin bucle de reinicios, vigía, reintentos del núcleo) |
| `tsc`, `npm test`, `npm run build` | PASS, 191 |
| Escenarios s1, s1c, s2, s3, frío y núcleo ausente en la build de prueba | PASS, capturas en `NexSpace-Prueba\medicion\definitivo` |
| Núcleo que tarda entre 5 y 30 s en contestar | NOT_TESTED (no hay forma aislada de provocarlo; se probó el reintento con el núcleo ausente) |
| Uso real durante días en B; varias pantallas; portátil con batería | NOT_TESTED |
| Vista bloqueada en A | sin cambio: solo se anota (`render-unresponsive`); el resto sigue funcionando |
