# ADR-030 · GIF del logo integrado en la barra y colores del fondo de pantalla

- Estado: mock aprobado el 2026-12-16 («Apruebo todo», con las respuestas recomendadas del mock). Implementado con
  pruebas automatizadas en verde; la validación física en el piloto está pendiente (ver «Validación»).
- Fecha: 2026-12-16
- Rama: `experiment/tauri-nexcore`. Sin confirmar, junto con los cambios de ADR-026 a ADR-029.
- Mock aprobado: `docs/reports/mockups-gif-adaptativo/index.html`. Son capturas reales del doble del banco con datos
  DEMO; el GIF y los fondos de pantalla son imágenes generadas por código.

## Contexto

La persona usuaria puso un GIF propio en el logo (ADR-029). La imagen llenaba una cápsula con aro claro, brillo y fondo
propio, y parecía una pegatina sobre la barra. Pidió:

- que los bordes del GIF se fundan con la barra, de modo que se vea bien en cada estilo y en las dos formas;
- un modo que tome los colores del fondo de pantalla, sin saturar la aplicación cuando el fondo es un carrusel de fotos.

Respuestas aprobadas a las cinco preguntas del mock:

1. El GIF usa «Automático», con el Aura encendida por defecto.
2. El ajuste está en el menú del logo (clic derecho).
3. El modo adaptativo tiñe NexDock y los contenedores, pero no el Espacio de trabajo ni los menús. *Revisado el
   2026-12-16: el Espacio de trabajo también se tiñe (ver «Revisión 2026-12-16»).*
4. Es una opción que se suma a cualquier estilo, no un estilo propio.
5. Con un carrusel que cambia en menos de 10 min, la app usa sola «Paleta del carrusel».

## Decisión

### 1. La imagen del logo se integra en el vidrio

Hay un ajuste nuevo, `TaskbarConfig.logoBlend`, con estos valores:

| Valor | Nombre en el menú | Qué hace |
|---|---|---|
| `auto` | Automático (por defecto) | Lee el primer fotograma una vez, a 40 × 12. Si el anillo exterior es oscuro (luminancia media < 0,3), usa «Solo la luz»; si no, «Fundido». |
| `fade` | Fundido | Funde los cuatro bordes con dos máscaras de degradado cruzadas. |
| `light` | Solo la luz | Un filtro SVG (`feColorMatrix`) convierte la luminancia en opacidad: el negro del GIF se vuelve vidrio en cualquier estilo. Se descartó `mix-blend-mode: screen`, que dejaba una mancha negra sobre el vidrio de color. |
| `oval` | Óvalo | Elipse con borde suave y un brillo arriba. |
| `frame` | Con marco | La cápsula de antes. |

En todas las formas salvo «Con marco» desaparecen el fondo, la sombra y el reflejo propios de la lente.

- **Aura** (`logoAura`, encendida por defecto) solo actúa con «Solo la luz». Toma tres colores del GIF (izquierda,
  centro y derecha), ponderando cada píxel por su luminancia al cuadrado para que el negro no cuente. Los vuelve a
  tomar cada 400 ms mientras el GIF se mueve y una sola vez si está quieto. Los pinta como tres degradados radiales
  desenfocados que se salen 40 px a los lados de la lente. Mientras se arrastra el logo, el Aura se apaga.
- **Menú del logo:** sección «Integración en la barra» con las cinco formas y la casilla «Derramar su color en la
  barra». El panel del logo pasa de 300 × 500 a 300 × 720 (`floating.rs`).
- **Accesibilidad:**
  - con colores forzados, la imagen se ve tal cual, sin máscara, filtro ni Aura;
  - con movimiento reducido, el GIF queda quieto (como ya hacía ADR-029) y el Aura no se vuelve a muestrear.

### 2. Colores del fondo de pantalla

El ajuste está en `Look.wallpaper` (`engine/wallpaper.ts`). Está **apagado por defecto** porque lee el fondo del
usuario. No forma parte de los perfiles visuales. Se activa en Apariencia › Colores y tema › «Colores del fondo de
pantalla».

**Host** (`src-tauri/src/wallpaper.rs`, solo lectura):

- **Lectura del fondo:** `IDesktopWallpaper` indica, para el monitor donde está la ventana, qué imagen muestra y si
  hay un carrusel (`GetStatus`, `GetSlideshowOptions`).
- **Reducción:** WIC (Windows Imaging Component) decodifica la imagen directamente a 48 × 27 BGRA en memoria. No se
  copia ni se guarda nada en disco.
- **Caché:** el resultado se guarda en memoria por ruta, tamaño y fecha, hasta 64 entradas. Una foto que vuelve en el
  carrusel no se decodifica otra vez.
