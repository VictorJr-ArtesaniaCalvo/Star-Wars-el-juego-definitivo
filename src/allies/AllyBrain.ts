// Lo que decide cada clon compañero: dónde ponerse (detrás de ti, a los lados, sin taparte la línea de tiro), cuándo correr para
// alcanzarte, a qué droide disparar (el más cercano que vea), y si agacharse (si tiene una roca al lado). Todos los números en allyConfig.ts.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Droid } from '../enemies/Droid';
import type { BrainContext } from '../enemies/DroidBrain';
import type { Effects } from '../weapons/Effects';
import { footRadius } from '../world/rocks';
import { groundHeight, walkable, zoneObstacles } from '../world/zone';
import { COMPANEROS as C } from './allyConfig';
import { NOT_ALLIES, type Ally } from './Ally';
import { findPath, pathBusy } from './allyPath';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const DEG = Math.PI / 180;

/** Lo que un compañero necesita saber del mundo. */
export interface AllyWorld {
  physics: RAPIER.World;
  rapier: typeof RAPIER;
  effects: Effects;
  controller: RAPIER.KinematicCharacterController;
  /** Pies del jugador y hacia dónde mira. */
  player: () => { x: number; y: number; z: number; crouching: boolean };
  playerYaw: () => number;
  playerCollider: () => number;
  droids: () => readonly Droid[];
  /** El droide de ese cuerpo sólido (o nada). */
  findDroid: (collider: number) => Droid | undefined;
  droidCtx: () => BrainContext;
  isAlly: (collider: number) => boolean;
  /** Ha disparado (para el sonido). */
  shot: (x: number, y: number, z: number) => void;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _dir = new THREE.Vector3(), _end = new THREE.Vector3(), _side = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
let _probe: RAPIER.Capsule | null = null;

/** ¿Cabe un clon de pie en ese punto (sin rocas ni muros; droides, compañeros y jugador no cuentan)? */
export function roomFor(x: number, z: number, w: AllyWorld, margin = 0.6) {
  if (!walkable(x, z, margin)) return false; // en la arena también valen los túneles (empiezas en uno)
  // ni encima ni pegado al pie de una roca (las rocas bajas no las ve la prueba de abajo, pero le cortan el paso)
  for (const o of zoneObstacles()) {
    if (Math.abs(o.x - x) > 8 || Math.abs(o.z - z) > 8) continue;
    if (Math.hypot(o.x - x, o.z - z) < footRadius(o) + 0.45) return false;
  }
  _probe ??= new w.rapier.Capsule(0.78, 0.34); // de casi el suelo (0,1 m) a la cabeza
  const ctx = w.droidCtx();
  const ph = w.playerCollider();
  let blocked = false;
  w.physics.intersectionsWithShape({ x, y: groundHeight(x, z) + 1.22, z }, { x: 0, y: 0, z: 0, w: 1 }, _probe, (c) => {
    if (c.handle === ph || ctx.isDroid(c.handle) || w.isAlly(c.handle)) return true;
    blocked = true;
    return false;
  });
  return !blocked;
}

export class AllyBrain {
  /** Sitio al que va (alrededor del jugador). */
  readonly goal = { x: 0, z: 0 };
  /** Droide al que apunta (o null). */
  target: Droid | null = null;
  /** Velocidad a la que corre ahora (m/s; para la animación). */
  speed = 0;
  private anchor = { x: 0, z: 0, yaw: 0, set: false };
  moving = false;
  private mv = { x: 0, z: 0 };
  private searchT = Math.random() * C.buscarCada;
  private aimT = 0;
  private burst = 0;
  private shotT = 0;
  private cool = rnd(0.3, 1);
  private stuckT = 0;
  private movedRecent = 0;
  private path: Array<{ x: number; z: number }> | null = null;
  private pathGoal = { x: 0, z: 0 };
  private fails = 0;
  readonly detour = { x: 0, z: 0, t: 0 };
  private lostT = 0;
  private cover = false;
  /** Apartándose de tu línea de tiro (no se para a disparar hasta llegar). */
  private forced = false;
  private blockT = 0;

