# NexSpace · Beta privada para Windows 11 x64

Este procedimiento separa la verificación automatizada del paquete y la aceptación del instalador. La matriz de aceptación histórica del piloto está en [ACEPTACION_BETA.md](ACEPTACION_BETA.md). La decisión de empaquetado está en [ADR-016](../../docs/decisions/ADR-016-beta-windows-tauri.md).

## Construcción y preflight

Desde la raíz del repositorio, con la rama `experiment/tauri-nexcore` activa:

```powershell
.\prototypes\web-shell\Build-Pilot.ps1 -Beta -CheckOnly
.\prototypes\web-shell\Build-Pilot.ps1 -Beta
.\tools\NexSpace-Test.ps1 -Test windows-beta-package
.\tools\NexSpace-Test.ps1 -Test windows-beta-first-run
.\tools\NexSpace-Test.ps1 -Test windows-beta-persistence
```

Herramientas de construcción utilizadas en la candidata 0.2.0-beta.1: Tauri 2.12.7, CLI 2.12.0, NSIS 3.11, Rust 1.100.0 Windows GNU x64, Node 24.22.0, npm 11.17.0 y SDK .NET 10.0.401. La estación de compilación necesita esas herramientas o equivalentes compatibles. El equipo de destino usa NexSpace y NexCore autocontenido con SQLite nativo. WebView2 Evergreen es el único runtime externo previsto. Con Evergreen instalado el instalador lo reutiliza. Si falta, Tauri descarga el bootstrapper de Microsoft, por lo que ese escenario requiere conectividad y puede quedar condicionado por políticas del equipo. [Documentación de instaladores Windows de Tauri](https://v2.tauri.app/distribute/windows-installer/).

```powershell
$root = Resolve-Path '.\artifacts\beta\windows'
$current = Get-Content (Join-Path $root 'build-status.json') -Raw | ConvertFrom-Json
if ($current.status -ne 'ready') { throw 'Empaquetado incompleto' }
$build = Join-Path $root "builds\$($current.id)"
$manifest = Get-Content (Join-Path $build 'package.json') -Raw | ConvertFrom-Json
$installer = Join-Path $build $manifest.installer.file
if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne $manifest.installer.sha256) { throw 'SHA-256 inesperado' }
Get-AuthenticodeSignature -LiteralPath $installer | Select-Object Status, StatusMessage
$manifest | Select-Object id, commit, version, architecture, identifier, installMode, installer
```

Cada build conserva su EXE instalador, `payload/`, `installer.nsi`, mapa de recursos, inputs de construcción y `package.json` con SHA de Git, fingerprint de entradas, toolchain, firma y hashes. El Test Center conserva `windows-beta.json`, logs y recibos en `artifacts/test-center/sessions/{id}`. Los resultados físicos se registran aparte. El estado `NotSigned` describe esta candidata y puede activar SmartScreen o restricciones de ejecución. Valida el SHA-256 por un canal de confianza y respeta la política de seguridad del equipo.

## Layout y compatibilidad

- Instalación por usuario, sin elevación solicitada por NSIS. Ruta predeterminada `%LOCALAPPDATA%\NexSpace`, con `NexSpace.exe`, el loader de WebView2, `core\NexSpace.CorePilot.exe` y dependencias .NET x64. El instalador admite otra ruta local. El acceso de Inicio apunta al EXE. El acceso de escritorio es opcional.
- Datos en `%LOCALAPPDATA%\com.duvanmesal.nexspace`. `floating.db` contiene perfiles, referencias, estado de las islas y configuración de NexDock. `backups\` conserva respaldos, `logs\` contiene diagnósticos locales, y `webview\` contiene la caché de WebView2. El candado `instance.lock` se libera al salir del proceso.
- La beta inicia en modo flotante con el perfil Principal y tres islas vacías. El laboratorio mantiene su propia biblioteca y build. Cada prueba automatizada usa un directorio temporal nuevo. Los archivos referenciados pertenecen al usuario y la persistencia guarda rutas y metadatos.
- Ante corrupción o esquema futuro, la apertura se interrumpe y se conserva la base. Ante una migración fallida, `logs\core.log` guarda una categoría del error. Con NexSpace cerrado, conserva una copia del directorio original antes de recuperar un respaldo. La sustitución de `floating.db` requiere un respaldo íntegro y compatible.
- NSIS está preparado para Windows 11 x64. ARM64 nativo, Windows 10, MSI/WiX, instalación offline cuando falte WebView2 y ejecución con otras cuentas o políticas empresariales quedan fuera de esta verificación.

## Instalación, actualización y desinstalación

Usar un Windows 11 x64 aislado o contar con autorización expresa del operador. Si SmartScreen o la política de la máquina impiden ejecutar el instalador, registrar BLOCKED y el motivo. Completar los siguientes pasos en una cuenta de prueba con archivos propios del ensayo.

1. Con el piloto y la beta cerrados, ejecutar `Start-Process -FilePath $installer -Wait -PassThru` tras verificar el hash. Comprobar nombre, icono de jade, instalación para el usuario, entrada en Aplicaciones instaladas y acceso en Inicio. Verificar también el icono en NexDock, las islas, la barra de tareas y la bandeja, y en el acceso de escritorio si se eligió.
2. Desde Inicio, abrir NexSpace. Verificar NexDock, Archivos, Juegos y Aplicaciones. Confirmar que el perfil Principal está activo y las islas se crean vacías. Consultar `Get-Item "$env:LOCALAPPDATA\com.duvanmesal.nexspace\floating.db"`. Crear un perfil y añadir una referencia a un TXT propio del ensayo. Salir desde la bandeja con **Cerrar NexSpace**. Verificar que se cierran el host y NexCore y que el árbol observado de WebView2 desaparece. Reabrir desde Inicio y verificar perfil, preferencias y referencia. Este recorrido comprueba la ruta predeterminada que el smoke aislado sustituye por una carpeta temporal.
3. Para validar actualización, preparar un NSIS posterior con SemVer superior e identidad `com.duvanmesal.nexspace`, nombre `NexSpace`, publisher `duvanmesal`, EXE `NexSpace.exe` y modo `currentUser`. Con la beta anterior cerrada, respaldar la biblioteca de prueba y ejecutar el instalador posterior. Verificar una sola entrada de Aplicaciones instaladas, la versión nueva, un solo árbol de procesos y la biblioteca anterior intacta. Comprobar los perfiles y referencias tras otro reinicio. Conservar ambos instaladores y hashes. El actualizador Tauri queda deshabilitado hasta disponer de firma de artefactos, clave pública distribuida y un canal HTTPS de versiones. [Requisitos del actualizador](https://v2.tauri.app/plugin/updater/).
4. Cerrar la beta desde la bandeja y desinstalarla mediante Aplicaciones instaladas. Mantener desmarcada la opción de borrado de datos. Comprobar eliminación de binarios y accesos y conservación de `floating.db`, referencias, respaldos y TXT original. Reinstalar una versión compatible y comprobar que recupera los datos. Registrar esta comprobación por separado de la actualización.

## Registrar una instalación ya realizada

En una consola normal del mismo usuario de Windows que instaló NexSpace, con la aplicación cerrada, ejecutar desde el repositorio:

```powershell
$ensayo = .\tools\NexSpace-Test.ps1 -Test windows-beta-install | ConvertFrom-Json
$id = $ensayo.id
$ensayo | Select-Object id, status, buildId, gitSha, evidenceDirectory
Get-Content -LiteralPath (Join-Path $ensayo.evidenceDirectory 'beta-install-plan.json')
```

La sesión nueva queda BLOCKED mientras falten observaciones. El plan debe corresponder al NSIS que utilizaste. Registra autorización y finalización del instalador que ya ejecutaste. Selecciona `-Outcome Pass` solo cuando hayas observado el criterio e introduce tu propia nota en cada paso. Usa `Fail` ante un fallo observado o `Blocked` cuando no puedas completar la comprobación. Conserva la referencia de prueba existente.

1. **Authorization.** Confirma la autorización explícita que precedió a la instalación.

   ```powershell
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase Authorization -Outcome Pass -Note (Read-Host 'Qué instalación autorizaste')
   ```

2. **Installed.** Confirma que ejecutaste ese NSIS y que la instalación por usuario terminó. El banco compara su versión y SHA-256, verifica el registro de desinstalación en HKCU y compara los binarios instalados con el paquete. Comprueba también la presencia de SQLite y de `logs`.

   ```powershell
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase Installed -Outcome Pass -Note (Read-Host 'Qué resultado mostró el instalador')
   ```

3. **StartMenu.** Abre la beta instalada desde el menú Inicio. Observa NexDock y las tres islas. Conserva NexSpace abierto durante el comando para vincular el host y NexCore de esa apertura.

   ```powershell
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase StartMenu -Outcome Pass -Note (Read-Host 'Qué apareció al abrir NexSpace desde Inicio')
   ```

4. **TrayClosed.** Sal desde la bandeja con **Cerrar NexSpace** y espera a que termine. Indica la ruta absoluta del recurso de prueba ya referenciado en el perfil activo. El banco registra la identidad de la referencia sin guardar la ruta en su evidencia técnica. Si el cierre aún está en curso, repite la fase cuando termine.

   ```powershell
   $referencia = Read-Host 'Ruta absoluta del recurso de prueba ya agregado'
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase TrayClosed -Outcome Pass -Reference $referencia -Note (Read-Host 'Qué ocurrió al cerrar desde la bandeja')
   ```

5. **ReferenceReopened.** Abre otra vez desde Inicio y confirma que sigue la misma referencia en el mismo perfil y contenedor. Ejecuta el comando con NexSpace abierto para acreditar otro host y NexCore. Después sal de nuevo desde la bandeja.

   ```powershell
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase ReferenceReopened -Outcome Pass -Note (Read-Host 'Qué referencia comprobaste después de reabrir')
   .\tools\NexSpace-Test.ps1 -Verify -Session $id
   .\tools\NexSpace-Test.ps1 -Report -Session $id
   ```

Comprueba `checkpointRecorded: true` antes de avanzar. `-Verify` revisa el mismo paquete, el cierre de los procesos observados y la identidad de la referencia en SQLite. La consulta usa modo inmutable de solo lectura con la aplicación cerrada. Si hay un WAL o journal pendiente, el banco deja la comprobación BLOCKED. La persistencia tras reiniciar **Windows** queda NOT_TESTED. Guarda el ID para retomar el mismo ensayo. El recibo histórico `0ebb64c444044be5bf4ce20869e5ecfb` conserva su resultado BLOCKED.

La instalación 0.2.0-beta.1 obtuvo **PASS físico 4/4** en la sesión `871370a497554b6488034a70b1676f71`, build `a33a1661-5d93f078752a4fd89e5bd9b06dc5ec1f`. La referencia `NexSpace-Prueba-Beta.txt` persistió tras reabrir NexSpace. El informe de esa sesión conserva su alcance original.

## Respaldar la biblioteca instalada

Sal desde la bandeja y ejecuta desde el repositorio:

```powershell
python -X utf8 .\tools\test-center\beta_library.py backup
```

El comando exige que NexSpace y NexCore estén cerrados y toma el bloqueo existente de la biblioteca. Abre el SQLite original en modo inmutable de solo lectura, copia su contenido con la API de respaldo, verifica el SHA-256 del original y valida la copia con `integrity_check` y `foreign_key_check`. Compara el estado lógico antes de publicar `manifest.json`. Cada ejecución escribe `floating.db` y su manifiesto en un directorio nuevo bajo `artifacts/beta/backups/`, excluido de Git. Perfiles, contenedores, referencias y configuración quedan en el SQLite respaldado. Los archivos referenciados, la caché WebView2 y los logs permanecen en sus ubicaciones. Un WAL o journal pendiente obliga a esperar un cierre normal. Conserva el respaldo de forma privada porque la base incluye rutas de referencia. [API de respaldo de SQLite](https://sqlite.org/backup.html) · [Lectura con WAL](https://www.sqlite.org/wal.html#read_only_databases).

## Aceptar persistencia después de reiniciar Windows

Usa el mismo usuario y la misma topología de pantallas durante el recorrido. Conserva el perfil y la referencia de prueba existentes. El comando de preparación consulta la instalación y Windows en modo lectura. Las acciones de Inicio, bandeja y reinicio son del operador.

```powershell
$ensayo = .\tools\NexSpace-Test.ps1 -Test windows-beta-restart | ConvertFrom-Json
$id = $ensayo.id
$ensayo | Select-Object id, status, reason, nativeEvidence
```

Si ya tienes una sesión preparada para este recorrido, usa su ID y continúa con las observaciones. Introduce una nota real por fase. Usa `-Outcome Fail` o `Blocked` cuando corresponda y avanza solo con `checkpointRecorded: true`.

1. **RestartBaseline.** Abre NexSpace desde Inicio, comprueba el perfil activo y la referencia `NexSpace-Prueba-Beta.txt`. Registra la observación con las islas abiertas.

   ```powershell
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase RestartBaseline -Outcome Pass -Note (Read-Host 'Perfil, islas y referencia iniciales')
   ```

2. **BeforeRestart.** Sal desde la bandeja, espera el cierre e indica la ruta completa del archivo de prueba. Este punto registra el SHA-256 del original, perfiles, referencias, preferencias, estado inicial de Windows y una copia SQLite validada. Conserva el ID antes de reiniciar.

   ```powershell
   $archivo = Read-Host 'Ruta absoluta de NexSpace-Prueba-Beta.txt'
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase BeforeRestart -Outcome Pass -Reference $archivo -Note (Read-Host 'Cómo cerró la beta')
   $id
   ```

3. Usa **Inicio → Encendido → Reiniciar**. Tras iniciar sesión, abre NexSpace de nuevo desde Inicio y comprueba las islas, el perfil, la referencia y la configuración. Vuelve al repositorio y registra **AfterRestart** con NexSpace abierto.

   ```powershell
   $id = Read-Host 'ID de la sesión que guardaste antes de reiniciar'
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase AfterRestart -Outcome Pass -Note (Read-Host 'Qué apareció tras reiniciar Windows y abrir desde Inicio')
   ```

4. Sal desde la bandeja y registra **RestartClosed** con la misma ruta de prueba. Verifica y genera el informe.

   ```powershell
   $archivo = Read-Host 'La misma ruta absoluta del archivo de prueba'
   .\tools\NexSpace-Test.ps1 -Observe -Session $id -Phase RestartClosed -Outcome Pass -Reference $archivo -Note (Read-Host 'Qué observaste en el cierre final')
   .\tools\NexSpace-Test.ps1 -Verify -Session $id
   .\tools\NexSpace-Test.ps1 -Report -Session $id
   ```

El verificador exige un nuevo `LastBootUpTime` con un evento 12 de `Microsoft-Windows-Kernel-General` correspondiente, posterior al cierre inicial y en la misma máquina. También comprueba el segundo cierre, el respaldo, el estado de la biblioteca y el hash del original. Reabrir NexSpace durante el mismo arranque deja el resultado BLOCKED. [LastBootUpTime](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-operatingsystem) · [Eventos de arranque de Windows](https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/troubleshoot-unexpected-reboots-system-event-logs).

## Aceptar desinstalación o actualización en una VM

Prepara una VM Windows 11 x64 independiente con cuenta y biblioteca desechables, y copia los artefactos íntegros en su checkout. El preflight verifica que la máquina se identifica como virtual. La nota inicial debe confirmar que la VM y sus datos están aislados. Las sesiones quedan BLOCKED si faltan las condiciones. Ningún comando de Test Center ejecuta un instalador o desinstalador.

Para desinstalación usa `-Test windows-beta-uninstall`. Con la beta cerrada registra `TransitionBefore` con `-Reference` para obtener el respaldo. Tras una desinstalación autorizada en la VM, deja desmarcada la opción de borrado y registra `Uninstalled` con la misma `-Reference`. Se verifica ausencia de HKCU, accesos y binarios, y conserva el hash de SQLite. Tras una reinstalación compatible autorizada en esa VM, abre desde Inicio y registra `Reinstalled`.

Para actualización usa `-Test windows-beta-upgrade`. Requiere el NSIS exacto de la instalación inicial y otro NSIS de versión superior con SHA-256 distinto. El plan identifica ambos paquetes. Registra `TransitionBefore` con `-Reference` y la beta cerrada. Después de actualizar en la VM, abre desde Inicio y registra `Upgraded`. Se cotejan HKCU y los binarios con la versión posterior. Si cambia el esquema, el verificador exige un nuevo respaldo de migración íntegro del estado inicial.

Para ambos escenarios usa `-Observe -Session $id -Phase <fase> -Outcome Pass -Note <observación>` y añade `-Reference $archivo` donde se indica. Tras comprobar perfiles y referencias en la versión final, sal desde la bandeja y registra `TransitionClosed` con la misma `-Reference`. Termina con `-Verify -Session $id` y `-Report -Session $id`. El cierre comprueba host, NexCore y los procesos descendientes observados. Las operaciones sobre la instalación real del operador quedan fuera de estos recorridos.

## Alcance de seguridad

- Las páginas se sirven desde el frontend incluido. El host restringe navegación a su origen local. La CSP limita scripts al origen propio, bloquea objetos y marcos, y mantiene estilos inline que utiliza React. La capability local tiene `permissions: []`. Los comandos propios verifican el tipo de ventana, la operación y los identificadores. El selector y OLE entregan rutas a NexCore; la interfaz no dispone de un permiso global de archivos ni de una consola de ejecución.
- El host localiza el sidecar junto a su propio ejecutable y conserva el límite y la correlación del IPC. La beta ignora sesiones de diagnóstico del piloto. Los logs se quedan en el directorio de usuario y no incluyen trazas OLE de rutas de archivos. Los archivos de evidencias de pruebas no se distribuyen.
- En la auditoría del build, npm y NuGet no devolvieron avisos de vulnerabilidad. OSV revisó 457 paquetes del lockfile Rust. El árbol del objetivo Windows usa `cookie 0.18.2`, cuyo aviso afecta procesos Unix que usan `fork`. `chrono`, `glib` y `proc-macro-error` aparecen en el lockfile multisoporte y quedaron fuera del árbol Windows consultado. [Aviso de cookie en RustSec](https://rustsec.org/advisories/RUSTSEC-2026-0594.html) · [API OSV](https://google.github.io/osv.dev/post-v1-querybatch/).
- La firma Authenticode del instalador, la reputación de SmartScreen y la verificación de instalación limpia, actualización y desinstalación en otro Windows siguen pendientes. La evidencia automática del payload cubre ejecución y persistencia con el runtime WebView2 ya presente en la máquina de ensayo.
