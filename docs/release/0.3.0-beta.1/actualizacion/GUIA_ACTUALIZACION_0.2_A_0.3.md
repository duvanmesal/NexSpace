# Actualizar tu instalación de NexSpace de 0.2.0-beta.1 a 0.3.0-beta.1

Guía para hacerlo tú mismo con el instalador oficial publicado. Nada de esta guía se ha ejecutado sobre tu instalación: solo se hicieron comprobaciones de lectura (2026-12-07).

## Lo que ya se comprobó (solo lectura)

| Comprobación | Resultado |
|---|---|
| Instalación: `%LOCALAPPDATA%\NexSpace`, por usuario, versión 0.2.0-beta.1 (registro y `NexSpace.exe`) | OK |
| Integridad: los 288 archivos de programa son idénticos byte a byte al build oficial de 0.2.0-beta.1 (`a33a1661`); más `uninstall.exe` = 289 | OK |
| Datos: `%LOCALAPPDATA%\com.duvanmesal.nexspace` (`floating.db`, `webview\`, `logs\`, `backups\`, `instance.lock`). No hay datos en `%APPDATA%` | OK |
| Base SQLite: esquema 3, modo `delete` (sin `-wal`), `quick_check` e `integrity_check` = ok, sin errores de claves foráneas | OK |
| Qué hay en cada sitio: perfiles, contenedores, referencias, categorías, NexDock y tema → `floating.db`. Pequeñas preferencias de la interfaz (vista lista/cuadrícula, pestaña abierta) → almacenamiento de WebView en `webview\` | OK |
| Migración: 0.3.0 usa el **mismo esquema 3**; no migra nada. Al abrirse por primera vez guarda sola una copia coherente en `backups\…-version-change-anterior-to-0.3.0-beta.1` | Compatible |
| Prueba previa 0.2.0 (`a33a1661`, el mismo build que tienes) → 0.3.0 en la identidad aislada, con conservación de datos | PASS (`evidence/upgrade-upgrade.json`) |
| Mismos 288 archivos de programa en 0.2.0 y 0.3.0: instalar encima no deja archivos sobrantes | OK |
| Instalador publicado: SHA-256 `0350184F6516394A61A5F45C9EDAA076600A759F3C7A87B2046F7DC7EE364F26` (descarga pública verificada) | OK |
| Instalador de 0.2.0-beta.1 para volver atrás: disponible en el repositorio (`builds/a33a1661…`), SHA-256 `05237AECD5A3D2A9196E22CA235B4BACBEBE43C85AF26AE9B6421DA870244AA5` | OK |

**Punto delicado:** al detectar 0.2.0, el instalador (en inglés) propone por defecto *Uninstall before installing*. Esa opción abre el desinstalador de 0.2.0, que tiene la casilla *Delete the application data*: si se marcara, borraría tus datos **y** las copias automáticas. Por eso en el paso 5 eliges **Do not uninstall**. No hace falta desinstalar 0.2.0.

Los comandos se ejecutan en PowerShell normal (sin administrador), desde `C:\Users\<usuario>\Documents\NEXSPACE`.

---

## 1. Cerrar NexSpace

- **Haz:** clic derecho en el icono de NexSpace de la bandeja → *Salir*.
- **Verás:** desaparecen los contenedores y NexDock.
- **Verifica:**

  ```powershell
  Get-Process | Where-Object ProcessName -like 'NexSpace*'
  ```

  No debe mostrar nada.
- **Si falla:** si sigue apareciendo algún proceso, espera 10 s y repite. Si persiste, cierra sesión de Windows y vuelve a entrar. No uses el Administrador de tareas para matar procesos mientras haya escrituras pendientes.

## 2. Registrar el estado inicial

- **Haz:**

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\docs\release\0.3.0-beta.1\actualizacion\Get-NexSpaceState.ps1 -Out "$HOME\NexSpace-respaldo\estado-antes.json"
  ```

- **Verás** un JSON con `registryVersion` y `exeVersion` = `0.2.0-beta.1`, `installFiles` = 289, `running` vacío, `quickCheck` e `integrityCheck` = `ok`, y los recuentos de tablas y `categories`.
- **Verifica:** guarda el archivo; lo compararás al final. El script solo lee (no muestra nombres ni rutas de tus referencias).
- **Si falla:** si `quickCheck` no es `ok`, **no actualices**: compárteme el JSON. Si dice «python no disponible», el resto vale, pero avísame.

## 3. Copia de seguridad completa (y verificada)

- **Haz:**

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\docs\release\0.3.0-beta.1\actualizacion\Backup-NexSpaceData.ps1
  ```

- **Verás:** `Respaldo: C:\Users\<usuario>\NexSpace-respaldo\0.2.0-beta.1-<fecha>` y un JSON con `"result": "PASS"`, `mismatches` vacío y `previousInstaller.sha256` = `05237AEC…44AA5`.
- **Verifica:** la carpeta contiene `datos\` (copia completa de `com.duvanmesal.nexspace`, incluida `webview\`), `NexSpace_0.2.0-beta.1_x64-setup.exe` y `respaldo.json`. El script compara el SHA-256 de cada archivo con el original. Solo escribe en esa carpeta nueva.
- **Opcional:** copia esa carpeta también a un USB o disco externo.
- **Si falla:** «NexSpace está abierto» → vuelve al paso 1. `FAIL` o `mismatches` con archivos → no sigas y compárteme la salida. `PASS (sin instalador 0.2.0)` → la copia de datos es válida, pero avísame antes de seguir.

## 4. Descargar el instalador oficial y comprobar su SHA-256

- **Haz:** descarga <https://github.com/duvanmesal/NexSpace/releases/download/v0.3.0-beta.1/NexSpace_0.3.0-beta.1_x64-setup.exe> (queda en *Descargas*) y ejecuta:

  ```powershell
  (Get-FileHash "$HOME\Downloads\NexSpace_0.3.0-beta.1_x64-setup.exe" -Algorithm SHA256).Hash -eq '0350184F6516394A61A5F45C9EDAA076600A759F3C7A87B2046F7DC7EE364F26'
  ```

- **Verás:** `True`.
- **Verifica:** el archivo pesa 48.030.957 bytes.
- **Si falla:** `False` → **no lo ejecutes**; bórralo, descárgalo otra vez y repite. Si vuelve a dar `False`, avísame. No uses otra copia del instalador (por ejemplo, la de `artifacts`): usa la publicada.

## 5. Ejecutar el instalador

- **Haz:** doble clic en el instalador descargado.
  1. Windows SmartScreen: «Windows protegió su PC» / «Editor desconocido» (el instalador no tiene firma Authenticode) → **Más información** → **Ejecutar de todas formas**. Solo si el paso 4 dio `True`.
  2. *Welcome* → *Next*.
  3. Página *Already Installed* («An older or unknown version of NexSpace is installed…»): marca **Do not uninstall** → *Next*.
  4. Página de carpeta: debe mostrar `C:\Users\<usuario>\AppData\Local\NexSpace` (la de tu instalación actual). **No la cambies** → *Install*. No pide permisos de administrador.
  5. Al terminar la copia, *Next*.
  6. Última página: deja marcada *Run NexSpace*. *Create desktop shortcut* es opcional (crea un acceso directo en el escritorio). → *Finish*.
- **Verás:** progreso de copia de archivos y, al terminar, NexSpace se abre.
- **Verifica:** no apareció ninguna ventana de desinstalación ni la casilla *Delete the application data*.
- **Si falla:**
  - Si por error se abre el desinstalador de 0.2.0: **no marques** *Delete the application data* y pulsa **Cancel**. Vuelve a ejecutar el instalador y elige *Do not uninstall*.
  - Si avisa de que NexSpace está en uso: *Cancel*, repite el paso 1 y vuelve a empezar este paso.
  - Si el instalador termina con error: no lo repitas varias veces; haz una captura del mensaje y ve a la sección de recuperación (caso A).

## 6. Primer arranque de 0.3.0

- **Haz:** espera a que NexSpace abra (si no se abrió solo, desde el menú Inicio → *NexSpace*).
- **Verás:** tus contenedores en sus posiciones, con el diseño Liquid Glass 3.2. El primer arranque puede tardar unos segundos más: antes de abrir la biblioteca guarda una copia automática.
- **Verifica:** NexSpace muestra tu perfil y tus contenedores, no la biblioteca de ejemplo («Archivos», «Juegos», «Aplicaciones» vacíos).
- **Si falla:**
  - No abre o se cierra → recuperación, caso A.
  - Aparece la biblioteca de ejemplo o faltan contenedores → **no cambies nada en la app**, ciérrala (Salir) y ve al caso B.

## 7. Comprobar versión, actualizaciones y firma

- **Haz:** abre *Configuración* → *Actualizaciones*.
- **Verás:**
  - *Versión instalada*: `0.3.0-beta.1`.
  - *Canal*: `Beta`.
  - *Firma*: «Verificada con la clave de NexSpace».
- **Haz:** pulsa **Buscar actualizaciones**.
- **Verás:** «Buscando actualizaciones…» y después «NexSpace está actualizado.». *Última búsqueda* muestra la hora actual.
- **Verifica:** no aparece ningún aviso en rojo. No pulses *Descargar* ni *Instalar…* si apareciera otra versión: avísame antes.
- **Si falla:**
  - «Clave pública pendiente» o «Este paquete no incluye la clave…» → no es el instalador publicado. Avísame.
  - Error en la búsqueda → comprueba la conexión, pulsa *Reintentar* y abre <https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json> en el navegador (debe descargar un JSON). Envíame el texto exacto del error.

## 8. Comprobar tus datos y NexDock

- **Haz y verifica:**
  1. **Perfiles**: el mismo perfil activo de antes (selector de perfiles).
  2. **Contenedores**: el mismo número y nombre que antes, en sus posiciones.
  3. **Referencias**: el mismo número de elementos en cada contenedor; abre uno con doble clic (se abre con la aplicación asociada de Windows).
  4. **Categorías**: las mismas en NexDock.
  5. **NexDock**: aparece como antes (el modo clásico sigue siendo el predeterminado; la barra complementaria solo se activa si tú la eliges en *Configuración* → *Barra de tareas*). Pulsa una categoría y comprueba que abre su contenedor.
  6. **Apariencia**: el tema es el que tenías.
- **Si falla:** si falta algo, cierra NexSpace (Salir) **sin hacer cambios** y ve al caso B. Si algo se ve distinto pero los datos están, anótalo para reportarlo (el diseño es provisional).

## 9. Registrar el estado final

- **Haz:** cierra NexSpace (bandeja → Salir) y ejecuta:

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\docs\release\0.3.0-beta.1\actualizacion\Get-NexSpaceState.ps1 -Out "$HOME\NexSpace-respaldo\estado-despues.json"
  ```

- **Verás:**
  - `registryVersion` y `exeVersion` = `0.3.0-beta.1`, `installFiles` = 289.
  - `quickCheck` e `integrityCheck` = `ok`, `userVersion` = 3.
  - Mismos recuentos de tablas y `categories` que en `estado-antes.json` (salvo que hayas añadido o quitado algo en el paso 8).
  - `appVersionMarker.version` = `0.3.0-beta.1`.
  - En `backups`, una copia `version-change` de `anterior` a `0.3.0-beta.1` con `quickCheck` = `ok` y `sha256Matches` = `true`.
- **Verifica:** que el hash de la base cambie es normal (0.3.0 guarda su estado al cerrar).
- **Si falla:** si los recuentos bajan sin que hayas borrado nada → caso B.

---

## Recuperación

Ninguno de estos pasos borra nada: lo que se sustituye se renombra.

### A. NexSpace 0.3.0 no arranca o el instalador falla

1. No reinstales en bucle. Comprueba si queda algún proceso (paso 1).
2. Vuelve a ejecutar una vez el instalador verificado (paso 5, *Do not uninstall*).
3. Si sigue sin arrancar, envíame:
   - `estado-despues.json` (paso 9);
   - la captura del error;
   - las últimas líneas de `%LOCALAPPDATA%\com.duvanmesal.nexspace\logs\events.jsonl`, revisadas antes por ti.
4. Si necesitas NexSpace ya, sigue el caso C.

### B. Faltan datos con 0.3.0

1. Cierra NexSpace (Salir).
2. Restaura la base desde tu copia manual:

   ```powershell
   $d = "$env:LOCALAPPDATA\com.duvanmesal.nexspace"
   ```
   ```powershell
   Rename-Item "$d\floating.db" "floating.db.revisar-$(Get-Date -Format yyyyMMdd-HHmmss)"
   ```
   ```powershell
   Copy-Item "$HOME\NexSpace-respaldo\0.2.0-beta.1-<fecha>\datos\floating.db" "$d\floating.db"
   ```

   Sustituye `<fecha>` por el nombre real de la carpeta del paso 3.
3. Abre NexSpace. Al ser una base de esquema 3, 0.3.0 la abre sin migrar.
4. Alternativa: la copia automática de `backups\<fecha>-version-change-anterior-to-0.3.0-beta.1\floating.db` (comprueba antes su `manifest.json`: `quickCheck` = `ok`).

### C. Volver a 0.2.0-beta.1

1. Cierra NexSpace (Salir).
2. *Configuración de Windows* → *Aplicaciones* → *Aplicaciones instaladas* → *NexSpace* → *Desinstalar*. En el desinstalador **no marques** *Delete the application data*.
3. Aparta los datos de 0.3.0 y restaura los de 0.2.0:

   ```powershell
   Rename-Item "$env:LOCALAPPDATA\com.duvanmesal.nexspace" "com.duvanmesal.nexspace.0.3.0-$(Get-Date -Format yyyyMMdd-HHmmss)"
   ```
   ```powershell
   Copy-Item "$HOME\NexSpace-respaldo\0.2.0-beta.1-<fecha>\datos" "$env:LOCALAPPDATA\com.duvanmesal.nexspace" -Recurse
   ```
4. Ejecuta `NexSpace_0.2.0-beta.1_x64-setup.exe` desde la carpeta de respaldo. Antes comprueba que su SHA-256 es `05237AECD5A3D2A9196E22CA235B4BACBEBE43C85AF26AE9B6421DA870244AA5`.
5. Ejecuta el paso 2 y compara con `estado-antes.json`.

Los cambios hechos mientras usabas 0.3.0 quedan en la carpeta renombrada; no se pierden, pero 0.2.0 no los verá.

---

## Qué compartir para validar la actualización

1. `estado-antes.json` y `estado-despues.json` (solo contienen versiones, recuentos, hashes y estados; ni nombres ni rutas de tus archivos).
2. La salida del paso 3 (`"result"` y `mismatches`) y el `True` del paso 4.
3. Una captura de *Configuración* → *Actualizaciones* después de *Buscar actualizaciones* (versión, canal, firma y mensaje).
4. Para los pasos 5 a 8: OK o la descripción del problema (sin capturas que muestren nombres de archivos personales).
5. Si algo falló: el texto exacto del error.

No compartas `floating.db`, la carpeta `webview\` ni los registros sin revisarlos.
