# ADR-035 · Las animaciones van a su ritmo, no al de la pantalla

- Estado: implementado el 2026-12-19. La persona usuaria pidió que la aplicación, «incluso con animaciones, consuma
  extremadamente poco», sin perder calidad. Falta su visto bueno al ver las olas en su pantalla.
- Rama: `experiment/tauri-nexcore`, sin confirmar.
- El aspecto no cambia: mismos dibujos, colores y alturas.

## Contexto

Todos los bucles iban con `requestAnimationFrame`, es decir, al ritmo de la pantalla: 243 fotogramas por segundo en el
equipo de prueba. El cálculo de las olas es barato (un 3 % a 60 por segundo); lo caro es presentar cada fotograma, que
cuesta casi lo mismo aunque cambien pocos píxeles. Además, varios bucles no paraban nunca: con la canción en silencio o
con el puntero quieto seguían girando sin dibujar nada nuevo.

## Decisión

1. **Un regulador común** (`src/engine/frames.ts`). Olas de la música: 30 por segundo. Lo que responde a la mano, una
   canción nueva y «Tormenta»: 60. Las suavizaciones dependen del tiempo, no de los fotogramas: se ven igual en
   cualquier pantalla.
2. **Parar de verdad.** En silencio no se pide ningún fotograma. Con el puntero quieto sobre un contenedor, el vidrio se
   asienta en cerca de un segundo (antes, unos siete) y queda dibujado sin gastar.
3. **Letra y progreso con reloj propio:** 20 lecturas por segundo con letra y 4 sin ella. La barra de progreso ya no
   encadena una transición de 900 ms cada segundo: cada paso es de 1 px o menos.
4. **El reflejo de las olas tiene su propia capa**, para que cambiar su opacidad no repinte la barra.
5. Se borra el CSS del disco que giraba: esa forma es «Portada» desde ADR-031 y ya no giraba.

**Regla para lo nuevo:** nada que se quede en pantalla usa `requestAnimationFrame` directo, ni una animación o transición
CSS continua. `steps()` tampoco sirve: también despierta la pantalla en cada fotograma.

## Medidas

Piloto real, pantalla a 243 Hz, canción de demostración y niveles de sonido idénticos. Mediana de 3 muestras, en % de un
núcleo (el equipo tiene 12) y % de la GPU. Antes y después se midieron en sesiones distintas.

| Escena | CPU antes | CPU después | GPU antes | GPU después |
|---|---|---|---|---|
| Canción sonando en silencio | 65 | 4 | 12 | 0,1 |
| Olas suaves | 130 | 22 | 28 | 3,5 |
| Olas vivas | 128 | 24 | 26 | 3,5 |
| Olas Tormenta | 153 | 51 | 27 | 7,8 |
| Puntero quieto en un contenedor | 48 | 4 | 7 | 0,1 |
| Letra en el reproductor flotante | 38 | 4 | 4 | 0,1 |
| Píldora flotante con olas (dos ventanas) | 146 | 21 a 36 | 26 | 3 a 4 |
| Reposo | 2 | 2 | 0,1 | 0,1 |

Una segunda pasada con `bench/Measure-Consumo.mjs` dio valores parecidos.

Probado y descartado: dibujar las olas por CPU (gasta más) y quitar los desenfoques de la portada y de los botones (el
ahorro no se distingue del ruido y cambiaría el aspecto).

## Validación

| Comprobación | Resultado |
|---|---|
| `npm test` y tipos | PASS, 191 |
| Banco completo | PASS, 1031; 4 nuevas vigilan los fotogramas en música, silencio, vuelta del sonido y puntero quieto |
| Consumo en el piloto | PASS, tabla anterior |
| Olas suaves y Tormenta en el piloto | PASS por captura; en movimiento, a ojo, NOT_TESTED |
| Música real durante un rato, letra real sincronizada | NOT_TESTED con esta versión |
| Portátil con batería, pantalla de 60 Hz, varias pantallas | NOT_TESTED |
