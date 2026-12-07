# NexSpace 0.3.0-beta.1 · Build firmado y pasos de publicación

Fecha: 2026-12-07 · commit del build `ab1999a16508df44a76adb34d9931e4432d705e2` (rama `experiment/tauri-nexcore`, ya en `origin`).

**Estado: PUBLICADA como beta pública (pre-release) el 2026-12-07, verificada desde acceso público.** La instalación real (0.2.0-beta.1) no se ha modificado. No hay canal estable.

## Verificación pública (2026-12-07 13:50 -05:00)

`bench/Verify-PublicRelease.ps1`, descarga sin sesión en una carpeta temporal nueva. Detalle en `final/public-verification.json`.

| Comprobación | Resultado |
|---|---|
| Release <https://github.com/duvanmesal/NexSpace/releases/tag/v0.3.0-beta.1>: título `NexSpace 0.3.0-beta.1 \| Public Beta`, **Pre-release**, etiqueta → `ab1999a` | PASS |
| Recursos: instalador, `.sig`, `SHA256SUMS.txt`, `latest.json` (más los archivos de código fuente que GitHub añade solo) | PASS |
| Descarga pública (HTTP 200) de los 4 archivos, idénticos byte a byte a los firmados; SHA-256 del instalador `0350184F…EE364F26` | PASS |
| Canal <https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json>: HTTP 200, idéntico al firmado, versión `0.3.0-beta.1`, URL al instalador de `v0.3.0-beta.1` | PASS |
| Release `updater-beta`: Pre-release, solo `latest.json`; etiqueta `updater-beta` → `b68f396` (rama `experiment/tauri-nexcore`) | PASS |
| Firma del actualizador sobre la copia descargada (`Verify-UpdateRelease.mjs`) | PASS |
| `updater-stable/latest.json` → 404 (canal estable no publicado) | PASS |
| Búsqueda de actualizaciones desde una instalación real de 0.3.0-beta.1 | NOT_TESTED (la instalación real no se modifica) |

Las notas publicadas las redactó el propietario. Respecto a `github/release-body.md` no incluyen la comprobación del SHA-256, los pasos de SmartScreen, el aviso de privacidad para los reportes ni la mención de que no hay telemetría. Son opcionales y se pueden añadir editando la release.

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

## Beta pública: comprobaciones previas (2026-12-07)

Repetidas sobre los artefactos de `ab1999a1-1fc7a421`, sin recompilar. Detalle en `final/prepublish-check.json`.

| Control crítico | Resultado |
|---|---|
| Etiqueta anotada `v0.3.0-beta.1` en `origin` → `ab1999a16508df44a76adb34d9931e4432d705e2` | PASS |
| SHA-256 del instalador = `0350184F…EE364F26`; instalador y `.sig` idénticos a la salida del build | PASS |
| Firma del actualizador, id de clave, versión firmada, `latest.json`, URL, `SHA256SUMS.txt`, `build-manifest.json` (`Verify-UpdateRelease.mjs --expect-base …/v0.3.0-beta.1/`) | PASS |
| Clave pública definitiva en el instalador (1), endpoint `updater-beta` (4); claves de prueba, `127.0.0.1:8765` e identidad Release Test (0) | PASS |
| Los 288 archivos del payload están en el instalador, incluidos `NexSpace.exe`, NexCore (`core/NexSpace.CorePilot.exe` y sus bibliotecas) y TaskbarAgent (dentro de `NexSpace.CorePilot.dll`, modo `--taskbar`) | PASS |
| Secretos: ninguna clave privada minisign/rsign, PEM, `TAURI_SIGNING_PRIVATE_KEY=` ni token de GitHub en los 4 archivos (instalador descomprimido). Las 3 apariciones del texto «secret key» son cadenas de bibliotecas (rustls, msquic) | PASS |
| Archivos ajenos: solo se suben los 4 archivos de la release; sin bases de datos, perfiles ni registros | PASS |
| Telemetría: el código no contiene SDKs de analítica; el único host es GitHub (actualizaciones) | PASS |
| Datos personales en binarios | PASS con observación: `NexSpace.exe` y las DLL de NexSpace contienen rutas de compilación (`C:\Users\<usuario>\Documents\…`: registro de cargo y rutas de PDB). Exponen el nombre de usuario de Windows, ya público como parte del usuario de GitHub, y ningún dato. Igual en todas las betas anteriores. Mejora futura: `--remap-path-prefix` y `PathMap`. No bloquea |

## Publicación de la beta pública (pasos exactos)

