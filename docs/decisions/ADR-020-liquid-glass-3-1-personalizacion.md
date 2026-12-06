# ADR-020 · Liquid Glass 3.1: documento de apariencia, estilos y borrador

- Estado: aceptada para el piloto (pendiente de la aceptación humana de la fase)
- Fecha: 2026-12-05
- Rama: `experiment/tauri-nexcore` (commits locales)

## Contexto

Liquid Glass 3.1 pide cinco estilos, una personalización amplia, herencia por contenedor, apariencia propia de NexDock y perfiles visuales, sin crear un segundo sistema de configuración y sin guardar en SQLite con cada movimiento de un deslizador.

## Decisión

1. **Un solo campo persistido.** La apariencia es un documento JSON versionado (`Look`, `v: 1`) guardado en `UiPreferences.Look` mediante el flujo existente `setUi`, Rust, C# y SQLite.
   - TypeScript (`src/engine/look.ts`) es dueño del esquema y lo repara al leerlo.
   - C# solo comprueba los límites: objeto JSON, ≤ 60 000 caracteres y profundidad ≤ 8.
2. **Herencia por diferencias.** Global, luego contenedor (por id) o dock, y de ahí el valor efectivo. Las anulaciones guardan solo lo que difiere y un contenedor puede volver a la configuración global.
3. **Tokens calculados.** Un motor puro calcula todas las variables CSS. Se aplican en línea sobre `:root` o sobre la vista previa, junto con atributos `data-*`.
   - Bajo colores forzados se retiran.
   - La reducción de movimiento de Windows siempre gana.
4. **La legibilidad manda sobre la transparencia.**
   - La opacidad mínima se calcula frente al peor fondo, incluido el velo del reflejo.
   - Si el usuario pide menos, se compensa y se le avisa, pero su valor queda guardado.
5. **Borrador en el organizador.** Solo **Aplicar** escribe. Cancelar descarta, y cerrar con cambios pendientes pide confirmación.
   - Excepciones: la geometría de NexDock y los atajos se aplican al momento, porque los gestiona el host.
6. **Acento de Windows** de solo lectura: `HKCU\Software\Microsoft\Windows\DWM\AccentColor`. No se escribe en el registro ni se cambia ninguna preferencia global.

## Consecuencias

- Agregar opciones no exige migraciones de SQLite; las versiones futuras del documento se ignoran de forma segura.
- Los estilos se distinguen sobre todo por su luz, borde, cabecera y controles, porque la opacidad está acotada por el contraste.
- La validación de la fase es la de `docs/liquid-glass/fase-lg31/README.md`. Las capturas del piloto nativo y la medición de rendimiento del piloto están pendientes.
