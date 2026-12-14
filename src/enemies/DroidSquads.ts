import * as THREE from 'three';
import { Squad, type FormationShape } from '../ai/Squad';
import { clampInside } from '../world/zone';
import type { Droid } from './Droid';
import { losFrom, type BrainContext } from './DroidBrain';
import { PELOTON } from './squadConfig';

// PELOTONES DE B1: decide hacia dónde va el guía invisible de cada pelotón (por su carril, hacia el jugador),
// cuándo frena para combatir, y junta a los que se quedan solos. Los movimientos de cada droide los hace su cerebro
// (DroidBrain.thinkSquad) yendo a su sitio en la formación.

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

type SquadMode = 'march' | 'fight';

/** Un pelotón de droides con lo que necesita para avanzar hacia el jugador. */
export class DroidSquad {
  readonly f: Squad<Droid>;
  mode: SquadMode = 'march';
  /** Eje de avance: del jugador hacia donde apareció el pelotón (no cambia, salvo que el jugador se le cuele detrás). */
  private ux: number;
  private uz: number;
  /** Carril: metros de lado respecto al camino recto (0 = por el centro). */
  lane: number;
  /** Primer punto al que va (p. ej. la boca de la puerta en la arena) antes de seguir su carril. */
  private entry: { x: number; z: number } | null;
  private boundT = 0;
  private noLos = 0;
  private sawT = 0;
  private stall = 0;
  private hold: { x: number; z: number } | null = null;
  /** Al aparecer, los B1 tardan en desplegarse: el guía no arranca hasta entonces. */
  private startT = 2.6;
  marker: THREE.Object3D | null = null;

  constructor(x: number, z: number, heading: number, speed: number, lane: number, ctx: BrainContext, entry: { x: number; z: number } | null = null) {
    const shape: FormationShape = Math.random() < 0.5 ? 'filas' : 'cuna';
    this.f = new Squad<Droid>(
      { pos: (d) => ({ x: d.state.x, z: d.state.z }), alive: (d) => d.state.alive && d.state.active },
      { x, z, heading, shape, spacing: rnd(PELOTON.separacion[0], PELOTON.separacion[1]), jitter: PELOTON.holgura, maxFromGuide: PELOTON.distanciaMax, speed: speed * PELOTON.velocidadGuia },
    );
    const T = ctx.player();
    const l = Math.hypot(x - T.x, z - T.z) || 1;
    this.ux = (x - T.x) / l;
    this.uz = (z - T.z) / l;
    this.lane = lane;
    this.entry = entry;
  }

  get alive() { return this.f.members.length; }

  /** ¿Está el pelotón combatiendo (frenado, disparando desde sus sitios)? */
  get fighting() { return this.mode === 'fight'; }

