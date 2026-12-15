// Los clones compañeros de la partida: cuántos hay, cuándo llega uno nuevo, dónde aparecen y cómo se enteran los droides
// (les disparan como a ti). Se crean una vez (como mucho 3) y se reutilizan.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { COMPANEROS as C } from './allyConfig';
import { Ally, type AllyAim } from './Ally';
import { AllyBrain, type AllyWorld } from './AllyBrain';
import { pathStats } from './allyPath';

export interface AlliesHooks extends Omit<AllyWorld, 'controller' | 'isAlly'> {
  /** Modo pruebas: no reciben daño. */
  invincible: () => boolean;
  /** Modo pruebas: ver a dónde van y a quién apuntan. */
  showTargets: () => boolean;
  /** Aviso en pantalla (llega un compañero). */
  announce: (text: string) => void;
}

export class Allies {
  private list: Array<{ ally: Ally; brain: AllyBrain }> = [];
  private byCollider = new Map<number, Ally>();
  private world: AllyWorld;
  private aims: AllyAim[] = [];
  /** Partida nueva: en el primer comienzo de ronda aparecen los iniciales. */
  private fresh = true;
  private shown = true;
  /** Se ha cambiado de zona (cañón → arena): al empezar la ronda, todos a su sitio junto al jugador. */
  private moved = false;
  private dbgView: { lines: THREE.LineSegments; goals: THREE.Mesh[] } | null = null;

  constructor(private scene: THREE.Scene, rapier: typeof RAPIER, physics: RAPIER.World, private hooks: AlliesHooks) {
    const controller = physics.createCharacterController(0.02);
    controller.enableAutostep(0.3, 0.1, false);
    controller.setSlideEnabled(true);
    this.world = { ...hooks, controller, isAlly: (h) => this.byCollider.has(h) };
    for (let i = 0; i < C.maximo; i++) {
      const ally = new Ally(scene, rapier, physics);
      this.list.push({ ally, brain: new AllyBrain(ally) });
      this.byCollider.set(ally.collider.handle, ally);
    }
  }

  /** ¿Ese cuerpo sólido es un compañero? */
  isAlly(handle: number) { return this.byCollider.has(handle); }

  /** Compañeros vivos. */
  get alive() { return this.list.reduce((n, a) => n + (a.ally.alive ? 1 : 0), 0); }

  /** Partida nueva: se van todos; aparecerán al empezar la primera ronda. */
  clear() {
    for (const { ally } of this.list) ally.remove();
    this.fresh = true;
  }

  /**
   * Empieza una ronda. En la primera de la partida aparecen los iniciales (2; si se empieza en una ronda alta desde el modo de
   * pruebas, también los que habrían llegado). Después, al empezar la 5, la 9, la 13… llega uno nuevo si sois menos de 3.
   * Si estaban lejos (al pasar a la arena), se colocan junto a ti.
   */
  roundStart(round: number) {
    this.setShown(true);
    if (this.fresh) {
      this.fresh = false;
      const n = Math.min(C.maximo, C.inicial + Math.floor((round - 1) / C.cadaRondas));
      for (let i = 0; i < n; i++) this.spawnOne();
      return;
    }
    this.regroup(this.moved ? -1 : 25);
    this.moved = false;
    if (round > 1 && (round - 1) % C.cadaRondas === 0 && this.alive < C.maximo) {
      if (this.spawnOne()) this.hooks.announce('+1 COMPAÑERO');
    }
  }

  /** Se ha cambiado de zona: al empezar la próxima ronda aparecen junto al jugador (los caídos se quitan). */
  zoneChanged() { this.moved = true; }

  /** Coloca en su sitio junto al jugador a los que estén a más de `far` m (al pasar a la arena, tras una cinemática). */
  regroup(far = 0) {
    const P = this.hooks.player(), yaw = this.hooks.playerYaw();
    for (const { ally, brain } of this.list) {
      if (!ally.active) continue;
      if (!ally.alive) { if (Math.hypot(ally.x - P.x, ally.z - P.z) > far) ally.remove(); continue; }
      if (Math.hypot(ally.x - P.x, ally.z - P.z) <= far) continue;
      brain.slotPoint(ally.slot, P.x, P.z, yaw, this.world, brain.goal);
      ally.place(brain.goal.x, brain.goal.z);
      ally.yaw = yaw;
      brain.reset();
    }
  }