- **Fondo de color sólido** (o imagen que no se puede leer): se usa `GetBackgroundColor`.
- **Carrusel:**
  - se leen hasta 16 fotos de la carpeta, repartidas por igual, a 24 × 14;
  - solo se hace si la página lo pide, es decir, si el modo no es «Seguir cada foto».
- **Cuándo se lee:**
  - el host solo lee cuando una ventana lo pide;
  - una ventana oculta propia, que nunca se muestra, escucha `WM_SETTINGCHANGE` con `SPI_SETDESKWALLPAPER` y
    `WM_DISPLAYCHANGE`;
  - tras 600 ms sin más avisos, el host emite `nx-wallpaper` a las ventanas.

  No se sondea el fondo. Hay una excepción: con «Seguir cada foto», la página vuelve a preguntar cuando toca la foto
  siguiente del carrusel (`tickMs`), porque Windows podría no avisar. La respuesta sale de la caché si la foto no
  cambió.
- **Registros:** `wallpaper.sample` (milisegundos, si es color sólido, si hay carrusel, número de fotos) y
  `wallpaper.changed`. No incluyen rutas ni nombres.
- **Qué no toca:** no cambia el fondo, el acento de Windows ni ningún ajuste del sistema o del Explorador. Solo se
  añade la función `Win32_Graphics_Imaging` del crate `windows` que ya se usaba, sin crates nuevos.

**Paleta** (`paletteFrom`):

- k-means con 5 grupos y 10 iteraciones sobre los 1 296 píxeles. El punto de partida es fijo, así que la misma imagen
  da siempre los mismos colores.
- **Tinte:** el grupo más oscuro que cubre al menos el 15 % del fondo, con luminosidad HSL de 0,16. Después se
  oscurece hasta que el texto blanco tenga 4,5:1 sobre él al 62 % de opacidad, aunque detrás haya un fondo blanco.
- **Acento:** el grupo más vivo. El segundo acento es otro tono separado al menos 25°.
- **Fondo gris:** no da acento. Solo se tiñe el vidrio (`data-wall="grey"`) y el acento sigue siendo el de la persona.

**Teñido:**

- **Solo en NexDock y los contenedores** (`useAppearance(..., adaptive = true)` en `Dock.tsx` y `Panel.tsx`).
- **Motor:** `lookTokens` recibe `env.wall`.
  - Mezcla el tinte del estilo con el del fondo según la intensidad (0–100 %, 60 % por defecto) y calcula el mínimo de
    opacidad para ese tinte.
  - El acento del fondo sustituye al acento global; un acento elegido para una superficie concreta tiene prioridad.
- **Estilos con color propio** (`src/ui/adaptive.css`):
  - Neon toma un cuerpo del color del fondo y un filo con los dos acentos;
  - en los minimalistas, menos Ágata, el cuerpo pasa a ser del color del fondo;
  - la pista de las olas y la luz refractada usan los dos acentos;
  - la firma de cada estilo (su filo, su luz) no cambia.
- **Dibujos que pinta NexDock** (`useWallColors`): el dibujo Neon de la barra (`ObsidianArt`) y las olas usan los
  colores del fondo.
- **Carruseles:**
  - «Automático» usa «Paleta del carrusel» si el carrusel cambia en menos de 10 min y «Seguir cada foto» si no;
  - con «Seguir cada foto», el color cambia como mucho cada 30 s y nunca mientras se arrastra o se escribe en la
    ventana;
  - un fondo que la persona cambia a mano se aplica enseguida;
  - **«Fijar estos colores»** congela la paleta: deja de leerse el fondo hasta «Volver a seguir el fondo».
- **Transición:** una paleta nueva entra con un fundido de 1,2 s de la ventana entera (View Transitions: solo
  opacidad, sin bloquear clics). Con movimiento reducido, el cambio es inmediato.
- **Contraste alto:** el modo no se aplica.
- **Varios monitores:** cada ventana pide el fondo del monitor donde está. Un contenedor que se mueve más de 40 px
  vuelve a preguntar (a lo sumo cada 4 s; si el fondo no cambió, el host responde desde la caché).

## Consecuencias

- El GIF del logo deja de parecer una pegatina sin que el usuario tenga que configurar nada. Quien prefiera la cápsula
  puede elegir «Con marco».
- El modo adaptativo añade dos lecturas de solo lectura del sistema (`IDesktopWallpaper`, WIC) y una ventana oculta sin
  icono ni entrada en la barra de tareas. No hay cambios en el registro ni en el Explorador.
- ~~El Espacio de trabajo y los menús no se tiñen.~~ Desde la revisión del 2026-12-16 el Espacio de trabajo se tiñe;
  los menús siguen sin teñirse.
