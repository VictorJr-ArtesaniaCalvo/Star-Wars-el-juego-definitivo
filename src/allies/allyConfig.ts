// ============================================================================
//  CLONES COMPAÑEROS: todos los números en un solo sitio (pedidos por Víctor, 2026-12-15)
// ============================================================================
// Clones de fase I con el E-5 (los de EQUIPO › REFUERZOS) que te acompañan en la partida: te siguen, se paran a disparar a los
// droides que ven y se cubren junto a las rocas. Los droides también les disparan (al que tengan más cerca y a la vista).
// Sin fuego amigo: tus disparos y tus granadas no les hacen daño.
// ============================================================================

export const COMPANEROS = {
  // --- Cuántos ---
  /** Clones al empezar la partida. */
  inicial: 2,
  /** Máximo a la vez. */
  maximo: 3,
  /** Cada cuántas rondas llega uno nuevo (al empezar la 5, la 9, la 13…), sin pasar del máximo. Más adelante será «reponer con puntos». */
  cadaRondas: 4,

  // --- Vida y daño ---
  /** Vida (tú tienes 100). Antes 50; 75 pedido por Víctor (2026-12-15). */
  vida: 75,
  /** Daño de cada disparo (el tuyo hace 25). */
  dano: 12.5,

  // --- Seguirte ---
  /** Sitios a tu alrededor (ángulo respecto a hacia dónde miras, en grados: 180 = justo detrás; distancia en m). Uno por clon. */
  sitios: [[140, 5], [-140, 5], [180, 6.5]] as Array<[number, number]>,
  /** Te has movido esto (m) desde que eligieron sitio: buscan sitio nuevo (así no bailan con cada paso). Girar la vista no les hace moverse… Antes 2,5; 5 para que no estén siempre corriendo (Víctor). */
  reajusteDist: 5,
  /** …salvo que se queden delante de ti, en tu línea de tiro (a menos de estos grados de donde miras y a menos de estos metros):
   *  entonces se apartan a su sitio detrás de ti, aunque estén disparando. Como mucho una vez cada `apartarseCada` s. */
  lineaTiro: [16, 25] as [number, number],
  apartarseCada: 3,
  /** A más de esto de su sitio (m) se ponen en marcha; a menos de esto se paran. */
  arrancar: 2.5,
  parar: 0.5,
  /** Velocidad corriendo (m/s); si se han quedado muy atrás (más de `lejos` m), un poco más deprisa. Tú andas a 6 m/s. Un 15 % más lentos que al principio (5 y 6,6; Víctor). */
  velocidad: 4.25,
  velocidadLejos: 5.6,
  lejos: 12,
  /** Más lejos que esto (m) durante 5 s y fuera de tu vista: aparecen en su sitio (para no perderse por el mapa). */
  perdido: 40,

  // --- Combate ---
  /** Distancia máxima a la que disparan (m). */
  alcance: 45,
  /** Cada cuánto buscan droide al que disparar (s). */
  buscarCada: 0.3,
  /** Disparos por ráfaga, tiempo entre disparos y pausa entre ráfagas (s). */
  rafaga: [2, 4] as [number, number],
  entreDisparos: 0.2,
  pausa: [0.9, 1.8] as [number, number],
  /** Desvío máximo de cada disparo (radianes; más a larga distancia). */
  punteria: 0.018,
  /** Tiempo que tardan en apuntar a un droide nuevo antes del primer disparo (s). */
  apuntar: 0.45,
  /** Se agachan a disparar si hay una roca o cobertura a menos de esto (m). */
  cobertura: 2.4,
  /** Siguen disparando aunque se vayan quedando atrás hasta esto (m de su sitio); más lejos, dejan de disparar y te siguen. Antes 7; 12 para que se paren más a disparar (Víctor). */
  holguraCombate: 12,
  /** Cuántos droides (los más cercanos) miran a ver si alguno está a la vista. Antes 3. */
  mirarDroides: 6,

  // --- Aspecto ---
  /** Altura (m) y tamaño del E-5 (como en EQUIPO › REFUERZOS). */
  altura: 1.85,
  tamanoArma: 0.8,
  /** Altura de la barra de vida sobre los pies (m) y su ancho (m). */
  barraAltura: 2.12,
  barraAncho: 0.55,
  /** Segundos que se queda el clon caído antes de desaparecer. */
  caido: 5,
};
