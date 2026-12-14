# Plan de usabilidad de Headwind (14 dic 2026)

Base: referencias reales de LazyWeb (Google Maps, Waze, PlugShare, Apple Weather, Windy, Clime, onX).
Búsqueda guardada: https://www.lazyweb.com/agentic-search/94897ce6-909b-4e41-b95c-7f61ea400b32

## Qué hacen bien las apps de mapas y nosotros no

1. **El mapa siempre ocupa toda la pantalla.** Google Maps, Waze y PlugShare nunca tapan el mapa con un panel completo. Todo va en una **hoja que sube desde abajo** con tres alturas: asomada, media y completa. Nosotros, en celular, tapamos el mapa entero con el panel. Por eso no se veía.
2. **Una sola decisión por pantalla y un solo botón grande.** Google Maps muestra el tiempo, los avisos y "Start". Waze muestra "Go now" y "Leave later". PlugShare: eliges una de tres rutas y "Continue".
3. **"Salir más tarde" es un botón, no un texto.** Waze lo resuelve con "Leave later". Nuestro "Wait 5 h, then roll" debe ser exactamente eso: dos botones, **"Go now"** y **"Leave at 6:00 PM"**.
4. **Las rutas se eligen tocando el mapa o una tarjeta corta.** Cada tarjeta lleva tiempo, una franja de riesgo y una etiqueta como "Safest". El detalle se ve solo si subes la hoja.
5. **La línea de tiempo del clima es una tira compacta con play.** Así la usan Apple Weather, Windy y Clime. Las capas (riesgo, viento, lluvia) van en un botón de capas en la esquina, como en Google Maps.
6. **Manejando, el mapa es la pantalla.** Arriba, un letrero grande con lo próximo ("Stop at Rifle Rest Area, 136 mi"). Abajo, una franja con la hora de llegada, las millas y las horas que quedan, más "Exit". Lo demás se abre tocando esa franja.

## Pantalla de planear (celular primero)

- **Mapa completo** con un buscador arriba: "Where to?". Al tocarlo se abre el formulario (desde, hasta, hora de salida, peso) en la hoja.
- **Hoja asomada** después de planear:
  - Una línea de veredicto, por ejemplo: "Route B is safest. Storm near Grand Junction at 4 PM."
  - Tres tarjetas de ruta en fila: A, B y C, cada una con tiempo, franja de riesgo y etiqueta.
  - Botones: **"Start Route B"** en amarillo. Si conviene esperar, también **"Leave at 6:00 PM"**.
- **Hoja media o completa:** millas por riesgo, punto más feo, descansos y compartir.
- **Línea de tiempo:** tira de una sola fila encima de la hoja (play, barra, hora). Las capas pasan a un botón en el mapa.
- **Computador:** la misma hoja queda fija a la izquierda, como Google Maps en escritorio, y se esconde con la hamburguesa.

## Pantalla de manejo

- Mapa completo siguiendo al camión.
- **Letrero de arriba:** una sola instrucción con su color de riesgo. Las alertas nuevas lo reemplazan un momento, suenan y se leen en voz alta.
- **Franja de abajo:** llegada, millas que faltan, horas de manejo que quedan y "Exit". Al tocarla sube con la barra de riesgo por milla, los descansos, "Replan from here" y la velocidad cuando es vista previa.
- Botón del copiloto encima de la franja.

## Orden de trabajo (unas 3 a 4 horas)

1. Hoja inferior con tres alturas, en celular y tablet. Arregla que el mapa no se vea.
2. Hoja asomada: veredicto en una línea, tarjetas de ruta en fila, "Start Route X" y "Leave at…".
3. Línea de tiempo compacta y botón de capas.
4. Manejo con el mapa completo, letrero arriba y franja abajo.
5. Prueba completa en 390 px, iPad y escritorio, y ajustar el guion del Loom.

## Estado (14 dic, tarde): construido
- Mapa a pantalla completa en celular con hoja inferior de tres alturas (arrastrable); panel lateral plegable en computador.
- Tarjeta del viaje arriba como el buscador de Google Maps; línea de tiempo en una sola fila y botón de capas con leyenda.
- Veredicto en una línea, botones "Start Route X" o "Leave at 3:45 PM" + "Start B now", rutas en lista con tiempo, millas, riesgo y franja.
- Manejo: mapa completo, letrero de color arriba (verde seguir, naranja precaución, rojo parar, azul descanso), alertas encima, franja abajo con millas, Exit y velocidad de la vista previa.
- Estilo nuevo: tarjetas blancas, esquinas redondas, sombras suaves, ruta azul cuando está despejada.
