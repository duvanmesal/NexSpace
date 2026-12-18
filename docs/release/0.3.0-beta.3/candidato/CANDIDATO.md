# NexSpace 0.3.0-beta.3 · Candidato de release (2026-12-17)

Candidato interno **sin firma del actualizador: no distribuir**. La persona propietaria pidió la nueva release y eligió
«candidato primero»: probarlo a mano antes de firmar y publicar.

## Artefacto

Carpeta: `artifacts/beta/windows/releases/0.3.0-beta.3/09e28e20-211f323d/` (no se versiona y nunca se sobrescribe).

| Archivo | SHA-256 |
|---|---|
| `NexSpace_0.3.0-beta.3_x64-setup.exe` (48 690 843 bytes, NSIS por usuario) | `FC311F128B9893AC70171EB4FA8D6328CC4FDA5554762AF65CF06C4FA609148B` |
| `release-notes.md` (copia de `docs/release/notes/0.3.0-beta.3.md`) | `4DD1E59D838CD16AD0BDEFA6FD818DBF72B47EC13CF154E3F93206C1CE95DE49` |

- Versión 0.3.0-beta.3 (`package.json`, `Cargo.toml`, `tauri.beta.conf.json`) e identificador `com.duvanmesal.nexspace`.
- Commit local `09e28e2` (rama `experiment/tauri-nexcore`, **sin subir**). Build
  `09e28e20-211f323da77c4aa09642c6a5c36cd621`, generado con `Build-Pilot.ps1 -Beta` y ensamblado con
  `New-BetaRelease.ps1 -AllowUnsignedCandidate`. Estado del manifiesto: `candidate-unsigned: NO DISTRIBUIR`.
- El manifiesto marca `dirty: true` porque el árbol tiene archivos fuera del commit: mockups, informes,
  `docs/design-intelligence/`, carpetas de herramientas y archivos protegidos. Ninguno está en `src`, `src-tauri`,
  `core` ni en los proyectos .NET: el código empaquetado es exactamente el del commit.
- Authenticode: `NotSigned`. Sin firma del actualizador ni `latest.json`.

## Contenido

Notas: [0.3.0-beta.3.md](../../notes/0.3.0-beta.3.md). Decisiones: ADR-028 (NexDock vertical, un solo apartado,
reproductor), ADR-029 (estilos minimalistas, olas y Logo), ADR-030 (GIF integrado y colores del fondo), ADR-031 (widgets
serenos, widgets del escritorio y Espacio de trabajo en tres secciones) y los registros de
`docs/phase-4/PLAN_REGISTROS_Y_REPORTES.md` (R1 a R3).

## Pruebas

| Comprobación | Resultado |
|---|---|
| `tsc --noEmit` | PASS |
| `npm test` | PASS 154/154 |
| `cargo test --release` | PASS 78/78 |
| `dotnet test` UnitTests / IntegrationTests | PASS 177/177 · 62/62 |
| `bench/Test-LiquidGlass.mjs` | PASS 902/902 |
| Compilación `Build-Pilot.ps1 -Beta` | PASS |
| `bench/Test-WindowsBeta.py persistence`: paquete (288 archivos), iconos, primer arranque, perfil y referencia tras reiniciar, migración con copia de seguridad y rechazo de un esquema futuro, en carpetas temporales y sin instalar | PASS (`evidence/persistence-windows-beta.json`) |
| Hashes de la carpeta frente a `SHA256SUMS.txt` | PASS |
| Piloto aislado: widgets del escritorio, superficie igual a la de un contenedor, Equipo con datos reales | PASS (ADR-031, «Validación») |
| Firma del actualizador y `latest.json` | BLOCKED: necesita la contraseña de la clave |
| Instalación sobre 0.3.0-beta.2 de la persona propietaria (2026-12-17, 19:05) | PASS: ver «Instalación real» |
| Actualización real por el actualizador, ratón físico, varios monitores, escalas, contraste alto real, Wallpaper Engine real, música real | NOT_TESTED |

