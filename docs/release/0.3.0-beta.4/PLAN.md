# NexSpace 0.3.0-beta.4 · Plan de la versión

Propuesta del 2026-12-18, pendiente de que la persona propietaria la acepte. Nada de esto está confirmado en git,
subido, firmado ni publicado.

## Versión

**0.3.0-beta.4**, en el mismo canal beta. Cambia bastante la aplicación, pero siguen pendientes pruebas físicas (DPI,
varias pantallas, accesibilidad), así que no se propone como 0.3.0 final.

## Qué lleva

| Parte | Decisión | Estado |
|---|---|---|
| Escritorio en cuadrícula, modo «Organizar el escritorio» y siete zonas rediseñadas | ADR-032 | Implementado |
| Organizador por secciones, con pestañas y plantillas | ADR-033 | Implementado |
| Inicio con Windows, apagado de fábrica | ADR-033 | Implementado; falta un reinicio real |
| Ventanas fuera de la barra de tareas | ADR-033 | Implementado y comprobado en Windows |
| Widgets rediseñados, con tamaños y funciones nuevas | ADR-034 | Implementado |
| Animaciones con mucho menos consumo | ADR-035 | Implementado y medido; lo que queda, en `PLAN_OPTIMIZACION.md` |

Queda fuera: secciones Imágenes y Continuar, atajo global para organizar el escritorio y mover `widgets.json` fuera de la
carpeta de registros.

## Pasos

1. **Prueba de la persona propietaria en el piloto.** Cuadrícula con el ratón, organizador y «Abrir todo» con sus apps.
   Se corrige lo que falle.
2. **Confirmar y subir** los cambios en `experiment/tauri-nexcore`, con la versión en `package.json`, `Cargo.toml` y
   `tauri.beta.conf.json`. Necesita su visto bueno.
3. **Candidato sin firma** y pruebas automáticas completas, incluida la migración desde beta.3.
4. **Instalar el candidato** y probar lo que solo se ve en la aplicación instalada:
   - encender el inicio con Windows, reiniciar el equipo y comprobar que abre NexDock y los contenedores sin molestar;
   - apagarlo en el Administrador de tareas y ver que NexSpace lo dice;
   - que las ventanas no salgan en la barra de tareas.
5. **Firmar** con `Build-SignedBeta.ps1`. La contraseña la escribe ella.
6. **Publicar** la versión y después el canal, con su aceptación en cada paso.
7. **Actualizar** desde beta.3 con el actualizador, sin instalar a mano.
8. **Informe PDF** de cierre, según `docs/reports/README.md`.

## Riesgos

- **Instalación actual.** Si sigue puesto el candidato sin firma de beta.3, el paso 7 no funcionará. Antes hay que
  instalar encima la beta.3 firmada, sin marcar la opción de borrar los datos.
- **Volver a beta.3.** Esa versión no conoce los organizadores: los mostraría como contenedores normales, con sus accesos. Tampoco
  conoce las notas múltiples: enseñaría la nota vacía.
- **Inicio con Windows.** Si la carpeta de datos no abre, no hay bucle: se anota el fallo y se avisa en Ajustes.

## Decisiones que hacen falta

1. ¿Versión 0.3.0-beta.4 con las seis partes, o separar alguna?
2. ¿Candidato primero, como en beta.3? (recomendado: es la única forma de probar el reinicio real antes de publicar)
