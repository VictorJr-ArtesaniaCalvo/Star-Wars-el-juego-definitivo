import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EnemyKind, GameState } from '../sim/types';
import type { Effects } from '../weapons/Effects';
import type { Obstacle } from '../world/rocks';
import { groundHeight, TUNNEL_DEPTH, walkable } from '../world/zone';
import { DOOR, type Door } from '../world/arena/layout';
import { Droid, KINDS } from './Droid';
import { resetYukaObstacles, type BrainContext, type BrainParams } from './DroidBrain';
import { DroidSquads, type DroidSquad } from './DroidSquads';
import { formationSlots, resetSquadObstacles } from '../ai/Squad';
import { PELOTON } from './squadConfig';

// Reserva de droides de cada tipo (el total a la vez lo limitan las oleadas, para cuidar el móvil)
const POOL: Record<EnemyKind, number> = { b1: PELOTON.reserva, b2: 5, droideka: 4 };
/** En un pelotón solo suenan unos pocos «cargar el arma» al aparecer (no diez a la vez). */
const SQUAD_APPEAR_SOUNDS = 3;

export interface EnemyHooks {
  effects: Effects;
  player: BrainContext['player'];
  playerCollider: () => number;
  damagePlayer: BrainContext['damagePlayer'];
  audio?: BrainContext['audio'];
  appear?: BrainContext['appear'];
  died?: BrainContext['died'];
  allies?: BrainContext['allies'];
  hurtAlly?: BrainContext['hurtAlly'];
}

// Lleva la cuenta de todos los droides y los crea desde una reserva.
export class EnemyManager {
  readonly droids: Droid[] = [];
  private byCollider = new Map<number, Droid>();
  private ctx: BrainContext;
  private nextId = 1;
  private spawnShape: RAPIER.Capsule;
  /** Pelotones de B1. */
  readonly squads: DroidSquads;

  constructor(
    scene: THREE.Scene,
    rapier: typeof RAPIER,
    private physics: RAPIER.World,
    state: GameState,
    hooks: EnemyHooks,
  ) {
    this.ctx = {
      physics,
      rapier,
      effects: hooks.effects,
      player: hooks.player,
      playerCollider: hooks.playerCollider,
      isDroid: (h) => this.byCollider.has(h),
      damagePlayer: hooks.damagePlayer,
      claimed: new Set<Obstacle>(),
      rush: false,
      audio: hooks.audio,
      appear: hooks.appear,
      died: hooks.died,
      allies: hooks.allies,
      hurtAlly: hooks.hurtAlly,
    };
    const controller = physics.createCharacterController(0.02);
    controller.enableAutostep(0.3, 0.1, false);
    controller.setSlideEnabled(true);
    this.spawnShape = new rapier.Capsule(0.6, 0.4);
    this.squads = new DroidSquads(scene);
    for (const kind of Object.keys(POOL) as EnemyKind[]) {
      for (let i = 0; i < POOL[kind]; i++) {
        const st = { id: this.nextId++, kind, x: 0, y: 0, z: 0, yaw: 0, health: 0, shield: KINDS[kind].shield, alive: false, active: false };
        state.enemies.push(st);
        const d = new Droid(scene, rapier, physics, controller, st);
        this.droids.push(d);
        this.byCollider.set(d.collider.handle, d);
      }
    }
  }

  get context() { return this.ctx; }

  /** Si ese cuerpo sólido pertenece a un droide, lo devuelve. */
  find(colliderHandle: number) {
    return this.byCollider.get(colliderHandle);
  }

  /** Droides de ese tipo libres en la reserva (ni vivos ni desplomándose). */
  freeCount(kind: EnemyKind) {
    let n = 0;
    for (const d of this.droids) if (d.kind === kind && !d.state.active) n++;
    return n;
  }

  aliveCount(kind?: EnemyKind) {
    let n = 0;
    for (const d of this.droids) if (d.state.alive && (!kind || d.kind === kind)) n++;
    return n;
  }

