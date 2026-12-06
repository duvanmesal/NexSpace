# Informes PDF de cierre de fase

Convención permanente del proyecto, vigente desde Liquid Glass 3.1 (2026-12-06).

## Cuándo se genera un informe

Cada fase importante termina con un informe PDF de resumen. No se genera uno tras cada cambio pequeño: solo al cerrar una fase o cuando se pida expresamente.

El informe es un entregable adicional. No sustituye a la implementación, a las pruebas ni a las capturas originales, que siguen en `docs/<área>/<fase>/`.

## Orden de cierre

1. Terminar la implementación.
2. Ejecutar las pruebas y anotar PASS, FAIL, BLOCKED o NOT_TESTED.
3. Recopilar las evidencias: capturas reales y mediciones.
4. Generar el PDF.
5. Verificar el archivo: que exista, que sea un PDF válido, cuántas páginas tiene y que todas se rendericen sin texto cortado.
6. Indicar su ruta completa en la entrega.

## Ubicación y nombre

`docs/reports/NexSpace_<Fase>_Resumen.pdf`, por ejemplo `docs/reports/NexSpace_Liquid_Glass_3.1_Resumen.pdf`.

Junto al PDF se guarda el código fuente que lo genera (`<mismo nombre>.html`), para poder regenerarlo y revisarlo.

## Contenido obligatorio

1. **Portada.** NexSpace, fase y versión, fecha, rama, commits y estado (COMPLETADA, PARCIAL o BLOQUEADA).
2. **Resumen ejecutivo.** Objetivo, qué se consiguió realmente, qué cambia para el usuario y qué queda pendiente.
3. **Funcionalidades.** Una descripción breve de cada una, su diferencia con la versión anterior y su estado.
4. **Evidencia visual.**
   - Usar capturas reales y comparaciones antes/después.
   - Identificar cada captura sintética o del arnés como tal.
   - No presentar nunca un mockup como si fuera una captura.
5. **Pruebas.** Para cada suite: nombre, resultado, pruebas pendientes y defectos encontrados y corregidos.
6. **Rendimiento.** Memoria, CPU y arranque, comparados con la versión anterior cuando la medición sea válida (misma metodología).
7. **Problemas y limitaciones.** Defectos conocidos, bloqueos, restricciones técnicas y riesgos.
8. **Estado de Git.** Commits, rama, estado del push y archivos importantes.
9. **Siguientes pasos.** Como máximo cinco, ordenados por impacto.

## Formato

- En español, entre 4 y 8 páginas, A4.
- Tipografía y jerarquía claras, tablas legibles y capturas bien distribuidas.
- Sin páginas vacías ni texto cortado.
- Rutas relativas a las evidencias del repositorio.
- No incluir datos personales, credenciales, rutas de otros usuarios ni capturas de conversaciones.
- La ilustración `assets/references/original/escritorio_original.png` contiene datos personales y no se incluye.

## Generación

Se escribe un HTML autónomo con las capturas embebidas y se imprime a PDF con Edge sin interfaz:

```powershell
msedge --headless --print-to-pdf=<pdf> --no-pdf-header-footer <html>
```

Después se comprueba con un lector de PDF: el número de páginas y el renderizado de cada una.
