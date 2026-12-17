// ============================================================================
//  SALA DE MANDO (menú principal): TODOS LOS NÚMEROS PARA AJUSTARLA
// ============================================================================
// Las posiciones van en % de la imagen de fondo (`assets/menu/portada.png`, 2720 × 1530): 0 = borde izquierdo / de arriba,
// 100 = derecho / de abajo. Así valen para cualquier pantalla: el juego las pasa a la pantalla teniendo en cuenta el recorte.
// ============================================================================

/** Fondo: tamaño de la imagen y qué se recorta según la pantalla. */
export const FONDO = {
  ancho: 2720,
  alto: 1530,
  /** Lo que siempre se ve entero a lo alto (%): de arriba de las ventanas a la parte de delante de la mesa. */
  verSiempre: [19, 80] as [number, number],
  /** Si sobra imagen a lo alto, qué parte se quita de arriba (techo); el resto, de abajo (pie de la mesa). 0,5 = la mitad. */
  quitarArriba: 0.5,
};

/** Holograma del planeta sobre la mesa (Víctor, referencia_holograma.png). */
export const HOLO = {
  /** Proyector: de donde sale el holograma (% de la imagen). */
  proyector: { x: 50, y: 68 },
  /** Centro del planeta (% de la imagen) y su tamaño (diámetro, % del ancho de la imagen). */
  planeta: { y: 50, diametro: 13 },
  /** Anillo: diámetro exterior (% del ancho de la imagen), inclinación (grados), cuántos puntitos, su tamaño y su brillo. */
  anillo: { diametro: 24, inclinacion: 22, puntos: 420, tamano: 3.4, brillo: 1.6 },
  /** Inclinación de la cámara de la imagen (grados hacia abajo): la del anillo y el cono encaja con la mesa. */
  camaraInclinacion: 16,
  /** Color del holograma (un solo azul cian). */
  color: '#5fd4ff',
  /** Brillo general, de los bordes (más que el centro) y de las líneas de escaneo. */
  brillo: 0.2,
  bordes: 0.7,
  lineas: 0.5,
  /** Cuánto se nota el relieve de la imagen del planeta (0 = nada; 1 = mucho). Sin imagen, la rejilla. */
  relieve: 0.75,
  /** Segundos por vuelta: planeta y anillo (algo distinto, para que se vea que son piezas separadas). */
  vueltaPlaneta: 40,
  vueltaAnillo: 52,
  /** Flotar: cuánto sube y baja (en radios del planeta) y segundos por subida y bajada. */
  flotar: { alto: 0.05, periodo: 4.5 },
  /** Interferencias: cada cuántos segundos (al azar entre los dos), cuánto duran y su fuerza (0 = ninguna, 1 = fuerte). */
  interferencia: { cada: [2.5, 7] as [number, number], dura: [0.1, 0.2] as [number, number], fuerza: 0.6 },
  /** Cono de luz del proyector al planeta: intensidad y número de motas de polvo dentro. */
  cono: { intensidad: 0.3, motas: 36 },
};

/** Zonas táctiles y rótulos (% de la imagen). */
export const ZONAS = {
  /** La mesa (elipse de la superficie): centro y radios. */
  mesa: { x: 50, y: 68.5, rx: 25.5, ry: 11 },
  /** Fosos de consolas: Armería (izquierda) y Taquillas (derecha): rectángulo y dónde va el rótulo. */
  armeria: { x0: 3, x1: 38, y0: 47, y1: 66, rotulo: { x: 21, y: 49.5 } },
  taquillas: { x0: 62, x1: 97, y0: 47, y1: 66, rotulo: { x: 79, y: 49.5 } },
  /** Rótulo del planeta (encima de él). */
  planetaRotulo: { x: 50, y: 32.5 },
};

/** Acercamiento al tocar la mesa: cuánto (1 = nada), a dónde va el centro del planeta en la pantalla (0–1) y segundos. */
export const ZOOM_MESA = { cuanto: 1.3, irA: { x: 0.33, y: 0.47 }, segundos: 0.7 };

/** Parpadeo suave de las pantallas azules de la mesa y las luces de las consolas: fuerza (0–1) y velocidad. */
export const PARPADEO = { fuerza: 0.35, velocidad: 1.0 };
