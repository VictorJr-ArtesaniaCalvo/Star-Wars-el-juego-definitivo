// ============================================================================
//  GUION DE LA CINEMÁTICA INICIAL
// ============================================================================
// Todo lo que se ve y se oye en la cinemática está aquí, toma a toma, para poder ajustarlo cambiando números.
//
// CÓMO LEER LAS POSICIONES
//  · Un punto es [x, altura, z] en metros.
//      x: izquierda (−) / derecha (+) mirando hacia el norte, por donde vienen los droides de delante.
//      z: norte (−, hacia delante) / sur (+, a tu espalda). La cañonera estrellada está en el centro (0, 0).
//      altura: metros SOBRE EL SUELO de ese punto (así la cámara no se mete bajo la arena aunque cambie el relieve).
//  · En la toma dentro de la cañonera en vuelo, los puntos de la cámara son DENTRO de la nave:
//      en metros reales: x hacia el morro, altura desde el centro del casco (el suelo de la bahía está en ‑3,35), z hacia el lado de la puerta abierta (−).
//  · `en`: segundos desde que empieza la toma.  · `angulo`: campo de visión en grados (menos = más zoom; el juego usa 72).
//  · `temblor`: 0 = cámara quieta · 0,3 = vuelo suave · 1 = mucho.
// ============================================================================

export type Punto = [number, number, number];
export interface Vista { pos: Punto; mira: Punto }

export type Camara =
  /** La cámara va de una vista a otra (con arranque y frenada suaves). `sobreCrater`: alturas desde el suelo del cráter (no del punto). */
  | { tipo: 'recorrido'; desde: Vista; hasta: Vista; suave?: boolean; sobreCrater?: boolean; espera?: number } // `espera`: s quieta al empezar
  /** La cámara gira alrededor de un punto. Ángulos en grados (0 = al este, 90 = al sur). */
  | { tipo: 'orbita'; centro: Punto; radio: number; altura: number; giroDesde: number; giroHasta: number; radioHasta?: number }
  /** La cámara va dentro de la cañonera en vuelo (posiciones dentro de la nave). */
  | { tipo: 'canonera'; desde: Vista; hasta: Vista };

export type Actor = 'canonera' | 'piernas' | 'comando' | 'droides';
export type Quien = 'SOLDADO' | 'COMANDANTE' | 'TÚ';

export interface Dialogo {
  en: number;
  quien: Quien;
  texto: string;
  /** Nombre del archivo de voz (public/audio/voces/<voz>.mp3). Si no existe, solo sale el subtítulo. */
  voz: string;
  /** 'radio' = comunicaciones entre naves (más sucia) · 'casco' = el protagonista dentro de su casco (más limpia). */
  filtro: 'radio' | 'casco';
  /** Segundos en pantalla si aún no hay archivo de voz (si no se pone, se calcula por la longitud del texto). */
  dura?: number;
}

export type Evento =
  | { en: number; tipo: 'disparosLejanos'; dura: number; cada?: number } // ráfagas lejanas de bláster durante `dura` s
  | { en: number; tipo: 'cañonazo'; fuerza?: number } // explosión lejana
  | { en: number; tipo: 'explosion'; donde: Punto; fuerza?: number } // estallido con chispas y fuego en un punto (sacude la cámara)
  | { en: number; tipo: 'sacudida'; fuerza: number }
  | { en: number; tipo: 'motor'; encender: boolean } // motor de la cañonera en vuelo
  | { en: number; tipo: 'fuego'; dura: number } // crepitar del fuego
  | { en: number; tipo: 'golpeCasco' } // nudillos contra el casco + estática
  | { en: number; tipo: 'estatica'; dura: number; filtro?: 'radio' | 'casco' };

/** Postura del comando: agachado (1 = del todo, 0 = de pie) · asoma (0..1) · golpe (0..1 = mano al casco). Entre dos posturas el cambio es suave. */
export interface Postura { en: number; agachado?: number; asoma?: number; golpe?: number }
/**
 * Animación de Mixamo del comando desde el segundo `en` de la toma (en vez de `posturas`). `equipo`: con los retoques de postura de la
 * pantalla EQUIPO, en bucle y con la mano izquierda tal cual la animación (como allí). `mezcla`: segundos para pasar de la anterior a esta.
 */
export interface AnimComando { en: number; clip: string; equipo?: boolean; mezcla?: number }