  /** Recalcula hacia dónde va el guía (unas pocas veces por segundo). */
  plan(dt: number, ctx: BrainContext) {
    const f = this.f;
    f.plan();
    if (!f.members.length) return;
    if (this.startT > 0) { this.startT -= dt; f.goal = null; return; }
    const T = ctx.player();
    const rush = ctx.rush;
    const minD = rush ? 8 : PELOTON.distanciaMinima;
    const gx = f.x, gz = f.z;
    // la boca de la puerta primero (arena): así sale del túnel recto antes de abrirse por su carril
    if (this.entry) {
      if (Math.hypot(this.entry.x - gx, this.entry.z - gz) < 2) this.entry = null;
      else { f.goal = this.entry; f.face = null; f.speedScale = 1; return; }
    }
    let s = (gx - T.x) * this.ux + (gz - T.z) * this.uz;
    // si el jugador se ha colado detrás del pelotón, el eje se recoloca (así nunca le rodean)
    if (s < minD * 0.5) {
      const l = Math.hypot(gx - T.x, gz - T.z) || 1;
      this.ux = (gx - T.x) / l; this.uz = (gz - T.z) / l;
      s = l;
    }
    const dT = Math.hypot(gx - T.x, gz - T.z);

    // ¿tiene al jugador a la vista y a tiro? (el guía o alguno de sus droides)
    let sees = false;
    if (dT <= PELOTON.distanciaCombate) {
      this.sawT -= dt;
      if (this.sawT <= 0) {
        this.sawT = 0.4;
        sees = f.members.some((d) => d.brain.seesPlayer) || losFrom(gx, gz, ctx, T);
        this.noLos = sees ? 0 : this.noLos + 0.4;
      } else sees = this.noLos === 0;
    } else this.noLos += dt;

    if (this.mode === 'march' && sees) { this.mode = 'fight'; this.boundT = rnd(PELOTON.esperaCombate[0], PELOTON.esperaCombate[1]); this.hold = { x: gx, z: gz }; }
    else if (this.mode === 'fight' && (this.noLos > 3 || dT > PELOTON.distanciaCombate + 10)) { this.mode = 'march'; this.hold = null; }

    // punto del carril a la distancia `d` del jugador: algo abierto lejos y cerrándose al acercarse (sin rodearle)
    const lanePoint = (d: number) => {
      const open = Math.min(1, Math.max(0.2, (d - minD) / 40));
      const px = -this.uz, pz = this.ux;
      return clampInside(T.x + this.ux * d + px * this.lane * open, T.z + this.uz * d + pz * this.lane * open, 3);
    };

    if (this.mode === 'fight') {
      // frena y dispara; de vez en cuando avanza un salto corto sin romper la formación
      f.face = T;
      this.boundT -= dt;
      if (this.boundT <= 0 && s > minD + 0.5) {
        this.boundT = rnd(PELOTON.esperaCombate[0], PELOTON.esperaCombate[1]);
        const [hx, hz] = lanePoint(Math.max(minD, s - PELOTON.pasoCombate));
        this.hold = { x: hx, z: hz };
      }
      f.goal = this.hold;
      f.speedScale = 0.6;
      return;
    }
    // en marcha: hacia delante por su carril
    f.face = null;
    f.speedScale = rush ? 1.5 : 1;
    if (s > minD + 1) {
      const [tx, tz] = lanePoint(Math.max(minD, s - 12));
      f.goal = { x: tx, z: tz };
      this.stall = 0;
    } else {
      // ya está cerca y no ve al jugador (se esconde): se abre un poco hacia un lado para buscarle, sin rodearle
      f.goal = null;
      f.face = T;
      this.stall += dt;
      if (this.stall > 5) {
        this.stall = 0;
        const max = PELOTON.carrilAbierto[1];
        this.lane = Math.max(-max, Math.min(max, this.lane + (this.lane >= 0 ? 6 : -6)));
        if (Math.abs(this.lane) >= max) this.lane = -Math.sign(this.lane) * 4;
        const [tx, tz] = lanePoint(Math.max(8, minD - 4));
        f.goal = { x: tx, z: tz };
      }
    }
  }
}

/** Todos los pelotones de B1 de la partida. */
export class DroidSquads {
  readonly list: DroidSquad[] = [];
  private planT = 0;
  private laneTurn = 0;
  private debugOn = false;
  private markerGeo: THREE.BufferGeometry | null = null;
  private markerMat: Record<string, THREE.Material> = {};
  /** Modo pruebas: una marca en el suelo en el sitio de cada droide en su formación. */
  private dots: THREE.InstancedMesh | null = null;
  private tmp = new THREE.Matrix4();

  constructor(private scene: THREE.Scene) {}

  /** Siguiente carril: el primero por el centro y luego alternando por fuera a cada lado. */
  nextLane() {
    const i = this.laneTurn++;
    if (i % 3 === 0) return rnd(-2, 2);
    const side = i % 3 === 1 ? 1 : -1;
    return side * rnd(PELOTON.carrilAbierto[0], PELOTON.carrilAbierto[1]);
  }

  /** Crea un pelotón vacío con el guía en ese punto (luego se le unen sus droides con `join` y se cierra con `ready`). */
  create(x: number, z: number, heading: number, speed: number, ctx: BrainContext, lane: number, entry: { x: number; z: number } | null = null) {
    const sq = new DroidSquad(x, z, heading, speed, lane, ctx, entry);
    sq.f.plansPerSecond = PELOTON.calculosPorSegundo;
    this.list.push(sq);
    return sq;
  }

  join(sq: DroidSquad, d: Droid) { sq.f.add(d); d.brain.squad = sq; }

  /** Reparte los sitios entre los droides que se han unido. */
  ready(sq: DroidSquad) {
    sq.f.relayout();
    sq.f.update(0);
  }

  /** Enseña (o esconde) el guía de cada pelotón con un pequeño marcador (modo pruebas). */
  setDebug(on: boolean) {
    this.debugOn = on;
    for (const s of this.list) if (s.marker) s.marker.visible = on;
    if (this.dots) this.dots.visible = on;
  }

