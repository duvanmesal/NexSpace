# NexSpace 0.3.0-beta.3 · Build firmado y publicación

Fecha: 2026-12-17. **Estado: PUBLICADA como beta pública (pre-release) y anunciada en el canal `updater-beta`**, con
autorización de la persona propietaria («Publica y canal»).

- Release: <https://github.com/duvanmesal/NexSpace/releases/tag/v0.3.0-beta.3>, publicada el 2026-12-17 a las 19:27 (GMT-5).
- Canal: <https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json> anuncia 0.3.0-beta.3.
  La etiqueta `updater-beta` no se movió: se borró su `latest.json` de beta.2, se subió el nuevo y se actualizó su texto.

- Etiqueta anotada `v0.3.0-beta.3` sobre el commit `38067e80ca3e10df8c1696c3e0f9085e882e944f` (rama
  `experiment/tauri-nexcore`, en `origin`). El código es idéntico al de `09e28e2`, el del candidato probado; los commits
  posteriores solo cambian documentación.
- Release: título `NexSpace 0.3.0-beta.3 | Public Beta`, notas de `docs/release/notes/0.3.0-beta.3.md`, marcado como
  pre-release, con los cuatro archivos (instalador, `.sig`, `SHA256SUMS.txt`, `latest.json`). El instalador lo subió la
  persona propietaria (el navegador integrado no sube archivos de más de 10 MB).

## Artefactos

Carpeta: `artifacts/beta/windows/releases/0.3.0-beta.3/38067e80-9531baab/` (build
`38067e80-9531baab98f143be950012ae6be5d7e8`, estado `candidate-signed`).

| Archivo | Bytes | SHA-256 |
|---|---|---|
| `NexSpace_0.3.0-beta.3_x64-setup.exe` | 48 701 188 | `EBDD21BA3F00F040884EBFA0CE835542A11B8B4E7DA89494C84BA03ABA2F352F` |
| `NexSpace_0.3.0-beta.3_x64-setup.exe.sig` | 456 | en `SHA256SUMS.txt` |
| `latest.json` | 5 885 | en `SHA256SUMS.txt` |
| `SHA256SUMS.txt` | 368 | — |

Clave pública: `src-tauri/updater/nexspace-updater.pub`, SHA-256 `363C3C54…06FEFB`, la misma que en 0.3.0-beta.1 y
0.3.0-beta.2. El instalador no tiene firma Authenticode.

## Comprobaciones

| Comprobación | Resultado | Evidencia |
|---|---|---|
| Código del payload sin cambios sin confirmar en el momento del build | PASS | `git status` de `src`, `src-tauri`, `core`, `src/NexSpace.*`, `tests` |
| Build firmado con la clave oficial (contraseña introducida por la persona propietaria en su terminal, con entrada oculta) | PASS | `Build-SignedBeta.ps1` |
| `Verify-UpdateRelease.mjs`, repetido aparte: firma Ed25519 sobre el instalador, id de clave, versión firmada, `latest.json`, URLs, `SHA256SUMS.txt` y `build-manifest.json` (28 comprobaciones) | PASS | `verification.json` en la carpeta de la release |
| Endpoints dentro del ejecutable: solo `updater-beta` y `updater-stable` de producción, sin claves ni endpoints de prueba | PASS | búsqueda en `payload/NexSpace.exe` |
| Paquete, primer arranque, persistencia, migración y rechazo de un esquema futuro sobre el build firmado, sin instalar | PASS | `Test-WindowsBeta.py persistence` |
| Pruebas automáticas (TS 154, Rust 78, .NET 177 + 62, interfaz 902) | PASS | `validation-report.json` |
| Instalación real del candidato (mismo código) sobre 0.3.0-beta.2 y widgets restaurados tras reiniciar | PASS | `../candidato/CANDIDATO.md` |
| Borrador con los cuatro archivos, etiqueta y pre-release | PASS | página de edición del borrador |
| Descarga pública sin sesión de los 4 archivos y del canal: idénticos byte a byte a los firmados; canal en 0.3.0-beta.3 con URL al instalador de `v0.3.0-beta.3`; firma verificada con `Verify-UpdateRelease.mjs` sobre la copia descargada | PASS | `curl` + `cmp` + `Verify-UpdateRelease.mjs` |
| Actualización real 0.3.0-beta.2 → 0.3.0-beta.3 desde una instalación firmada | NOT_TESTED |  |
| Ratón físico, varios monitores, otras escalas, contraste alto real | NOT_TESTED |  |

## Instalación personal

La instalación personal tiene el candidato sin firma (no puede actualizarse sola). Tras publicar, se sustituye instalando
encima el instalador firmado: cerrar NexSpace desde la bandeja, ejecutar el instalador (comprobar antes su SHA-256),
elegir reinstalar si lo pregunta y nunca marcar la opción de borrar los datos. En Ajustes › Actualizaciones debe
aparecer «Verificada con la clave de NexSpace».
