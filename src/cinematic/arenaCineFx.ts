import * as THREE from 'three';
import { laatPeak } from '../audio/CineSounds';
import { ARENA_SUN } from '../world/arena/layout';
import { CLON2, COMANDO2, VUELO2 } from './script2';
import type { ArenaCinematic, Pending } from './ArenaCinematic';
import { clamp01, lerp, orbitTime } from './arenaCineUtil';

// ============================================================================
//  CINEMÁTICA DE PASO A LA ARENA: disparos, cañonera y aire de la arena
// ============================================================================
// Parte del reproductor (ArenaCinematic.ts): los disparos azules y rojos (con su impacto y sonido), el vuelo de la cañonera
// (pasada rasante y vueltas sobre el cañón) con el sonido de su motor, y el polvo y los haces de luz de la arena.
// Las funciones reciben la cinemática (`c`) y usan sus datos.
// ============================================================================

// ---------- Disparos ----------
export function shootBolt(c: ArenaCinematic, from: THREE.Vector3, to: THREE.Vector3, enemy: boolean, kind: Pending['kind']) {
  const fx = c.d.effects;
  if (enemy) fx.enemyBolt(from, to); else fx.bolt(from, to);
  const dist = from.distanceTo(to);
  c.pending.push({ at: c.t + dist / (enemy ? 95 : 170), p: to.clone(), d: to.clone().sub(from).normalize(), kind });
  const cam = c.d.camera.position;
  if (enemy) c.d.audio.enemyShot('b1', from.x, from.y, from.z, from.distanceTo(cam));
  else c.d.audio.playerShot();
}
export function flushImpacts(c: ArenaCinematic) {
  for (let k = c.pending.length - 1; k >= 0; k--) {
    const q = c.pending[k];
    if (q.at > c.t) continue;
    c.d.effects.impact(q.p, q.d, q.kind);
    c.pending.splice(k, 1);
  }
}
/** Un B1 del cañón dispara hacia `target` (con algo de error). */
export function droidFires(c: ArenaCinematic, target: THREE.Vector3, spread: number, groundHit = false) {
  const b = c.canyonB1[Math.floor(Math.random() * c.canyonB1.length)];
  const from = c.G(b.x, 1.32, b.z);
  from.x += 0.25; from.z += 0.45;
  const to = target.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.3) * spread * 0.6, (Math.random() - 0.5) * spread));
  if (groundHit) to.y = c.gh(to.x, to.z) + 0.02;
  shootBolt(c, from, to, true, groundHit ? 'ground' : 'enemy');
}

/** Disparos del comando (ráfagas de 3) hacia los B1 del cañón. */
export function ownFire(c: ArenaCinematic, _u: number, every: number) {
  if (c.t < c.nextOwnShot) return;
  const cmd = c.cmd!;
  const b = c.canyonB1[Math.floor(Math.random() * c.canyonB1.length)];
  const from = cmd.muzzle(new THREE.Vector3());
  const to = c.G(b.x + (Math.random() - 0.5) * 0.6, 1.0 + Math.random() * 0.6, b.z);
  shootBolt(c, from, to, false, Math.random() < 0.6 ? 'droid' : 'ground');
  c.burst = (c.burst + 1) % 3;
  c.nextOwnShot = c.t + (c.burst === 0 ? every * (0.7 + Math.random() * 0.5) : 0.12);
}

/** Disparos del clon de al lado (ráfagas de 3, rayos azules y su sonido) hacia los B1 del cañón. */
export function allyFire(c: ArenaCinematic) {
  const a = c.ally;
  if (!a || c.t < c.nextAllyShot) return;
  const b = c.canyonB1[Math.floor(Math.random() * c.canyonB1.length)];
  const from = a.muzzle(new THREE.Vector3());
  const to = c.G(b.x + (Math.random() - 0.5) * 0.8, 0.9 + Math.random() * 0.7, b.z);
  c.d.effects.bolt(from, to);
  c.pending.push({ at: c.t + from.distanceTo(to) / 170, p: to.clone(), d: to.clone().sub(from).normalize(), kind: Math.random() < 0.5 ? 'droid' : 'ground' });
  c.d.audio.allyShot(from.x, from.y, from.z);
  c.allyBurst = (c.allyBurst + 1) % 3;
  const [lo, hi] = CLON2.cada;
  c.nextAllyShot = c.t + (c.allyBurst === 0 ? lo + Math.random() * (hi - lo) : 0.13);
}

