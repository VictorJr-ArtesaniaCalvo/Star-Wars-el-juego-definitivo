// Reglas comunes del sonido del juego (2026-12-15).
// - Sonido 3D «ligero»: dirección y distancia con el modo sencillo (equalpower) en vez del de auriculares (HRTF), que gasta bastante
//   más en el iPhone por cada sonido que suena a la vez. Se oye igual de izquierda/derecha y de lejos/cerca; solo se pierde el efecto
//   de «arriba/detrás» con cascos, que casi no se nota en el juego.
// - Tope de sonidos a la vez: si ya suenan muchos, los que sobran y son de relleno (disparos de droides lejanos, rebotes, cañonazos
//   del cielo…) no suenan. Los importantes (tu arma, explosiones, voces, música, ambiente) suenan siempre.
import { Howl } from 'howler';
import { audioStats } from './audioStats';

/** Sonidos a la vez a partir de los cuales los de relleno ya no suenan. */
export const SOUND_CAP = 22;

/** ¿Suenan ya demasiados? (para no poner a sonar uno de relleno). */
export function tooManySounds() { return audioStats.playing >= SOUND_CAP; }

/** Cómo suena un sonido en el espacio: más bajo cuanto más lejos (desde `ref` metros) y con dirección (modo ligero). */
export function pan3D(ref: number, rolloff = 1.15, max = 400) {
  return { panningModel: 'equalpower' as const, distanceModel: 'inverse' as const, refDistance: ref, rolloffFactor: rolloff, maxDistance: max };
}

/**
 * La regla para todos los sonidos: cada sonido se monta con sus piezas (filtros, volúmenes, dirección…) y, cuando han acabado de
 * sonar todas sus fuentes, se desmonta TODO lo suyo. Así nada se queda en la memoria del sonido (en el iPhone, lo que se quedaba
 * montado —los ecos de los disparos de las naves— acababa cerrando el juego). Las piezas compartidas (salidas de mezcla, el eco
 * común de las naves…) no se pasan aquí: esas duran todo el juego.
 */
export function disposeWhenDone(sources: AudioScheduledSourceNode | AudioScheduledSourceNode[], ...nodes: AudioNode[]) {
  const list = Array.isArray(sources) ? sources : [sources];
  let left = list.length;
  const done = () => {
    if (--left > 0) return;
    for (const n of [...list, ...nodes]) { try { n.disconnect(); } catch { /* ya desmontado */ } }
  };
  for (const s of list) s.addEventListener('ended', done, { once: true });
}

/**
 * La misma regla para los sonidos de Howler (disparos, explosiones…): cuando Howler retira un sonido ya acabado, desmonta su volumen
 * pero deja montada su pieza de dirección (la del sonido 3D). Aquí se desmonta también. Se instala una vez al abrir el juego.
 */
export function installHowlerCleanup() {
  type S = { _panner?: AudioNode };
  const proto = Howl.prototype as unknown as { _drain: (this: { _sounds: S[] }) => void };
  const drain = proto._drain;
  if (typeof drain !== 'function') return;
  proto._drain = function () {
    const before = this._sounds.slice();
    drain.call(this);
    if (before.length === this._sounds.length) return;
    for (const s of before) if (s._panner && !this._sounds.includes(s)) { try { s._panner.disconnect(); } catch { /* nada */ } }
  };
}
