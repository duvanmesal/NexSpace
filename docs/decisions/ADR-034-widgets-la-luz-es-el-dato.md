# ADR-034 · Widgets del escritorio: «la luz es el dato»

- Estado: aprobado e implementado el 2026-12-18. Ver «Validación» para lo que falta.
- Rama: `experiment/tauri-nexcore`, sin confirmar.
- Maqueta aprobada: `docs/reports/mockups-widgets-escritorio/index.html` («Si, me gusta implementa»).
- Cambia el aspecto y las funciones de los cinco widgets de ADR-031. Su ventana, su cuadrícula y sus permisos no cambian.

## Contexto

Los cinco widgets parecían la misma caja. La ola decorativa del estilo pasaba por detrás de los textos, «p. m.» pesaba
tanto como la hora, la barra del disco medía lo ocupado mientras el texto decía lo libre, Accesos repetía un contenedor y
Nota era un hueco con un aviso fijo.

## Decisión

### 1. Lo único que brilla es el dato

El vidrio, el filo y la tinta siguen siendo los del estilo elegido. La ola del estilo desaparece en los widgets y su luz
pasa al dato: `--luz` (acento del estilo o del fondo de pantalla) y `--luz2` (segundo color del estilo).

| Widget | Qué dice la luz | Tamaños (el primero, de fábrica) |
|---|---|---|
| Reloj | La curva es el día entero y el punto, la hora que es | 4 × 1, 2 × 1, **4 × 2**, **2 × 2** agujas, **4 × 3** mes |
| Temporizador | El agua baja al enfocarte y sube al descansar | 4 × 1, 2 × 1, **2 × 2** |
| Equipo | Los dos últimos minutos del procesador | 4 × 2, 2 × 2, 4 × 1 |
| Accesos | Lo último que abriste | 4 × 2, 4 × 3, **4 × 1** tira, **1 × 4** columna |
| Nota | Las tareas que faltan | 4 × 2, 2 × 2, 4 × 3 |

En negrita, los nuevos.

### 2. Funciones nuevas

- **Temporizador:** nombre de la tarea (Intro la guarda y empieza), duración en el propio widget y «Pasar al descanso».
- **Equipo:** una frase. Avisa con menos del 10 % de memoria libre, con menos de 10 GB de disco (o del 5 % en discos
  pequeños) o con 20 s de procesador por encima del 90 %. El programa solo se nombra si el problema es la memoria o no
  hay ninguno: no se culpa a un programa de un disco lleno.
- **Accesos:** lo último abierto va primero. En la tira y la columna el orden no cambia: solo se marca.
- **Nota:** hasta ocho notas de 8000 letras. La primera línea es el título, una línea que empieza con «-» es una tarea
  y `- [x]` es una tarea hecha. La nota que ya había pasa a ser la primera. Borrar una se puede deshacer durante 9 s.

### 3. Qué se lee y qué se guarda

- **Programa con más memoria:** suma de la memoria privada en uso de sus procesos, con el nombre que trae su ejecutable.
  Se lee como mucho cada 10 s y solo con Equipo en 4 × 2. No se guarda ni pasa a los registros.
- **Último acceso abierto:** `recent.json` guarda el identificador interno y la hora, nunca el nombre ni la ruta. Se
  anota solo mientras Accesos está en el escritorio, y quedan los 200 más recientes.
- **Nota y tarea:** en `widgets.json`, como antes.

### 4. Movimiento

Solo se mueve el agua, con `transform` y mientras el temporizador corre. Avanza a pasos de 1 px, 8 por segundo, con un
reloj propio y no con una animación CSS: la animación seguía a la pantalla (243 Hz en el equipo de prueba) y gastaba un
tercio de un núcleo. Con menos movimiento, el nivel cambia sin olas. Con contraste alto, el agua queda en una línea y
todo usa los colores del sistema.

## Consecuencias

- Una versión anterior no conoce las notas múltiples: volver a beta.3 enseñaría la nota vacía (los datos siguen en el
  archivo mientras no se escriba en ella).
- «Microsoft Edge WebView2» puede salir como el programa que más memoria usa: es el nombre real de ese proceso, que usan
  varias aplicaciones, también NexSpace.
- El mes empieza en lunes, sin leer el ajuste regional de Windows.

## Validación

Todo del 2026-12-18. «Piloto» es la aplicación compilada, en una sesión aislada con datos de prueba.

| Comprobación | Resultado |
|---|---|
| Pruebas del host (`cargo test`) | PASS, 95 |
| Pruebas de la interfaz (`npm test`) y tipos | PASS, 188 |
| Banco completo en navegador | PASS, 1027; 178 son de los widgets: cada tamaño en celdas de 72, 88 y 104 px |
| Los 15 tamaños de Reloj, Temporizador, Equipo y Accesos en el piloto | PASS, nada se corta |
| Ónix, Aurora, tema claro y dentro de un organizador | PASS por capturas del banco |
| Programa con más memoria | PASS en el piloto: 2,33 GB leídos, frente a 2,34 GB en los contadores de Windows |
| Ese nombre no queda en los datos ni en los registros | PASS en el piloto |
| Abrir un acceso desde el widget y verlo como el último | PASS en el piloto, con dos archivos de prueba |
| `recent.json` solo con identificador y hora | PASS en el piloto |
| Nota con el formato de beta.3, nota nueva y tarea marcada | PASS en el piloto |
| Coste del agua (mediana de 5 muestras, % de un núcleo) | PASS: 5,3 corriendo y 3,9 parado. La primera versión, con animación CSS, 36,0 y 4,0 |
| Aviso de poca memoria, poco disco y procesador alto | PASS en el banco con datos simulados; en un equipo real, NOT_TESTED |
| Tanda completa de 25 minutos con su aviso | NOT_TESTED con esta versión |
| Ratón físico, DPI distinto de 100 %, varias pantallas, lector de pantalla y contraste alto | NOT_TESTED |
