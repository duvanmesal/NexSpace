# ADR-024 · 0.3.0-beta.2: visibilidad de NexDock, referencias importadas y paneles precalentados

- Estado: propuesta para la beta correctiva (pendiente de validación manual y de aceptación humana)
- Fecha: 2026-12-07
- Rama: `experiment/tauri-nexcore` (base `7209c1e`)
- Alcance: correcciones de la retroalimentación de 0.3.0-beta.1. No es el rediseño Liquid Glass, que sigue provisional.

## Contexto

La beta 0.3.0-beta.1 recibió cinco problemas:

1. NexDock desaparece o queda detrás al cambiar el foco entre monitores.
2. Los iconos son genéricos o incorrectos.
3. Los nombres incluyen extensiones como «.url» y «.lnk».
4. Las referencias se rompen al borrar el original del escritorio.
5. El calendario y otros controles tardan en abrirse.

El diagnóstico está en `docs/release/0.3.0-beta.2/VALIDACION.md`.

## Decisión

### 1. Política de visibilidad de NexDock

La política vive en una función pura y probada (`src-tauri/src/visibility.rs`).

| Modo | Situación | Capa |
|---|---|---|
| Clásico | siempre | ventana normal |
| Companion | sin pantalla completa en su monitor | siempre encima (topmost) |
| Companion + «Ocultar» | pantalla completa en el monitor de NexDock | oculta |
| Companion + «Mantener» | pantalla completa en el monitor de NexDock | normal, justo debajo de la ventana en primer plano |

- **Qué es pantalla completa.** Una ventana cubre todo su monitor y no es una ventana maximizada con título (`IsZoomed` + `WS_CAPTION`).
  - Se excluyen el escritorio y las barras de Windows.
  - La detección indica en qué monitor ocurre.
  - Antes, cualquier ventana maximizada contaba como pantalla completa si la barra de Windows estaba en ocultación automática, y NexDock se ocultaba en todos los monitores.
- **Solo eventos.** El agente reacciona a cambios de primer plano, minimizar o restaurar, y movimiento de la ventana en primer plano.
  - No hay temporizador.
  - `SetWindowPos(topmost)` solo se llama cuando cambia la capa.
- **Sin cambios en el sistema.** No se usa `HWND_BOTTOM` ni se modifica Explorer o la barra de Windows.
- **Reserva de espacio.** La reserva (AppBar) se hace en el monitor de NexDock, no siempre en el principal.
- **DPI.** El agente trabaja en píxeles físicos (`PER_MONITOR_AWARE_V2`), igual que el host.

### 2. Nombres visibles

- Los accesos directos (.lnk, .url, .website) se muestran sin extensión por defecto.
  - Es configurable en Apariencia › Iconos y distribución › «Extensiones en los nombres».
  - El valor se guarda en el documento de apariencia, en `look.extensions`.
- Un .exe local muestra el nombre del programa solo si su descripción de versión es fiable (`ReferenceNames.Friendly`).
  - Se rechazan las palabras genéricas, las rutas, los caracteres de control, las longitudes fuera de 2–48 y los valores sin letras.
  - Si la descripción no es fiable, se conserva el nombre de archivo.
- **Renombrar cambia solo la etiqueta.** El nombre completo del archivo sigue en la descripción emergente y en el texto para lectores de pantalla.
- Nunca se renombran archivos físicos.

### 3. Iconos

- Los tipos cuyo icono depende del propio archivo (.exe, .lnk, .url, .ico, .appref-ms, .msc, .cpl, .scr) usan el icono del Shell a su tamaño real.
  - No se ejecuta nada.
  - En las rutas de red solo se usa el icono del tipo.
- La caché se invalida por tamaño y fecha de escritura del archivo.
- Si falla, se usa un respaldo explícito: el icono del tipo y, si tampoco existe, la letra.
- **Cierre de beta.2.**
  - Icono del tipo (documentos): se pide a la lista de imágenes del sistema a 48 px (o 256 px por encima de 48) y se reduce al tamaño pedido. Antes llegaba a 32 px y se ampliaba, con pérdida de nitidez.
  - Los `.url`/`.website` se leen en un hilo STA de corta vida: el controlador de accesos de Internet de Windows solo respeta `IconFile` en STA. Desde los hilos MTA de NexCore todos los `.url` recibían una página en blanco.
- En NexDock:
  - aplicaciones empaquetadas: AUMID (`shell:AppsFolder\<AUMID>`);
  - programas Win32: icono del Shell a 64 px;
  - programas anclados sin ventana: nueva operación `icon`, validada (ruta absoluta, .exe, existe).

### 4. Referencias: «Localizar…» e «Importar a NexSpace»

- **Referencia** (modo por defecto, sin cambios): NexSpace guarda la ruta.
  - Si el original desaparece, la ficha indica «No disponible».
  - Si un acceso directo apunta a un destino que ya no existe, indica «El destino de este acceso directo ya no existe».
  - El acceso directo se lee con `IShellLink` en solo lectura, sin `Resolve`.
- **Localizar…** cambia el destino de esa referencia en ese contenedor o categoría.
  - Se conservan la etiqueta, el orden y la fecha de alta.
  - Las demás referencias al mismo archivo no se cambian.