  /** Marcas de los sitios de la formación (modo pruebas). */
  private drawDots(groundY: (x: number, z: number) => number) {
    if (!this.dots) {
      const geo = new THREE.CircleGeometry(0.22, 10).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, depthTest: false, transparent: true, opacity: 0.75 });
      this.dots = new THREE.InstancedMesh(geo, mat, PELOTON.reserva);
      this.dots.frustumCulled = false;
      this.dots.renderOrder = 998;
      this.scene.add(this.dots);
    }
    let n = 0;
    for (const s of this.list) for (const d of s.f.members) {
      const p = s.f.slotOf(d);
      if (!p || n >= PELOTON.reserva) continue;
      this.tmp.makeTranslation(p.x, groundY(p.x, p.z) + 0.08, p.z);
      this.dots.setMatrixAt(n++, this.tmp);
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    this.dots.visible = true;
  }

  private markerFor(s: DroidSquad) {
    if (!this.markerGeo) {
      this.markerGeo = new THREE.OctahedronGeometry(0.28, 0);
      for (const [k, c] of [['march', 0x40ff70], ['fight', 0xff4030], ['wait', 0xffd030]] as const) {
        this.markerMat[k] = new THREE.MeshBasicMaterial({ color: c, fog: false, depthTest: false, transparent: true, opacity: 0.9 });
      }
    }
    const g = new THREE.Group();
    const top = new THREE.Mesh(this.markerGeo, this.markerMat.march);
    top.position.y = 2.7;
    top.renderOrder = 999;
    const foot = new THREE.Mesh(this.markerGeo, this.markerMat.march);
    foot.scale.set(1.2, 0.25, 1.2);
    foot.position.y = 0.1;
    foot.renderOrder = 999;
    g.add(top, foot);
    this.scene.add(g);
    s.marker = g;
    return g;
  }

  update(dt: number, ctx: BrainContext, groundY: (x: number, z: number) => number) {
    // los cálculos del pelotón, unas pocas veces por segundo
    this.planT -= dt;
    if (this.planT <= 0) {
      const step = 1 / PELOTON.calculosPorSegundo;
      this.planT += step;
      if (this.planT < 0) this.planT = step;
      for (const s of this.list) s.plan(step, ctx);
      this.mergeSmall();
      for (let i = this.list.length - 1; i >= 0; i--) {
        const s = this.list[i];
        if (s.alive === 0) { if (s.marker) this.scene.remove(s.marker); this.list.splice(i, 1); }
      }
    }
    // el guía y los sitios de la formación, en cada fotograma
    for (const s of this.list) {
      s.f.update(dt);
      if (this.debugOn || s.marker) {
        const m = s.marker ?? this.markerFor(s);
        m.visible = this.debugOn;
        if (this.debugOn) {
          m.position.set(s.f.x, groundY(s.f.x, s.f.z), s.f.z);
          const k = s.fighting ? 'fight' : s.f.wait < 0.5 ? 'wait' : 'march';
          for (const c of m.children) (c as THREE.Mesh).material = this.markerMat[k];
          m.children[0].rotation.y += dt * 2;
        }
      }
    }
    if (this.debugOn) this.drawDots(groundY);
    else if (this.dots) this.dots.visible = false;
  }

  /** Los pelotones que se quedan con uno o dos droides se unen al más cercano (si hay otro). */
  private mergeSmall() {
    for (const s of this.list) {
      if (s.alive === 0 || s.alive > PELOTON.unirseConMenosDe) continue;
      let best: DroidSquad | null = null, bd = Infinity;
      for (const o of this.list) {
        if (o === s || o.alive === 0) continue;
        const d = Math.hypot(o.f.x - s.f.x, o.f.z - s.f.z);
        if (d < bd) { bd = d; best = o; }
      }
      if (!best) continue; // no queda ningún otro: siguen juntos hasta el final
      for (const d of s.f.members) d.brain.squad = best;
      s.f.mergeInto(best.f);
      best.f.relayout();
    }
  }

  /** Saca a ese droide de su pelotón (al desactivarse). */
  leave(d: Droid) {
    const s = d.brain.squad;
    if (s) s.f.remove(d);
    d.brain.squad = null;
  }

  clear() {
    for (const s of this.list) {
      for (const d of s.f.members) d.brain.squad = null;
      if (s.marker) this.scene.remove(s.marker);
    }
    this.list.length = 0;
    this.laneTurn = 0;
  }
}