  /** ¿Hay sitio libre en ese punto (sin rocas ni muros)? */
  private free(x: number, z: number) {
    const y = groundHeight(x, z) + 1.35;
    let blocked = false;
    this.physics.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, this.spawnShape, () => {
      blocked = true;
      return false;
    });
    return !blocked;
  }

  /**
   * Hace aparecer un droide en uno de los dos extremos del cañón (`rear` = por detrás de ti).
   * Al principio aparecen más cerca (rondas 1–2: 35–55 m; 3–4: 45–70 m; desde la 5: 60–88 m).
   * Devuelve null si ya hay el máximo.
   */
  spawn(kind: EnemyKind, params: BrainParams, rear: boolean, round: number): Droid | null {
    const d = this.droids.find((x) => x.kind === kind && !x.state.active);
    if (!d) return null;
    const [zMin, zMax] = round <= 2 ? [35, 55] : round <= 4 ? [45, 70] : [60, 88];
    const T = this.ctx.player();
    let x = 0, z = rear ? zMin : -zMin;
    for (let i = 0; i < 24; i++) {
      // Repartidos a lo ancho del cañón; los últimos intentos prueban el otro extremo.
      const side = (i < 16 ? rear : !rear) ? 1 : -1;
      x = (Math.random() * 2 - 1) * 32;
      z = side * (zMin + Math.random() * (zMax - zMin));
      if (Math.hypot(x - T.x, z - T.z) < 28) continue; // nunca encima del jugador
      if (this.free(x, z)) break;
    }
    d.activate(x, z, params, this.ctx);
    return d;
  }

  /**
   * Hace aparecer un PELOTÓN de B1 junto, en uno de los dos extremos del cañón (`rear` = por detrás de ti), ya en su formación
   * y mirando hacia ti. Mismas distancias que los droides sueltos. Devuelve null si no hay sitio o droides libres.
   */
  spawnSquad(size: number, params: BrainParams, rear: boolean, round: number): DroidSquad | null {
    if (this.freeCount('b1') < size) return null;
    const [zMin, zMax] = round <= 2 ? [35, 55] : round <= 4 ? [45, 70] : [60, 88];
    const T = this.ctx.player();
    let x = 0, z = rear ? zMin : -zMin, ok = false;
    for (let i = 0; i < 24 && !ok; i++) {
      const side = (i < 16 ? rear : !rear) ? 1 : -1;
      x = (Math.random() * 2 - 1) * 28;
      z = side * (zMin + Math.random() * (zMax - zMin));
      if (Math.hypot(x - T.x, z - T.z) < 28) continue;
      ok = this.free(x, z);
    }
    const heading = Math.atan2(-(T.x - x), -(T.z - z));
    return this.placeSquad(size, params, x, z, heading, null);
  }

  /**
   * ARENA: hace aparecer un PELOTÓN de B1 dentro del túnel de una puerta; sale por la boca y luego se abre por su carril.
   * Devuelve null si no hay droides libres o si el jugador está metido en ese túnel.
   */
  spawnSquadAtDoor(size: number, params: BrainParams, door: Door): DroidSquad | null {
    if (this.freeCount('b1') < size) return null;
    const T = this.ctx.player();
    if (Math.hypot(T.x - door.x, T.z - door.z) < 9) return null;
    const [ox, oz] = door.out;
    const back = Math.min(9, TUNNEL_DEPTH * 0.6); // en la arena nueva el pasillo de detrás de los arcos es más corto
    const x = door.x + ox * back, z = door.z + oz * back;
    const heading = Math.atan2(ox, oz); // mirando hacia la arena (−out)
    return this.placeSquad(size, params, x, z, heading, { x: door.x - ox * 5, z: door.z - oz * 5 });
  }

  /** Crea el pelotón y coloca a cada droide en su sitio de la formación (o lo más cerca posible si está ocupado). */
  private placeSquad(size: number, params: BrainParams, x: number, z: number, heading: number, entry: { x: number; z: number } | null): DroidSquad {
    const sq = this.squads.create(x, z, heading, params.speed, this.ctx, this.squads.nextLane(), entry);
    const local = formationSlots(size, sq.f.shape, sq.f.spacing);
    let sounds = 0;
    for (const [lx, lz] of local) {
      const d = this.droids.find((q) => q.kind === 'b1' && !q.state.active);
      if (!d) break;
      let { x: px, z: pz } = sq.f.localToWorld(lx, lz);
      if (!walkable(px, pz, 0.4) || !this.free(px, pz)) {
        // busca un hueco alrededor (en espiral) o, si no, junto al guía
        let found = false;
        for (let i = 1; i <= 12 && !found; i++) {
          const a = i * 2.4, r = 0.7 + i * 0.35;
          const qx = px + Math.cos(a) * r, qz = pz + Math.sin(a) * r;
          if (walkable(qx, qz, 0.4) && this.free(qx, qz)) { px = qx; pz = qz; found = true; }
        }
        if (!found) { px = x + (Math.random() - 0.5); pz = z + (Math.random() - 0.5); }
      }
      d.activate(px, pz, params, this.ctx, sounds++ >= SQUAD_APPEAR_SOUNDS, true);
      this.squads.join(sq, d);
    }
    this.squads.ready(sq);
    return sq;
  }

  /** Enseña (o esconde) el guía invisible de cada pelotón (modo pruebas). */
  setSquadDebug(on: boolean) { this.squads.setDebug(on); }

  /**
   * ARENA: hace aparecer un droide dentro del túnel de una puerta; sale andando hacia la arena.
   * Devuelve null si no hay droide libre o si el jugador está metido en ese túnel (para no aparecer a su lado).
   */
  spawnAtDoor(kind: EnemyKind, params: BrainParams, door: Door): Droid | null {
    const d = this.droids.find((x) => x.kind === kind && !x.state.active);
    if (!d) return null;
    const T = this.ctx.player();
    const mouthX = door.x, mouthZ = door.z;
    if (Math.hypot(T.x - mouthX, T.z - mouthZ) < 9) return null;
    let x = 0, z = 0;
    for (let i = 0; i < 16; i++) {
      const s = (5 + Math.random() * 8) * Math.min(1, TUNNEL_DEPTH / 16), lat = (Math.random() * 2 - 1) * (DOOR.width / 2 - 1.2);
      x = door.x + door.out[0] * s - door.out[1] * lat;
      z = door.z + door.out[1] * s + door.out[0] * lat;
      if (this.free(x, z)) break;
    }
    d.activate(x, z, params, this.ctx);
    return d;
  }

  /** Hace aparecer un droide en un punto concreto (para pruebas). */
  spawnAt(kind: EnemyKind, params: BrainParams, x: number, z: number): Droid | null {
    const d = this.droids.find((q) => q.kind === kind && !q.state.active);
    if (!d) return null;
    d.activate(x, z, params, this.ctx);
    return d;
  }

  /** Al cambiar de zona: los droides esquivan los obstáculos de la nueva y olvidan las coberturas de la anterior. */
  changeZone() {
    resetYukaObstacles();
    resetSquadObstacles();
    for (const d of this.droids) d.brain.refreshObstacles();
    this.ctx.claimed.clear();
  }

  /** Esconde (o vuelve a enseñar) a todos los droides sin quitarlos (vista previa de la cinemática). */
  setShown(on: boolean) {
    for (const d of this.droids) d.setShown(on);
  }

  clear() {
    this.squads.clear();
    for (const d of this.droids) if (d.state.active) d.deactivate(this.ctx);
    this.ctx.claimed.clear();
  }

  update(dt: number) {
    this.squads.update(dt, this.ctx, groundHeight);
    for (const d of this.droids) d.update(dt, this.ctx);
  }
}
