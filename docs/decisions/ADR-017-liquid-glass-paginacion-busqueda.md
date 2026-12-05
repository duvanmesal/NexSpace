# ADR-017 · Interfaz Liquid Glass, paginación virtual, búsqueda y organización

**Estado** · Implementada en `experiment/tauri-nexcore`. Aceptación humana de la parte visual y del arrastre físico pendiente.

## Contexto
La beta `0.2.0-beta.1` tenía tamaños de contenedor heterogéneos, una cuadrícula fija y sin búsqueda ni ordenación. Cada ventana (contenedor, NexDock, organizador) es una ventana WebView2 transparente. Una ventana transparente **no puede desenfocar el escritorio** que hay detrás, de modo que el desenfoque real (`backdrop-filter`) solo es posible en superficies internas (menús, hojas, avisos).

## Decisiones
1. **Material «vidrio» sin desenfoque del escritorio.** Base translúcida (alfa .82), borde luminoso, brillo superior y degradado discreto. El contraste se verifica en el peor caso (fondo blanco) con pruebas automáticas. Materiales: `glass`, `reinforced`, `solid` y `system` («Seguir a Windows»: respeta *prefers-reduced-transparency*). Las superficies flotantes (menús, hoja de vista previa, avisos) usan `--nx-float`, casi opaco.
2. **Tokens únicos** (`src/ui/tokens.css`) para radios, espaciado, tipografía, elevación, transparencias, acento y animación. Los componentes (`src/ui/nexglass.css`) solo consumen tokens. El CSS anterior queda aislado en `legacy.css` bajo `:root:not(.nx-app)`.
3. **Paginación como proyección.** La capacidad se calcula en TypeScript (`engine/layout.ts`) con el área medida en píxeles lógicos (independiente del DPI) y la densidad elegida. NexCore solo recibe `offset/limit`; **no hay páginas persistidas ni referencias duplicadas, y no hay migración** (`user_version` sigue en 3).
4. **Búsqueda y organización en el dominio** (`ItemSearch`, `ItemOrganizer`, `ItemCatalog`), reutilizables y con pruebas. La búsqueda es AND por términos, sin acentos ni mayúsculas, con puntuación determinista y desempate por posición. La «Organización inteligente» es determinista y devuelve las reglas aplicadas.
5. **Deshacer en memoria** (por sesión, profundidad 10) en `ReorganizationService`. Reordenar solo cambia el orden de **referencias**; nunca toca los archivos reales.
6. **Preferencias de interfaz** en el JSON del espacio de trabajo (`Ui`, opcional → compatible con datos anteriores).
7. **Tamaño estándar 386×272 px lógicos**, escalado por monitor en Rust; mínimo 320×220. Acciones «Igualar tamaños» y «Restablecer estándar».
8. **Arrastrar y soltar por eventos de puntero**, porque el DnD HTML5 es interceptado por el hook nativo de archivos de la ventana.

## Fuera de alcance / sin cambios
FLOATING sigue siendo la base; DESKTOP continúa deshabilitado. No se habilita inicio con Windows ni se tocan Explorer, HWND_BOTTOM ni claves del sistema.

Ver [guía y matriz de evidencia](../liquid-glass/LIQUID_GLASS.md).
