import { GameEntity, ObstacleAvoidanceBehavior, SeekBehavior, Vector3 as YVec, Vehicle } from 'yuka';
import { footRadius, type Obstacle } from '../world/rocks';
import { walkable, zoneObstacles } from '../world/zone';

// PELOTÓN GENÉRICO: un grupo que sigue a un GUÍA INVISIBLE en formación.
// El guía es un punto que se mueve solo (con el mismo esquive de rocas que usan los droides) hacia donde le mande quien
// lo controla; cada miembro tiene su sitio en la formación respecto al guía, con un poco de holgura que va cambiando.
// No sabe nada de droides: hoy lo usan los pelotones de B1 (src/enemies/DroidSquads.ts) y más adelante podrá usarlo
// la escuadra de clones compañeros (el guía iría junto al jugador).

/** Forma de la formación: en filas o en cuña (punta delante). */
export type FormationShape = 'filas' | 'cuna';

export interface SquadOptions {
  x: number;
  z: number;
  /** Hacia dónde mira al empezar (rad; 0 = hacia −z, como el `yaw` de los personajes). */
  heading: number;
  shape: FormationShape;
  /** Separación entre miembros (m). */
  spacing: number;
  /** Holgura de cada uno alrededor de su sitio (m). */
  jitter: number;
  /** Distancia máxima de un miembro al guía (m): si alguno se queda más lejos, el guía espera. */
  maxFromGuide: number;
  /** Velocidad del guía (m/s). */
  speed: number;
}

/** Lo que el pelotón necesita saber de cada miembro. */
export interface SquadMemberView<M> {
  pos: (m: M) => { x: number; z: number };
  alive: (m: M) => boolean;
}

/** Sitios de la formación (x = a la derecha, z = hacia atrás), centrados en el guía. */
export function formationSlots(n: number, shape: FormationShape, spacing: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (shape === 'cuna') {
    // filas de 1, 2, 3, 4… con la punta delante; los de cada fila, algo separados para que se vea la cuña
    let row = 0;
    while (out.length < n) {
      const inRow = Math.min(row + 1, n - out.length);
      for (let i = 0; i < inRow; i++) out.push([(i - (inRow - 1) / 2) * spacing, row * spacing * 0.85]);
      row++;
    }
  } else {
    const cols = n <= 4 ? Math.max(2, Math.ceil(n / 2)) : n <= 6 ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), c = i % cols;
      out.push([(c - (inRow - 1) / 2) * spacing, r * spacing]);
    }
  }
  // centrados: el guía queda en el centro del bloque (así nadie queda lejos de él)
  let cx = 0, cz = 0;
  for (const [x, z] of out) { cx += x; cz += z; }
  cx /= n || 1; cz /= n || 1;
  return out.map(([x, z]) => [x - cx, z - cz]);
}

/** Reparte los sitios entre los miembros (cada uno al más cercano libre, sin cruzarse mucho). */
export function assignSlots(pos: Array<{ x: number; z: number }>, slots: Array<{ x: number; z: number }>): number[] {
  const res = new Array<number>(pos.length).fill(-1);
  const usedSlot = new Array<boolean>(slots.length).fill(false);
  const pairs: Array<[number, number, number]> = [];
  for (let i = 0; i < pos.length; i++) for (let j = 0; j < slots.length; j++) pairs.push([Math.hypot(pos[i].x - slots[j].x, pos[i].z - slots[j].z), i, j]);
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of pairs) if (res[i] < 0 && !usedSlot[j]) { res[i] = j; usedSlot[j] = true; }
  return res;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// Obstáculos del esquive del guía (los mismos de la zona; se vuelven a leer al cambiar de zona)
let guideObstacles: GameEntity[] | null = null;
function obstaclesForGuide() {
  if (guideObstacles) return guideObstacles;
  guideObstacles = zoneObstacles().filter((o) => o.radius >= 0.7).map((o) => {
    const e = new GameEntity();
    e.position.set(o.x, 0, o.z);
    e.boundingRadius = footRadius(o) + 0.6;
    return e;
  });
  return guideObstacles;
}
export function resetSquadObstacles() { guideObstacles = null; }

