# NexSpace 0.3.0-beta.2 · Cómo probar el candidato a mano

Candidato interno sin firmar (build `2f74afb4-1e3e3b86344d42d9b613dafbbdcb28a7`). Resumen técnico y pruebas
automáticas: [CANDIDATO.md](CANDIDATO.md).

## Archivos

| Qué | Ruta |
|---|---|
| Instalador | `C:\Users\Duvan\Documents\NEXSPACE\artifacts\beta\windows\releases\0.3.0-beta.2\2f74afb4-1e3e3b86\NexSpace_0.3.0-beta.2_x64-setup.exe` |
| Informe de validación | `C:\Users\Duvan\Documents\NEXSPACE\docs\release\0.3.0-beta.2\candidato\validation-report.json` (copia idéntica junto al instalador) |
| Notas de la versión | `C:\Users\Duvan\Documents\NEXSPACE\docs\release\notes\0.3.0-beta.2.md` |
| Capturas de los estilos | `C:\Users\Duvan\Documents\NEXSPACE\docs\reports\NexSpace_Gama_Mineral_y_Neon_Aurora.pdf` |

Antes de probar, comprueba que el instalador es el verificado. Debe dar `05F453C48D445AD2C3FE57B7F5125D7E9D5A8834D0A7A884A5B95B09C0B580B7`:

```powershell
(Get-FileHash "C:\Users\Duvan\Documents\NEXSPACE\artifacts\beta\windows\releases\0.3.0-beta.2\2f74afb4-1e3e3b86\NexSpace_0.3.0-beta.2_x64-setup.exe").Hash
```

## Opción A (recomendada): probar sin instalar

Ejecuta los mismos archivos que instala el instalador, con una biblioteca nueva en una carpeta temporal. Tu instalación
0.3.0-beta.1 y sus datos no se tocan.

1. Si tienes NexSpace abierto, ciérralo desde la bandeja (Salir), para no ver dos NexDock a la vez.
2. Abre PowerShell y ejecuta:

   ```powershell
   $id = [guid]::NewGuid().ToString('N').Substring(0,8); $data = Join-Path $env:TEMP "NexSpace-Phase4-beta-$id"; $app = Join-Path $env:TEMP "NexSpace-candidato-$id"; New-Item -ItemType Directory $data | Out-Null; Copy-Item -Recurse "C:\Users\Duvan\Documents\NEXSPACE\artifacts\beta\windows\builds\2f74afb4-1e3e3b86344d42d9b613dafbbdcb28a7\payload" $app; Start-Process "$app\NexSpace.exe" -ArgumentList '--beta-smoke', "`"$data`""; "Datos: $data"
   ```

   El nombre de la carpeta de datos debe empezar por `NexSpace-Phase4-beta-` y estar directamente en `%TEMP%`: la aplicación
   rechaza cualquier otra ruta.
3. Debe aparecer la bienvenida (es una biblioteca nueva) y tres contenedores vacíos: Archivos, Juegos y Aplicaciones.
4. Para cerrar, usa Salir en la bandeja. Si no respondiera, en la misma ventana de PowerShell:

   ```powershell
   New-Item -ItemType File "$data\smoke-stop" | Out-Null
   ```
5. Al terminar puedes borrar las dos carpetas de `%TEMP%` que empiezan por `NexSpace-Phase4-beta-` y `NexSpace-candidato-`.

En este modo «Buscar actualizaciones» está desactivado; es lo esperado.

## Opción B: instalarlo sobre tu instalación

Solo si quieres probar la instalación en sí. Ten en cuenta:

- Sustituye tu NexSpace 0.3.0-beta.1. Tus datos se conservan: NexSpace hace una copia de seguridad automática en
  `%LOCALAPPDATA%\com.duvanmesal.nexspace\backups\` (carpeta `…-version-change-…`) antes de usarlos.
- Este candidato **no puede actualizarse solo**: no lleva la firma del actualizador. Para recibir actualizaciones tendrás
  que reinstalar después la versión firmada.
- Windows puede avisar de «Editor desconocido» (sin firma Authenticode).
- Para volver atrás: desinstala NexSpace desde Aplicaciones instaladas sin borrar los datos e instala
  `C:\Users\Duvan\Documents\NEXSPACE\artifacts\beta\windows\releases\0.3.0-beta.1\ab1999a1-1fc7a421\NexSpace_0.3.0-beta.1_x64-setup.exe`.
  La base de datos no cambia de formato. Si elegiste uno de los estilos nuevos, 0.3.0-beta.1 no lo conoce y mostrará su
  estilo por defecto.

## Prueba del actualizador (ensayo aislado)

Tu NexSpace real solo acepta actualizaciones firmadas con tu clave y publicadas en GitHub, así que el actualizador se
prueba con **NexSpace Release Test**. Es una aplicación aparte, con otro nombre, otra carpeta de instalación y otros datos
(`%LOCALAPPDATA%\com.duvanmesal.nexspace.releasetest`). Se compiló con el mismo código que el candidato y se firmó con una
clave de PRUEBA desechable, creada solo para esto y guardada fuera del repositorio
(`%TEMP%\NexSpace-rt-keys-20261211b\`). Esa clave no sirve para publicar: los scripts la rechazan. Las dos versiones solo
buscan actualizaciones en tu propio equipo (`http://127.0.0.1:8765`), nunca en Internet.

