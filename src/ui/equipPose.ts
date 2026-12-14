import type { TrooperModel } from '../player/commandoModel';

// Retoques de la postura de los personajes en la pantalla EQUIPO (apartado PERSONAJE), encima de su animación de reposo.
// Uno por personaje (clon comando y Soldado Clon Fase 1). Se ajustan en directo con el panel «AJUSTAR POSTURA DE LOS PERSONAJES»
// del menú oculto de pruebas (src/ui/PoseTuner.ts); «Copiar valores» da los números para dejarlos fijos aquí.
// Solo se usan en EQUIPO (las cinemáticas y los refuerzos no cambian; decidido con Víctor).

/** Giro extra de cada parte (grados), con ejes del personaje: [adelante/atrás, girar, a los lados]; y el arma respecto a la mano derecha. */
export interface PoseTweak {
  huesos: Record<string, [number, number, number]>;
  /** `pos`: m (x derecha, y arriba, z hacia atrás del arma); `rot`: grados (cabeceo, a los lados, sobre sí misma), alrededor del mango. */
  arma: { pos: [number, number, number]; rot: [number, number, number] };
}

const empty = (): PoseTweak => ({ huesos: {}, arma: { pos: [0, 0, 0], rot: [0, 0, 0] } });

export const EQUIP_POSE: Record<TrooperModel, PoseTweak> = {
  commando: empty(),
  clone: empty(),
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
