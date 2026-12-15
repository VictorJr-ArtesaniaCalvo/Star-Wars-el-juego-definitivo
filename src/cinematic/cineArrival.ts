import * as THREE from 'three';
import { LLEGADA } from './script';

// LLEGADA DE LA CAÑONERA (toma 1B de la cinemática inicial): dónde está la nave y hacia dónde mira en cada momento.
// La curva pasa por los puntos de `LLEGADA.curva` y se recorre deprisa al principio y frenando al final (sin pararse).

const N = 300;
let table: { pts: THREE.Vector3[]; len: number[]; total: number } | null = null;

/** Curva suave que pasa por todos los puntos, medida a lo largo (para moverse por ella a la velocidad que se quiera). */
function curve() {
  if (table) return table;
  const c = new THREE.CatmullRomCurve3(LLEGADA.curva.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal');
  const pts = c.getPoints(N), len = [0];
  for (let i = 1; i <= N; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  table = { pts, len, total: len[N] };
  return table;
}

/** Punto a `d` metros del principio de la curva. */
function pointAt(d: number, out: THREE.Vector3) {
  const { pts, len, total } = curve();
  d = Math.max(0, Math.min(total, d));
  let i = 1;
  while (i < N && len[i] < d) i++;
  const f = (d - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1]);
  return out.copy(pts[i - 1]).lerp(pts[i], f);
}

/** Parte del recorrido (0..1) a los `k` (0..1) del tiempo de vuelo: sale muy rápida y frena (al final, ~12 m/s, como en la 2A). */
const along = (k: number) => (1 - LLEGADA.final) * (1 - (1 - k) * (1 - k)) + LLEGADA.final * k;

/**
 * Nave a los `u` segundos de la toma: posición (alturas ya sobre el suelo del cráter `base`), dirección del morro e inclinación
 * lateral (radianes, + = ladeada a su derecha). `null` si aún no ha salido.
 */
export function arrivalAt(u: number, base: number) {
  const k = (u - LLEGADA.empieza) / LLEGADA.dura;
  if (k < 0) return null;
  const kk = Math.min(1, k), total = curve().total;
  const d = along(kk) * total;
  const pos = pointAt(d, new THREE.Vector3());
  // el morro mira a lo largo de 16 m de curva (no de 2): los cambios de dirección se reparten y no dan tirones
  const dir = pointAt(d + 8, new THREE.Vector3()).sub(pointAt(d - 8, new THREE.Vector3())).normalize();
  if (k > 1) pos.addScaledVector(dir, (k - 1) * LLEGADA.dura * (LLEGADA.final * total) / LLEGADA.dura); // si la toma sigue, sigue recto
  pos.y += base;
  // vira a su derecha (hacia el este) y acaba con la inclinación de la toma 2A (5° hacia dentro del cañón)
  const roll = THREE.MathUtils.degToRad(LLEGADA.alabeo * Math.sin(Math.PI * Math.min(1, kk * 1.15)) - 5 * kk);
  return { pos, dir, roll };
}

/** Segundo de la toma en que la nave pasa más cerca de `cam` (para que lo más fuerte del sonido grabado caiga ahí). */
export function closestPass(cam: THREE.Vector3, base: number) {
  let best = 0, bestD = Infinity;
  for (let u = LLEGADA.empieza; u <= LLEGADA.empieza + LLEGADA.dura; u += 0.02) {
    const d = arrivalAt(u, base)!.pos.distanceTo(cam);
    if (d < bestD) { bestD = d; best = u; }
  }
  return { at: best, dist: bestD };
}