- **Importar a NexSpace** solo se ofrece para accesos directos y documentos de hasta 25 MB, y siempre pide confirmación.
  - Copia el archivo en `<datos>\imported\<guid>\` y verifica el SHA-256.
  - Conserva la fecha de escritura y guarda `origin.json` con la ruta original y el destino del acceso directo.
  - Después apunta la referencia a la copia.
  - Si algo falla, se borra solo la carpeta nueva.
  - El original nunca se toca.
  - Se rechazan los programas, las carpetas, los recursos de red, los del sistema y los archivos que superan el límite.
  - No se promete que copiar un .lnk arregle un programa ausente: si el destino falta, la importación se rechaza.
- **Quitar** una referencia elimina solo metadatos.
- **Selector de archivos (cierre de beta.2).** «Añadir» y «Localizar…» usan un `IFileOpenDialog` propio con `FOS_NODEREFERENCELINKS`. El selector anterior (`rfd`) resolvía cada `.lnk` a su destino, así que se añadía el programa en lugar del acceso directo. Las carpetas siguen con `rfd`.
- **Copias de seguridad (cierre de beta.2).** `BetaBackup.Create` copia también `<datos>\imported\`. Cada archivo se verifica por SHA-256 y aparece en `manifest.imported`. Si una copia falla, se borra la carpeta parcial y no queda una copia incompleta.

### 5. Paneles de NexDock precalentados y ventana única para categorías (cierre de beta.2)

- El panel (calendario, búsqueda) se crea oculto una vez, en modo Companion, 1,5 s después del arranque.
- Al abrir, se reutiliza: el host entrega el contenido con `window.__nxPanel(payload)`, la página lo pinta y entonces se muestra la ventana.
- Al cerrar, se oculta en lugar de destruirse.
- Un clic que reabre el mismo panel en los 350 ms siguientes a un cierre por pérdida de foco se ignora, porque el usuario estaba cerrándolo con ese clic.
- **Categorías (L2).** Ya no se crea una WebView2 por categoría. Las categorías se dibujan en la misma ventana emergente de NexDock (`dockpanel`), que también sirve el calendario, la búsqueda y los menús.
  - Solo una de esas superficies está en pantalla a la vez, así que una sola WebView2 basta para todas.
  - El host guarda qué categoría muestra la ventana (`category_view`: perfil, categoría y número de apertura).
  - Los permisos de la página se calculan a partir de ese estado: con la categoría A abierta, la ventana solo puede actuar sobre A; sin categoría, solo tiene los permisos del panel.
  - La página recibe la categoría con `window.__nxCategory`, pinta y pide `reveal` con su número de apertura. Solo entonces el host muestra la ventana; hay una salvaguarda de 1,5 s.
  - La ventana se precalienta oculta 1,5 s después del arranque (Companion o si hay categorías).
  - Mientras está oculta, se pide a WebView2 un objetivo de memoria bajo (`ICoreWebView2_19::SetMemoryUsageTargetLevel`), y normal antes de reutilizarla. Su efecto medido es pequeño.
- **Coste medido.**
  - Una WebView2 adicional en reposo: +54,5 MB de memoria privada (+13,5 %) frente a beta.1.
  - Tras 120 ciclos de apertura y cierre: +126,5 MB privados, estables y sin tendencia al alza.
  - Memoria física (working set) tras los ciclos: +15,3 MB (+1,7 %).
  - Se descartó una ventana separada para categorías: costaba +112 MB en reposo.
- **Dependencias nuevas del host.** Fijadas a las versiones que ya estaban en el árbol de Tauri, así que `Cargo.lock` no añade paquetes: `webview2-com =0.39.1`, `windows =0.62.2` y `windows-core =0.62.2`.

## Datos y compatibilidad

- No hay cambio de esquema (`PRAGMA user_version` = 3) ni migración.
- Las referencias existentes no se modifican.
- `RetargetReference` actúa en una transacción y conserva el `added_utc` del elemento.
- Las copias importadas viven dentro de la carpeta de datos de NexSpace (`%LOCALAPPDATA%\com.duvanmesal.nexspace`), fuera de la carpeta de instalación.
  - Desde el cierre de beta.2 se incluyen en las copias de seguridad automáticas (antes de actualizar y al cambiar de versión).
  - Antes, esas copias solo contenían `floating.db`.
- Desinstalar con la opción de borrar los datos de la aplicación eliminaría también las copias importadas.

## Alternativas descartadas

- **Temporizador que reafirme `AlwaysOnTop`.** No corrige la causa, que era una detección errónea, y consume recursos.
- **Mover o copiar automáticamente los originales.** Lo prohíben las reglas de referencias.
- **Copiar programas o carpetas.** Dejarían de funcionar fuera de su ubicación o duplicarían datos sin control.
- **Una WebView2 permanente por categoría.** El coste crece con el número de categorías. Ya una sola ventana de categorías aparte costaba +112 MB en reposo.
- **Ventana de categorías separada del panel.** Era igual de rápida, pero costaba +112 MB en reposo frente a +54,5 MB con la ventana compartida.

## Pendientes

- Validación manual con juegos y aplicaciones reales en dos monitores.
- Iconos a 125 %/150 % de escala (no se cambia la escala de pantalla del usuario).
- Actualización o reinstalación real conservando las importaciones: requiere compilar el instalador, que no está autorizado.
