# ADR-023 · Release Ready 0.3.0-beta.1: instalador, actualizador firmado y protección de datos

- Estado: aceptada para la beta (pendiente de la aceptación humana y de la clave de publicación del propietario)
- Fecha: 2026-12-07
- Rama: `experiment/tauri-nexcore` (base `d41f85e`)

## Contexto

La beta 0.2.0-beta.1 se instala con NSIS por usuario y no tiene actualizador. El ADR de la beta dejó el actualizador de Tauri desactivado hasta tener:

- artefactos firmados;
- una clave pública distribuida;
- un canal HTTPS.

Se necesita una versión publicable que conserve todos los datos del usuario y que se pueda actualizar desde la aplicación sin acciones silenciosas.

## Decisión

### 1. Versión e identidad

- La versión `0.3.0-beta.1` se sincroniza en:
  - `tauri.beta.conf.json`;
  - `Cargo.toml` (y `Cargo.lock`);
  - `package.json` (y `package-lock.json`).
- Una prueba de Rust (`app_version_is_synchronized`) falla si las versiones divergen o si cambia el identificador.
- La identidad no cambia:
  - identificador `com.duvanmesal.nexspace`, producto `NexSpace` y binario `NexSpace.exe`;
  - editor `duvanmesal` (el mismo `MANUFACTURER` de 0.2.0);
  - instalación por usuario en `%LOCALAPPDATA%\NexSpace`;
  - `allowDowngrades: false`;
  - idioma del instalador: español.
- El instalador se llama `NexSpace_0.3.0-beta.1_x64-setup.exe`.

### 2. Actualizador oficial de Tauri 2

- `tauri-plugin-updater` 2.14.1. Solo se registra en la beta instalable (feature `windows-beta`).
- `tauri-plugin` se fija en 2.7.4 dentro de `Cargo.lock`. La 2.8 exige Tauri 2.13, y la beta mantiene Tauri 2.12.7 (sin cambios de motor en esta fase).
- La lógica vive en `src-tauri/src/updater.rs` (host). La interfaz está en **Configuración › Actualizaciones** (`src/ui/UpdatesSection.tsx`) y usa los componentes existentes, sin materiales nuevos.
- **Firma**:
  - minisign mediante el plugin;
  - clave pública en `plugins.updater.pubkey`;
  - `requireSignedVersion: true`: la firma debe declarar la misma versión que anuncia el manifiesto, lo que impide degradaciones con paquetes antiguos firmados;
  - la firma se verifica al descargar y otra vez antes de instalar.
- **Sin acciones silenciosas**:
  - buscar, descargar e instalar son acciones explícitas;
  - instalar pide confirmación;
  - la búsqueda automática está desactivada por defecto. Si se activa, como máximo hace una búsqueda al día y solo informa.
- **Canales**:
  - `beta` recibe versiones preliminares y estables posteriores;
  - `estable` nunca recibe una preliminar;
  - la comparación usa la precedencia semver (`cmp_precedence`), no el orden de texto, e ignora los metadatos de compilación;
  - no hay degradaciones ni reinstalaciones de la misma versión.
- **Endpoints**:
  - GitHub Releases del repositorio (público), con un manifiesto estático por canal en una release fija:
    - `…/releases/download/updater-beta/latest.json`;
    - `…/releases/download/updater-stable/latest.json`;
  - el paquete se descarga desde la release `v<versión>`;
  - son configurables en compilación (`NEXSPACE_UPDATE_ENDPOINT_*`) solo para la prueba aislada;
  - **publicación pendiente**: esas releases todavía no existen.
- **Instalación**:
  1. copia de seguridad (ver 3);
  2. cierre ordenado del agente de la barra y de NexCore;
  3. el plugin lanza el NSIS en modo pasivo con `/UPDATE` y cierra NexSpace;
  4. al terminar, el instalador vuelve a abrir NexSpace.
  
  Si el instalador no arranca, NexCore y el agente se reinician bajo demanda y la aplicación sigue en la versión actual.

### 3. Datos

