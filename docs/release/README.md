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

## Pasos

1. **Clave de publicación** (una sola vez, la hace el propietario). Fuera del repositorio:

   ```powershell
   npx @tauri-apps/cli@2.12.0 signer generate -w "$HOME\.nexspace-keys\nexspace-updater.key"
   ```

   - Guardar la clave privada y su contraseña en un gestor seguro.
   - Copiar **solo** el `.pub` a `prototypes/web-shell/src-tauri/updater/nexspace-updater.pub` y confirmarlo en Git.
   - Si se pierde la clave privada, las instalaciones existentes no podrán recibir actualizaciones: habrá que reinstalar manualmente con una clave nueva.
2. **Build firmado**. La clave privada se pasa por el entorno y no se escribe en disco:

   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = '<ruta o contenido de la clave>'
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = '<contraseña>'
   .\Build-Pilot.ps1 -Beta -UpdaterPublicKey .\src-tauri\updater\nexspace-updater.pub
   ```

3. **Ensamblado**. Comprueba el canal (el estable rechaza versiones preliminares), el commit y la etiqueta:

   ```powershell
   .\New-BetaRelease.ps1 -BuildId <id> -Channel beta -Notes ..\..\docs\release\notes\0.3.0-beta.1.md -Validation <informe>
   ```

4. **Publicación (requiere autorización explícita)**:
   - crear la etiqueta `v<versión>`;
   - crear la release como **borrador y preliminar** con el instalador, el `.sig`, `SHA256SUMS.txt` y las notas;
   - revisarla y publicarla;
   - después subir el `latest.json` del canal a la release fija `updater-beta` (o `updater-stable`). Desde ese momento, las instalaciones con el actualizador ven la versión nueva.

   El flujo `.github/workflows/release-beta.yml` automatiza los pasos 2 a 4 como borrador. Solo se ejecuta a mano y necesita los secretos `TAURI_SIGNING_PRIVATE_KEY` y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## WebView2

- `webviewInstallMode: downloadBootstrapper`. Si WebView2 Evergreen ya está instalado (Windows 11 lo incluye), el instalador lo reutiliza.
- Si falta, descarga el bootstrapper de Microsoft, lo que **requiere Internet** y puede estar condicionado por las políticas del equipo.

## Recuperación (no hay reversión automática)

1. Cerrar NexSpace desde la bandeja (Salir).
2. En `%LOCALAPPDATA%\com.duvanmesal.nexspace\backups\`, elegir la carpeta más reciente `…-pre-update-…` o `…-version-change-…`.
3. Comprobar su `manifest.json` (`quickCheck: ok`, `sha256`).
4. Renombrar el `floating.db` actual (no borrarlo) y copiar en su lugar el `floating.db` de la copia de seguridad.
5. Para volver a la versión anterior: desinstalar NexSpace desde *Aplicaciones instaladas* (los datos se conservan) e instalar el instalador anterior.
