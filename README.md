# Batalla de Misiles

![Batalla de Misiles](assets/portada.jpg)

**Jugar:** https://claddagh0.github.io/batalla-de-misiles/

Juego por turnos para dos jugadores, en el navegador. Escuadrón azul contra escuadrón rojo: 3 cazas por lado en duelos 1 vs 1, con 11 casillas hasta el rival. Se lanza un dado y se elige desde qué caza disparar: el misil avanza lo que marca el dado y solo derriba al rival si llega exacto a la casilla 11.

## Cómo jugar

- **Este celular:** los dos juegan pasándose el mismo teléfono.
- **Online:** cada uno en su celular, desde cualquier red (WiFi o datos). Uno toca *Crear partida* y envía la invitación (un link con un código de 5 letras); el otro abre el link y toca *Unirme*. Las jugadas viajan por Firebase Realtime Database.

Todo el juego está en `index.html`: no necesita instalación ni dependencias.

## Cinemática de derribo

Cada derribo muestra una cinemática de unos 7 segundos (`assets/cinematica.js`): fijación de blanco, cámara pegada al misil, impacto en cámara lenta y restos en llamas cayendo. Se salta tocando la pantalla y se puede apagar con el botón **Cine**.

## Créditos

- Gráficos 3D con [three.js](https://threejs.org) r128 (licencia MIT), incluido en `assets/three.min.js`.
- Cinemática de derribo (`assets/cinematica.js`): escena, terreno, texturas y efectos generados por código, sin imágenes ni modelos externos.
