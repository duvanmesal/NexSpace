# ADR-018 · Arrastre sin eventos nativos, activación por espera y menús adaptativos

**Estado** · Implementada en `experiment/tauri-nexcore`. Verificada con ratón físico en WebView2 (monitor primario 100 %). Aceptación humana visual pendiente.

## Contexto
La revisión visual de ADR-017 halló que el reordenamiento por arrastre no funcionaba en WebView2 real aunque pasaba en el arnés: el navegador iniciaba un arrastre HTML5 propio sobre la ficha y sustituía el flujo de punteros por `pointercancel`. Además el cambio de página durante el arrastre podía saltar varias páginas, y los menús y la vista previa no cabían en la ventana de 386×272.

## Decisiones
1. **El navegador nunca inicia su propio arrastre sobre las fichas.** Fichas e imágenes son `draggable=false`; `blockNativeDrag` cancela `dragstart` en captura salvo en campos de texto. `pointercancel` aborta el gesto sin confirmar. El gesto sigue basado en eventos de puntero porque la ventana ya posee el gancho nativo de soltar archivos.
2. **Activación por espera (`DwellGate`)**: una sola activación por entrada sobre la flecha o punto, 650 ms de espera, 450 ms de enfriamiento, sin repetición mientras el puntero sigue encima.
3. **Menús adaptativos sin agrandar ventanas.** Opciones agrupadas en submenús (raíz ≤ 6 filas), colocación pura y probada (`placeMenu`), desplazamiento interno cuando falta espacio, teclado completo y devolución del foco. La vista previa usa rejilla con lista de altura mínima y botones siempre visibles.
4. **Búsqueda global por nombre de contenedor** (`ItemSearch.ScoreName`, `LibrarySearchService.Owners`) con la misma regla de visibilidad que la búsqueda de elementos.
5. **Contraste**: velo más opaco (.88; reforzado .94) y glifos/sombras propios. **No se toca ningún ajuste de transparencia de Windows.** El desenfoque real (DWM) sigue fuera de alcance: opción experimental futura que requeriría autorización.
6. **Prueba real obligatoria para el gesto**: `bench/Test-RealWebView.mjs` usa entrada física; un arnés sintético no basta para este comportamiento.

## Consecuencias
Sin migración de esquema ni cambios en la API de NexCore, salvo `searchAll` que añade `owners`. Pendientes: DPI/multimonitor, lector de pantalla, alto contraste de Windows y rendimiento (NOT_TESTED).
