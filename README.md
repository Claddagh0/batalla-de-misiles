# Batalla de Misiles

![Batalla de Misiles](assets/portada.jpg)

**Jugar:** https://claddagh0.github.io/batalla-de-misiles/

Juego por turnos para dos jugadores, en el navegador. Escuadrón azul contra escuadrón rojo: 3 cazas por lado en duelos 1 vs 1, con 11 casillas hasta el rival. Se lanza un dado y se elige desde qué caza disparar: el misil avanza lo que marca el dado y solo derriba al rival si llega exacto a la casilla 11.

## Cómo jugar

- **Este celular:** los dos juegan pasándose el mismo teléfono.
- **En red:** cada uno en su celular. Uno toca *Crear en red* y envía el código; el otro toca *Unirse*, pega el código y devuelve la respuesta. La conexión es directa entre navegadores (WebRTC), sin servidor.

Todo el juego está en `index.html`: no necesita instalación ni dependencias.

## Créditos

Gráficos 3D con [three.js](https://threejs.org) r128 (licencia MIT), incluido en `assets/three.min.js`.
