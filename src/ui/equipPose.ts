import type { TunedTrooper } from '../player/commandoModel';

// Retoques de la postura de los personajes en la pantalla EQUIPO, encima de su animación de reposo.
// Uno por personaje (clon comando, Soldado Clon Fase 1 y Guardia de Coruscant, en PERSONAJE) y uno por cada clon de la escuadra (REFUERZOS). Se ajustan en directo con el panel «AJUSTAR POSTURA DE LOS PERSONAJES»
// del menú oculto de pruebas (src/ui/PoseTuner.ts); «Copiar valores» da los números para dejarlos fijos aquí.
// Solo se usan en EQUIPO (las cinemáticas no cambian; decidido con Víctor).

/** Giro extra de cada parte (grados), con ejes del personaje: [adelante/atrás, girar, a los lados]; y el arma respecto a la mano derecha. */
export interface PoseTweak {
  huesos: Record<string, [number, number, number]>;
  /** `pos`: m (x derecha, y arriba, z hacia atrás del arma); `rot`: grados (cabeceo, a los lados, sobre sí misma), alrededor del mango. */
  arma: { pos: [number, number, number]; rot: [number, number, number] };
}

/** A quién se aplica: los tres personajes y los tres clones de la escuadra de refuerzos (1 detrás a la izquierda, 2 agachado delante, 3 a la derecha). */
export type PoseKey = TunedTrooper | 'refuerzo1' | 'refuerzo2' | 'refuerzo3';
export const SQUAD_POSE_KEYS: PoseKey[] = ['refuerzo1', 'refuerzo2', 'refuerzo3'];
export const isSquadKey = (k: PoseKey) => k.startsWith('refuerzo');

// Valores de Víctor (2026-12-14): personajes y los tres clones de refuerzos.
export const EQUIP_POSE: Record<PoseKey, PoseTweak> = {
  commando: {
    huesos: {
      hips: [-3, 0, 0], spine: [-12, 0, 0], chest: [17, 0, 0], neck: [-25, 0, 0], head: [5, 0, 0],
      rightshoulder: [15, -27, 18], rightarm: [40, -10, -7], rightelbow: [-65, 35, 10], rightwrist: [27, 22, 10],
      leftshoulder: [2, 15, 0], leftarm: [17, 3, 2], leftelbow: [-2, -20, 15],
    },
    arma: { pos: [0, 0, -0.056], rot: [-5, -2, -15] },
  },
  clone: {
    huesos: {
      hips: [-2, 0, 0], spine: [-7, 0, 0], chest: [8, 0, 0], neck: [3, 0, 0], head: [5, 0, 0],
      rightshoulder: [10, -22, 5], rightarm: [3, 5, 7], rightelbow: [-10, 12, 0], rightwrist: [28, 23, 0],
      leftshoulder: [12, 7, 2], leftarm: [-15, -3, 0], leftelbow: [15, 0, 0],
    },
    arma: { pos: [-0.026, 0.012, -0.06], rot: [0, 0, 0] },
  },
  // Guardia de Coruscant, y también Comandante Wolffe y soldado de la 104.ª (usan los suyos: tuneKind). Valores de Víctor (2026-12-16).
  guard: {
    huesos: {
      hips: [-5, 0, 0], spine: [-12, 0, 0], chest: [17, 0, 0], neck: [-13, 0, 0], head: [7, 0, 0],
      rightshoulder: [15, -27, 18], rightarm: [40, -10, -7], rightelbow: [-65, 35, 10], rightwrist: [27, 22, 10],
      leftshoulder: [2, 15, 0], leftarm: [17, 3, 2], leftelbow: [-2, -20, 15],
    },
    arma: { pos: [0, 0, -0.056], rot: [-5, -2, -15] },
  },
  refuerzo1: { huesos: { hips: [-5, 0, 0] }, arma: { pos: [0, 0, 0], rot: [0, 0, 0] } },
  refuerzo2: {
    huesos: {
      hips: [-2, 0, 0], spine: [-20, 0, 0], chest: [37, -8, -10], neck: [-18, 0, 8], head: [17, 0, 0],
      rightshoulder: [22, 8, -3], rightarm: [-8, -8, -5], rightelbow: [-32, 0, -8],
      leftshoulder: [-5, 8, 5], leftarm: [-7, -7, 0], leftelbow: [-13, 7, 2], leftwrist: [22, 33, 48],
    },
    arma: { pos: [0, -0.016, -0.034], rot: [-2, 13, -5] },
  },
  refuerzo3: { huesos: { hips: [-5, 0, 0] }, arma: { pos: [0, 0, 0], rot: [0, 0, 0] } },
};

/** Partes del cuerpo que se pueden retocar (nombres de los huesos del comando; en el clon apuntan a los suyos), de padres a hijos. */
export const POSE_GROUPS: Array<[group: string, parts: Array<[bone: string, label: string]>]> = (() => {
  const side = (s: 'right' | 'left', S: string): Array<[string, string]> => [
    [`${s}shoulder`, `Hombro ${S}`], [`${s}arm`, `Brazo ${S}`], [`${s}elbow`, `Antebrazo ${S}`], [`${s}wrist`, `Mano ${S}`],
  ];
  const fingers = (l: 'r' | 'l'): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    for (const [f, n] of [['thumb', 'Pulgar'], ['indexfinger', 'Índice'], ['middlefinger', 'Corazón'], ['ringfinger', 'Anular'], ['littlefinger', 'Meñique']]) {
      for (let i = 1; i <= 3; i++) out.push([`${f}${i}${l}`, `${n} ${i}`]);
    }
    return out;
  };
  const leg = (s: 'right' | 'left', S: string): Array<[string, string]> => [
    [`${s}leg`, `Muslo ${S}`], [`${s}knee`, `Rodilla ${S}`], [`${s}ankle`, `Pie ${S}`], [`${s}toe`, `Punta del pie ${S}`],
  ];
  return [
    ['Cuerpo', [['hips', 'Cadera (todo el cuerpo)'], ['spine', 'Cintura'], ['chest', 'Pecho'], ['neck', 'Cuello'], ['head', 'Cabeza']]],
    ['Brazo derecho', side('right', 'derecho')],
    ['Dedos mano derecha', fingers('r')],
    ['Brazo izquierdo', side('left', 'izquierdo')],
    ['Dedos mano izquierda', fingers('l')],
    ['Pierna derecha', leg('right', 'derecho')],
    ['Pierna izquierda', leg('left', 'izquierdo')],
  ];
})();

/** Todas las partes, en orden de padres a hijos (así un giro del brazo se suma antes que el de la mano). */
export const POSE_ORDER = POSE_GROUPS.flatMap(([, parts]) => parts.map(([b]) => b));