export interface Toma {
  nombre: string;
  duracion: number;
  /** Pantalla en negro (no se dibuja el escenario). */
  negro?: boolean;
  /** Texto grande en el centro (con fundido). */
  titulo?: { texto: string; entra: number; sale: number };
  camara?: Camara;
  angulo?: number;
  temblor?: number;
  /** Neblina de la toma: empieza a `cerca` metros y lo tapa todo a `lejos`. Sin poner: la de siempre. */
  neblina?: { cerca: number; lejos: number };
  /** Fundido desde negro al empezar / a negro al acabar (segundos). */
  fundidoEntrada?: number;
  fundidoSalida?: number;
  actores?: Actor[];
  dialogos?: Dialogo[];
  eventos?: Evento[];
  posturas?: Postura[];
  /** Animaciones de Mixamo del comando (si cargaron; si no, se usan las `posturas`). */
  animaciones?: AnimComando[];
  /** Ruido grabado del interior de la cañonera: 0 = desde fuera (más lejano y con viento) · 1 = desde dentro (más presente). */
  cabina?: number;
  /** Tomas con la cámara en la cañonera en vuelo: inclinación lateral de la nave en esta toma (grados; si no, la de `VUELO`). */
  alabeo?: number;
  /** Tomas con la cámara en la cañonera en vuelo: velocidad de la nave en esta toma (1 = la de `VUELO`). */
  velocidad?: number;
  /** La cañonera llega volando desde detrás de la cámara (toma 1B, ver `LLEGADA`). */
  llegada?: boolean;
}

// ---------- Lugares fijos ----------
/**
 * Zona de aparición: el comando está en el borde norte del cráter (1,5 m más allá de su parte más alta), al este de la punta del ala apoyada,
 * mirando al norte (por donde llegan los droides en la ronda 1) y con la nave a su espalda. Ahí termina la cinemática y ahí empieza
 * la partida, también al reintentar.
 */
export const COMANDO = { x: 4.0, z: -14.0 };
/** Caja de la República tras la que se cubre, justo delante de él y de cara al norte (cobertura sólida del mapa). `giro` en radianes. */
export const COBERTURA = { x: 4.0, z: -15.2, giro: 0 };

/** Vuelo de la cañonera durante la toma 2 (2A y 2B). */
export const VUELO = {
  /** Pasada en línea recta a lo largo del cañón, de sur a norte, por el lado derecho: la puerta abierta (lado izquierdo de la nave) da a la cañonera estrellada. */
  inicio: [20, 100] as [number, number],
  fin: [20, -32] as [number, number],
  /** Segundos que tarda (lo que duran las tomas 2A y 2B juntas, 4,2 + 7): 132 m en 11,2 s ≈ 42 km/h; la cañonera estrellada queda de través hacia el segundo 8,6. */
  duracion: 11.2,
  /** Altura sobre el suelo del cráter (m) e inclinación lateral (grados). */
  altura: 22,
  alabeo: 5,
};

/**
 * Llegada de la cañonera (toma 1B, Víctor 2026-12-15): con la cámara en lo alto, al sur del cañón, la nave sale rápida de detrás
 * de la cámara, pasa unos 6 m por encima (la cámara tiembla), entra en la imagen por arriba y baja en picado virando hacia el
 * cañón (luego sigue la toma 2A). `curva`: puntos por los que pasa, [x, altura sobre el suelo del cráter, z].
 */
export const LLEGADA = {
  // suavizada (Víctor, 2026-12-15): baja poco a poco desde lejos, el cambio a picado lo hace justo encima de la cámara (fuera de
  // la imagen) y lo que se ve es un descenso constante que se va suavizando, sin tirones (como mucho ~20°/s)
  curva: [[8, 91, 228], [11, 85, 178], [13, 79.5, 131], [16, 62, 103], [18, 46, 74], [20, 33, 42]] as Punto[],
  /** Segundo de la toma en que sale y cuánto tarda en recorrer la curva (199 m: sale a ~70 m/s y frena). Un 15 % más rápida que al principio (Víctor). */
  empieza: 0.2,
  dura: 4.69,
  /** Velocidad al final, como parte de la media (0,3 ≈ 12 m/s, la de la toma 2A). */
  final: 0.3,
  /** Inclinación lateral (grados) en lo más fuerte del viraje (antes 22: más suave, Víctor). */
  alabeo: 15,
};

/** Dónde están de pie los dos soldados (clon normal y, a su derecha, el comando) junto a la puerta abierta (dentro de la nave, en metros; el suelo de la bahía está a ‑3,35). `separacion`: entre uno y otro. */
export const PIERNAS = { x: 0.81, suelo: -3.35, z: -0.68, separacion: 1.75 }; // cada uno con un asa del techo delante (x 0,96 y 2,41)

/** Estaturas (m). */
export const ESTATURA = { clon: 1.83, comando: 1.85 };

/**
 * Droides B1 de la toma 4: un pelotón como los de la partida (Víctor, 2026-12-15): en cuña, a 1,7–1,9 m unos de otros, con el
 * paso sincronizado. Dónde empiezan a andar (x, z); avanzan hacia el sur (hacia la cámara), algo en diagonal (`RUMBO_DROIDES`).
 * Colocados en el pasillo libre entre las rocas: ninguno pisa ni atraviesa una roca en toda la toma (comprobado con las rocas
 * del juego: el más justo pasa a 0,6 m; si se mueven rocas o se alarga la toma, volver a comprobarlo).
 */
