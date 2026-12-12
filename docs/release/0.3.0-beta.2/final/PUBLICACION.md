# NexSpace 0.3.0-beta.2 · Build firmado y publicación

Fecha: 2026-12-11. **Estado: PUBLICADA como beta pública (pre-release) y anunciada en el canal `updater-beta`**, con
autorización de la persona propietaria.

- Release: <https://github.com/duvanmesal/NexSpace/releases/tag/v0.3.0-beta.2>, título `NexSpace 0.3.0-beta.2 | Public Beta`.
- Commit `bc66860ddcbdc52fd1714f1135587630413eb728` (rama `experiment/tauri-nexcore`, en `origin`). Etiqueta anotada
  `v0.3.0-beta.2` sobre ese commit.
- Canal: <https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json> anuncia 0.3.0-beta.2.
  La etiqueta `updater-beta` no se movió; solo se sustituyó su `latest.json` y se actualizó su texto.

## Artefactos

Carpeta: `artifacts/beta/windows/releases/0.3.0-beta.2/bc66860d-f82e52f0/` (build `bc66860d-f82e52f09e454d199ac8ec6e0fed24b7`).

| Archivo | Bytes | SHA-256 |
|---|---|---|
| `NexSpace_0.3.0-beta.2_x64-setup.exe` | 48 379 955 | `EA0F56C9843D6199AEDB4561680611B68E5F7988F0E4203B54F1A675662ADC4E` |
| `NexSpace_0.3.0-beta.2_x64-setup.exe.sig` | 456 | en `SHA256SUMS.txt` |
| `latest.json` | 7 818 | en `SHA256SUMS.txt` |
| `SHA256SUMS.txt` | 368 | — |

Clave pública de publicación: `src-tauri/updater/nexspace-updater.pub`, SHA-256 `363C3C54…06FEFB`, la misma que en
0.3.0-beta.1. El instalador no tiene firma Authenticode.

## Comprobaciones

| Comprobación | Resultado | Evidencia |
|---|---|---|
| Commit solo con los cambios de la versión (115 archivos); fuera quedaron archivos protegidos, carpetas de herramientas, `docs/design-intelligence/`, dos informes no citados y el borrado local de informes antiguos | PASS | `git show --stat bc66860` |
| Código del payload sin cambios sin confirmar en el momento del build | PASS | `git status` de `src`, `src-tauri`, `core`, `src/NexSpace.*`, `tests` |
| Build firmado con la clave oficial (contraseña introducida por la persona propietaria con entrada oculta) | PASS | `Build-SignedBeta.ps1` |
| `Verify-UpdateRelease.mjs`: firma Ed25519 sobre el instalador, id de clave, versión firmada, `latest.json`, URLs, `SHA256SUMS.txt` y `build-manifest.json` (27 comprobaciones) | PASS | `verification.json` en la carpeta de la release |
| Payload: clave de producción, endpoint `updater-beta`, sin claves ni endpoint de prueba | PASS | `package.json` del build |
| Persistencia, migración y rechazo de un esquema futuro sobre el payload firmado, sin instalar | PASS | `evidence/windows-beta.json` |
| Pruebas automáticas del código (TS 125, Rust 49, .NET 177 + 62, interfaz 656) | PASS | `validation-report.json` |
| Instalación real del mismo código sobre 0.3.0-beta.1 | PASS | `../candidato/CANDIDATO.md` |
| Descarga pública sin sesión de los 4 archivos y del canal: idénticos a los firmados; canal en 0.3.0-beta.2 con URL al instalador de `v0.3.0-beta.2`; firma verificada sobre la copia descargada | PASS | `public-verification.json` |
| Actualización real 0.3.0-beta.1 → 0.3.0-beta.2 desde una instalación firmada | NOT_TESTED |  |
| Ratón físico, varios monitores, otras escalas, contraste alto real | NOT_TESTED |  |

## Sustituir el candidato sin firma de la instalación personal

La instalación personal tiene el candidato 0.3.0-beta.2 sin firma, que no puede actualizarse solo. Se sustituye
instalando el instalador firmado encima:

1. Cerrar NexSpace desde la bandeja (Salir).
2. Ejecutar `NexSpace_0.3.0-beta.2_x64-setup.exe` de la release (comprobar antes su SHA-256). Si el instalador avisa de
   que la misma versión ya está instalada, elegir reinstalar. Nunca marcar la opción de borrar los datos de la aplicación.
3. Los datos de `%LOCALAPPDATA%\com.duvanmesal.nexspace` no se tocan. Al ser la misma versión no hay migración ni copia
   `version-change`.
4. En Configuración, sección Actualizaciones, debe aparecer «Verificada con la clave de NexSpace», y «Buscar
   actualizaciones» debe responder que NexSpace está actualizado.