interface Slot { joined: boolean; lx: number; lz: number; p1: number; p2: number; wx: number; wz: number }

export class Squad<M> {
  readonly guide = new Vehicle();
  private seek = new SeekBehavior(new YVec());
  private avoid = new ObstacleAvoidanceBehavior(obstaclesForGuide());
  /** Hacia dónde mira la formación (rad). */
  heading: number;
  /** Fase del paso compartida (para que marchen con el paso sincronizado). */
  phase = Math.random() * 10;
  /** Hacia dónde va el guía; null = se queda quieto. */
  goal: { x: number; z: number } | null = null;
  /** Si se da, la formación se gira hacia este punto (p. ej. el enemigo) en vez de hacia donde anda. */
  face: { x: number; z: number } | null = null;
  /** Multiplica la velocidad del guía (p. ej. al avanzar despacio en combate). */
  speedScale = 1;
  /** Lo que el guía tiene que frenar porque hay miembros rezagados (1 = nada, 0 = espera). */
  wait = 1;
  /** Velocidad a la que se ha movido el guía en este paso (m/s). */
  guideSpeed = 0;
  shape: FormationShape;
  spacing: number;
  readonly members: M[] = [];
  private slots = new Map<M, Slot>();
  private dirty = true;
  private t = 0;
  private near: Obstacle[] = [];
  private waited = 0;
  /** Veces por segundo que se llama a `plan` (para medir el tiempo de espera). */
  plansPerSecond = 5;
  private nearT = 0;

  constructor(private view: SquadMemberView<M>, public opts: SquadOptions) {
    this.heading = opts.heading;
    this.shape = opts.shape;
    this.spacing = opts.spacing;
    this.guide.position.set(opts.x, 0, opts.z);
    this.guide.boundingRadius = 1.2;
    this.guide.maxForce = 30;
    this.guide.maxSpeed = opts.speed;
    this.avoid.weight = 3;
    this.guide.steering.add(this.seek);
    this.guide.steering.add(this.avoid);
  }

  get x() { return this.guide.position.x; }
  get z() { return this.guide.position.z; }

  add(m: M) { if (!this.slots.has(m)) { this.members.push(m); this.slots.set(m, { joined: false, lx: 0, lz: 0, p1: Math.random() * 7, p2: Math.random() * 7, wx: 0, wz: 0 }); this.dirty = true; } }

  remove(m: M) {
    const i = this.members.indexOf(m);
    if (i >= 0) { this.members.splice(i, 1); this.slots.delete(m); this.dirty = true; }
  }

