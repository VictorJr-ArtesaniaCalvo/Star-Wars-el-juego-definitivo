// Un clon compañero: su modelo (Soldado Clon Fase 1 con el E-5, como en EQUIPO › REFUERZOS), su cuerpo sólido (recibe los disparos
// de los droides), sus animaciones mezcladas con suavidad, su barra de vida y su caída. Lo que decide (seguirte, cubrirse, disparar)
// está en AllyBrain.ts.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CommandoModel } from '../cinematic/actors';
import { getClip, type BakedClip } from '../anim/mixamo';
import { RUN_NATURAL } from '../cinematic/arenaCineUtil';
import { makeBlob } from '../world/contact';
import { groundHeight, walkable } from '../world/zone';
import { COMPANEROS } from './allyConfig';

/** Grupo de choque de los compañeros (bit 3) y filtro con el que se mueven el jugador (no choca con ellos) y ellos (no chocan entre sí). */
export const ALLY_GROUPS = 0x0004ffff;
export const NOT_ALLIES = 0xfffffffb;

const RADIUS = 0.3;
const LIFT = 0.08;
const FADE = 0.22; // segundos que tarda en pasar de una animación a otra
const WHITE = new THREE.Color(1, 1, 1);

/** Qué está haciendo (cada cosa con su animación). */
export type AllyPose = 'idle' | 'run' | 'aim' | 'crouchAim' | 'crouchFire';
const CLIP: Record<AllyPose, string> = {
  idle: 'Rifle_Idle',
  run: 'Rifle_Run',
  aim: 'Rifle_Aiming_Idle',
  crouchAim: 'Idle_Crouching_Aiming',
  crouchFire: 'Crouch_Rapid_Fire',
};

/** Lo que los droides necesitan para apuntarle (como al jugador): pies, postura y cuerpo sólido. */
export interface AllyAim { x: number; y: number; z: number; crouching: boolean; collider: number }

export class Ally {
  readonly model: CommandoModel;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  /** Pies, postura y cuerpo sólido (para que los droides le apunten). */
  readonly aim: AllyAim;
  x = 0; y = 0; z = 0;
  yaw = 0;
  health: number = COMPANEROS.vida;
  alive = false;
  /** Está en la partida (vivo o caído en el suelo). */
  active = false;
  crouching = false;
  /** Número del clon (su sitio alrededor del jugador). */
  slot = 0;
  private pose: AllyPose = 'idle';
  private prev: AllyPose | null = null;
  private t = Math.random() * 3;
  private tPrev = 0;
  private fade = 1;
  private deadT = 0;
  private hurtFlash = 0;
  private blob: THREE.Mesh;
  private bar = new THREE.Group();
  private barFill: THREE.Sprite;
  private barMat: THREE.SpriteMaterial;
  private lastFrac = -1;

