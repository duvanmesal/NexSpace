# Propuesta · NexDock Companion no debe tapar las aplicaciones

Estado: **IMPLEMENTADA (2026-12-09) en el laboratorio, opción «Apartarse» por defecto.** Ver `CORRECCIONES_SEIS_PROBLEMAS.md` §1 para el diseño final, la evidencia y lo pendiente (WhatsApp real, gesto físico y multimonitor siguen `NOT_TESTED`). Este documento conserva el análisis original.
Fecha: 2026-12-08 · Rama `experiment/tauri-nexcore` · HEAD `2f74afb`.

## 1. Problema

Con NexDock en modo Companion, una aplicación maximizada (el caso reportado es WhatsApp) queda con su parte inferior —el campo de escritura— debajo de NexDock. El usuario no puede escribir cómodamente.

Nota: la captura mencionada en la petición no llegó a esta sesión. El análisis se basa en la descripción y en el código; la reproducción visual con WhatsApp queda `NOT_TESTED`.

## 2. Causa (inspección del código, no prueba en pantalla)

| Factor | Qué hace hoy | Fuente |
|---|---|---|
| Nivel superior | Companion vive en la capa *topmost* siempre, salvo que haya una ventana **a pantalla completa en su monitor**. | `src-tauri/src/visibility.rs` (`layer`, `decide`) |
| Maximizada ≠ pantalla completa | El agente distingue maximizada de pantalla completa (`!(zoomed && caption)`). Una ventana maximizada con barra de título, como WhatsApp, **no** hace ceder a NexDock. | `core/TaskbarAgent.cs` (`FullScreen.Classify`) |
| Posición y tamaño | La barra se coloca dentro del **área de trabajo** del monitor, pegada al borde inferior, de 48–96 px más un margen de 10 px para la sombra. Ese es exactamente el espacio donde las aplicaciones maximizadas ponen su campo de texto, sus botones de envío o su barra de estado. | `src-tauri/src/taskbar.rs` (cálculo del marco) |
| Reserva de espacio | Existe «Reservar espacio en el escritorio (experimental)» (AppBar con `SHAppBarMessage`), pero está **desactivada por defecto**. Sin reserva, Windows no sabe que ese borde está ocupado y maximiza las ventanas por encima de él. | `src/engine/taskbar.ts` (`reserve: false`), `core/TaskbarAgent.cs` (`AppBar`) |
| Monitor | Solo afecta al monitor donde está NexDock. En los demás monitores no hay superposición. | `visibility.rs` (`same_monitor`) |

Conclusión: el problema no es exclusivo de WhatsApp. Afecta a cualquier aplicación **maximizada** en el monitor de NexDock que tenga controles cerca del borde inferior:

- campos de mensaje en Teams, Discord, Telegram o Slack;
- barras de estado y pestañas de hoja en Excel;
- la consola y la barra de estado de VS Code;
- controles de reproducción de vídeo, y diálogos con botones Aceptar/Cancelar abajo.

Las ventanas **no maximizadas** también pueden quedar debajo si el usuario las arrastra a esa franja.

## 3. Opciones comparadas

| Opción | Cómo funciona | Ventajas | Riesgos y límites |
|---|---|---|---|
| A. Reservar espacio (AppBar) por defecto | Windows resta la franja de NexDock del área de trabajo; las ventanas maximizadas terminan encima de la barra. | Nada queda tapado; NexDock siempre visible; es lo que hace la barra nativa. | Pierdes 64–96 px de altura útil siempre. Hoy es experimental. Interacción con la barra nativa en el mismo borde (Windows apila ambas). Con varios monitores, cada cambio de DPI o de resolución hay que reservarlo de nuevo. Un cierre forzado deja el área reducida hasta que Windows la recalcule. Algunas aplicaciones ignoran el área de trabajo (juegos *borderless*). |
| B. Ocultar automáticamente cuando hay una ventana maximizada activa en su monitor | El agente ya calcula `IsZoomed` y el monitor de la ventana activa; bastaría con tratar «maximizada activa» igual que «pantalla completa», con una política propia. | No consume espacio; reutiliza el mecanismo probado de pantalla completa; sin AppBar. | Sin acceso visible a NexDock mientras trabajas maximizado: hace falta un modo de volver a mostrarlo (ver C). Riesgo de parpadeo al cambiar rápido entre ventanas, mitigable con un pequeño retardo. |
| C. Mostrar temporalmente: borde, tecla o bandeja | NexDock oculto vuelve al llevar el puntero al borde inferior (zona de 2 px durante ~300 ms), con un atajo de teclado o desde la bandeja; se vuelve a ocultar al salir de él. | Acceso rápido sin ocupar espacio; complementa a B. | La zona del borde debe ser una ventana mínima transparente propia o un *hook* de ratón; si coincide con la barra nativa en ocultación automática, ambas compiten por el mismo borde. |
| D. Bajar NexDock a la capa normal con ventanas maximizadas («Mantener») | Igual que «Mantener» en pantalla completa: la ventana activa lo cubre. | Cambio mínimo. | NexDock queda escondido detrás sin forma evidente de recuperarlo; contradice la idea de barra de tareas. |
| E. Desplazar o encoger NexDock | Moverlo a un lateral o reducir su altura. | Sencillo. | No resuelve: siempre habrá controles en algún borde. |