- La biblioteca de 0.2.0 ya está en el esquema SQLite 3, así que esta versión no necesita migración. La migración existente (`SqliteContainerRepository`) sigue haciendo su propia copia previa.
- Nueva copia coherente en NexCore (`--backup-beta`, `core/BetaBackup.cs`):
  - usa la API de copia en línea de SQLite (`BackupDatabase`, un paso bajo transacción de lectura), nunca una copia del archivo abierto;
  - valida el resultado con `quick_check`;
  - calcula su SHA-256;
  - escribe un `manifest.json` con la versión de origen y destino, el motivo y la fecha.
- Las copias se guardan en `%LOCALAPPDATA%\com.duvanmesal.nexspace\backups\<fecha>-<motivo>-<origen>-to-<destino>\`, fuera de la carpeta de instalación, y nunca se borran automáticamente.
- Momentos en que se hacen:
  - **antes de instalar** una actualización desde la aplicación. Si la copia falla, no se instala nada;
  - **al abrir por primera vez una versión distinta**: cubre la actualización con el instalador desde 0.2.0. El marcador `app-version.json` solo se escribe después de abrir correctamente la biblioteca.
- La corrupción o un esquema futuro siguen deteniendo el arranque sin tocar la base (sin cambios).

### 4. Firma de código (Authenticode)

Sigue sin firma (`NotSigned`). No se declara un editor verificado. Es independiente de la firma del actualizador.

### 5. Claves

- La clave privada de publicación la crea el propietario (`tauri signer generate`). Nunca entra en Git, el instalador, los registros, el PDF ni las capturas.
- En CI se usa como secreto (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
- Mientras no exista, el paquete candidato sale con `pubkey` vacía y la interfaz indica «Clave pública pendiente».
- Para la prueba aislada se usa una clave **de PRUEBA desechable**:
  - guardada fuera del repositorio;
  - marcada `TEST-ONLY`;
  - nunca sirve como clave de publicación.

### 6. Prueba aislada

- No hay Windows Sandbox ni máquina virtual, y la beta real está instalada.
- Las pruebas de instalación y actualización usan una identidad desechable:
  - `NexSpace Release Test`;
  - identificador `com.duvanmesal.nexspace.releasetest`;
  - binario `NexSpaceReleaseTest.exe`.
- Con esa identidad, la carpeta de instalación, la entrada de desinstalación, la carpeta de datos y el nombre de proceso son distintos. Así el NSIS no puede cerrar ni sobrescribir la instalación real.
- El servidor de actualizaciones es local (`127.0.0.1`). `dangerousInsecureTransportProtocol` solo está activo en esa identidad.

## Consecuencias

- La actualización 0.2.0 → 0.3.0 se hace con el instalador, porque 0.2.0 no tiene actualizador. Las siguientes betas podrán actualizarse desde la aplicación cuando el propietario publique la clave y las releases.
- No hay reversión automática. La recuperación consiste en:
  - restaurar la copia de `backups\`, con NexSpace cerrado;
  - reinstalar la versión anterior desinstalando primero, porque `allowDowngrades` es `false`.
- Las copias de seguridad crecen con cada actualización. La limpieza es manual.

## Adenda 2026-12-07 · Firma de publicación

- La clave definitiva la crea el propietario con `New-UpdaterKey.ps1`, fuera del repositorio y sin sobrescribir nunca. Solo la clave pública se confirma en Git.
- Ruta de publicación preferida: local (`Build-SignedBeta.ps1` + subida manual a GitHub Releases). El workflow solo podrá ejecutarse cuando esté en `main`.
- Una beta destinada a actualizarse no se distribuye sin firma del actualizador: `New-BetaRelease.ps1` lo impide salvo candidatos internos marcados «NO DISTRIBUIR». Por eso el candidato sin firma `b476e4a` queda como candidato interno.
- Las claves de prueba y de publicación no se mezclan (guardas en `Build-Pilot.ps1`). `bench/Verify-UpdateRelease.mjs` verifica cada release como lo hará el actualizador instalado.
- La release `updater-beta` se publica junto con la primera versión firmada, para que *Buscar actualizaciones* no encuentre un 404.
- Detalle y evidencias: `docs/release/0.3.0-beta.1/PREPARACION_FIRMA.md`.