## Prueba manual (persona propietaria)

Antes de instalar, una advertencia: este candidato no tiene la clave de publicación. Si se instala encima de la
0.3.0-beta.2 firmada, esa instalación **deja de poder actualizarse sola** hasta que se instale encima la 0.3.0-beta.3
firmada (igual que pasó con el candidato de beta.2). Los datos no se tocan.

1. Comprobar el SHA-256 del instalador:
   `Get-FileHash "…\NexSpace_0.3.0-beta.3_x64-setup.exe"` debe dar `FC311F12…609148B`.
2. Cerrar NexSpace desde la bandeja (Salir) y ejecutar el instalador. Nunca marcar la opción de borrar los datos.
3. Al abrir, NexSpace migra los datos de 0.3.0-beta.2 y guarda una copia `version-change` antes.
4. Revisar:
   - Espacio de trabajo: tres secciones, Ctrl+K, «Cerrar NexSpace» en Ajustes.
   - Mi espacio › Widgets: encender los cinco, moverlos, escribir en la nota, **cerrar y volver a abrir NexSpace** y
     comprobar que vuelven a su sitio con la nota.
   - Elegir Ónix Eclipse y otro estilo: los widgets cambian igual que los contenedores.
   - Reproductor flotante con música: las seis formas, el menú de clic derecho, la letra.
   - Colores del fondo de pantalla, con y sin Wallpaper Engine.
   - Ajustes › Ayuda y diagnóstico: Registros e «Informar de un problema».
5. Anotar lo que falle; se corrige antes de firmar.

## Instalación real (2026-12-17, hecha por la persona propietaria)

Comprobado después, solo leyendo:

- `DisplayVersion` de la entrada de desinstalación: `0.3.0-beta.3` (consultado en una terminal de la persona usuaria;
  la copia del registro que ve la app de Claude seguía diciendo beta.2 y no es fiable para esto).
- `NexSpace.exe` instalado: SHA-256 `31A82435…E266ED223`, idéntico al del payload del build `09e28e20`.
- Migración: `app-version.json` pasa de 0.3.0-beta.2 a 0.3.0-beta.3 y se creó la copia
  `backups/20261218T000526Z-version-change-0.3.0-beta.2-to-0.3.0-beta.3`.
- Registro del día: 90 líneas, todas `info`, sin errores ni avisos. Muestra un arranque, widgets encendidos y apagados
  (11 y 7 veces; quedan Reloj, Temporizador, Equipo y Nota en posiciones propias), colores del fondo de pantalla, un logo
  GIF y un paquete de «Informar de un problema».
- Reinicio (la persona propietaria cerró y abrió NexSpace): el registro tiene un segundo `host.start` de 0.3.0-beta.3,
  sigue sin errores ni avisos, y los cuatro widgets volvieron a sus posiciones (`widgets.json` sin cambios desde
  antes del reinicio; la persona propietaria confirma que están donde los dejó). PASS.
- Sin evidencia todavía: texto en la nota, Accesos, reproductor con música.
- Observación: `widgets.json` y la imagen del logo se guardan en la carpeta `logs` de los datos, no junto a
  `floating.db`. No corren peligro (la limpieza de registros solo borra `nexspace-*.jsonl` y el informe solo lleva sus
  cinco archivos), pero es un sitio poco lógico; moverlos requiere migrarlos y queda para una versión posterior.

## Para publicarla (decisiones de la persona propietaria)

1. Subir la rama (`git push origin experiment/tauri-nexcore`).
2. Build firmado con `Build-SignedBeta.ps1` (pide la contraseña de la clave en una ventana propia), que vuelve a
   ensamblar y verifica.
3. Etiquetar `v0.3.0-beta.3`, borrador en GitHub, publicar y sustituir el `latest.json` de `updater-beta`
   (`docs/release/README.md`, pasos 4 a 8).