- La vista previa de Apariencia no muestra el teñido. Los colores leídos aparecen como muestras en el propio grupo.

## Validación

Fecha: 2026-12-16. Rama `experiment/tauri-nexcore`, sin confirmar.

### Pruebas automatizadas

| Prueba | Resultado |
|---|---|
| `npm test`, incluido `engine/wallpaper.test.ts`: paleta determinista, 4,5:1 con cualquier intensidad, fondo gris sin acento, BGRA, carrusel, ajustes reparados y excluidos de perfiles, `lookTokens` con fondo, valores por defecto de `logoBlend` y `logoAura` | PASS 149/149 |
| `cargo test --release`, incluidas la reducción de un BMP generado a 48 × 27 con caché, el reparto de un carrusel de 100 fotos en 16 y la ventana oculta que oye `WM_SETTINGCHANGE` (mensaje enviado solo a ella, nunca difundido) | PASS 71/71 |
| Banco `--only gifAdaptativo` (`bench/gif-adaptativo-regressions.mjs`) | PASS 97/97 |
| Banco completo `bench/Test-LiquidGlass.mjs` | 848/850; los dos fallos eran la prueba G7 de ADR-029, que esperaba el menú del logo de 300 × 500. Actualizada a 300 × 720 con «Automático» marcado: `--only estilosLogo` PASS 111/111 |
| `Build-Pilot.ps1` | PASS, «Release verificada 4c269614-efb19654…» |

El banco usa Edge sin interfaz y el doble `bench/liquid-glass.tsx` con datos DEMO:

- el «GIF» oscuro es un disco de luz sobre negro dibujado por el doble;
- los fondos (atardecer, bosque, océano, gris) son degradados generados;
- no se lee ninguna imagen del usuario.

### Piloto aislado

| Comprobación | Resultado |
|---|---|
| Fondo real de Windows leído por `IDesktopWallpaper` y WIC en el piloto (llamada al host desde NexDock por CDP) | PASS: 5 184 bytes (48 × 27 × 4), 44 ms la primera vez y 6 ms desde la caché; sin carrusel en este equipo. El registro `wallpaper.sample` no lleva rutas ni nombres. |
| La ventana oculta del piloto oye el aviso (mensaje enviado solo a ella; no se cambió el fondo ni se difundió nada) | PASS: `wallpaper.changed` en el registro |
| Cambio real del fondo desde Configuración de Windows | NOT_TESTED |
| NexDock y contenedores teñidos en el piloto con el modo encendido | NOT_TESTED |
| Carrusel real de Windows (las dos velocidades) | NOT_TESTED |
| Varios monitores con fondos distintos | NOT_TESTED |
| GIF real oscuro y claro en el logo con «Automático» | NOT_TESTED |

### Pasos para la validación manual

1. En el menú del logo (clic derecho), con un GIF de fondo negro, comprobar que con «Automático» solo se ve su luz y
   que el Aura tiñe la barra. Probar «Fundido», «Óvalo» y «Con marco». Repetir con una imagen clara, que debe quedar
   «Fundido».
2. En Apariencia › Colores y tema, encender «Colores del fondo de pantalla» y pulsar «Aplicar». NexDock y los
   contenedores deben tomar el color del fondo, y también el Espacio de trabajo (revisión 2026-12-16).
3. Cambiar el fondo de Windows a mano. Los colores deben cambiar en unos segundos, con un fundido.
4. Poner un carrusel de 1 min. En «Automático», los colores no deben cambiar con cada foto. En «Seguir cada foto»
   deben cambiar, como mucho cada 30 s.
5. Pulsar «Fijar estos colores» y cambiar el fondo: los colores no deben cambiar.
6. Con el contraste alto de Windows, no debe haber tinte.
7. Con dos monitores y fondos distintos, cada NexDock y cada contenedor deben tomar el color del suyo.

## Revisión 2026-12-16 · Wallpaper Engine, colores de una imagen y Espacio de trabajo

### Contexto

En su prueba manual, el usuario vio que con Wallpaper Engine los colores no cambiaban. Al cerrarlo y cambiar el fondo
desde Configuración de Windows, sí cambiaban. La causa: Wallpaper Engine dibuja su fondo encima del escritorio sin
cambiar el fondo de Windows ni avisar con `WM_SETTINGCHANGE`. Por eso `IDesktopWallpaper` seguía devolviendo la imagen
estática antigua. El usuario pidió además que el Espacio de trabajo también se tiña.

### Decisión