export const DROIDES: Array<[number, number]> = [
  [-3.75, -66.0],
  [-4.12, -67.85], [-2.2, -67.29],
  [-4.42, -69.86], [-2.58, -69.1], [-0.72, -68.61],
  [-4.72, -71.78], [-2.86, -71.19], [-1.08, -70.36], [0.72, -69.84],
];
/** Hacia dónde andan los droides de la toma 4 (grados; 0 = recto al sur, negativo = hacia el oeste, hacia la cámara). */
export const RUMBO_DROIDES = -20;
/** Disparos del pelotón mientras anda (como los B1 de la partida): solo un tercio de ellos, elegidos al azar, en ráfagas sueltas. */
export const DISPAROS_DROIDES = {
  tirador: 1 / 3, // parte del pelotón que dispara
  rafaga: [2, 3] as [number, number], // disparos por ráfaga
  entre: 0.22, // segundos entre disparos de una ráfaga
  espera: [1.4, 3.2] as [number, number], // segundos entre ráfagas de un mismo droide (el primero, algo antes)
  /** Hacia dónde: al frente, hacia donde anda cada droide (Víctor), con este error: metros a los lados y arriba/abajo a `alcance` m. */
  alcance: 40,
  fallo: 3,
  alto: 0.8,
};

// ---------- Las tomas ----------
export const TOMAS: Toma[] = [
  {
    nombre: '1 · GEONOSIS',
    duracion: 3,
    negro: true,
    titulo: { texto: 'GEONOSIS', entra: 0.4, sale: 2.5 },
    eventos: [
      { en: 0.1, tipo: 'disparosLejanos', dura: 9, cada: 0.45 },
      { en: 1.2, tipo: 'cañonazo', fuerza: 0.4 },
    ],
  },
  {
    nombre: '1B · El cañón desde lo alto: llega la cañonera',
    duracion: 5.2,
    fundidoEntrada: 0.7,
    llegada: true,
    actores: ['canonera', 'piernas'],
    // en lo alto, al sur del cañón, mirando al norte con 40° hacia abajo (50° desde la vertical): se ve el cañón y al fondo el humo
    camara: {
      tipo: 'recorrido',
      sobreCrater: true,
      desde: { pos: [14, 73.5, 130], mira: [14, 9.4, 53.5] },
      hasta: { pos: [14, 72.5, 127], mira: [14, 8.4, 50.5] },
      suave: false,
    },
    angulo: 55,
    temblor: 0.05,
  },
  {
    nombre: '2A · La cañonera en vuelo, desde fuera',
    duracion: 4.2, // la voz del soldado (3,3 s) entera + medio segundo (antes 4)
    cabina: 0,
    actores: ['canonera', 'piernas'], // 'piernas' = los dos soldados de la puerta (clon normal y comando)
    camara: {
      tipo: 'canonera',
      // volando a la par de la nave, delante de la puerta abierta: se ve a los dos soldados de frente y el suelo pasar por debajo
      desde: { pos: [1.0, -2.4, -5.6], mira: [1.8, -2.2, 0] },
      hasta: { pos: [1.7, -2.0, -4.8], mira: [1.7, -2.3, 0] },
    },
    angulo: 56,
    temblor: 0.45,
    eventos: [
      { en: 0, tipo: 'motor', encender: true },
    ],
    dialogos: [
      { en: 0.4, quien: 'SOLDADO', texto: 'Comandante, tenemos una cañonera derribada en el sector siete.', voz: 'soldado-1', filtro: 'radio', dura: 3.3 }, // dura 3,3 s ya recortada
    ],
  },
  {
    nombre: '2B · Desde dentro, mirando a la cañonera estrellada',
    duracion: 7, // la voz del comandante (5,2 s) ya cabe con margen: no cambia
    cabina: 1,
    alabeo: 15, // la nave va ladeada hacia dentro del cañón, como girando (Víctor; antes 5 como en 2A)
    velocidad: 1.1, // un 10 % más rápida que en 2A (Víctor)
    actores: ['canonera', 'piernas'],
    camara: {
      tipo: 'canonera',
      // por encima de los hombros de los dos soldados, mirando abajo a nuestra cañonera estrellada (30 cm más cerca de ellos que antes: se ve menos el interior)
      // mirando 15° más arriba que antes, más hacia el horizonte (Víctor): de 34° a 19° hacia abajo al empezar y de 35° a 20° al acabar
      desde: { pos: [1.75, -1.25, 0.85], mira: [5.5, -4.06, -6.6] },
      hasta: { pos: [1.6, -1.3, 0.75], mira: [2.4, -4.37, -7.6] },
    },
    angulo: 64,
    temblor: 0.35,
    eventos: [
      { en: 2.4, tipo: 'cañonazo', fuerza: 0.5 },
      { en: 6.6, tipo: 'motor', encender: false },
    ],
    dialogos: [
      { en: 0.3, quien: 'COMANDANTE', texto: 'Parece que nuestros compañeros no han tenido la misma suerte. No podemos bajar, seguimos rumbo.', voz: 'comandante-1', filtro: 'radio', dura: 5.2 }, // dura 5,2 s ya recortada
    ],
  },
  {
    nombre: '3 · La cañonera estrellada',
    duracion: 4,
    camara: { tipo: 'orbita', centro: [0.3, 1.4, -3.1], radio: 15, radioHasta: 13, altura: 3.2, giroDesde: 205, giroHasta: 250 },
    angulo: 55,
    temblor: 0.08,
    eventos: [
      { en: 0, tipo: 'fuego', dura: 4.2 },
      { en: 1.6, tipo: 'explosion', donde: [-2.6, 1.6, 0.6], fuerza: 0.45 },
    ],
  },
  {
    nombre: '4 · Droides en la neblina',
    duracion: 5,
    camara: {
      tipo: 'recorrido',
      desde: { pos: [-4, 1.4, -51], mira: [-0.5, 1.5, -72] },
      hasta: { pos: [-3.5, 1.3, -53], mira: [-4.5, 1.4, -68] }, // sigue al pelotón, que avanza en diagonal hacia la izquierda
    },
    angulo: 28,
    temblor: 0.05,
    neblina: { cerca: 3, lejos: 58 },
    actores: ['droides'],
    eventos: [{ en: 2.8, tipo: 'cañonazo', fuerza: 0.35 }],
  },
  {
    nombre: '5 · El comando tras la cobertura',
    duracion: 7.9, // la voz del comando (5,4 s, empieza en 2,05) entera + medio segundo (antes 6); la cámara se estira con la toma
    actores: ['comando'],
    camara: {
      tipo: 'recorrido',
      desde: { pos: [5.95, 2.2, -17.1], mira: [3.75, 1.3, -14.0] },
      hasta: { pos: [5.6, 2.25, -16.65], mira: [3.75, 1.35, -14.0] },
    },
    angulo: 30,
    temblor: 0.06,
    posturas: [
      { en: 0, agachado: 1, asoma: 0, golpe: 0 },
      { en: 0.8, asoma: 1 },
      { en: 1.0, golpe: 0 },
      { en: 1.3, golpe: 1 },
      { en: 1.55, golpe: 0.92 },
      { en: 1.65, golpe: 1 },
      { en: 2.1, golpe: 0 },
      { en: 4.2, asoma: 0.6 }, // a media frase (estirado con la voz, antes 3,6)
    ],
    eventos: [
      { en: 1.25, tipo: 'golpeCasco' },
      // justo después del golpe, una ráfaga de estática en la radio del casco
      { en: 1.4, tipo: 'estatica', dura: 0.6, filtro: 'casco' },
    ],
    dialogos: [
      { en: 2.05, quien: 'TÚ', texto: 'Rayos... las comunicaciones están fritas. Tendré que apañármelas solo.', voz: 'comando-1', filtro: 'casco', dura: 5.4 }, // dura 5,4 s ya recortada
    ],
  },
  {
    // Se levanta a combatir con «Crouch To Stand» (con arma) y, ya de pie y de espaldas, la cámara se mete en él con la misma
    // postura de la pantalla EQUIPO («Rifle_Idle_2» con sus retoques; Víctor, 2026-12-16). Antes: 2,3 s y se levantaba por código.
    nombre: '6 · A primera persona',
    duracion: 4.6,
    fundidoSalida: 0.35,
    actores: ['comando'],
    camara: {
      tipo: 'recorrido',
      espera: 2.2, // quieta mientras se levanta; luego se mete en él
      desde: { pos: [4.95, 1.9, -10.8], mira: [4.0, 1.3, -14.9] },
      hasta: { pos: [4.0, 1.85, -13.48], mira: [4.0, 1.6, -19.1] },
    },
    animaciones: [
      { en: 0, clip: 'Crouch_To_Stand_With_Weapon' },
      { en: 2.6, clip: 'Rifle_Idle_2', equipo: true, mezcla: 0.5 },
    ],
    angulo: 60,
    temblor: 0.04,
    posturas: [
      { en: 0, agachado: 1, asoma: 0.6, golpe: 0 },
      { en: 0.25, agachado: 1, asoma: 0.3 },
      { en: 1.0, agachado: 0, asoma: 0 },
    ],
  },
];

/** Tras el último fundido a negro: cuánto tarda en volver la imagen ya jugando (s) y cuándo aparece «Ronda 1». */
export const SALIDA = { fundido: 0.7 };
