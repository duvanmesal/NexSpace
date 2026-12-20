# Optimización · lo que queda

Propuesta del 2026-12-19, sin aprobar. La primera parte ya está hecha y medida (ADR-035).

Punto de partida, en el piloto con 3 contenedores, 4 widgets y NexDock: 2 % de un núcleo en reposo y unos 600 MB de
memoria privada, de los que 534 son de las ventanas web (10 vistas, unos 33 MB cada una, más 132 MB del proceso gráfico).

| Orden | Idea | Qué se gana | Riesgo | Estado |
|---|---|---|---|---|
| 1 | Menos memoria: dormir las vistas ocultas (menú y panel) y medir si los widgets pueden compartir proceso | Es el mayor gasto que queda. La cifra hay que medirla | El menú o el panel podrían tardar más en abrir: se mide antes de aceptarlo | Sin empezar |
| 2 | Modo ahorro: con batería o con el ahorro de energía de Windows, olas a 15 por segundo y widgets más espaciados | Autonomía en portátiles | Bajo. Necesita un ajuste para apagarlo | Sin empezar |
| 3 | Logo con GIF: medir cuánto gasta y pausarlo cuando la barra está oculta | Sin medir | Bajo | Sin empezar |
| 4 | Olas en dos tiras finas en lugar de un lienzo del tamaño de la barra | Quizá algo de GPU. Sin medir | Medio: toca el dibujo | Solo si 1 a 3 no bastan |
| 5 | Vigilar el consumo en cada versión con `bench/Measure-Consumo.mjs` | Que no vuelva a subir sin darnos cuenta | Ninguno | Guion listo |

Objetivo propuesto: reposo por debajo del 2 % de un núcleo, olas suaves por debajo del 20 % y menos de 450 MB con esta
misma configuración. La cifra de memoria es una meta, no una promesa: depende de lo que permita WebView2.