## 4. Recomendación

**B + C como comportamiento por defecto de Companion, y A como ajuste opcional** (ya existe, desactivado).

### Cómo se mostraría y ocultaría

1. NexDock sigue en la capa superior mientras la ventana activa de su monitor no esté maximizada ni a pantalla completa. Esto no cambia respecto a hoy.
2. Cuando la ventana **activa** de su monitor está **maximizada**, NexDock se oculta con una transición corta, unos 120 ms (desactivada con movimiento reducido).
   - El cambio se aplica solo cuando el estado lleva unos 250 ms estable, para no parpadear al alternar ventanas.
3. Al activar otra ventana no maximizada, restaurar o minimizar la maximizada, o pasar al escritorio, NexDock reaparece.

### Cómo volver a acceder rápidamente

- **Borde:** llevar el puntero al borde inferior de ese monitor y esperar unos 300 ms lo muestra encima, sin cambiar la ventana activa. Se oculta al salir de NexDock o al hacer clic en la aplicación.
- **Tecla:** el atajo de recuperación existente (o uno nuevo configurable) lo muestra hasta que se pulse Escape o se haga clic fuera.
- **Bandeja:** «Mostrar NexDock» queda como alternativa accesible para quien no use el ratón.

### Qué ocurriría

| Situación | Resultado |
|---|---|
| WhatsApp maximizado en el monitor de NexDock | NexDock se oculta; el campo de escritura queda libre. Para abrir otra aplicación, borde o tecla. |
| WhatsApp en ventana normal | NexDock visible. Si el usuario pone la ventana sobre la franja, queda debajo como hoy (los ajustes A o «Mantener» cubren ese caso). |
| Otras ventanas maximizadas (Excel, VS Code, Teams, navegador) | Mismo comportamiento que WhatsApp. |
| Pantalla completa (vídeo, F11, juego) | Sin cambios: se respeta «Ocultar» o «Mantener» como hoy. |
| Varios monitores | Solo cuenta la ventana activa **del monitor de NexDock**. Una maximizada en otro monitor no lo oculta (misma regla `same_monitor` que la pantalla completa). |
| Modo clásico | Sin cambios: ya es una ventana normal que se deja cubrir. |
| Barra nativa de Windows | No se toca su configuración ni su visibilidad. |

### Ajustes opcionales (Apariencia › NexDock)

- **«Con una aplicación maximizada»:** *Ocultar* (por defecto) · *Mantener visible* (comportamiento actual) · *Reservar espacio* (activa A).
- **«Mostrar al tocar el borde inferior»:** sí (por defecto) o no, con retardo configurable de 150 a 800 ms.
- **«Atajo para mostrar NexDock»:** reutiliza el atajo de recuperación.
- Se mantiene **«Con una aplicación a pantalla completa»** (*Ocultar* / *Mantener*).

### Riesgos y límites

- Algunas aplicaciones simulan la maximización sin `WS_MAXIMIZE`, porque dibujan su propio marco. Para ellas haría falta además una regla geométrica: la ventana ocupa todo el área de trabajo. Hay que medirlo con Electron (WhatsApp, Teams, Discord), Chromium y UWP/WinUI.
- Si la barra nativa está en ocultación automática en el mismo borde, el gesto de borde puede mostrar las dos. Una alternativa es un margen de 2 px por encima del borde; sin prueba física no hay garantía.
- Las ventanas de diálogo de una aplicación maximizada pueden recibir el foco: hay que decidir si cuentan como «maximizada activa». Se propone usar la ventana raíz propietaria (`GA_ROOTOWNER`).
- Lectores de pantalla: ocultar NexDock no debe dejar el foco en una ventana invisible. El atajo y la bandeja deben anunciar el cambio.
- Rendimiento: debe seguir basado en eventos del agente (primer plano, cambio de ubicación de la ventana activa), sin temporizadores de sondeo.

### Pruebas necesarias antes de aceptar

1. **Unitarias** (`visibility.rs`, `TaskbarAgent.Classify`): maximizada, maximizada sin marco, pantalla completa, otro monitor, diálogo de una ventana maximizada, estado estable o cambiante.
2. **Piloto aislado** (`bench/Test-DockVisibility.py` ampliado) con ventanas de prueba maximizadas y restauradas en ambos monitores, midiendo el tiempo hasta ocultar y mostrar.
3. **Manuales (`NOT_TESTED` hasta hacerlas):**
   - WhatsApp, Teams o Discord, Excel y VS Code maximizados: comprobar que sus controles inferiores quedan accesibles;
   - gesto de borde con ratón físico;
   - atajo y bandeja;
   - DPI mixto y dos monitores;
   - barra nativa visible y en ocultación automática;
   - lector de pantalla (Narrador).
4. **Reserva de espacio (A):** activar, cerrar NexSpace normalmente y de forma forzada, y comprobar que el área de trabajo se recupera. Todo ello en un usuario de Windows de prueba.

## 5. Mientras tanto (sin cambios de código)

Quien necesite trabajar ya con WhatsApp maximizado puede activar en Apariencia › NexDock la opción **«Reservar espacio en el escritorio (experimental)»**. Las ventanas maximizadas terminarán encima de la barra. Está documentada como experimental y no se ha validado en este ciclo con varios monitores (`NOT_TESTED`).
