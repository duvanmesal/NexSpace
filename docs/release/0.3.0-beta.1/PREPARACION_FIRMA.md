# NexSpace 0.3.0-beta.1 · Preparación de la firma y la publicación

Fecha: 2026-12-07 · rama `experiment/tauri-nexcore` · commit de herramientas `1366e22`.

**Estado (histórico): PREPARADO.** Superado por el build firmado `ab1999a`: ver [PUBLICACION.md](PUBLICACION.md).

**Estado original: PREPARADO, BLOQUEADO EN LA CLAVE DEL PROPIETARIO.** No se ha creado la clave definitiva, no hay nada publicado y la instalación real (0.2.0-beta.1) no se ha tocado.

El candidato sin firma `b476e4a` (`NexSpace_0.3.0-beta.1_x64-setup.exe`, SHA-256 `8DBC4639…752A`) **no debe distribuirse**: se instalaría con el actualizador desactivado y esa copia nunca podría actualizarse sola. El instalador definitivo de beta.1 se generará con la clave del propietario.

## Correspondencia entre lo que se publica y lo que descarga el actualizador

| Elemento | Valor | Comprobado por |
|---|---|---|
| Clave pública en la app | `src-tauri/updater/nexspace-updater.pub` en `HEAD`, incluida en el ejecutable al compilar | `Build-Pilot.ps1` (rechaza otra) y `New-BetaRelease.ps1` (hash) |
| Instalador = paquete de actualización | `NexSpace_0.3.0-beta.1_x64-setup.exe` (NSIS por usuario; el actualizador lo ejecuta con `/P /UPDATE /R`) | `Verify-UpdateRelease.mjs` |
| Firma | `….exe.sig`: minisign Ed25519 sobre BLAKE2b-512 del instalador; comentario de confianza `file:<instalador>` y `version:0.3.0-beta.1` | `Verify-UpdateRelease.mjs` (misma verificación que `minisign-verify` en la app) |
| Manifiesto | `latest.json`: `version` = versión firmada, `platforms.windows-x86_64-nsis` y `windows-x86_64` con la firma del `.sig` | `Verify-UpdateRelease.mjs` |
| URL del recurso | `https://github.com/duvanmesal/NexSpace/releases/download/v0.3.0-beta.1/NexSpace_0.3.0-beta.1_x64-setup.exe` (GitHub cambia espacios por puntos; este nombre no tiene) | `Verify-UpdateRelease.mjs` |
| Endpoint que consulta la app | `https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json` (release fija `updater-beta`) | `ProdConfigCheck` |
| Hashes | `SHA256SUMS.txt` (instalador, `.sig`, `latest.json`, notas) y `build-manifest.json` | `Verify-UpdateRelease.mjs` |

## Verificaciones de esta fase

| Verificación | Resultado | Evidencia |
|---|---|---|
| Ninguna clave de actualización existente en el equipo ni en el repositorio (nada que regenerar) | PASS | inspección de `%USERPROFILE%`, `src-tauri/updater` y Git |
| CLI 2.12.0 `signer generate -w`: no muestra la clave privada y sin `--force` no sobrescribe | PASS | `firma/guards.json` |
| `New-UpdaterKey.ps1` (modo desechable y rechazos) | PASS | `firma/guards.json` |
| Guardas: claves de prueba y de publicación no se mezclan; `.pub` confirmada en `HEAD`; sin firma no se ensambla para distribuir | PASS (5/5 rechazos) | `firma/guards.json` |
| Verificador del paquete: caso válido y 4 manipulaciones (otra clave, instalador alterado, versión anunciada distinta, URL a otro archivo) | PASS (5/5) | `firma/verify-cases.json` |
| Ensayo completo `Build-SignedBeta.ps1 -Rehearsal` (build, firma, ensamblado, verificación) en la identidad aislada con clave TEST | PASS | `firma/rehearsal-verification.json` |
| El registro del ensayo no contiene la clave privada ni la contraseña | PASS | `firma/guards.json` |
| La beta.1 instalada desde ese pipeline tiene el actualizador activo, ve su propio `latest.json` como «al día», descarga y verifica beta.2 y se actualiza | PASS (5/5) | `firma/rehearsal-results.json`, `firma/processes-after-update.txt` |
| Desinstalación del ensayo: datos y copias conservados | PASS | `firma/uninstall.json` |
| Instalación real idéntica antes y después | PASS | `firma/real-compare.json` |
| Configuración de producción: sin clave ni endpoint de prueba (configuración, código, payload, instalador); ninguna clave pública de prueba en Git | PASS | `firma/prod-config.json` |
| GitHub: repositorio público, rama por defecto `main`, 0 releases, 0 etiquetas, endpoints `updater-*` → 404 (nada publicado) | PASS (estado registrado) | `firma/github-state.json` |
| Workflow `release-beta.yml` ejecutable | BLOCKED: solo está en `experiment/tauri-nexcore`; `workflow_dispatch` exige la rama por defecto y `main` no se modifica | `firma/github-state.json` |
| Borrador de prerelease en GitHub | BLOCKED: necesita el instalador firmado con la clave definitiva y una sesión del propietario (`gh` no está instalado) | — |
| Instalador definitivo de beta.1 firmado | BLOCKED: clave del propietario | — |
| Comportamiento de la app si `updater-beta` aún no existe (404) | NOT_TESTED. Se evita publicando `updater-beta` junto con beta.1 (paso 7) | — |

## Acciones mínimas del propietario

En `C:\Users\<usuario>\Documents\NEXSPACE\prototypes\web-shell`, en una ventana de PowerShell normal (sin administrador):

1. **Crear la clave definitiva** (pide la contraseña dos veces; no la muestra):

   ```powershell
   .\New-UpdaterKey.ps1
   ```

   Después, **copia de seguridad** de `%USERPROFILE%\.nexspace-keys\nexspace-updater.key` y de su contraseña fuera del equipo (gestor de contraseñas o USB cifrado). No subirla a Git ni a la nube sin cifrar.
2. **Confirmar solo la clave pública** (o pedírmelo y lo hago yo):

   ```powershell
   git add src-tauri\updater\nexspace-updater.pub
   git commit -m "chore: clave pública de actualización de NexSpace"
   git push origin experiment/tauri-nexcore
   ```
3. **Build firmado** (unos 10 minutos; pide la contraseña con entrada oculta):

   ```powershell
   .\Build-SignedBeta.ps1 -DotNet "$env:LOCALAPPDATA\dotnet-sdk\dotnet.exe" -ToolchainRoot "$HOME\Documents\NEXSPACE-web-lab\artifacts\web-lab"
   ```

   Al terminar, avísame: verifico los artefactos, ejecuto las pruebas afectadas sobre la identidad aislada y genero el informe actualizado.
4. **Publicación** (cuando la autorices; pasos 4 a 8 de [`docs/release/README.md`](../README.md)): etiqueta `v0.3.0-beta.1` en el commit que muestra el paso 3, borrador de prerelease con los 4 archivos, publicar y crear la release `updater-beta` con el mismo `latest.json`.

No hacen falta secretos de GitHub para esta ruta. Solo serían necesarios para el workflow, y este requiere estar en `main`.
