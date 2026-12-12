# NexSpace 0.3.0-beta.2 · Candidato de release (2026-12-11)

Candidato interno **sin firmar: no distribuir**. Se preparó con autorización de la persona propietaria, que pidió no
firmar, publicar, subir ni instalar.

## Artefacto

Carpeta: `artifacts/beta/windows/releases/0.3.0-beta.2/2f74afb4-1e3e3b86/` (no se versiona y nunca se sobrescribe).

| Archivo | SHA-256 |
|---|---|
| `NexSpace_0.3.0-beta.2_x64-setup.exe` (48 395 294 bytes, NSIS por usuario) | `05f453c48d445ad2c3fe57b7f5125d7e9d5a8834d0a7a884a5b95b09c0b580b7` |
| `release-notes.md` (copia de `docs/release/notes/0.3.0-beta.2.md`) | `108aa540a176bcbb8398914662bb9f5f916ee745a22f59afdde17d9c2b6be840` |
| `build-manifest.json` | `df0835617f8bc8d39549dd6f66c4ead6302ce3aa909736e0b30fed82e0df768e` |
| `validation-report.json` (copia de `candidato/validation-report.json`) | `f489a1b274849bee8ec7770253528614b45b4bbeff39fdff26fc49a94be410ce` |

- Versión 0.3.0-beta.2 e identificador `com.duvanmesal.nexspace`. Es la versión ya configurada en `package.json`,
  `Cargo.toml` y `tauri.beta.conf.json`; no se había empaquetado ni etiquetado, así que no se cambió.
- Build `2f74afb4-1e3e3b86344d42d9b613dafbbdcb28a7`, generado con `Build-Pilot.ps1 -Beta` y ensamblado con
  `New-BetaRelease.ps1 -AllowUnsignedCandidate`. Estado del manifiesto: `candidate-unsigned: NO DISTRIBUIR`.
- El código es HEAD `2f74afb` más los cambios locales sin confirmar (`cleanSource: false`); no se hizo ningún commit.
  Antes de compilar se guardó una copia de seguridad de esos cambios en
  `artifacts/repository-backup/pre-release-0.3.0-beta.2-20261211-181608/` (parche, archivos no versionados y estado).
- Authenticode: `NotSigned`. Sin firma del actualizador ni `latest.json`.

## Contenido

Las correcciones de 0.3.0-beta.2 (`VALIDACION.md` y los documentos `CORRECCIONES_*`, `FILAS_*`, `MENUS_*` y
`BIENVENIDA_*` de esta carpeta), la portada y el bloqueo del reemplazo de la barra (ADR-025), las dos formas de la barra
(ADR-026) y los nueve estilos de Liquid Glass con la luz del canto y el degradado de la pista (ADR-027). El paquete
compilado contiene los nueve nombres, las dos formas y la cinta de Neon Aurora.

## Pruebas

| Comprobación | Resultado |
|---|---|
| `tsc --noEmit` | PASS |
| `npm test` (motor TypeScript) | PASS 125/125 |
| `cargo test --release` (host Tauri) | PASS 49/49 |
| `dotnet test tests/NexSpace.UnitTests` | PASS 177/177 |
| `dotnet test tests/NexSpace.IntegrationTests` | PASS 62/62 |
| `bench/Test-LiquidGlass.mjs` | PASS 656/656 |
| Compilación `Build-Pilot.ps1 -Beta` | PASS |
| `bench/Test-WindowsBeta.py persistence`: hash e inventario del paquete (288 archivos), primer arranque, perfil y referencia tras reiniciar, migración con copia de seguridad y rechazo de un esquema futuro, en carpetas temporales y sin instalar | PASS (`evidence/persistence-windows-beta.json`) |
| Hashes de la carpeta de release frente a `SHA256SUMS.txt` | PASS |
| Estilos y formas de la barra en ventanas reales (build de laboratorio del mismo código) | PASS (`docs/reports/NexSpace_Gama_Mineral_y_Neon_Aurora.pdf`) |
| Firma del actualizador y `latest.json` | BLOCKED: no se firma sin autorización |
| Instalar sobre la 0.3.0-beta.1 de la persona propietaria (autorizado el 2026-12-11) | PASS: ver «Instalación real» |
| Actualización real desde 0.3.0-beta.1 por el actualizador y desinstalación | NOT_TESTED: la actualización real necesita una versión firmada con la clave de publicación |
| Flujo del actualizador con clave de prueba (Release Test) | NOT_TESTED, preparado para prueba manual: dos versiones de «NexSpace Release Test» (0.3.0-beta.1 → 0.3.0-beta.2) firmadas con una clave de PRUEBA desechable; paquete nuevo verificado (`Verify-UpdateRelease.mjs` PASS) y servidor local comprobado. Pasos en [PRUEBA_MANUAL.md](PRUEBA_MANUAL.md) |
| Ratón y teclado físicos, varios monitores, escalas 125/150 %, contraste alto real, lector de pantalla, portátil con batería | NOT_TESTED |

