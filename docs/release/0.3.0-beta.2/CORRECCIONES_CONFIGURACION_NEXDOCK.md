# Configuración de NexDock Taskbar · 2026-12-09

Build de laboratorio `2f74afb4-6032be9e13e54c2bbce1bcd2f7be2712` (sin commits, firma ni publicación).
Evidencia: `artifacts/tauri-nexcore/evidence/beta2-config-taskbar-2026-12-09/`.

## Causas
| Causa | Evidencia | Corrección |
|---|---|---|
| «Aplicar» vaciaba el borrador antes de releer lo guardado | App real, segundo cambio durante el guardado: 3 de 8 perdidos con la pantalla en «aplicada». Arnés: el segundo «Aplicar» restauraba el valor viejo de la primera opción | Se relee lo guardado antes de continuar y solo se retira del borrador lo enviado. Después: 0 de 8 |
| Agente de Windows detenido sin reinicio ni aviso | App real: al cerrarlo, Apartarse fallaba 2 de 2 con «aplicada»; Clásico → Barra lo recuperaba | El siguiente «Aplicar» lo reinicia y confirma su respuesta |
| «Compacta» anulaba la variante de cada módulo y la fecha | Configuración guardada de la sesión 3dc12e70 + matriz: 5 opciones sin efecto | Elegir «Completo» o la fecha pasa a «Ajustada al contenido» |
| Alt+Tab contaba como pantalla completa | App real: NexDock oculto en 12 de 24 cambios entre ventanas maximizadas | Se ignora el selector y se mira la ventana activa. Después: 0 |
| «Reservar espacio» fallaba siempre en el agente | `taskbar.log`: InvalidOperationException; área de trabajo sin cambios | Grosor enviado como entero. Área 1080 → 988 → 1080 |
| Al pasar a Clásico podía seguir «siempre encima» | 1 de 3 cambios | Se comprueba la ventana real y las pasadas van de una en una |

«Aplicada» exige ahora que NexDock pinte la configuración nueva y que el agente responda. Si no, la línea de estado
muestra el error.

## Pruebas
| Prueba | Resultado |
|---|---|
| `bench/Test-TaskbarConfig.mjs`, app real: 28 opciones A→B→A, Compacta, diseños Liquid Glass (35) | PASS |
| Apartarse/Mantener y Ocultar/Mantenerla, con ventana maximizada y a pantalla completa | PASS |
| Agente cerrado a la fuerza y recuperado al aplicar | PASS |
| Pulsar la aplicación activa: minimiza o no, según la opción | PASS |
| Persistencia tras reiniciar la sesión aislada (build anterior a los últimos arreglos de «Aplicar») | PASS |
| Companion «Apartarse» (10) | PASS |
| Arnés 403/403 · TS 106/106 · Rust 39/39 | PASS |
| Error visible cuando el agente no responde | PASS solo en el arnés |
| Dos monitores, barra vertical, otros DPI, pulsar Inicio de Windows | NOT_TESTED |