  /** Aparece un compañero en un sitio libre detrás del jugador. */
  private spawnOne() {
    const used = new Set(this.list.filter((a) => a.ally.alive).map((a) => a.ally.slot));
    const free = this.list.find((a) => !a.ally.active) ?? this.list.find((a) => !a.ally.alive);
    if (!free) return false;
    let slot = 0;
    while (used.has(slot)) slot++;
    const P = this.hooks.player(), yaw = this.hooks.playerYaw();
    free.brain.reset();
    free.brain.slotPoint(slot, P.x, P.z, yaw, this.world, free.brain.goal);
    free.ally.spawn(free.brain.goal.x, free.brain.goal.z, yaw, slot);
    free.ally.setShown(this.shown);
    return true;
  }

  /** Esconde (o vuelve a enseñar) a los compañeros sin quitarlos (cinemáticas y vistas previas). */
  setShown(on: boolean) {
    this.shown = on;
    for (const { ally } of this.list) ally.setShown(on);
    if (!on && this.dbgView) this.dbgView.lines.visible = false;
  }

  /** Un disparo de droide ha dado a ese cuerpo sólido: si es un compañero, recibe el daño (devuelve true). */
  hurt(handle: number, amount: number) {
    const ally = this.byCollider.get(handle);
    if (!ally || !ally.alive) return false;
    ally.hurt(this.hooks.invincible() ? 0 : amount);
    return true;
  }

  /** Compañeros vivos, para que los droides les apunten. */
  targets(): readonly AllyAim[] {
    this.aims.length = 0;
    for (const { ally } of this.list) if (ally.alive) this.aims.push(ally.aim);
    return this.aims;
  }

  /** Posición de cada compañero vivo (marcas azules de la brújula). */
  positions() {
    return this.list.filter((a) => a.ally.alive).map((a) => ({ x: a.ally.x, z: a.ally.z }));
  }

  /** Solo para pruebas automáticas: cómo está cada compañero. */
  /** Solo para pruebas: búsquedas de camino hechas (cuántas, ms en total y la más lenta). */
  get pathStats() { return pathStats; }

  debug() {
    return this.list.map(({ ally, brain }) => ({ active: ally.active, alive: ally.alive, x: +ally.x.toFixed(2), z: +ally.z.toFixed(2), health: ally.health, slot: ally.slot, crouching: ally.crouching, goal: { ...brain.goal }, target: brain.target ? brain.target.state.id : null, speed: +brain.speed.toFixed(2), moving: brain.moving, detour: brain.detour.t > 0 ? { x: +brain.detour.x.toFixed(1), z: +brain.detour.z.toFixed(1) } : null }));
  }

  /** Un paso de la simulación (piensan y se mueven). */
  step(dt: number) {
    for (const { ally, brain } of this.list) {
      if (!ally.alive) continue;
      brain.update(dt, this.world);
      ally.syncAim();
    }
  }

  /** Una imagen: animaciones, barras de vida y (modo pruebas) a dónde van y a quién apuntan. */
  update(dt: number, camera: THREE.Camera) {
    for (const { ally, brain } of this.list) ally.update(dt, brain.speed, camera);
    this.updateDebug();
  }

  private updateDebug() {
    const on = this.hooks.showTargets() && this.shown;
    if (!on) { if (this.dbgView) { this.dbgView.lines.visible = false; for (const g of this.dbgView.goals) g.visible = false; } return; }
    if (!this.dbgView) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(C.maximo * 6), 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xff4040, depthTest: false, fog: false }));
      lines.frustumCulled = false; lines.renderOrder = 10;
      const ring = new THREE.RingGeometry(0.35, 0.5, 20).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0x40a0ff, depthTest: false, fog: false, side: THREE.DoubleSide });
      const goals = this.list.map(() => { const m = new THREE.Mesh(ring, mat); m.renderOrder = 10; this.scene.add(m); return m; });
      this.scene.add(lines);
      this.dbgView = { lines, goals };
    }
    const pos = this.dbgView.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3(), t = new THREE.Vector3();
    this.list.forEach(({ ally, brain }, i) => {
      const g = this.dbgView!.goals[i];
      g.visible = ally.alive;
      g.position.set(brain.goal.x, ally.y + 0.05, brain.goal.z);
      const tgt = ally.alive && brain.target?.state.alive ? brain.target : null;
      ally.chest(v);
      if (tgt) tgt.aimPoint(t); else t.copy(v);
      pos.setXYZ(i * 2, v.x, v.y, v.z);
      pos.setXYZ(i * 2 + 1, t.x, t.y, t.z);
    });
    pos.needsUpdate = true;
    this.dbgView.lines.visible = true;
  }
}