1. **Wallpaper Engine** (`src-tauri/src/wallengine.rs`). Solo lectura; no se copia, cambia ni guarda nada suyo:
   - Si el proceso `wallpaper32.exe` o `wallpaper64.exe` está en marcha, se busca su `config.json`. Se mira en la
     carpeta de Steam (`HKCU\Software\Valve\Steam\SteamPath`, solo lectura) y en las bibliotecas de
     `libraryfolders.vdf`.
   - De `selectedwallpapers` se toma el fondo del monitor de la ventana: por su ruta de dispositivo, por «MonitorN»
     según el orden de `IDesktopWallpaper`, o el único que haya.
   - Los colores salen de la vista previa que Wallpaper Engine guarda junto al fondo (`preview.jpg`, `.png` o
     `.gif`; de un GIF, su primer fotograma). Se reduce a 48 × 27 en memoria con WIC, como el fondo de Windows.
   - Si Wallpaper Engine no está en marcha, o su fondo no tiene vista previa, se usa el fondo de Windows como antes.
   - Wallpaper Engine no avisa de sus cambios. Por eso, cada 3 s se mira la fecha de su `config.json` y si su proceso
     sigue abierto, solo cuando alguna ventana ha pedido colores en esta sesión. Si algo cambia, se reenvía el aviso
     `nx-wallpaper` de siempre.
   - El registro `wallpaper.sample` añade `source` (`windows`, `wallpaper-engine` o `solid`). El nuevo
     `wallpaper.engine` solo dice si está en marcha. Ninguno lleva rutas.
2. **«Tomar colores de una imagen…»** en Apariencia › Colores y tema: sirve para otros programas de fondos que NexSpace
   no puede leer, o para cualquier imagen.
   - Un diálogo nativo elige la imagen y el host la reduce en memoria (`wallpaper_pick_image`).
   - Se guardan solo sus cinco colores, como paleta fijada con la marca `from: "image"`. La imagen no se copia y su
     ruta no se guarda.
   - «Volver a seguir el fondo» quita esa paleta.
3. **El Espacio de trabajo se tiñe** igual que NexDock y los contenedores. Usa el mismo `useAppearance(…, adaptive)` y
   el mismo mínimo de 4,5:1. Los menús siguen sin teñirse.

### Validación de la revisión

| Prueba | Resultado |
|---|---|
| `cargo test --release`, incluidos tres tests nuevos con datos inventados: bibliotecas de Steam en un `libraryfolders.vdf`, el fondo de cada monitor en un `config.json` con la forma de Wallpaper Engine (por «MonitorN» y por ruta de dispositivo), y la vista previa fija antes que el GIF en una carpeta temporal | PASS 74/74 |
| `npm test` (marca `from` reparada y solo válida con una paleta fijada) | PASS 149/149 |
| Banco `--only gifAdaptativo`. W3 ahora espera que el Espacio de trabajo se tiña. W9: origen Wallpaper Engine en el texto, «Tomar colores de una imagen…» (imagen generada, cancelación y error), lo guardado sin rutas, «Volver a seguir el fondo». W10: Espacio de trabajo teñido con el modo encendido y sin leer el fondo con el modo apagado | PASS 106/106 |
| Sonda de solo lectura en este equipo, con un test ignorado y temporal que luego se borró: se encontró `config.json` con dos monitores («Monitor0» con vista previa GIF y «Monitor1» con JPG) y Wallpaper Engine en marcha. No se imprimieron rutas | PASS |
| Colores que cambian en el piloto al cambiar de fondo en Wallpaper Engine | NOT_TESTED (necesita al usuario) |
| Correspondencia «MonitorN» ↔ monitor real con dos pantallas | NOT_TESTED |
| Listas de reproducción de Wallpaper Engine: no se sabe si actualizan `config.json` al rotar | NOT_TESTED |
| Banco completo `bench/Test-LiquidGlass.mjs` tras la revisión | PASS 864/864 |
| `Build-Pilot.ps1` con la revisión | PASS, «Release verificada 4c269614-0e726172…» |
| «Tomar colores de una imagen…» con el diálogo real en el piloto | NOT_TESTED |
| Espacio de trabajo teñido en el piloto | NOT_TESTED |

### Pasos para la validación manual de la revisión

1. Con Wallpaper Engine abierto y el modo encendido, cambiar de fondo en Wallpaper Engine. En unos 3 s deben cambiar
   los colores de NexDock, los contenedores y el Espacio de trabajo. Apariencia debe decir «Del fondo de Wallpaper
   Engine».
2. Cerrar Wallpaper Engine: en unos 3 s vuelven los colores del fondo de Windows.
3. Con dos monitores y fondos distintos en Wallpaper Engine, cada NexDock debe tomar el color del suyo.
4. Pulsar «Tomar colores de una imagen…», elegir una imagen y comprobar que el tinte cambia y que Apariencia dice «De
   una imagen que elegiste». «Volver a seguir el fondo» lo deshace.

