// Contadores del sonido (para la caja negra y los contadores del modo pruebas).
// Se apunta cada pieza de sonido que se crea y cuántos sonidos están sonando ahora mismo. Si alguno de estos números no para de
// crecer mientras se juega, hay una fuga (como la de los ecos de los disparos de las naves, que cerraba el juego en el iPhone).
// Se instala una sola vez, antes de que se cree el sonido del juego (main.ts). No cambia cómo suena nada.

/** Fuentes que están sonando ahora mismo, con cuándo deberían acabar (en el reloj del sonido; Infinity si van en bucle). */
const live = new Map<AudioScheduledSourceNode, number>();

/**
 * Quita de la cuenta las que ya deberían haber acabado aunque no hayan avisado. En el iPhone (Safari), Howler desconecta cada
 * sonido justo al acabar y Safari ya no avisa de que ha terminado: la cuenta solo subía, a los ~22 disparos parecía que sonaban
 * demasiados y los disparos de los droides y de los clones dejaban de sonar (Víctor, 2026-12-15).
 */
function sweep() {
  for (const [n, end] of live) {
    if (end === Infinity) continue;
    const now = n.context.currentTime;
    if (now > end) live.delete(n);
  }
}

export const audioStats = {
  /** Sonidos sonando ahora mismo (fuentes que han empezado y no han acabado). */
  get playing() { sweep(); return live.size; },
  /** Piezas de sonido creadas desde que se abrió el juego. */
  created: 0,
  /** Piezas creadas de cada tipo (p. ej. «createDelay»). */
  byType: {} as Record<string, number>,
};

const METHODS = [
  'createBufferSource', 'createOscillator', 'createGain', 'createBiquadFilter', 'createPanner', 'createStereoPanner',
  'createDelay', 'createConvolver', 'createDynamicsCompressor', 'createWaveShaper', 'createMediaElementSource',
] as const;

/** Lleva la cuenta de las piezas que se crean y de los sonidos que suenan. */
export function installAudioStats() {
  const proto = (window.BaseAudioContext ?? window.AudioContext)?.prototype as unknown as Record<string, unknown> | undefined;
  if (!proto) return;
  for (const m of METHODS) {
    const orig = proto[m] as ((...a: unknown[]) => AudioNode) | undefined;
    if (typeof orig !== 'function') continue;
    proto[m] = function (this: BaseAudioContext, ...args: unknown[]) {
      const node = orig.apply(this, args);
      audioStats.created++;
      audioStats.byType[m] = (audioStats.byType[m] ?? 0) + 1;
      if (m === 'createBufferSource' || m === 'createOscillator') trackSource(node as AudioScheduledSourceNode);
      return node;
    };
  }
}

/**
 * Cuenta la fuente como «sonando» desde que empieza hasta que acaba. Acaba con lo primero que pase: avisa de que ha terminado,
 * se para, se desconecta, o pasa el tiempo que dura (con margen, por si se ha puesto más lenta).
 */
function trackSource(n: AudioScheduledSourceNode) {
  const done = () => { live.delete(n); };
  const start = n.start as (...a: number[]) => void;
  n.start = function (this: AudioScheduledSourceNode, ...args: number[]) {
    start.apply(this, args);
    const [when = 0, offset = 0, duration] = args;
    let end = Infinity;
    const b = this as AudioBufferSourceNode;
    if ('buffer' in b && b.buffer && !b.loop) {
      const len = Math.max(0, duration !== undefined ? Math.min(duration, b.buffer.duration - offset) : b.buffer.duration - offset);
      end = Math.max(this.context.currentTime, when) + len * 1.6 + 0.5;
    }
    live.set(this, end);
    this.addEventListener('ended', done, { once: true });
  };
  const stop = n.stop;
  n.stop = function (this: AudioScheduledSourceNode, when?: number) {
    stop.call(this, when);
    if (!when || when <= this.context.currentTime) done();
    else live.set(this, when);
  };
  const disconnect = n.disconnect as (...a: unknown[]) => void;
  n.disconnect = function (this: AudioScheduledSourceNode, ...args: unknown[]) {
    disconnect.apply(this, args);
    // desconectada del todo (sin decir de qué): ya no se oye
    if (!args.length || typeof args[0] === 'number') done();
  } as typeof n.disconnect;
}