  constructor(readonly ally: Ally) {}

  /** Empieza de cero (al aparecer). */
  reset() {
    this.anchor.set = false;
    this.target = null;
    this.moving = false;
    this.mv.x = this.mv.z = 0;
    this.burst = 0;
    this.cool = rnd(0.3, 1);
    this.detour.t = 0;
    this.lostT = 0;
    this.speed = 0;
  }

  /** Sitio número `slot` alrededor del jugador (de los de allyConfig), buscando uno libre cerca si ese cae en una roca. */
  slotPoint(slot: number, px: number, pz: number, yaw: number, w: AllyWorld, out: { x: number; z: number }) {
    const [ang, dist] = C.sitios[slot % C.sitios.length];
    // hacia delante del jugador es (−sen yaw, −cos yaw); el sitio, girado `ang` grados desde ahí
    for (const [da, dd] of [[0, 0], [15, 0], [-15, 0], [0, -1.5], [30, 0], [-30, 0], [0, 1.5], [45, -1], [-45, -1], [60, 0], [-60, 0]]) {
      const a = yaw + (ang + da * Math.sign(ang || 1)) * DEG, d = dist + dd;
      const x = px - Math.sin(a) * d, z = pz - Math.cos(a) * d;
      if (roomFor(x, z, w)) { out.x = x; out.z = z; return true; }
    }
    // ninguno libre (te has metido en un sitio estrecho): el hueco libre más cercano a tu alrededor, mejor detrás
    for (const d of [2.5, 4, 6]) for (const da of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]) {
      const a = yaw + (ang + da) * DEG;
      const x = px - Math.sin(a) * d, z = pz - Math.cos(a) * d;
      if (roomFor(x, z, w)) { out.x = x; out.z = z; return true; }
    }
    out.x = px - Math.sin(yaw + ang * DEG) * 2; out.z = pz - Math.cos(yaw + ang * DEG) * 2;
    return false;
  }

  /** Piensa y se mueve un paso. */
  update(dt: number, w: AllyWorld) {
    const a = this.ally;
    const P = w.player(), pyaw = w.playerYaw();
    // 1. su sitio (detrás de ti, según hacia dónde miras): se recalcula solo si te has movido bastante (así no baila con cada paso)
    //    o si se ha quedado delante de ti, en tu línea de tiro (te has girado hacia él): entonces se aparta aunque esté disparando
    const an = this.anchor;
    this.blockT -= dt;
    let again = !an.set || Math.hypot(P.x - an.x, P.z - an.z) > C.reajusteDist;
    if (!again && this.blockT <= 0 && this.inLineOfFire(P, pyaw)) { again = true; this.forced = true; this.blockT = C.apartarseCada; this.stepAside(P, pyaw, w); }
    if (again) {
      an.x = P.x; an.z = P.z; an.yaw = pyaw; an.set = true;
      this.slotPoint(a.slot, P.x, P.z, pyaw, w, this.goal);
    }
    const e = Math.hypot(this.goal.x - a.x, this.goal.z - a.z);
    if (this.forced && (e < C.parar + 0.3 || this.blockT < C.apartarseCada - 4)) this.forced = false;
    const dP = Math.hypot(P.x - a.x, P.z - a.z);
    // 2. perdido muy lejos (atascado al otro lado de algo): aparece en su sitio
    this.lostT = dP > C.perdido ? this.lostT + dt : 0;
    if (this.lostT > 5) { a.place(this.goal.x, this.goal.z); this.lostT = 0; this.moving = false; return; }

    // 3. ¿a quién disparar? (el droide más cercano que vea)
    this.searchT -= dt;
    if (this.searchT <= 0) {
      this.searchT = C.buscarCada;
      const prev = this.target;
      this.target = this.findTarget(w);
      if (this.target && this.target !== prev) { this.aimT = C.apuntar; this.burst = 0; }
      this.cover = this.target ? this.nearCover() : false;
    }
    if (this.target && !this.target.state.alive) this.target = null;

    // 4. moverse: si está lejos de su sitio (o, en combate, MUY lejos)
    const fighting = !!this.target && e < C.holguraCombate && !this.forced;
    if (fighting) this.moving = false;
    else if (!this.moving && e > C.arrancar) { this.moving = true; this.stuckT = 0; this.movedRecent = 0; this.fails = 0; this.path = null; }
    if (this.moving) {
      if (e < C.parar && this.detour.t <= 0) { this.moving = false; this.mv.x = this.mv.z = 0; }
      else this.run(dt, e, w);
    } else {
      this.mv.x = this.mv.z = 0;
      this.speed = 0;
    }

    // 5. postura, giro y disparos
    if (this.moving) {
      a.setPose('run');
      const sp = Math.hypot(this.mv.x, this.mv.z);
      if (sp > 0.3) this.turn(Math.atan2(-this.mv.x, -this.mv.z), dt, 8);
      this.burst = 0;
    } else if (this.target) {
      const T = this.target.aimPoint(_a);
      const want = Math.atan2(-(T.x - a.x), -(T.z - a.z));
      this.turn(want, dt, 6);
      const facing = Math.abs(wrap(want - a.yaw)) < 0.3;
      this.fire(dt, facing, w);
      a.setPose(this.cover ? (this.burst > 0 ? 'crouchFire' : 'crouchAim') : 'aim');
    } else {
      // quieto sin droides a la vista: mira hacia donde mira el jugador
      this.turn(pyaw, dt, 3);
      a.setPose('idle');
    }
  }