## Para publicarla (decisiones de la persona propietaria)

1. Confirmar los cambios en Git para que el build salga de un árbol limpio.
2. Construir firmado con `Build-SignedBeta.ps1` (pide la contraseña de la clave), que vuelve a ensamblar y verifica.
3. Etiquetar `v0.3.0-beta.2`, crear el borrador en GitHub, publicarlo y actualizar `updater-beta`
   (`docs/release/README.md`, pasos 4 a 8).

## Instalación real (2026-12-11, autorizada por la persona propietaria)

Instalación del candidato sobre NexSpace 0.3.0-beta.1 en `%LOCALAPPDATA%\NexSpace`, con los datos reales en
`%LOCALAPPDATA%\com.duvanmesal.nexspace`.

| Paso | Resultado |
|---|---|
| SHA-256 del instalador antes de ejecutarlo: `05F453C4…C0B580B7` | PASS |
| Copia independiente de los datos antes de instalar: `artifacts/beta/backups/pre-install-0.3.0-beta.2-20261211-192606/` (`floating.db`, `app-version.json`, `updater.json`, `backups`, `logs` y huella por tabla) | PASS |
| NexSpace cerrado antes de instalar; instalador en modo silencioso (`/S`): código 0 en 7 s | PASS |
| Registro de Windows y ejecutable en 0.3.0-beta.2; la instalación no modificó los datos | PASS |
| Al abrir, copia `20261212T002632Z-version-change-0.3.0-beta.1-to-0.3.0-beta.2` creada antes de marcar la versión nueva (00:26:32.527 frente a 00:26:32.664 UTC); `quickCheck: ok`, esquema 3 | PASS |
| La copia contiene exactamente los datos anteriores (huella de las 6 tablas idéntica) | PASS |
| NexSpace abre: host, NexCore y agente de la barra en marcha; NexDock y los 3 contenedores abiertos visibles; sin errores en los registros | PASS |
| Perfiles, categorías (3), elementos (23), relaciones, apariencia y sesión idénticos tras abrir | PASS |
| Contenedores: mismos 4, con los mismos nombres, tamaños y estado. Solo «Juegos» bajó de y = 68 a y = 88: la regla nueva de 16 px de separación lo apartó de «Aplicaciones» (contraído, termina en y = 72) | PASS (cambio esperado de 0.3.0-beta.2) |
| La ventana Espacio de trabajo no se abre sola al iniciar | Sin cambio: la preferencia `ShowManagerOnStartup` solo la usaba la app WinUI antigua; en Tauri se abre desde NexDock o la bandeja, igual que en beta.1 |

Esta instalación no puede actualizarse sola: el candidato no lleva firma del actualizador. Para volver a beta.1:
desinstalar sin borrar los datos e instalar
`artifacts/beta/windows/releases/0.3.0-beta.1/ab1999a1-1fc7a421/NexSpace_0.3.0-beta.1_x64-setup.exe`.