No hay herramienta de publicación autorizada en este equipo (`gh` no está instalado y el uso de la credencial de Git para la API fue denegado), así que la publicación la haces tú en la web de GitHub. Todo lo demás está preparado:

- Cuerpo de la release: `docs/release/0.3.0-beta.1/github/release-body.md` (español; instalación, novedades, limitaciones, aviso de Authenticode, copia de seguridad, privacidad, enlaces de comentarios).
- Cuerpo de `updater-beta`: `docs/release/0.3.0-beta.1/github/updater-beta-body.md`.
- Archivos: carpeta `artifacts\beta\windows\releases\0.3.0-beta.1\ab1999a1-1fc7a421\` (subir **solo** los 4 indicados; no `build-manifest.json`, `verification.json`, `validation-report.json` ni `release-notes.md`).

GitHub permite guardar ambas releases como **borrador**, también `updater-beta` aunque su etiqueta todavía no exista: la etiqueta se crea al publicar. Los borradores no son públicos ni descargables.

1. **Borrador 1**: <https://github.com/duvanmesal/NexSpace/releases/new>
   - *Choose a tag*: `v0.3.0-beta.1` (ya existe; no crear otra).
   - *Release title*: `NexSpace 0.3.0-beta.1 | Public Beta`.
   - *Description*: pegar el contenido de `release-body.md`.
   - Adjuntar: `NexSpace_0.3.0-beta.1_x64-setup.exe`, `NexSpace_0.3.0-beta.1_x64-setup.exe.sig`, `SHA256SUMS.txt`, `latest.json`. Esperar a que terminen de subir.
   - Marcar **Set as a pre-release**; no marcar *Set as the latest release*.
   - **Save draft**.
2. **Borrador 2**: <https://github.com/duvanmesal/NexSpace/releases/new>
   - *Choose a tag*: escribir `updater-beta` → *Create new tag: updater-beta on publish*; *Target*: `experiment/tauri-nexcore`.
   - *Release title*: `Canal beta del actualizador`.
   - *Description*: pegar `updater-beta-body.md`.
   - Adjuntar **solo** `latest.json` (el mismo archivo de la carpeta, no la copia de `docs`).
   - Marcar **Set as a pre-release** y **Save draft**.
3. **Revisión**: en <https://github.com/duvanmesal/NexSpace/releases> deben verse dos borradores. Comprobar nombres exactos y tamaños: instalador 48.030.957 bytes (≈45,8 MB), `.sig` 456 B, `latest.json` 2.886 B, `SHA256SUMS.txt` 368 B.
4. **Publicación coordinada** (es el paso público; menos de un minuto entre ambos, en este orden):
   1. Borrador 1 → *Edit* → **Publish release**.
   2. Borrador 2 → *Edit* → **Publish release**.

   En este orden, el `latest.json` del canal nunca apunta a un instalador que no exista. Durante ese intervalo el canal da 404, pero ninguna instalación existente tiene actualizador (0.3.0-beta.1 es la primera), así que nadie lo nota.
5. **Comprobación pública** (o avísame y la hago yo):

   ```powershell
   .\prototypes\web-shell\bench\Verify-PublicRelease.ps1 -Json docs\release\0.3.0-beta.1\final\public-verification.json
   ```

   Descarga sin sesión los 4 archivos y `updater-beta/latest.json` en una carpeta temporal nueva, comprueba que son idénticos a los firmados y repite la verificación de firma. Debe terminar en `"result": "PASS"`. Antes de publicar devuelve 404 en todo (comprobado).

No se publica canal estable (`updater-stable`).

### Comentarios de los usuarios

- Enlaces prerrellenados (funcionan ya, sin tocar `main`): `github/feedback-links.json`, incluidos en el cuerpo de la release (error, función, diseño). Avisan de no compartir contraseñas, rutas personales, documentos privados ni registros sin revisar.
- Formularios de Issues: `.github/ISSUE_TEMPLATE/` (error, función, diseño y experiencia). GitHub solo los muestra desde la rama por defecto, así que **se activarán cuando lleguen a `main`**, que no se modifica en esta fase.
- Página general: <https://github.com/duvanmesal/NexSpace/issues> (Issues activados).
- NexSpace no recopila telemetría.

Para retirar la beta: borrar la release `updater-beta` (las apps dejan de recibir actualizaciones; al buscar pueden mostrar un error) y marcar `v0.3.0-beta.1` como borrador o eliminarla. Las instalaciones existentes no se ven afectadas.
