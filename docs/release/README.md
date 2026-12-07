# Publicación de NexSpace (beta Windows 11 x64)

Proceso de Release Ready 0.3.0 ([ADR-023](../decisions/ADR-023-release-ready-actualizador.md)). Ningún paso de esta guía publica nada sin una acción del propietario.

## Artefactos de una versión

`artifacts/beta/windows/releases/<versión>/<commit8>-<build8>/`. La carpeta no se versiona y nunca se sobrescribe.

| Archivo | Contenido |
|---|---|
| `NexSpace_<versión>_x64-setup.exe` | Instalador NSIS por usuario. También es el paquete de actualización. |
| `….exe.sig` | Firma minisign del actualizador (solo en builds firmados) |
| `latest.json` | Manifiesto estático de Tauri para el canal (solo en builds firmados) |
| `SHA256SUMS.txt` | SHA-256 de los archivos anteriores y de las notas |
| `release-notes.md` | Notas de la versión (`docs/release/notes/<versión>.md`) |
| `build-manifest.json` | Commit, rama, etiqueta, herramientas, parámetros, identidad, hashes y estado |
| `validation-report.json` | Resultado de la validación de la versión |

## Cómo funciona la firma (Tauri 2)

- La app instalada solo acepta un paquete si su firma **minisign** (Ed25519 sobre BLAKE2b-512) verifica con la clave pública incluida en el ejecutable (`plugins.updater.pubkey`). Además exige que la versión firmada coincida con la anunciada en `latest.json` (`requireSignedVersion`).
- La clave pública se incluye en el binario al compilar. Una instalación hecha con un instalador **sin** clave pública nunca podrá actualizarse sola: por eso `New-BetaRelease.ps1` se niega a ensamblar para distribución un build sin firma (`-AllowUnsignedCandidate` solo crea candidatos internos marcados «NO DISTRIBUIR»).
- La CLI de Tauri firma durante `tauri bundle` si `TAURI_SIGNING_PRIVATE_KEY` contiene la **ruta** del archivo de clave (o su contenido) y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` su contraseña. `Build-SignedBeta.ps1` pasa la ruta, de modo que el contenido de la clave nunca entra en variables, registros ni en la línea de comandos.
- `Build-Pilot.ps1` impide mezclar claves: un build de publicación solo admite `src-tauri/updater/nexspace-updater.pub` confirmado en `HEAD` y rechaza claves `TEST-ONLY`; la identidad aislada «NexSpace Release Test» solo admite claves `TEST-ONLY`.
- El endpoint de producción es fijo: `https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json` (canal Estable: `updater-stable`). El `latest.json` apunta al instalador de la release versionada `v<versión>`.

## Pasos (ruta local; la recomendada mientras el workflow no esté en `main`)

Todos los comandos se ejecutan en `prototypes\web-shell`.

1. **Crear la clave definitiva** (una sola vez; propietario, en una ventana de PowerShell interactiva):

   ```powershell
   .\New-UpdaterKey.ps1
   ```

   - Se niega a continuar si ya existe una clave o `src-tauri\updater\nexspace-updater.pub`: nunca sobrescribe.
   - La CLI pide la contraseña (entrada oculta). La clave privada queda en `%USERPROFILE%\.nexspace-keys\nexspace-updater.key`, en una carpeta que solo puede leer tu usuario.
   - Solo se copia la clave pública al repositorio. El script muestra su id y su SHA-256.
   - **Copia de seguridad obligatoria** del archivo de clave y de la contraseña, fuera del equipo (gestor de contraseñas o medio cifrado). Si se pierden, las instalaciones existentes no podrán recibir actualizaciones.
2. **Confirmar la clave pública** (sin la privada):

   ```powershell
   git add src-tauri\updater\nexspace-updater.pub
   git commit -m "chore: clave pública de actualización de NexSpace"
   git push origin experiment/tauri-nexcore
   ```
3. **Build firmado, ensamblado y verificación** (unos 10 minutos; pide la contraseña con entrada oculta):

   ```powershell
   .\Build-SignedBeta.ps1 -DotNet "$env:LOCALAPPDATA\dotnet-sdk\dotnet.exe" -ToolchainRoot "$HOME\Documents\NEXSPACE-web-lab\artifacts\web-lab"
   ```

   Termina mostrando la carpeta de la release, el commit construido (`commit`), el instalador, su SHA-256 y la lista de archivos a subir. `bench\Verify-UpdateRelease.mjs` comprueba lo mismo que comprobará el actualizador instalado: firma, id de clave, versión firmada, URL del recurso, `SHA256SUMS.txt` y `build-manifest.json`.
4. **Etiqueta** sobre el commit construido (el de la clave pública):

   ```powershell
   git tag v0.3.0-beta.1 <commit del build>
   git push origin v0.3.0-beta.1
   ```
5. **Borrador de prerelease** en GitHub → *Releases* → *Draft a new release*:
   - etiqueta `v0.3.0-beta.1`, título `NexSpace 0.3.0-beta.1`, notas de `release-notes.md`;
   - adjuntar `NexSpace_0.3.0-beta.1_x64-setup.exe`, `….exe.sig`, `SHA256SUMS.txt` y `latest.json`;
   - marcar *Set as a pre-release* y pulsar **Save draft**. Un borrador no es público y sus archivos no se pueden descargar sin sesión.
6. **Publicación (requiere tu decisión)**: revisar el borrador y pulsar *Publish release*.
7. **Activar el canal** (requiere tu decisión): *Draft a new release* con la etiqueta nueva `updater-beta` (destino `experiment/tauri-nexcore`), título `Canal beta del actualizador`, adjuntar **solo** el mismo `latest.json`, marcar *pre-release* y publicar. Las versiones siguientes sustituyen ese `latest.json` (borrar el recurso anterior y subir el nuevo).
   - Con 0.3.0-beta.1 esto no cambia nada para nadie: ninguna instalación anterior tiene actualizador y beta.1 ve su propia versión («NexSpace está actualizado»). Sin esta release, *Buscar actualizaciones* mostraría un error.
8. **Comprobación tras publicar**: descargar sin sesión `…/updater-beta/latest.json` y el instalador, y verificarlos con `node bench\Verify-UpdateRelease.mjs <carpeta> src-tauri\updater\nexspace-updater.pub`.

### Workflow de GitHub (alternativa)

`.github/workflows/release-beta.yml` hace los pasos 3 y 5 en GitHub Actions y crea un **borrador**. Requisitos: que el archivo esté en `main` (GitHub solo ofrece `workflow_dispatch` para los workflows de la rama por defecto) y los secretos `TAURI_SIGNING_PRIVATE_KEY` (contenido del archivo de clave) y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Los pasos 6 y 7 siguen siendo manuales.

## WebView2

- `webviewInstallMode: downloadBootstrapper`. Si WebView2 Evergreen ya está instalado (Windows 11 lo incluye), el instalador lo reutiliza.
- Si falta, descarga el bootstrapper de Microsoft, lo que **requiere Internet** y puede estar condicionado por las políticas del equipo.

## Recuperación (no hay reversión automática)

1. Cerrar NexSpace desde la bandeja (Salir).
2. En `%LOCALAPPDATA%\com.duvanmesal.nexspace\backups\`, elegir la carpeta más reciente `…-pre-update-…` o `…-version-change-…`.
3. Comprobar su `manifest.json` (`quickCheck: ok`, `sha256`).
4. Renombrar el `floating.db` actual (no borrarlo) y copiar en su lugar el `floating.db` de la copia de seguridad.
5. Para volver a la versión anterior: desinstalar NexSpace desde *Aplicaciones instaladas* (los datos se conservan) e instalar el instalador anterior.
