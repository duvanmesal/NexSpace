**Beta pública de prueba para Windows 11 x64.** NexSpace organiza accesos a tus archivos, carpetas y aplicaciones en contenedores sobre el escritorio. Esta versión es para probar y enviarnos comentarios: puede tener errores y su diseño todavía es provisional.

## Instalación

1. Descarga `NexSpace_0.3.0-beta.1_x64-setup.exe` (abajo, en *Assets*).
2. (Recomendado) Comprueba su SHA-256 en PowerShell:
   ```powershell
   Get-FileHash .\NexSpace_0.3.0-beta.1_x64-setup.exe -Algorithm SHA256
   ```
   Debe ser `0350184F6516394A61A5F45C9EDAA076600A759F3C7A87B2046F7DC7EE364F26`.
3. Ejecútalo. Se instala solo para tu usuario y no pide permisos de administrador.
4. Windows SmartScreen mostrará «Windows protegió tu PC» y «Editor desconocido», porque el instalador **no tiene firma Authenticode** (certificado de editor de código). Si el hash coincide, pulsa *Más información* → *Ejecutar de todas formas*.

Para desinstalar: *Configuración de Windows › Aplicaciones › Aplicaciones instaladas › NexSpace*. Tus datos se conservan en `%LOCALAPPDATA%\com.duvanmesal.nexspace`.

## Novedades

- **Liquid Glass 3.2**: tamaños de contenedor, paginación, búsqueda y ordenación, distribución en el escritorio.
- **NexDock Taskbar 1.0**: barra complementaria opcional, ajustada al contenido y centrada. No modifica ni sustituye la barra de tareas de Windows. El modo clásico sigue siendo el predeterminado.
- **Actualizaciones** en *Configuración › Actualizaciones*: búsqueda manual, canal beta y búsqueda automática opcional (desactivada por defecto). Los paquetes van firmados y nada se descarga ni se instala sin tu confirmación.
- **Copias de seguridad**: antes de instalar una actualización, y al abrir por primera vez una versión distinta, NexSpace guarda una copia de su biblioteca en `%LOCALAPPDATA%\com.duvanmesal.nexspace\backups`.

NexSpace administra **referencias**: añadir un archivo a un contenedor no lo mueve, copia, renombra ni borra, y quitarlo solo elimina la referencia.

## Antes de instalar

- Es una **beta**: haz una copia de seguridad de tus datos importantes antes de probarla.
- Solo **Windows 11 x64**. No se ha probado en Windows 10 ni en ARM.
- Si WebView2 no está instalado (Windows 11 lo incluye), el instalador descarga el componente de Microsoft y necesita Internet.

## Limitaciones conocidas

- Sin firma Authenticode: SmartScreen avisará en la instalación y en cada actualización. NexSpace no está certificado por Microsoft.
- El diseño (Liquid Glass 3.2 y NexDock Taskbar 1.0) tiene aceptación **provisional**; cambiará con vuestros comentarios.
- La integración directa con el escritorio de Windows está desactivada: los contenedores son ventanas flotantes.
- Accesibilidad, varios monitores con escalas distintas y rendimiento en equipos modestos todavía no están validados.
- No hay vuelta atrás automática: para volver a una versión anterior, desinstala e instala el instalador anterior (los datos y las copias se conservan).

## Privacidad

NexSpace **no envía telemetría**. Solo se conecta a GitHub cuando buscas actualizaciones (la búsqueda automática está desactivada por defecto).

## Comentarios

Nos ayudas mucho contándonos qué falla y qué te parece:

- [Reportar un error](https://github.com/duvanmesal/NexSpace/issues/new?title=%5BError%5D%20&body=%3E%20Este%20reporte%20es%20p%C3%BAblico.%20No%20incluyas%20contrase%C3%B1as%2C%20rutas%20personales%2C%20documentos%20privados%20ni%20registros%20sin%20revisar.%0A%0A**Versi%C3%B3n%20de%20NexSpace%3A**%200.3.0-beta.1%0A**Versi%C3%B3n%20de%20Windows%20(winver)%3A**%20%0A%0A**Descripci%C3%B3n%20del%20problema%3A**%0A%0A**Pasos%20para%20reproducirlo%3A**%0A1.%20%0A2.%20%0A%0A**Resultado%20esperado%3A**%0A%0A**Resultado%20observado%3A**%0A%0A**Captura%20(opcional%2C%20revisada)%3A**%0A)
- [Proponer una función](https://github.com/duvanmesal/NexSpace/issues/new?title=%5BIdea%5D%20&body=%3E%20Este%20reporte%20es%20p%C3%BAblico.%20No%20incluyas%20contrase%C3%B1as%2C%20rutas%20personales%2C%20documentos%20privados%20ni%20registros%20sin%20revisar.%0A%0A**Versi%C3%B3n%20de%20NexSpace%3A**%200.3.0-beta.1%0A**Versi%C3%B3n%20de%20Windows%20(winver)%3A**%20%0A%0A**%C2%BFQu%C3%A9%20necesitas%20resolver%3F**%0A%0A**Propuesta%3A**%0A%0A**Captura%20o%20boceto%20(opcional)%3A**%0A)
- [Comentar diseño y experiencia](https://github.com/duvanmesal/NexSpace/issues/new?title=%5BDise%C3%B1o%5D%20&body=%3E%20Este%20reporte%20es%20p%C3%BAblico.%20No%20incluyas%20contrase%C3%B1as%2C%20rutas%20personales%2C%20documentos%20privados%20ni%20registros%20sin%20revisar.%0A%0A**Versi%C3%B3n%20de%20NexSpace%3A**%200.3.0-beta.1%0A**Versi%C3%B3n%20de%20Windows%20(winver)%3A**%20%0A%0A**Escala%20y%20monitores%3A**%20%0A**Zona%20(contenedores%2C%20NexDock%2C%20Configuraci%C3%B3n%2C%20instalaci%C3%B3n%E2%80%A6)%3A**%20%0A%0A**%C2%BFQu%C3%A9%20te%20gusta%2C%20qu%C3%A9%20no%20y%20por%20qu%C3%A9%3F**%0A%0A**Captura%20(opcional%2C%20revisada)%3A**%0A)

Los reportes son **públicos**: no compartas contraseñas, rutas con tu nombre de usuario, documentos privados ni registros sin revisarlos antes.

## Verificación

| Archivo | Uso |
|---|---|
| `NexSpace_0.3.0-beta.1_x64-setup.exe` | Instalador (también es el paquete de actualización) |
| `NexSpace_0.3.0-beta.1_x64-setup.exe.sig` | Firma del actualizador (minisign Ed25519) |
| `SHA256SUMS.txt` | SHA-256 de los archivos |
| `latest.json` | Manifiesto del actualizador |

Commit `ab1999a16508df44a76adb34d9931e4432d705e2` · SHA-256 del instalador `0350184F6516394A61A5F45C9EDAA076600A759F3C7A87B2046F7DC7EE364F26`.