/** Disparos de los B1 hacia el comando (fallan y dan en la caja o en el suelo). */
export function enemyFire(c: ArenaCinematic, target: THREE.Vector3, spread: number, minGap: number, maxGap: number) {
  if (c.t < c.nextDroidShot) return;
  c.nextDroidShot = c.t + minGap + Math.random() * (maxGap - minGap);
  const tg = target.clone();
  tg.z -= 1.0; // la caja de delante
  droidFires(c, tg, spread, Math.random() < 0.35);
}

export function distantFire(c: ArenaCinematic, dt: number) {
  if (Math.random() < dt * 2.2) c.d.audio.distantFire();
}

// ---------- Cañonera ----------
/** Pasada rasante de sur a norte (toma 1): `u` segundos desde que empieza la toma. */
export function flyPass(c: ArenaCinematic, u: number) {
  const V = VUELO2.pasada, ship = c.ship!;
  const k = (u - V.empieza) / V.dura;
  const base = c.gh(COMANDO2.x, COMANDO2.z);
  const a = new THREE.Vector3(V.desde[0], base + V.desde[1], V.desde[2]);
  const b = new THREE.Vector3(V.hasta[0], base + V.hasta[1], V.hasta[2]);
  const pos = a.clone().lerp(b, k);
  pos.y += Math.sin(u * 1.3) * 0.3;
  orient(c, ship, pos, b.clone().sub(a).normalize(), THREE.MathUtils.degToRad(-4) + Math.sin(u * 0.9) * 0.03);
  ship.visible = true;
  // polvo levantado bajo la nave (más cuanto más baja va)
  const gy = c.gh(pos.x, pos.z);
  if (pos.y - gy < 30) c.d.effects.groundDust(pos.x + (Math.random() - 0.5) * 6, c.gh(pos.x, pos.z), pos.z + (Math.random() - 0.5) * 8, 3, 6, 7);
  // la cámara tiembla cuando pasa por encima
  const near = c.d.camera.position.distanceTo(pos);
  c.impulse = Math.max(c.impulse, 0.42 * clamp01(1 - (near - 24) / 26));
  return pos;
}

/** Vueltas sobre el cañón (tomas 2 a 4): `k` segundos desde que empezó la toma 3A (antes, negativo). Devuelve dónde está. */
export function orbitShip(c: ArenaCinematic, k: number, show: boolean) {
  const O = VUELO2.orbita, ship = c.ship!;
  const e = k / orbitTime(); // de 3A a 3B (lo que duren las dos juntas)
  const ang = THREE.MathUtils.degToRad(lerp(O.giroDesde, O.giroHasta, e));
  const [cxo, czo] = O.centro;
  const pos = new THREE.Vector3(cxo + Math.cos(ang) * O.radio, c.gh(COMANDO2.x, COMANDO2.z) + O.altura + Math.sin(k * 0.7) * 0.6, czo + Math.sin(ang) * O.radio);
  const dirSign = O.giroHasta >= O.giroDesde ? 1 : -1;
  const tangent = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(dirSign);
  orient(c, ship, pos, tangent, dirSign * THREE.MathUtils.degToRad(O.alabeo)); // ladeada hacia dentro del círculo, como un avión al girar (Víctor)
  ship.visible = show;
  return pos;
}

/** Coloca la nave en `pos` con el morro hacia `dir` y ladeada `roll` radianes. */
export function orient(c: ArenaCinematic, ship: THREE.Object3D, pos: THREE.Vector3, dir: THREE.Vector3, roll: number) {
  const X = dir.clone().normalize();
  const Z = new THREE.Vector3().crossVectors(X, c.up).normalize();
  const Y = new THREE.Vector3().crossVectors(Z, X);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll));
  ship.position.copy(pos);
  ship.quaternion.copy(q);
  ship.updateMatrixWorld(true);
}

/**
 * Pasada rasante con el sonido grabado: empieza de forma que lo más fuerte coincida con la nave pasando por encima de la cámara,
 * y cada imagen se mueve de un lado a otro (según dónde esté la nave en la imagen) y cambia de tono (al acercarse y al alejarse).
 */
