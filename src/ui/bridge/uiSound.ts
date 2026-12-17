import { Howler } from 'howler';
import { disposeWhenDone } from '../../audio/soundKit';

// Sonidos suaves de la sala de mando, hechos con código (no se descarga nada): un «bip» corto al seleccionar y un barrido con
// chisporroteo al abrir un apartado. Van por el volumen general y de efectos (como el resto de efectos).
// UI_SOUND: volumen de cada uno (1 = como está).
export const UI_SOUND = { seleccionar: 1, abrir: 1 };

function ctxOut() {
  const ctx = Howler.ctx as AudioContext | undefined;
  if (!ctx || !Howler.masterGain || ctx.state !== 'running') return null;
  return { ctx, out: Howler.masterGain as AudioNode };
}

/** «Bip» suave al seleccionar algo (pasar con el mando, tocar una zona). */
export function uiSelect() {
  const c = ctxOut();
  if (!c) return;
  const { ctx, out } = c, t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(1180, t);
  o.frequency.exponentialRampToValueAtTime(1560, t + 0.05);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05 * UI_SOUND.seleccionar, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.12);
  disposeWhenDone(o, g);
}

/** Barrido holográfico al abrir un apartado (dos tonos que suben y un chisporroteo muy bajo). */
export function uiOpen() {
  const c = ctxOut();
  if (!c) return;
  const { ctx, out } = c, t = ctx.currentTime, k = UI_SOUND.abrir;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.06 * k, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
  g.connect(out);
  const oscs: OscillatorNode[] = [];
  for (const [f0, f1, d] of [[520, 980, 0], [780, 1470, 0.06]] as const) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f0, t + d);
    o.frequency.exponentialRampToValueAtTime(f1, t + d + 0.3);
    o.connect(g);
    o.start(t + d);
    o.stop(t + 0.45);
    oscs.push(o);
  }
  // chisporroteo (ruido filtrado) muy bajo
  const len = Math.floor(ctx.sampleRate * 0.35);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len) * (Math.random() < 0.3 ? 1 : 0.2);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 3200;
  bp.Q.value = 0.8;
  const ng = ctx.createGain();
  ng.gain.value = 0.25;
  src.connect(bp).connect(ng).connect(g);
  src.start(t);
  disposeWhenDone([...oscs, src], bp, ng, g);
}
