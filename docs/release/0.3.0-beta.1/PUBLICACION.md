# NexSpace 0.3.0-beta.1 · Build firmado y pasos de publicación

Fecha: 2026-12-07 · commit del build `ab1999a16508df44a76adb34d9931e4432d705e2` (rama `experiment/tauri-nexcore`, ya en `origin`).

**Estado: LISTO PARA PUBLICAR, pendiente de tu autorización.** No se ha publicado nada. La instalación real (0.2.0-beta.1) no se ha modificado.

## Artefactos finales

Carpeta: `artifacts/beta/windows/releases/0.3.0-beta.1/ab1999a1-1fc7a421/`

| Archivo | Bytes | SHA-256 |
|---|---|---|
| `NexSpace_0.3.0-beta.1_x64-setup.exe` | 48.030.957 | `0350184F6516394A61A5F45C9EDAA076600A759F3C7A87B2046F7DC7EE364F26` |
| `NexSpace_0.3.0-beta.1_x64-setup.exe.sig` | 456 | `C27425530B8D07FC410A0866340BCD61BEAF524BF16D786550FAEDE4A6AD5986` |
| `latest.json` | 2.886 | `EDA80F775A19F9B172AF05993F5C844337E6B1DEA00C3EBD2662650F9F01EBCC` |
| `SHA256SUMS.txt` | 368 | (lista los anteriores y `release-notes.md`) |

Clave pública definitiva: `src-tauri/updater/nexspace-updater.pub`, SHA-256 `363C3C54…06FEFB`. El instalador no tiene firma Authenticode: Windows mostrará «Editor desconocido».

## Resultado de las comprobaciones

Detalle en `final/validation-report.json`.

| Comprobación | Resultado |
|---|---|
| El instalador contiene el `NexSpace.exe` construido (verificado descomprimiendo el LZMA de NSIS en memoria), y este incluye la clave pública definitiva | PASS |
| Firma del instalador con la clave definitiva, versión firmada `0.3.0-beta.1`, `latest.json`, URL, `SHA256SUMS.txt`, `build-manifest.json` | PASS |
| Sin claves ni endpoint de prueba ni identidad Release Test en la configuración, el overlay, Git o el instalador descomprimido | PASS |
| Payload final en `%TEMP%`: persistencia, migración y rechazo de un esquema más nuevo | PASS |
| Payload final en ejecución: clave de producción, endpoint `updater-beta`, interfaz «Verificada con la clave de NexSpace» | PASS |
| Flujo de actualización del pipeline firmado en la identidad aislada (ensayo `1366e22`; el código de la app es idéntico al de `ab1999a`) | PASS |
| Instalación real idéntica | PASS |
| Instalar el instalador final en este equipo (lleva la identidad real) o como Release Test (la identidad está compilada en el binario) | BLOCKED, sustituido por las verificaciones anteriores |
| Búsqueda real contra GitHub sin `updater-beta` (404) | NOT_TESTED: se evita publicando ambos a la vez |

### Advertencias de compilación

- **`Warn --no-sign flag detected: Signing will be skipped.`** Sale en el paso `tauri build --no-bundle` (solo compila el ejecutable). Ahí no se firma nada y `--no-sign` solo afecta a Authenticode, que no se usa. El empaquetado posterior (`tauri bundle`) se ejecuta sin `--no-sign` cuando hay clave, y en él se generó el `.sig`, que verifica con la clave definitiva. **No afecta.**
- **`ld.exe: .rsrc merge failure: multiple non-default manifests`.** Es el enlazador GNU (MinGW): dos objetos aportan un manifiesto de aplicación. El `NexSpace.exe` final contiene dos entradas del manifiesto #1 **idénticas** (dependencia `Microsoft.Windows.Common-Controls` 6.0.0.0), así que Windows usa el mismo contenido cargue la que cargue. El icono y la información de versión (0.3.0-beta.1, duvanmesal) están intactos. La advertencia aparece en todas las betas anteriores (Liquid Glass 3.2, NexDock Taskbar, candidato `b476e4a`), y el payload arranca y pasa las suites. **No afecta.** Para eliminarla haría falta cambiar la cadena de recursos de Rust; queda como mejora menor, no como bloqueo.

## Correspondencia de la publicación

```text
App instalada (0.3.0-beta.1)
  └─ consulta  https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json
        version  = 0.3.0-beta.1
        url      = https://github.com/duvanmesal/NexSpace/releases/download/v0.3.0-beta.1/NexSpace_0.3.0-beta.1_x64-setup.exe
        signature = contenido de NexSpace_0.3.0-beta.1_x64-setup.exe.sig  (file + version firmados)
```

Con beta.1 publicada, la app ve su propia versión: «NexSpace está actualizado». Las futuras versiones solo cambian el `latest.json` de `updater-beta` por el de la nueva release `v<versión>`.

## Pasos exactos (cuando autorices la publicación)

1. **Etiqueta** (PowerShell, en `C:\Users\<usuario>\Documents\NEXSPACE`):

   ```powershell
   git tag -a v0.3.0-beta.1 ab1999a16508df44a76adb34d9931e4432d705e2 -m "NexSpace 0.3.0-beta.1"
   ```
   ```powershell
   git push origin v0.3.0-beta.1
   ```
2. **Borrador del prerelease**: <https://github.com/duvanmesal/NexSpace/releases/new>
   - *Choose a tag*: `v0.3.0-beta.1` (la existente).
   - *Release title*: `NexSpace 0.3.0-beta.1`.
   - *Description*: el contenido de `docs/release/notes/0.3.0-beta.1.md` y, al final, `SHA-256 del instalador: 0350184F6516394A61A5F45C9EDAA076600A759F3C7A87B2046F7DC7EE364F26`.
   - *Attach binaries*: los 4 archivos de la carpeta de artefactos (instalador, `.sig`, `latest.json`, `SHA256SUMS.txt`).
   - Marcar **Set as a pre-release**. No marcar *Set as the latest release*.
   - Pulsar **Save draft**.
3. **Revisión del borrador**: comprobar que los recursos se llaman exactamente `NexSpace_0.3.0-beta.1_x64-setup.exe`, `NexSpace_0.3.0-beta.1_x64-setup.exe.sig`, `latest.json` y `SHA256SUMS.txt`.
4. **Publicar** el borrador (*Edit* → **Publish release**). Es el paso público.
5. **Canal del actualizador**, inmediatamente después: <https://github.com/duvanmesal/NexSpace/releases/new>
   - *Choose a tag*: escribir `updater-beta` → *Create new tag: updater-beta on publish*; *Target*: `experiment/tauri-nexcore`.
   - *Release title*: `Canal beta del actualizador`.
   - *Description*: `Manifiesto del actualizador de NexSpace (canal beta). No es un instalador.`
   - Adjuntar **solo** `latest.json` (el mismo archivo, SHA-256 `EDA80F77…01EBCC`).
   - Marcar **Set as a pre-release** y pulsar **Publish release**.
6. **Comprobación**: avísame y descargo sin sesión `updater-beta/latest.json` y el instalador, y los verifico con `bench/Verify-UpdateRelease.mjs` y la clave definitiva.

Para retirar la beta: borrar la release `updater-beta` (las apps dejan de recibir actualizaciones; al buscar pueden mostrar un error) y marcar `v0.3.0-beta.1` como borrador o eliminarla. Las instalaciones existentes no se ven afectadas.