  /** Quita a los que han caído y vuelve a repartir los sitios (los demás cierran los huecos). Devuelve cuántos quedan. */
  prune(): number {
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.view.alive(this.members[i])) this.remove(this.members[i]);
    if (this.dirty) this.relayout();
    return this.members.length;
  }

  /** Vuelve a calcular la formación para los miembros que hay y le da a cada uno el sitio que le quede más cerca. */
  relayout() {
    this.dirty = false;
    const n = this.members.length;
    if (!n) return;
    const local = formationSlots(n, this.shape, this.spacing);
    const world = local.map(([lx, lz]) => this.localToWorld(lx, lz));
    const pick = assignSlots(this.members.map((m) => this.view.pos(m)), world);
    this.members.forEach((m, i) => { const s = this.slots.get(m)!; [s.lx, s.lz] = local[pick[i]]; });
  }

  /** Reparte los sitios que ya hay entre los miembros, a cada uno el más cercano (sin cambiar la forma). */
  reassign() {
    const ms = this.members;
    if (ms.length < 2) return;
    const local = ms.map((m) => { const s = this.slots.get(m)!; return [s.lx, s.lz] as [number, number]; });
    const world = local.map(([lx, lz]) => this.localToWorld(lx, lz));
    const pick = assignSlots(ms.map((m) => this.view.pos(m)), world);
    ms.forEach((m, i) => { const s = this.slots.get(m)!; [s.lx, s.lz] = local[pick[i]]; });
  }

  /** De un sitio de la formación (x = derecha, z = atrás) a un punto del suelo. */
  localToWorld(lx: number, lz: number) {
    // el personaje mira hacia −z con yaw 0: derecha = (cos, −sin), atrás = (sin, cos)
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    return { x: this.x + lx * c + lz * s, z: this.z - lx * s + lz * c };
  }

  /** Sitio de ese miembro ahora mismo (con su holgura y apartado de rocas y coberturas). */
  slotOf(m: M): { x: number; z: number } | null {
    const s = this.slots.get(m);
    return s ? { x: s.wx, z: s.wz } : null;
  }

  /** Distancia de ese miembro al guía. */
  distToGuide(m: M) { const p = this.view.pos(m); return Math.hypot(p.x - this.x, p.z - this.z); }

  /**
   * Cálculos que no hace falta repetir en cada fotograma (unas pocas veces por segundo): huecos de las bajas
   * y cuánto debe esperar el guía a los rezagados.
   */
  plan() {
    this.prune();
    // si alguno anda descolocado (la formación ha girado, o se cruzan), se reparten otra vez los sitios: cada uno al más cercano
    if (this.members.some((m) => { const s = this.slots.get(m)!, p = this.view.pos(m); return Math.hypot(p.x - s.wx, p.z - s.wz) > 1.5; })) this.reassign();
    let worst = 0, far = 0;
    for (const m of this.members) {
      const s = this.slots.get(m)!, p = this.view.pos(m);
      const dg = Math.hypot(p.x - this.x, p.z - this.z);
      // los que vienen de otro pelotón (tras unirse) no hacen esperar al guía hasta que llegan
      if (!s.joined) { if (dg < this.opts.maxFromGuide) s.joined = true; else continue; }
      worst = Math.max(worst, Math.hypot(p.x - s.wx, p.z - s.wz));
      far = Math.max(far, dg);
    }
    // si se le quedan atrás, frena; si alguno pasa de la distancia máxima, espera
    const max = this.opts.maxFromGuide;
    this.wait = far > max || worst > max * 0.7 ? 0 : worst > max * 0.4 ? 0.45 : worst > max * 0.25 ? 0.8 : 1;
    // si uno se ha quedado atascado del todo, no espera para siempre: sigue despacio (y él le alcanzará)
    this.waited = this.wait === 0 ? this.waited + 1 / Math.max(1, this.plansPerSecond) : 0;
    if (this.waited > 5) this.wait = 0.45;
  }

  /** Mueve el guía y recoloca los sitios de la formación (cada fotograma; es poco trabajo). */
  update(dt: number) {
    this.t += dt;
    const g = this.guide;
    const x0 = g.position.x, z0 = g.position.z;
    const sp = this.opts.speed * this.speedScale * this.wait;
    if (this.goal && sp > 0.02 && Math.hypot(this.goal.x - x0, this.goal.z - z0) > 0.6) {
      g.maxSpeed = sp;
      this.seek.target.set(this.goal.x, 0, this.goal.z);
      g.update(dt);
      // nunca fuera de la zona de juego (como los droides)
      const nx = g.position.x, nz = g.position.z;
      if (!walkable(nx, nz, 0.3)) {
        if (walkable(nx, z0, 0.3)) g.position.set(nx, 0, z0);
        else if (walkable(x0, nz, 0.3)) g.position.set(x0, 0, nz);
        else g.position.set(x0, 0, z0);
      }
    } else g.velocity.set(0, 0, 0);
    // el guía nunca se queda dentro de una roca (si no, los sitios de alrededor caerían dentro y los droides se atascarían)
    for (const o of this.near) {
      const dx = g.position.x - o.x, dz = g.position.z - o.z, l = Math.hypot(dx, dz), r = footRadius(o) + 0.8;
      if (l < r && l > 0.01) {
        const nx = o.x + (dx / l) * r, nz = o.z + (dz / l) * r;
        if (walkable(nx, nz, 0.3)) g.position.set(nx, 0, nz);
      }
    }
    const moved = Math.hypot(g.position.x - x0, g.position.z - z0);
    this.guideSpeed = moved / Math.max(dt, 1e-4);
    this.phase += moved * 2.2; // el mismo ritmo de paso que los droides (Droid.update)

    // hacia dónde mira la formación: al enemigo si lo hay; si no, hacia donde anda (girando poco a poco)
    let want = this.heading;
    if (this.face) want = Math.atan2(-(this.face.x - this.x), -(this.face.z - this.z));
    else if (this.guideSpeed > 0.4) want = Math.atan2(-g.velocity.x, -g.velocity.z);
    const d = wrap(want - this.heading);
    this.heading = wrap(this.heading + Math.sign(d) * Math.min(Math.abs(d), dt * 1.1));

    if (this.dirty) this.relayout();
    // rocas y coberturas cercanas (se vuelven a mirar dos veces por segundo)
    this.nearT -= dt;
    if (this.nearT <= 0) {
      this.nearT = 0.5;
      this.near = zoneObstacles().filter((o) => Math.hypot(o.x - this.x, o.z - this.z) < footRadius(o) + 12);
    }
    const J = this.opts.jitter;
    for (const m of this.members) {
      const s = this.slots.get(m)!;
      // holgura: cada uno se mueve un poco alrededor de su sitio, despacio y a su aire
      const w = this.localToWorld(s.lx + Math.sin(this.t * 0.37 + s.p1) * J, s.lz + Math.sin(this.t * 0.29 + s.p2) * J);
      // si su sitio cae dentro de una roca o cobertura, se aparta a su borde (la rodea y vuelve a su sitio al otro lado)
      for (const o of this.near) {
        const dx = w.x - o.x, dz = w.z - o.z, l = Math.hypot(dx, dz), r = footRadius(o) + 0.7;
        if (l < r) {
          const k = l > 0.01 ? r / l : 0;
          w.x = l > 0.01 ? o.x + dx * k : o.x + r;
          w.z = l > 0.01 ? o.z + dz * k : o.z;
        }
      }
      // si cae fuera de la zona de juego (paredes, túneles de la arena), se acerca al guía hasta un sitio válido
      if (!walkable(w.x, w.z, 0.6)) {
        let k = 0.75;
        while (k > 0 && !walkable(this.x + (w.x - this.x) * k, this.z + (w.z - this.z) * k, 0.6)) k -= 0.25;
        k = Math.max(0, k);
        w.x = this.x + (w.x - this.x) * k;
        w.z = this.z + (w.z - this.z) * k;
      }
      s.wx = w.x; s.wz = w.z;
    }
    // dos sitios nunca quedan pegados (pasa si dos caen en el mismo borde de una roca): se separan
    // (si se empujaran entre ellos, además de verse mal, el cálculo de choques se dispara)
    const minGap = this.spacing * 0.75;
    const list = this.members.map((m) => this.slots.get(m)!);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        let dx = b.wx - a.wx, dz = b.wz - a.wz;
        let l = Math.hypot(dx, dz);
        if (l >= minGap) continue;
        if (l < 0.01) { dx = Math.cos(i + j); dz = Math.sin(i + j); l = 1; }
        const push = (minGap - l) / 2 / l;
        const ax = a.wx - dx * push, az = a.wz - dz * push, bx = b.wx + dx * push, bz = b.wz + dz * push;
        if (walkable(ax, az, 0.6)) { a.wx = ax; a.wz = az; }
        if (walkable(bx, bz, 0.6)) { b.wx = bx; b.wz = bz; }
      }
    }
  }

  /** Pasa todos sus miembros a otro pelotón. */
  mergeInto(other: Squad<M>) {
    for (const m of [...this.members]) { this.remove(m); other.add(m); }
  }
}