export function flybySound(c: ArenaCinematic, u: number, dt: number) {
  const V = VUELO2.pasada, cam = c.d.camera;
  if (!c.flybyOn) {
    c.flybyOn = true;
    // segundo de la toma en que la nave pasa más cerca de la cámara
    const base = c.gh(COMANDO2.x, COMANDO2.z);
    const a = new THREE.Vector3(V.desde[0], base + V.desde[1], V.desde[2]), b = new THREE.Vector3(V.hasta[0], base + V.hasta[1], V.hasta[2]);
    const ab = b.clone().sub(a);
    const kc = clamp01(cam.position.clone().sub(a).dot(ab) / ab.lengthSq());
    const tc = V.empieza + kc * V.dura;
    c.flybyAt = tc;
    c.sounds.startFlyby(laatPeak() - (tc - u), 1);
    c.sounds.setEngine(0.0001, 1);
  }
  // de un lado a otro: llega por la izquierda, pasa por encima (en el centro) y se va por la derecha
  const k = (u - c.flybyAt) / 1.3;
  const pan = Math.max(-0.9, Math.min(0.9, 0.9 * Math.tanh(k * 1.4)));
  // tono: un poco más agudo al acercarse y más grave al alejarse (la grabación ya trae parte de ese cambio)
  const dist = cam.position.distanceTo(c.ship!.position);
  const v = c.lastShipDist < 0 || dt <= 0 ? 0 : (dist - c.lastShipDist) / dt;
  c.lastShipDist = dist;
  c.sounds.steerFlyby(pan, Math.max(0.92, Math.min(1.08, 1 - v / 220)));
}

/** El motor suena según lo cerca que esté la nave, y más agudo al acercarse y más grave al alejarse. */
export function engineByDistance(c: ArenaCinematic, dt: number) {
  if (!c.ship?.visible) { c.sounds.setEngine(0.0001, 1); return; }
  const dist = c.d.camera.position.distanceTo(c.ship.position);
  const v = c.lastShipDist < 0 || dt <= 0 ? 0 : (dist - c.lastShipDist) / dt;
  c.lastShipDist = dist;
  const level = Math.min(1, Math.pow(26 / Math.max(6, dist), 1.3));
  const pitch = Math.max(0.78, Math.min(1.3, 1 - v / 90));
  c.sounds.setEngine(level, pitch);
}

// ---------- Arena ----------
export function showArenaFx(c: ArenaCinematic, dt: number) {
  const fx = c.arenaFx!;
  fx.visible = true;
  for (const ch of fx.children) ch.visible = true;
  // el polvo flota despacio con el aire
  const p = c.dust!.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) + dt * (0.35 + 0.2 * Math.sin(i)), y = p.getY(i) + dt * 0.08 * Math.sin(i * 1.7 + c.t);
    if (x > 30) x -= 60;
    if (y > 14.5) y = 0.4;
    p.setXY(i, x, y);
  }
  p.needsUpdate = true;
}

export function buildArenaFx(c: ArenaCinematic) {
  const g = new THREE.Group();
  // motas de polvo flotando (puntos suaves)
  const N = 420, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) pos.set([(Math.random() * 2 - 1) * 30, 0.4 + Math.random() * 14, (Math.random() * 2 - 1) * 38], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const cx = cv.getContext('2d')!;
  const grd = cx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,240,215,1)'); grd.addColorStop(1, 'rgba(255,240,215,0)');
  cx.fillStyle = grd; cx.fillRect(0, 0, 32, 32);
  const dust = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 0.16, transparent: true, opacity: 0.55, depthWrite: false, color: 0xffe2bd }));
  dust.frustumCulled = false;
  c.dust = dust;
  g.add(dust);
  // haces de luz: franjas alargadas y casi transparentes, inclinadas como el sol de la arena
  const sv = document.createElement('canvas');
  sv.width = 8; sv.height = 128;
  const sx = sv.getContext('2d')!;
  const lg = sx.createLinearGradient(0, 0, 0, 128);
  lg.addColorStop(0, 'rgba(255,236,200,0.9)'); lg.addColorStop(0.6, 'rgba(255,236,200,0.35)'); lg.addColorStop(1, 'rgba(255,236,200,0)');
  sx.fillStyle = lg; sx.fillRect(0, 0, 8, 128);
  const tex = new THREE.CanvasTexture(sv);
  const sun = new THREE.Vector3(ARENA_SUN.x, ARENA_SUN.y, ARENA_SUN.z).normalize();
  for (const [x, z, w] of [[-8, -6, 7], [6, 4, 9], [-2, 16, 6], [12, -16, 6]] as const) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(w, 70), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    // a lo largo del rayo de sol (de arriba hacia el suelo), de cara a quien mira de lado al sol
    const Y = sun.clone(), X = new THREE.Vector3().crossVectors(sun, new THREE.Vector3(0, 1, 0)).normalize(), Z = new THREE.Vector3().crossVectors(X, Y);
    shaft.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    shaft.position.set(x, 0, z).addScaledVector(sun, 35);
    g.add(shaft);
  }
  return g;
}
