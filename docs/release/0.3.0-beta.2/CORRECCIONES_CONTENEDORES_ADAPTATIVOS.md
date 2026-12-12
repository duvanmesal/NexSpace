# Modo Adaptativo, páginas y separación de contenedores · 2026-12-09

Build de laboratorio `2f74afb4-7521e7d6d38c4a0fa61d97521155ae0a`, sin commits ni publicación.
Evidencia: `artifacts/tauri-nexcore/evidence/beta2-contenedores-2026-12-09/`.

## Causa
El alto guardado del contenedor era su tope de crecimiento. Mover un contenedor adaptativo guardaba como tope el alto
de sus filas actuales. Reproducido en la build anterior: tope 340 → 220 px al moverlo; el quinto elemento lo dejó en
220 px con «1 / 2» y 62 px encima del contenedor de abajo. Ningún código separaba contenedores.

## Reglas
- El panel pide el alto que muestra todo en una página; el host responde con el que da la pantalla. Pagina solo si es
  menor. Añadir, quitar y redimensionar usan la misma petición (`Panel.tsx`, `floating.rs::fit`).
- Los contenedores de una columna guardan 16 px. El que crece empuja hacia abajo en cadena; al final de la pantalla,
  la cadena sube. Al encoger, los empujados vuelven (`spacing.rs`).
- Si la columna se llena, quien no cabe pasa al hueco libre más cercano. Los contenedores de más de media pantalla
  ceden antes filas, y ahí aparecen las páginas.
- Los bloqueados no se mueven ni se tapan. Sin hueco, el panel lo avisa.
- Un contenedor bloqueado conserva su alto, con un mínimo de 220 px (regla existente de NexCore).

## Pruebas
| Prueba | Resultado |
|---|---|
| `bench/Test-ContainerFlow.mjs`, app real (41) | PASS |
| Redimensionar en modo Personalizado, con empuje | PASS |
| Arnés 405/405 · TS 107/107 · Rust 46/46 | PASS |
| Reinicio, ocultar y mostrar, dos monitores | PASS |
| Companion «Apartarse» (10) | PASS |
| Arrastre con el ratón, soltar archivos desde el Explorador, cambio de perfil, «Recuperar ventanas», aviso de falta de espacio | NOT_TESTED |
| Escalas DPI distintas (los dos monitores están al 100 %) | NOT_TESTED |
