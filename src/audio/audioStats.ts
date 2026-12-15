// Contadores del sonido (para la caja negra y los contadores del modo pruebas).
// Se apunta cada pieza de sonido que se crea y cuántos sonidos están sonando ahora mismo. Si alguno de estos números no para de
// crecer mientras se juega, hay una fuga (como la de los ecos de los disparos de las naves, que cerraba el juego en el iPhone).
// Se instala una sola vez, antes de que se cree el sonido del juego (main.ts). No cambia cómo suena nada.

export const audioStats = {
  /** Sonidos sonando ahora mismo (fuentes que han empezado y no han acabado). */
  playing: 0,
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

/** Cuenta la fuente como «sonando» desde que empieza hasta que acaba. */
function trackSource(n: AudioScheduledSourceNode) {
  const start = n.start;
  n.start = function (this: AudioScheduledSourceNode, ...args: Parameters<AudioScheduledSourceNode['start']>) {
    start.apply(this, args);
    audioStats.playing++;
    let done = false;
    this.addEventListener('ended', () => { if (!done) { done = true; audioStats.playing--; } });
  };
}
