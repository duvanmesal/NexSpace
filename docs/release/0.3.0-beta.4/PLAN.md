# NexSpace 0.3.0-beta.4 · Plan de la versión

Propuesta del 2026-12-18. **Aceptada el 2026-12-21**: la persona propietaria aprobó confirmar los cambios y lanzar la
versión. Estado real del 2026-12-21: confirmada en git con la versión 0.3.0-beta.4; faltan el candidato, la firma y la
publicación.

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
| Proceso de dibujo compartido (~270 MB menos), recuperación ante caídas y bloqueos de WebView2, arranque del núcleo con más margen y aviso si no arranca | ADR-036 | Implementado; pruebas A/B y de fallos del 2026-12-20 |
| Acrílico solo en contenedores y Espacio de trabajo (sin recuadro gris fuera de los bordes) | — | Corregido el 2026-12-21 |

Queda fuera: secciones Imágenes y Continuar, atajo global para organizar el escritorio y mover `widgets.json` fuera de la
carpeta de registros.

## Pasos

1. **Prueba de la persona propietaria en el piloto.** Hecha: cuadrícula, organizador, widgets y la versión B de las
   vistas (2026-12-20/21). El acrílico se corrigió tras su revisión.
2. **Confirmar y subir** en `experiment/tauri-nexcore`, con la versión en `package.json`, `package-lock.json`,
   `Cargo.toml`, `Cargo.lock` y `tauri.beta.conf.json`. Confirmado el 2026-12-21 con su aprobación.
   Pruebas: tsc, TS 191/191, Rust 109/109, .NET 177 + 72, `npm run build` correcto.
3. **Candidato sin firma** y pruebas automáticas completas, incluida la migración desde beta.3. **Bloqueado**: el
   equipo no tiene Python (lo necesita `Build-Pilot.ps1` a través de `pilot_support.py`).
4. **Instalar el candidato** y probar lo que solo se ve en la aplicación instalada:
   - encender el inicio con Windows, reiniciar el equipo y comprobar que abre NexDock y los contenedores sin molestar;
   - apagarlo en el Administrador de tareas y ver que NexSpace lo dice;
   - que las ventanas no salgan en la barra de tareas;
   - que la recuperación y el aviso de arranque se comportan igual que en el piloto.
5. **Firmar** con `Build-SignedBeta.ps1`. La contraseña la escribe ella. La clave pública del repositorio coincide con
   la de su copia de las claves (id `B98DCCBD6C85A2DE`); la clave privada no está en `%USERPROFILE%\.nexspace-keys\`,
   así que hay que indicar `-KeyPath` o colocarla allí.
6. **Publicar** la versión y después el canal, con su aceptación en cada paso. `gh` no está instalado: el borrador se
   crea desde el navegador o se instala `gh` antes.
7. **Actualizar** desde beta.3 con el actualizador, sin instalar a mano.
8. **Informe PDF** de cierre, según `docs/reports/README.md`.

## Riesgos

- **Instalación actual.** Si sigue puesto el candidato sin firma de beta.3, el paso 7 no funcionará. Antes hay que
  instalar encima la beta.3 firmada, sin marcar la opción de borrar los datos.
- **Volver a beta.3.** Esa versión no conoce los organizadores: los mostraría como contenedores normales, con sus accesos. Tampoco
  conoce las notas múltiples: enseñaría la nota vacía.
- **Inicio con Windows.** Si la carpeta de datos no abre, no hay bucle: se anota el fallo y se avisa en Ajustes.
- **Proceso compartido.** Si se cae, se caen todas las vistas a la vez; la recuperación de ADR-036 lo cubre, y
  `NEXSPACE_WEBVIEW_PROCESS=separate` vuelve al modo anterior.

## Decisiones

1. Versión 0.3.0-beta.4 con todas las partes: **aceptada** (2026-12-21).
2. Candidato primero, como en beta.3: sigue siendo lo recomendado antes de firmar.
