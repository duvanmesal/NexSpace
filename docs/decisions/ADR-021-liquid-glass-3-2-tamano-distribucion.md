# ADR-021 · Liquid Glass 3.2: modos de tamaño, distribución del escritorio y zonas de NexDock

- Estado: aceptada para el piloto (pendiente de la aceptación humana de la fase)
- Fecha: 2026-12-06
- Rama: `experiment/tauri-nexcore`

## Contexto

Liquid Glass 3.2 pide tres cosas:

- contenedores que se adapten a su contenido sin saltos;
- una distribución automática de las ventanas que no pise NexDock ni a los contenedores bloqueados;
- dejar preparada la geometría de NexDock para una futura barra de tareas, sin enumerar ventanas ajenas, sin AppBar y sin tocar Explorer.

Todo ello sin migraciones de SQLite y sin reemplazar el orden ni los tamaños que el usuario ya eligió.

## Decisión

### 1. Tres modos de tamaño

Los modos son **Uniforme**, **Adaptativo** y **Personalizado** (el predeterminado).

- Se guardan en el documento de apariencia (`Look.sizing` y `Look.frame`), así que no hace falta migración.
- Se aplican al momento desde **Organizar › Contenedores**, no desde el borrador de Apariencia.
- Los perfiles visuales no los incluyen.

**Uniforme** impone una clase de tamaño al reconciliar en el host:

| Clase | Tamaño |
|---|---|
| Compacto | 336×272 |
| Estándar | 400×288 |
| Grande | 488×376 |

En este modo se oculta el tirador de redimensionado. Los contenedores bloqueados conservan su tamaño.

**Personalizado** usa el tamaño guardado de cada contenedor. El tamaño estándar nuevo pasa a 400×288: lo usan la semilla de demostración y `ContainerGeometry.StandardWidth/Height`.

### 2. Política adaptativa

La interfaz calcula el alto necesario y el host lo aplica sin guardarlo.

- **Cálculo** (`fitHeight`): cabecera más filas ocupadas más paginador, con un mínimo de 132 px lógicos y sin pasar nunca del alto guardado.
- **Aplicación**: el host fija la esquina superior izquierda y guarda el alto ajustado solo en memoria (`Runtime.fitted`). Las reconciliaciones posteriores lo respetan.

En estos casos se usa el alto completo:

- más de una página, para que cambiar de página nunca cambie el alto;
- contenedor vacío;
- búsqueda abierta;
- contenedor bloqueado;
- contenedor contraído.

La capacidad de cada página se calcula siempre con el alto completo, así que la paginación es estable.

### 3. Distribución del escritorio

`src/engine/arrange.ts` contiene una función pura determinista (`planArrangement`) que solo mueve esquinas. Reglas:

- Columnas alternas en los bordes izquierdo y derecho, dejando libre el centro (como en la referencia del Concepto C).
- Márgenes de 20 px y separación de 16 px, escalados por monitor.
- La franja de NexDock queda reservada en el borde donde está, sea horizontal o vertical.
- Los contenedores bloqueados son obstáculos y no se mueven.
- Cada contenedor se queda en su monitor.
- Se conserva el orden de lectura, y distribuir un escritorio ya distribuido no cambia nada.
- Lo que no cabe se escalona y se informa.

Nunca cambia tamaños ni mueve elementos entre contenedores.

Para el usuario:

- Siempre hay **vista previa** (antes y después) antes de aplicar.
- **Deshacer última distribución** guarda las posiciones anteriores en `localStorage`, que comparten todas las ventanas del piloto.
- El organizador avisa cuando NexDock tapa un contenedor.

El host expone dos operaciones:

- `layout{op:"geometry"}`: monitores, área de trabajo, NexDock y contenedores;
- `layout{op:"arrange", moves}`: ignora los contenedores bloqueados, ajusta cada uno al área de trabajo y guarda la posición.

### 4. Preparación de NexDock

- La geometría queda en una función pura (`dock_frame`) con pruebas para la disposición horizontal y la vertical.
- La interfaz declara zonas fijas (`system`, `pinned`, `tasks`, `status`). `tasks` y `status` están reservadas, ocultas y vacías.
- **No** se enumeran ventanas externas, **no** se registra una AppBar y **no** se toca Explorer.

## Consecuencias

- El modo adaptativo no deja huella en SQLite: si se desactiva, cada contenedor vuelve a su alto guardado.
- La distribución solo es tan buena como la geometría que informa el host. Con DPI mixto o varios monitores está calculada, pero no validada (NOT_TESTED).
- Las miniaturas de archivos siguen fuera del alcance. `ShellIcons` usa `IconOnly` a propósito, por privacidad y rendimiento.
- La validación está en `docs/liquid-glass/fase-lg32/README.md`.