  /** Corre hacia su sitio (rodeando lo que se le ponga delante). */
  private run(dt: number, e: number, w: AllyWorld) {
    const a = this.ally;
    let tx = this.goal.x, tz = this.goal.z;
    // siguiendo un camino (lo busca al atascarse): de punto en punto
    if (this.path) {
      const q = this.path[0];
      if (Math.hypot(q.x - a.x, q.z - a.z) < 0.7) this.path.shift();
      if (!this.path.length || Math.hypot(this.pathGoal.x - this.goal.x, this.pathGoal.z - this.goal.z) > 2) this.path = null;
      else { tx = this.path[0].x; tz = this.path[0].z; }
    }
    if (!this.path && this.detour.t > 0) { this.detour.t -= dt; tx = this.detour.x; tz = this.detour.z; }
    const d = Math.max(0.01, Math.hypot(tx - a.x, tz - a.z));
    const top = e > C.lejos ? C.velocidadLejos : C.velocidad;
    const want = Math.min(top, 0.8 + e * 1.4);
    const k = Math.min(1, dt * 7);
    this.mv.x += (((tx - a.x) / d) * want - this.mv.x) * k;
    this.mv.z += (((tz - a.z) / d) * want - this.mv.z) * k;
    const moved = a.move(this.mv.x * dt, this.mv.z * dt, w.controller, w.playerCollider());
    this.speed = moved / Math.max(dt, 1e-4);
    // atascado: en un segundo casi no ha avanzado → busca un camino alrededor (o, si no lo hay, rodea por un lado)
    this.stuckT += dt;
    this.movedRecent += moved;
    if (this.stuckT > 1) {
      if (this.movedRecent < 0.8 && e > C.parar) {
        // tras varios intentos sin avanzar: si está cerca de ti y no te tapa, se queda ahí (su sitio pasa a ser ese)
        if (++this.fails >= 3 && Math.hypot(w.player().x - a.x, w.player().z - a.z) < 10 && !this.inLineOfFire(w.player(), w.playerYaw())) {
          this.goal.x = a.x; this.goal.z = a.z; this.moving = false; this.forced = false; this.fails = 0; this.path = null; return;
        }
        this.path = pathBusy() ? null : findPath(a.x, a.z, this.goal.x, this.goal.z, (x, z) => roomFor(x, z, w, 0.3));
        this.pathGoal.x = this.goal.x; this.pathGoal.z = this.goal.z;
        if (!this.path) this.sidestep(this.goal.x, this.goal.z, w);
      } else this.fails = 0;
      this.stuckT = 0; this.movedRecent = 0;
    }
  }