| Qué | Ruta | SHA-256 |
|---|---|---|
| Versión vieja (instalar) | `C:\Users\Duvan\Documents\NEXSPACE\artifacts\release-test\windows\builds\2f74afb4-224e5105b80c4f5eab64cc2a9b7237f7\NexSpace Release Test_0.3.0-beta.1_x64-setup.exe` | `E65CD6C29DC654075E153EE44AD2957FC5A1ABCB954C910D471B5EBEC1BFA5F7` |
| Versión nueva (la descarga el actualizador) | `C:\Users\Duvan\Documents\NEXSPACE\artifacts\release-test\windows\releases\0.3.0-beta.2\2f74afb4-0b3f0c9f\` | `EF45AA7D2A590242489D5164F6C938DC38CED07DEA026687FB9216F0D37C177D` |
| Servidor local de actualizaciones | `C:\Users\Duvan\Documents\NEXSPACE\artifacts\release-test\windows\servidor-0.3.0-beta.2\` | — |

Comprobado antes de entregar: la firma, los hashes y el manifiesto de la versión nueva (`Verify-UpdateRelease.mjs`, PASS).
Las dos versiones llevan la misma clave pública de prueba, y el servidor local sirve `latest.json` (0.3.0-beta.2) y el
instalador con el hash correcto. No he instalado ninguna de las dos: la instalación y la actualización las haces tú.

1. Cierra NexSpace desde la bandeja, para no ver dos NexDock a la vez.
2. Arranca el servidor local en una ventana de PowerShell y déjala abierta durante toda la prueba:

   ```powershell
   python "C:\Users\Duvan\Documents\NEXSPACE\prototypes\web-shell\bench\Update-TestServer.py" "C:\Users\Duvan\Documents\NEXSPACE\artifacts\release-test\windows\servidor-0.3.0-beta.2" 8765
   ```
3. Instala la versión vieja con doble clic en `NexSpace Release Test_0.3.0-beta.1_x64-setup.exe`. Windows puede avisar de
   «Editor desconocido».
   - Si ya existen datos de un ensayo anterior (del 2026-12-07), verás sus contenedores de prueba. Es normal.
4. En NexSpace Release Test abre Configuración, sección Actualizaciones. Debe mostrar:
   - Versión instalada 0.3.0-beta.1;
   - Canal Beta;
   - Firma «Clave de PRUEBA (solo entorno aislado)».
5. Pulsa **Buscar actualizaciones**. Debe ofrecer «NexSpace 0.3.0-beta.2 · beta» con sus notas.
6. Pulsa **Descargar** y luego **Instalar…**. La aplicación se cierra, se actualiza y vuelve a abrirse.
7. Comprueba que:
   - Versión instalada es 0.3.0-beta.2;
   - tus contenedores de prueba siguen ahí;
   - en `%LOCALAPPDATA%\com.duvanmesal.nexspace.releasetest\backups\` hay una copia `…-pre-update-…` o `…-version-change-…` nueva;
   - un nuevo «Buscar actualizaciones» responde que está al día.
8. Opcional, fallos controlados. Edita `control.json` en la carpeta del servidor antes de pulsar Buscar o Descargar:
   - `"files": {"mode": "corrupt"}`: el paquete llega alterado. Debe rechazarse por la firma, sin instalar nada.
   - `"files": {"mode": "interrupt"}`: la descarga se corta a la mitad. Debe dar error y permitir reintentar.
   - `"beta": {"status": 500}`: el servidor falla. Debe mostrar un error y «Reintentar».

   Vuelve a `"normal"` y `"status": 200` al terminar.
9. Para terminar:
   - cierra NexSpace Release Test (bandeja › Salir);
   - detén el servidor con Ctrl+C;
   - si quieres, desinstala «NexSpace Release Test» desde Aplicaciones instaladas. Tu NexSpace real no se ve afectado.

El servidor anota cada petición en `requests.log`, dentro de su carpeta. Si algo falla, guarda ese archivo y la carpeta
`logs` de los datos de Release Test.

## Qué revisar

Marca cada punto con PASS, FAIL o NOT_TESTED. Usa carpetas y archivos de prueba, no tus documentos.

**Instalación** (solo opción B)
- [ ] El instalador termina sin errores y NexSpace arranca con tus contenedores, perfiles y categorías intactos.
- [ ] Configuración, sección Actualizaciones: «Versión instalada» es 0.3.0-beta.2.
- [ ] Existe la copia de seguridad nueva `…-version-change-…` en la carpeta `backups`.

**Estilos** (Apariencia › Estilos y materiales, tema oscuro)
- [ ] Los nueve estilos aparecen con su nombre: Diamante Nítido, Selenita Bruma, Zafiro Marea, Neon Eléctrico, Neon Aurora,
  Cuarzo Rocío, Ónix Eclipse, Ópalo Prisma y Ágata Tinta.
- [ ] Cada uno se ve como en el informe PDF: contenedores, Espacio de trabajo y NexDock.
- [ ] Al mover el ratón sobre un contenedor, la luz del borde sigue al puntero sin parpadeos.
- [ ] El texto se lee bien sobre tu fondo de pantalla, claro y oscuro.
- [ ] Con tema claro, los tres básicos conservan su vidrio de antes.
- [ ] El estilo elegido sigue tras cerrar y volver a abrir.

**Forma de la barra** (Apariencia › NexDock Taskbar, modo Companion)
- [ ] NexDock Obsidian y Taskbar clásica: al cambiar solo cambia la silueta; el estilo, las aplicaciones y los módulos
  siguen iguales.
- [ ] Con música sonando (Spotify, navegador…), la pista toma el color de la portada y el texto se lee.
- [ ] «Apartarse»: con una ventana maximizada, NexDock pasa detrás y vuelve al dejar el puntero en el borde inferior.
- [ ] Un juego o vídeo a pantalla completa oculta NexDock y vuelve al salir.

**Contenedores**
- [ ] Modo Adaptativo: al añadir elementos crece sin tapar el contenedor de abajo; pagina solo si no cabe.
- [ ] Ctrl + clic selecciona varios; «Quitar N» pide confirmación y el archivo original sigue en su sitio.
- [ ] «Igualar tamaños» cambia todos los contenedores elegidos y se mantiene tras reiniciar.
- [ ] Los menús (⋯ y clic derecho) se ven enteros, también en contenedores pequeños.
- [ ] «Importar carpeta a NexSpace…» con una carpeta de prueba: la copia se abre aunque borres la carpeta de prueba.

**Lo que las pruebas automáticas no cubren**
- [ ] Ratón y teclado físicos (Tab, flechas, Esc, menú contextual con Mayús + F10).
- [ ] Segundo monitor y escala de pantalla al 125 % o 150 %.
- [ ] Contraste alto de Windows: NexSpace usa los colores del sistema, sin neón.
- [ ] «Reducir movimiento» (Configuración de Windows › Accesibilidad › Efectos visuales › Efectos de animación).

Si algo falla, anota qué hiciste, qué esperabas y qué pasó, y la carpeta `logs` de los datos
(`$data\logs` en la opción A; `%LOCALAPPDATA%\com.duvanmesal.nexspace\logs` en la opción B).
