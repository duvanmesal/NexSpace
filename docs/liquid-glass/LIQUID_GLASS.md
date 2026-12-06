# NexSpace · Liquid Glass, paginación, búsqueda y organización

Rama `experiment/tauri-nexcore`. Decisión: [ADR-017](../decisions/ADR-017-liquid-glass-paginacion-busqueda.md).

> Evolución: [P0/P1](iteracion-p0-p1/README.md) ([ADR-018](../decisions/ADR-018-liquid-glass-arrastre-menus-p0-p1.md)) y
> [Liquid Glass 2.0](fase3-liquid-glass-2/README.md) ([ADR-019](../decisions/ADR-019-liquid-glass-2-materiales-nativos.md)):
> materiales nativo/cristal/reforzado/sólido/automático, `src/ui/glass2.css`, `src-tauri/src/material.rs`.
> [Liquid Glass 3.1](fase-lg31/README.md) ([ADR-020](../decisions/ADR-020-liquid-glass-3-1-personalizacion.md)): cinco estilos,
> panel Apariencia con borrador, herencia por contenedor, NexDock propio y perfiles visuales (`src/engine/look.ts`).
> [Liquid Glass 3.2](fase-lg32/README.md) ([ADR-021](../decisions/ADR-021-liquid-glass-3-2-tamano-distribucion.md)): modos de tamaño
> Uniforme/Adaptativo/Personalizado, distribución del escritorio con vista previa y deshacer (`src/engine/arrange.ts`),
> material Liquid refinado (`src/ui/glass32.css`) y geometría y zonas de NexDock preparadas para la barra de tareas.

## 1. Diagnóstico de la interfaz anterior
- Tamaños de contenedor distintos entre sí y sin acción para igualarlos.
- Cuadrícula de capacidad fija (12) sin relación con el área real, el tamaño de icono ni el DPI.
- Sin búsqueda, sin ordenación y sin forma de deshacer cambios de orden.
- Estilos propios por componente (radios, sombras y opacidades sin sistema común).
- Contraste del texto secundario insuficiente sobre fondos claros.

## 2. Sistema de diseño
| Archivo | Responsabilidad |
|---|---|
| `src/ui/tokens.css` | Tokens `--nx-*`: color, acento, radios, espaciado, tipografía, elevación, desenfoque, duraciones, materiales, movimiento reducido y colores forzados |
| `src/ui/nexglass.css` | Componentes: tarjeta, cabecera, búsqueda, cuadrícula/lista, paginador, menús, hoja, avisos, dock, organizador |
| `src/ui/appearance.ts` | Aplica material, acento y movimiento; resuelve «Automático» y el respaldo del acrílico nativo (`useAppearance`) |
| `src/ui/glass2.css` | Capa de acabado Liquid Glass 2.0 (geometría sin margen, cabecera, paginador, búsqueda, NexDock, movimiento) |
| `src/ui/primitives.tsx` | Botón, resaltado de coincidencias, estado vacío, avisos |
| `src/ui/useReorder.tsx` | Arrastre por punteros con cambio de página al mantener sobre flechas/puntos |

Materiales: **Vidrio** (por defecto), **Reforzado**, **Sólido**, **Seguir a Windows**. Sin desenfoque/transparencia/animaciones cuando el usuario lo elige o el sistema lo pide.

> Limitación: las ventanas son transparentes pero **no desenfocan el escritorio**. El desenfoque real solo existe en menús, hojas y avisos.

## 3. Funcionamiento
- **Paginación virtual**: capacidad = f(área medida, densidad, modo). Se recalcula al redimensionar; sin páginas vacías; indicador `1 / 3`; flechas, puntos, rueda, `AvPág/RePág`. Estado de página solo en sesión.
- **Mover entre páginas**: arrastrar un elemento y mantenerlo 0,55 s sobre una flecha o punto cambia de página; soltar reordena la referencia.
- **Búsqueda local**: botón de lupa o `Ctrl+F` (configurable). Filtra al escribir en todas las páginas por nombre, categoría y extensión; resalta, permite abrir o «localizar» el elemento en su posición; mensaje sin coincidencias; limpiar restaura el orden.
- **Búsqueda global**: NexDock o `Ctrl+Shift+F` (configurable). Respeta perfil activo y visibilidad; indica el contenedor; solo referencias administradas.
- **Organizar**: Manual, Nombre A–Z/Z–A, Tipo, Fecha de incorporación, Categoría, Inteligente. Siempre con vista previa, cancelar y «Deshacer última reorganización». No mueve archivos reales.
- **Tamaños**: tamaño estándar 386×272 (escala por monitor); «Igualar tamaños» (a todos o a la selección, usando una referencia) y «Restablecer estándar» en *Organizador → Contenedores*.
- **NexDock**: estados activo/abierto/fijado, tamaño de icono (32–64), vidrio coherente.
- **Apariencia** (*Organizador → Apariencia*): material, acento, tamaño de iconos, movimiento, dock y atajos.

## 4. Pruebas y resultados (2026-12-05, equipo del desarrollador)
| Verificación | Resultado | Detalle |
|---|---|---|
| `dotnet test` unitarias | PASS | 151/151 |
| `dotnet test` integración | PASS | 47/47 (incluye 1500 elementos, deshacer, persistencia, compatibilidad sin `Ui`) |
| `cargo test --locked --offline` | PASS | 8/8 (ejecutado antes en la sesión; el build posterior compila) |
| `npm test` (capacidad, páginas, color, texto, tokens/contraste) | PASS | 31/31 |
| `bench/Test-PanelMenus.mjs` (regresión de menús) | PASS | group, category, dock |
| `bench/Test-LiquidGlass.mjs` (Edge headless) | PASS | 70/70 |
| `Build-Pilot.ps1` | PASS | build verificado |
| `bench/Test-Floating.py` (contrato real del sidecar, datos temporales) | PASS | referencias, orden, geometría, reinicio, originales intactos |
| `bench/Test-Pilot-Tools.py` | PASS | 20/20 |
| `bench/Test-Core.py` | FAIL (preexistente) | usa la operación `load`, que no existe en `HEAD`; fallaba antes de este trabajo |
| Arranque de la app real con base temporal aislada | PASS | contenedores 386×272 y dock visibles; cierre limpio sin procesos residuales |
| Arrastrar y soltar físico entre páginas | NOT_TESTED | solo cubierto con eventos de puntero sintéticos en el arnés |
| DPI mixto / multimonitor con la nueva UI | NOT_TESTED | |
| Lector de pantalla / accesibilidad real | NOT_TESTED | solo nombres accesibles, foco y contraste automatizados |
| Rendimiento/memoria prolongados con la nueva UI | NOT_TESTED | |
| Actualización y desinstalación | Sin cambios | siguen sin PASS; no se repitieron |

## 5. Capturas
- `capturas/arnes/`: **arnés headless** (Edge) con fondos simulados y NexCore simulado en memoria; ilustran el diseño, no son capturas de la app real.
- Captura real de pantalla de la app (base temporal aislada): se hizo y revisó localmente, pero **no se publica** porque mostraba otras ventanas del escritorio del desarrollador. Queda NOT_TESTED como evidencia archivada; se debe repetir sobre un escritorio limpio.

## 6. Compatibilidad
Sin migración de esquema. Un espacio de trabajo anterior sin `Ui` carga con los valores por defecto. No se modifica la instalación real ni `main`.