  /**
   * Rodea lo que le corta el paso: la roca más cercana en el camino, por el lado en el que ya está y pasando su borde; si no hay
   * ninguna en la lista (un muro, una caja), prueba direcciones cada vez más abiertas.
   */
  private sidestep(tx: number, tz: number, w: AllyWorld) {
    const a = this.ally;
    const e = Math.max(0.01, Math.hypot(tx - a.x, tz - a.z));
    const ux = (tx - a.x) / e, uz = (tz - a.z) / e;
    let best: { x: number; z: number } | null = null, bestT = Infinity, bestR = 0;
    for (const o of zoneObstacles()) {
      const fr = footRadius(o);
      const t = (o.x - a.x) * ux + (o.z - a.z) * uz;
      if (t < -fr || t > e + fr) continue;
      const side = Math.abs(-(o.x - a.x) * uz + (o.z - a.z) * ux);
      if (side < fr + 0.7 && t < bestT) { bestT = t; best = o; bestR = fr; }
    }
    if (best) {
      const cross = -(best.x - a.x) * uz + (best.z - a.z) * ux;
      const first = cross > 0 ? -1 : 1;
      for (const sg of [first, -first]) for (const extra of [1.1, 1.8]) {
        const r = bestR + extra;
        const x = best.x - uz * sg * r + ux * 0.8, z = best.z + ux * sg * r + uz * 0.8;
        if (roomFor(x, z, w, 0.3)) { this.detour.x = x; this.detour.z = z; this.detour.t = 1.6; return; }
      }
    }
    const a0 = Math.atan2(ux, uz), first = Math.random() < 0.5 ? 1 : -1;
    for (const off of [0.7, 1.2, 1.7, 2.3]) for (const sg of [first, -first]) {
      const ang = a0 + off * sg, x = a.x + Math.sin(ang) * 3, z = a.z + Math.cos(ang) * 3;
      if (roomFor(x, z, w, 0.3)) { this.detour.x = x; this.detour.z = z; this.detour.t = 1.2; return; }
    }
  }

  /** ¿Está delante de ti, cerca de hacia donde miras (te taparía el disparo)? */
  private inLineOfFire(P: { x: number; z: number }, pyaw: number) {
    const a = this.ally;
    const dx = a.x - P.x, dz = a.z - P.z, d = Math.hypot(dx, dz);
    if (d < 0.5 || d > C.lineaTiro[1]) return false;
    const fx = -Math.sin(pyaw), fz = -Math.cos(pyaw);
    return (dx * fx + dz * fz) / d > Math.cos(C.lineaTiro[0] * DEG);
  }

  /** Para apartarse de tu línea de tiro, primero sale hacia el lado en el que ya está (no cruza por delante de ti). */
  private stepAside(P: { x: number; z: number }, pyaw: number, w: AllyWorld) {
    const a = this.ally;
    const rx = Math.cos(pyaw), rz = -Math.sin(pyaw); // tu derecha
    const side = (a.x - P.x) * rx + (a.z - P.z) * rz >= 0 ? 1 : -1;
    for (const d of [3.5, 2.5, 5]) {
      const x = a.x + rx * side * d, z = a.z + rz * side * d;
      if (roomFor(x, z, w, 0.4)) { this.detour.x = x; this.detour.z = z; this.detour.t = 1; this.moving = true; return; }
    }
  }

  private turn(want: number, dt: number, rate: number) {
    const d = wrap(want - this.ally.yaw);
    this.ally.yaw += Math.sign(d) * Math.min(Math.abs(d), dt * rate);
  }