  constructor(private scene: THREE.Scene, rapier: typeof RAPIER, physics: RAPIER.World) {
    this.model = new CommandoModel(COMPANEROS.altura, 'clone', 'e5', COMPANEROS.tamanoArma);
    const ref = getClip('Crouch_Rapid_Fire', 'clone');
    if (ref && !this.model.calibrated) this.model.calibrateGrip(ref, 0);
    this.model.group.visible = false;
    scene.add(this.model.group);
    this.blob = makeBlob(scene, RADIUS * 3.4);
    // barra de vida: fondo oscuro y relleno, siempre de cara a la cámara
    const w = COMPANEROS.barraAncho;
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x0b1620, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
    bg.scale.set(w + 0.04, 0.085, 1);
    this.barMat = new THREE.SpriteMaterial({ color: 0x6cd2ff, transparent: true, opacity: 0.95, depthWrite: false, fog: false });
    this.barFill = new THREE.Sprite(this.barMat);
    this.barFill.scale.set(w, 0.05, 1);
    bg.renderOrder = 5; this.barFill.renderOrder = 6;
    this.bar.add(bg, this.barFill);
    this.bar.visible = false;
    scene.add(this.bar);
    this.body = physics.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased());
    const h = COMPANEROS.altura;
    this.collider = physics.createCollider(rapier.ColliderDesc.capsule(h / 2 - RADIUS, RADIUS), this.body);
    this.collider.setCollisionGroups(ALLY_GROUPS);
    this.collider.setEnabled(false);
    this.aim = { x: 0, y: 0, z: 0, crouching: false, collider: this.collider.handle };
  }

  /** Aparece de pie en ese punto, mirando hacia `yaw`, con la vida llena. */
  spawn(x: number, z: number, yaw: number, slot: number) {
    this.slot = slot;
    this.health = COMPANEROS.vida;
    this.alive = true;
    this.active = true;
    this.deadT = 0;
    this.crouching = false;
    this.yaw = yaw;
    this.pose = 'idle'; this.prev = null; this.fade = 1;
    this.model.group.rotation.set(0, yaw, 0);
    this.collider.setEnabled(true);
    this.place(x, z);
    this.setShown(true);
    this.animate(0);
  }

  /** Lo pone en ese punto (sin andar). */
  place(x: number, z: number) {
    this.x = x; this.z = z; this.y = groundHeight(x, z);
    this.syncBody();
  }

  /** Se ve o no (cinemáticas, vistas previas). */
  setShown(on: boolean) {
    const show = on && this.active;
    this.model.group.visible = show;
    this.blob.visible = show;
    this.bar.visible = show && this.alive;
  }

  /** Lo quita de la partida. */
  remove() {
    this.active = false;
    this.alive = false;
    this.collider.setEnabled(false);
    this.setShown(false);
  }

  /** Recibe un disparo. Devuelve true si cae. */
  hurt(amount: number) {
    if (!this.alive) return false;
    this.health -= amount;
    this.hurtFlash = 1;
    if (this.health > 0) return false;
    this.health = 0;
    this.alive = false;
    this.deadT = 0;
    this.collider.setEnabled(false);
    this.bar.visible = false;
    return true;
  }

  /** Cambia de animación (con un fundido corto). */
  setPose(p: AllyPose) {
    if (p === this.pose) return;
    this.prev = this.pose; this.tPrev = this.t;
    this.pose = p;
    this.t = p === 'run' ? Math.random() * 0.3 : Math.random() * 2;
    this.fade = 0;
    this.crouching = p === 'crouchAim' || p === 'crouchFire';
  }

  /**
   * Se mueve (dx, dz) chocando con rocas, muros y droides (no con el jugador ni con los otros compañeros). Devuelve lo que avanzó.
   */
  move(dx: number, dz: number, controller: RAPIER.KinematicCharacterController, playerHandle: number) {
    const dy = groundHeight(this.x + dx, this.z + dz) - this.y;
    controller.computeColliderMovement(this.collider, { x: dx, y: dy, z: dz }, undefined, NOT_ALLIES, (c) => c.handle !== playerHandle);
    const m = controller.computedMovement();
    let mx = m.x, mz = m.z;
    if (!walkable(this.x + mx, this.z + mz, 0.3)) {
      if (walkable(this.x + mx, this.z, 0.3)) mz = 0;
      else if (walkable(this.x, this.z + mz, 0.3)) mx = 0;
      else mx = mz = 0;
    }
    this.place(this.x + mx, this.z + mz);
    return Math.hypot(mx, mz);
  }

  /** Pone la animación y la barra de vida. `speed`: a qué velocidad corre (para que los pasos cuadren con lo que avanza). */
  update(dt: number, speed: number, camera: THREE.Camera) {
    if (!this.active) return;
    if (!this.alive) {
      // cae hacia atrás y se queda en el suelo un rato
      this.deadT += dt;
      const k = Math.min(1, this.deadT / 0.7);
      this.model.group.rotation.set((k * k) * Math.PI / 2 * 0.96, this.yaw, 0, 'YXZ');
      this.model.group.position.set(this.x, this.y + 0.12 * k, this.z);
      if (this.deadT > COMPANEROS.caido) this.remove();
      return;
    }
    const rate = this.pose === 'run' ? Math.max(0.6, speed / RUN_NATURAL) : 1;
    this.t += dt * rate;
    this.tPrev += dt;
    this.fade = Math.min(1, this.fade + dt / FADE);
    this.model.group.position.set(this.x, this.y, this.z);
    this.model.group.rotation.set(0, this.yaw, 0);
    this.animate(dt);
    this.blob.position.set(this.x, this.y + 0.06, this.z);
    // barra de vida sobre la cabeza (más baja agachado); lejos no se ve
    const dist = camera.position.distanceTo(this.model.group.position);
    this.bar.visible = dist > 3 && dist < 45; // muy cerca taparía la vista; lejos no se ve
    if (this.bar.visible) {
      this.bar.position.set(this.x, this.y + COMPANEROS.barraAltura * (this.crouching ? 0.68 : 1), this.z);
      const s = Math.max(1, dist / 14); // de lejos algo más grande, para que se lea
      this.bar.scale.setScalar(s);
      const frac = Math.max(0, this.health / COMPANEROS.vida);
      if (frac !== this.lastFrac) {
        this.lastFrac = frac;
        this.barFill.scale.x = Math.max(0.001, COMPANEROS.barraAncho * frac);
        this.barFill.center.set(0.5 / Math.max(frac, 0.002), 0.5); // el relleno se encoge hacia la izquierda
      }
      // azul con la vida alta, ámbar a media y rojo baja; destella en blanco al recibir un disparo
      this.hurtFlash = Math.max(0, this.hurtFlash - dt * 4);
      this.barMat.color.setHex(frac > 0.5 ? 0x6cd2ff : frac > 0.25 ? 0xffc24a : 0xff5a3c);
      if (this.hurtFlash > 0) this.barMat.color.lerp(WHITE, this.hurtFlash * 0.6);
    }
  }

  private animate(_dt: number) {
    const a = getClip(CLIP[this.pose], 'clone');
    if (!a) return;
    const loop = true;
    const b: BakedClip | undefined = this.prev && this.fade < 1 ? getClip(CLIP[this.prev], 'clone') : undefined;
    // las manos tal cual vienen en la animación (el arma pegada a la derecha), como en EQUIPO
    this.model.animateMix({ clip: a, t: this.t, loop }, b ? { clip: b, t: this.tPrev, loop, w: 1 - this.fade } : null, { leftOnGun: 0 });
  }

  /** Punta del cañón del E-5 en el mundo. */
  muzzle(out: THREE.Vector3) { return this.model.muzzle(out); }

  /** Pecho (donde le apuntan los droides) y ojos (desde donde mira). */
  chest(out: THREE.Vector3) { return out.set(this.x, this.y + (this.crouching ? 0.75 : 1.3), this.z); }
  eye(out: THREE.Vector3) { return out.set(this.x, this.y + (this.crouching ? 1.0 : 1.6), this.z); }

  /** Pies y postura al día para los droides. */
  syncAim() {
    const a = this.aim;
    a.x = this.x; a.y = this.y; a.z = this.z; a.crouching = this.crouching;
  }

  private syncBody() {
    this.body.setTranslation({ x: this.x, y: this.y + COMPANEROS.altura / 2 + LIFT, z: this.z }, true);
  }

  /** Borra todo (no se usa en partida: los compañeros se reutilizan). */
  dispose(physics: RAPIER.World) {
    this.scene.remove(this.model.group, this.blob, this.bar);
    physics.removeRigidBody(this.body);
  }
}