  /** El droide vivo más cercano (a menos del alcance) que se vea desde sus ojos. Mira como mucho `mirarDroides` (los más cercanos). */
  private findTarget(w: AllyWorld): Droid | null {
    const a = this.ally;
    const near: Array<[number, Droid]> = [];
    for (const d of w.droids()) {
      if (!d.state.alive) continue;
      const dist = Math.hypot(d.state.x - a.x, d.state.z - a.z);
      if (dist <= C.alcance) near.push([dist, d]);
    }
    if (!near.length) return null;
    near.sort((p, q) => p[0] - q[0]);
    const eye = a.eye(_b);
    // el que ya tenía, si lo sigue viendo y no hay otro mucho más cerca, se queda (no cambia de objetivo a cada momento)
    const cur = this.target && near.find((p) => p[1] === this.target);
    if (cur && cur[0] <= near[0][0] + 4 && this.sees(eye, cur[1], w)) return cur[1];
    for (let i = 0; i < Math.min(C.mirarDroides, near.length); i++) {
      const d = near[i][1];
      if (this.sees(eye, d, w)) return d;
    }
    return null;
  }

  private sees(eye: THREE.Vector3, d: Droid, w: AllyWorld) {
    const T = d.aimPoint(_a);
    _dir.copy(T).sub(eye);
    const len = _dir.length();
    _dir.divideScalar(len);
    const ph = w.playerCollider();
    const h = w.physics.castRay(new w.rapier.Ray(eye, _dir), len + 0.5, true, undefined, NOT_ALLIES, undefined, undefined, (c) => c.handle !== ph);
    return !!h && h.collider.handle === d.collider.handle;
  }

  /** ¿Tiene una roca o cobertura al lado (para agacharse)? */
  private nearCover() {
    const a = this.ally;
    for (const o of zoneObstacles()) {
      if (Math.abs(o.x - a.x) > 12 || Math.abs(o.z - a.z) > 12) continue;
      if (Math.hypot(o.x - a.x, o.z - a.z) - footRadius(o) < C.cobertura) return true;
    }
    return false;
  }

  /** Ráfagas al droide que tiene delante. */
  private fire(dt: number, facing: boolean, w: AllyWorld) {
    if (this.aimT > 0) { this.aimT -= dt; return; }
    if (this.burst > 0) {
      this.shotT -= dt;
      if (this.shotT <= 0) {
        this.shotT = C.entreDisparos;
        this.burst--;
        this.shoot(w);
        if (this.burst === 0) this.cool = rnd(C.pausa[0], C.pausa[1]);
      }
      return;
    }
    this.cool -= dt;
    if (this.cool <= 0 && facing) {
      this.burst = Math.round(rnd(C.rafaga[0], C.rafaga[1]));
      this.shotT = 0;
    }
  }

  private shoot(w: AllyWorld) {
    const d = this.target;
    if (!d || !d.state.alive) { this.burst = 0; return; }
    const a = this.ally;
    const from = a.muzzle(_b);
    const T = d.aimPoint(_a);
    _dir.copy(T).sub(from);
    const dist = _dir.length();
    _dir.divideScalar(dist);
    // desvío al azar: más a larga distancia
    _side.crossVectors(_dir, UP).normalize();
    const sp = C.punteria * (0.6 + Math.min(1, dist / 40) * 0.8);
    _dir.addScaledVector(_side, Math.tan(rnd(-sp, sp)));
    _dir.y += Math.tan(rnd(-sp, sp) * 0.7);
    _dir.normalize();
    const ph = w.playerCollider();
    // el disparo no da a los compañeros ni al jugador (sin fuego amigo)
    const h = w.physics.castRay(new w.rapier.Ray(from, _dir), 90, true, undefined, NOT_ALLIES, undefined, undefined, (c) => c.handle !== ph);
    const len = h ? h.timeOfImpact : 80;
    _end.copy(from).addScaledVector(_dir, len);
    w.effects.bolt(from, _end);
    w.shot(from.x, from.y, from.z);
    if (!h) return;
    const ctx = w.droidCtx();
    const hitD = w.findDroid(h.collider.handle);
    w.effects.flash(_end);
    if (hitD) {
      hitD.hit(C.dano, ctx);
      w.effects.impact(_end, _dir, hitD.lastShielded ? 'shield' : 'droid');
    } else w.effects.impact(_end, _dir, 'ground');
  }
}
