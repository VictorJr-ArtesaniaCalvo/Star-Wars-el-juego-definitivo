import * as THREE from 'three';
import { withLightFloor } from '../world/lightFill';
import { chosenTrooper, createCommandoRig, createTrooperRig, reach, turnWorld, aimBone, trooperModelReady, type CommandoRig, type TrooperModel } from '../player/commandoModel';
import { blasterModelData, e5ModelData } from '../weapons/ViewModel';
import { applyClip, commandoNames, getClip, type BakedClip } from '../anim/mixamo';
import { POSE_ORDER, type PoseTweak } from '../ui/equipPose';
import { lambert, bake } from './actorsShared';

// El clon comando de las cinemáticas: el provisional hecho con formas y el del modelo de verdad (también el del menú EQUIPO).

// ---------- Clon comando (PROVISIONAL) ----------
// Armadura de comando (tipo Katarn): gris claro con zonas oscuras, visor en T ámbar y marcas naranjas. Se sustituirá por un modelo de verdad.
// Postura: `crouch` 1 = agachado (rodilla derecha en el suelo) → 0 = de pie; `peek` 0..1 = se asoma estirando el tronco;
// `tap` 0..1 = lleva la mano izquierda al lado del casco (golpe a la radio).
export class Commando {
  readonly group = new THREE.Group();
  private hips = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private armL = new THREE.Group(); private foreL = new THREE.Group();
  private armR = new THREE.Group(); private foreR = new THREE.Group();
  private thighL = new THREE.Group(); private shinL = new THREE.Group(); private footL = new THREE.Group();
  private thighR = new THREE.Group(); private shinR = new THREE.Group(); private footR = new THREE.Group();

  /** `height`: estatura de pie (m). */
  constructor(height: number) {
    const armor = lambert(0xb9b6ac), dark = lambert(0x3a3a3c), under = lambert(0x232325), orange = lambert(0xc0662a);
    const visor = new THREE.MeshLambertMaterial({ color: 0x2a1a08, emissive: 0x6a3a08 });
    const gun = lambert(0x2b2d30);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const C = (r0: number, r1: number, h: number) => new THREE.CylinderGeometry(r0, r1, h, 10);

    // Marco del comando: mira hacia −Z, +X a su derecha. Las articulaciones son grupos colocados en su pivote.
    this.group.add(this.hips);
    this.hips.position.y = 0.95;
    add(this.hips, B(0.34, 0.2, 0.24), under);
    add(this.hips, B(0.36, 0.07, 0.26), dark, 0, 0.1, 0); // cinturón
    add(this.hips, B(0.3, 0.16, 0.05), armor, 0, -0.02, -0.13); // faldón delantero

    // Tronco y cabeza
    this.hips.add(this.torso);
    this.torso.position.y = 0.12;
    add(this.torso, B(0.4, 0.5, 0.26), armor, 0, 0.27, 0); // pecho
    add(this.torso, B(0.3, 0.3, 0.06), dark, 0, 0.3, -0.14); // placa central oscura
    add(this.torso, B(0.06, 0.32, 0.03), orange, 0.11, 0.3, -0.175); // marca naranja
    add(this.torso, B(0.36, 0.42, 0.16), dark, 0, 0.28, 0.2); // mochila
    add(this.torso, B(0.12, 0.1, 0.12), armor, -0.24, 0.47, 0); // hombreras
    add(this.torso, B(0.12, 0.1, 0.12), armor, 0.24, 0.47, 0);
    this.torso.add(this.head);
    this.head.position.y = 0.56;
    add(this.head, C(0.07, 0.08, 0.1), under, 0, 0.02, 0); // cuello
    add(this.head, new THREE.SphereGeometry(0.15, 14, 10), armor, 0, 0.17, 0.01).scale.set(1, 1.08, 1.12); // casco
    add(this.head, B(0.24, 0.1, 0.1), armor, 0, 0.08, -0.08); // mandíbula
    add(this.head, B(0.2, 0.045, 0.05), visor, 0, 0.2, -0.14); // visor en T: barra horizontal
    add(this.head, B(0.06, 0.12, 0.05), visor, 0, 0.13, -0.145); // y vertical
    add(this.head, B(0.24, 0.035, 0.06), dark, 0, 0.245, -0.135); // cresta sobre el visor
    add(this.head, B(0.04, 0.12, 0.04), dark, 0.16, 0.2, 0.02); // antena / radio del casco (lado izquierdo del jugador = +X del comando)
    add(this.head, B(0.03, 0.14, 0.12), orange, 0, 0.3, 0.02); // marca naranja en la cresta
    add(this.head, B(0.25, 0.12, 0.06), dark, 0, 0.12, 0.14); // nuca oscura
    add(this.head, C(0.06, 0.06, 0.04), dark, 0.155, 0.16, 0, 0, 0, Math.PI / 2); // «orejas» del casco
    add(this.head, C(0.06, 0.06, 0.04), dark, -0.155, 0.16, 0, 0, 0, Math.PI / 2);
    add(this.head, B(0.05, 0.05, 0.22), orange, -0.1, 0.27, 0.02); // franja naranja lateral

    // Brazos (pivote en el hombro; cuelgan hacia −Y)
    const arm = (g: THREE.Group, fore: THREE.Group, side: number) => {
      this.torso.add(g);
      g.position.set(side * 0.26, 0.44, 0);
      add(g, C(0.06, 0.055, 0.28), armor, 0, -0.14, 0);
      g.add(fore);
      fore.position.y = -0.29;
      add(fore, new THREE.SphereGeometry(0.055, 8, 6), under);
      add(fore, C(0.055, 0.05, 0.26), armor, 0, -0.14, 0);
      add(fore, B(0.08, 0.09, 0.09), dark, 0, -0.3, 0); // guante
    };
    arm(this.armL, this.foreL, 1);
    arm(this.armR, this.foreR, -1);
    // Bláster DC-17m en la mano derecha
    const rifle = new THREE.Group();
    rifle.position.set(0, -0.31, 0);
    add(rifle, B(0.06, 0.1, 0.55), gun, 0, 0, -0.14);
    add(rifle, B(0.035, 0.035, 0.3), gun, 0, 0.02, -0.55);
    add(rifle, B(0.04, 0.06, 0.09), dark, 0, 0.08, -0.1); // mira
    add(rifle, B(0.03, 0.05, 0.02), orange, 0.035, 0, -0.2);
    this.foreR.add(rifle);

    // Piernas (pivote en la cadera; cuelgan hacia −Y)
    const leg = (thigh: THREE.Group, shin: THREE.Group, foot: THREE.Group, side: number) => {
      this.hips.add(thigh);
      thigh.position.set(side * 0.11, -0.05, 0);
      add(thigh, C(0.08, 0.07, 0.44), armor, 0, -0.22, 0);
      thigh.add(shin);
      shin.position.y = -0.45;
      add(shin, new THREE.SphereGeometry(0.07, 8, 6), dark);
      add(shin, C(0.07, 0.06, 0.42), armor, 0, -0.21, 0);
      shin.add(foot);
      foot.position.y = -0.43;
      add(foot, B(0.12, 0.08, 0.26), dark, 0, -0.02, -0.05);
    };
    leg(this.thighL, this.shinL, this.footL, 1);
    leg(this.thighR, this.shinR, this.footR, -1);
    bake(this.group, true);
    // Estatura: se mide de pie y se escala la figura entera (sin deformarla)
    this.pose(0, 0, 0);
    this.group.updateMatrixWorld(true);
    const h = new THREE.Box3().setFromObject(this.group).getSize(new THREE.Vector3()).y;
    this.group.scale.setScalar(height / h);
    this.pose(1, 0, 0);
  }

  /** Coloca la postura (ver arriba). `t` = tiempo, para la respiración. */
  pose(crouch: number, peek: number, tap: number, t = 0) {
    const c = crouch, s = 1 - crouch;
    const L = (a: number, b: number, k: number) => a + (b - a) * k;
    // Piernas: de pie → rodilla derecha en el suelo y pie izquierdo plantado delante
    this.thighL.rotation.x = L(0, 1.45, c);   // muslo izquierdo hacia delante (casi horizontal)
    this.shinL.rotation.x = L(0, -1.5, c);    // espinilla vertical
    this.footL.rotation.x = L(0, 0.05, c);
    this.thighR.rotation.x = L(0, -0.05, c);  // muslo derecho casi vertical...
    this.shinR.rotation.x = L(0, -1.45, c);   // ...con la espinilla apoyada en el suelo hacia atrás
    this.footR.rotation.x = L(0, 0.9, c);
    this.hips.position.y = L(0.95, 0.5, c) + peek * 0.34 * c;
    this.hips.position.z = L(0, 0.08, c);
    // Tronco: inclinado hacia delante al estar agachado; al asomarse se endereza un poco
    this.torso.rotation.x = L(-0.05, -0.38, c) + peek * 0.3 * c + Math.sin(t * 1.6) * 0.015;
    this.head.rotation.x = L(0, 0.25, c) - peek * 0.18 * c;
    this.head.rotation.z = tap > 0.85 ? (tap - 0.85) * -0.6 : 0; // el golpe le ladea la cabeza
    // Brazo derecho con el rifle (apuntando al frente, algo bajado)
    this.armR.rotation.set(L(-0.9, -1.05, c), 0, L(0.25, 0.15, c));
    this.foreR.rotation.set(L(-0.6, -0.5, c), 0, 0);
    // Brazo izquierdo: sujeta el guardamanos o sube al casco
    const rest = { sx: L(-1.2, -1.3, c), sz: L(-0.35, -0.3, c), e: L(-0.9, -0.8, c) };
    this.armL.rotation.set(L(rest.sx, -0.4, tap), 0, L(rest.sz, -2.2, tap));
    this.foreL.rotation.set(L(rest.e, 0.1, tap), 0, L(0, -1.9, tap));
    void s;
  }
}

// ---------- Clon comando con el modelo de verdad ----------
// Mismas posturas que el provisional (agachado, asomarse, golpe al casco), pero girando los huesos del modelo:
// las manos van al bláster (o al casco) y los pies al suelo con IK; el tronco se inclina y la cabeza mira al frente.
/** Dónde lleva el bláster respecto al pecho (m, en su marco: x derecha, y arriba, z hacia atrás) y cuánto apunta hacia abajo (rad). */
/** Centro del mango del DC-17m (en las medidas del modelo del arma; medido en tools/anim-preview, api.gun()). */
export const DC17_GRIP = new THREE.Vector3(0, -0.17, 0.19);

export const RIFLE_HOLD = { x: 0.14, y: -0.16, z: -0.34, bajoAgachado: 0.35, bajoDePie: 0.12, largo: 0.7 }; // largo: 70 cm (Víctor), igual que el comandante de la cañonera

/** Las animaciones de Mixamo que usan el jugador en las cinemáticas y los clones del menú EQUIPO. */
export const PLAYER_CLIPS = ['Rifle_Run', 'Rifle_Run_To_Stop', 'Crouch_Rapid_Fire', 'Rifle_Kneel_To_Stand', 'Rifle_Idle', 'Rifle_Aiming_Idle', 'Rifle_Idle_2', 'Crouch_To_Stand_With_Weapon', 'Gunplay'];

/** ¿Está listo este modelo con todas sus animaciones? */
export const trooperReady = (k: TrooperModel) => trooperModelReady(k) && PLAYER_CLIPS.every((n) => !!getClip(n, k));

/**
 * Modelo de MI personaje en las cinemáticas: el elegido en EQUIPO › PERSONAJE (el clon comando, el clon normal de fase I o el Guardia
 * de Coruscant). Si el elegido o sus animaciones no cargaron, el comando.
 */
export const playerTrooper = (): TrooperModel => { const k = chosenTrooper(); return k !== 'commando' && trooperReady(k) ? k : 'commando'; };

/** Arma que lleva en las manos: el DC-17m (el del jugador) o el E-5 de antes (el de los clones compañeros). */
export type HeldWeapon = 'dc17m' | 'e5';

/**
 * El clon de las cinemáticas y del menú EQUIPO, con su bláster en las manos. `kind`: el clon comando o el clon normal de fase I
 * (personaje elegible). Todo el código usa los nombres de los huesos del comando (`B`), que en el clon normal apuntan a los suyos.
 */
export class CommandoModel {
  readonly group = new THREE.Group();
  private rig: CommandoRig;
  /** Huesos con los nombres del comando (en el clon normal, sus equivalentes). */
  private B: Record<string, THREE.Bone>;
  private rifle = new THREE.Group();
  private gripR = new THREE.Object3D();
  private gripL = new THREE.Object3D();
  /** Centro del mango (donde va la palma de la mano derecha en las animaciones de Mixamo). */
  private gripHand = new THREE.Object3D();
  private right = new THREE.Vector3();
  private v = new THREE.Vector3();

  /** `weaponScale`: tamaño del arma respecto al normal (70 cm de largo); los clones compañeros del menú EQUIPO la llevan más pequeña. */
  constructor(height: number, readonly kind: TrooperModel = 'commando', readonly weapon: HeldWeapon = 'dc17m', readonly weaponScale = 1) {
    this.rig = kind === 'commando' ? createCommandoRig(height) : createTrooperRig(kind, height, 1, true); // clon: desde la postura de la piel
    this.B = commandoNames(kind, this.rig.bones);
    this.group.add(this.rig.root);
    for (const m of this.rig.meshes) m.castShadow = true;
    // bláster en las manos: el mismo modelo que usa el jugador o el E-5 de antes (si no cargó, una caja oscura)
    const bm = weapon === 'e5' ? e5ModelData() : blasterModelData();
    if (bm) {
      bm.geo.computeBoundingBox();
      const bb = bm.geo.boundingBox!, len = bb.max.z - bb.min.z, s = (RIFLE_HOLD.largo * weaponScale) / len;
      const mat = withLightFloor(new THREE.MeshLambertMaterial({ map: bm.map, color: bm.map ? 0xffffff : 0x3b3f45 }));
      if (bm.map) mat.color.setScalar(bm.bright * 0.8);
      const mesh = new THREE.Mesh(bm.geo, mat);
      mesh.scale.setScalar(s);
      mesh.castShadow = true;
      this.rifle.add(mesh);
      // agarres: los mismos puntos que usan los brazos del jugador (mango y empuñadura delantera)
      this.gripR.position.set(0.02, -0.2, 0.15).multiplyScalar(s); // empuñadura del DC-17m
      this.gripL.position.set(-0.02, -0.21, -0.32).multiplyScalar(s); // bajo la parte delantera
      this.gripHand.position.copy(DC17_GRIP).multiplyScalar(s); // centro del mango
    } else {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, RIFLE_HOLD.largo), lambert(0x2b2d30));
      this.rifle.add(mesh);
      this.gripR.position.set(0, -0.08, 0.2);
      this.gripL.position.set(0, -0.06, -0.15);
      this.gripHand.position.set(0, -0.08, 0.2);
    }
    this.rifle.add(this.gripR, this.gripL, this.gripHand);
    this.group.add(this.rifle);
    this.pose(1, 0, 0);
  }

  /**
   * Postura de una animación de Mixamo (src/anim/mixamo.ts) en el segundo `t`, con el bláster en las manos:
   * el arma se coloca en la mano derecha apuntando hacia la izquierda, y la mano izquierda se ajusta a su empuñadura delantera
   * (`leftOnGun`: 1 = encajada del todo, 0 = como venga en la animación).
   */
  animate(c: BakedClip, t: number, loop = false, leftOnGun = 1, tweak?: PoseTweak) {
    this.rig.reset();
    applyClip(this.rig, c, t, loop);
    if (tweak) this.tweakBones(tweak);
    this.holdRifle(leftOnGun);
    if (tweak) this.tweakRifle(tweak);
  }

  /**
   * Una animación, o dos mezcladas (`b.w` de 0 a 1: de `a` a `b`), con el arma en la mano derecha y los retoques de postura de EQUIPO
   * encima (`tweakW` = cuánto, de 0 a 1). La usa la cinemática inicial: se levanta y pasa a la postura de EQUIPO (Víctor, 2026-12-16).
   */
  animateBlend(a: { clip: BakedClip; t: number; loop?: boolean }, b: { clip: BakedClip; t: number; loop?: boolean; w: number } | null,
    leftOnGun = 1, tweak?: PoseTweak, tweakW = 1) {
    this.rig.reset();
    applyClip(this.rig, a.clip, a.t, a.loop ?? false);
    if (b && b.w > 0.001) applyClip(this.rig, b.clip, b.t, b.loop ?? false, Math.min(1, b.w), true);
    const k = tweak ? Math.min(1, Math.max(0, tweakW)) : 0;
    if (tweak && k > 0) this.tweakBones(tweak, k);
    this.holdRifle(leftOnGun);
    if (tweak && k > 0) this.tweakRifle(tweak, k);
  }

  /** Retoques de la postura (pantalla EQUIPO): cada parte gira encima de la animación, con los ejes del personaje
   *  (x = adelante/atrás, y = girar, z = a los lados), de padres a hijos. `k`: cuánto (1 = del todo). */
  private tweakBones(tw: PoseTweak, k = 1) {
    this.group.updateMatrixWorld(true);
    const m = this.group.matrixWorld;
    const ax = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)].map((v) => v.transformDirection(m));
    for (const name of POSE_ORDER) {
      const r = tw.huesos[name], bone = this.B[name];
      if (!r || !bone) continue;
      for (let i = 0; i < 3; i++) if (r[i]) turnWorld(bone, ax[i], THREE.MathUtils.degToRad(r[i] * k));
    }
  }

  /** El arma, movida y girada respecto a donde la pone la mano derecha (gira alrededor del mango). */
  private tweakRifle(tw: PoseTweak, k = 1) {
    const pos = tw.arma.pos.map((v) => v * k), rot = tw.arma.rot.map((v) => v * k);
    if (!pos.some((v) => v) && !rot.some((v) => v)) return;
    const g = this.gripHand.position;
    const local = new THREE.Matrix4().makeTranslation(pos[0] + g.x, pos[1] + g.y, pos[2] + g.z)
      .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot.map((d) => THREE.MathUtils.degToRad(d)) as [number, number, number], 'XYZ')))
      .multiply(new THREE.Matrix4().makeTranslation(-g.x, -g.y, -g.z));
    this.rifle.updateMatrix();
    this.rifle.matrix.multiply(local).decompose(this.rifle.position, this.rifle.quaternion, this.rifle.scale);
    this.rifle.updateMatrixWorld(true);
  }

  /**
   * Agarre del bláster en la mano derecha (el arma «pegada» a la muñeca, como en cualquier juego). Se calcula una vez con una postura de
   * referencia en la que el arma apunta recta al frente (`calibrateGrip`); hasta entonces se coloca entre las dos manos.
   */
  private static grips = new Map<string, THREE.Matrix4>();
  private get gripKey() { return `${this.kind}/${this.weapon}${this.weaponScale === 1 ? '' : `@${this.weaponScale}`}`; }
  private get grip() { return CommandoModel.grips.get(this.gripKey) ?? null; }

  /** Toma como referencia la postura de `c` en el segundo `t`: el arma recta al frente y horizontal, con el mango en la mano derecha. */
  calibrateGrip(c: BakedClip, t: number) {
    this.rig.reset();
    applyClip(this.rig, c, t, false);
    this.group.updateMatrixWorld(true);
    const b = this.B;
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(this.group.matrixWorld);
    CommandoModel.grips.delete(this.gripKey);
    this.placeRifleBetween(fwd);
    CommandoModel.grips.set(this.gripKey, b.rightwrist.matrixWorld.clone().invert().multiply(this.rifle.matrixWorld));
  }

  /** ¿Ya se calculó el agarre de este modelo con esta arma? */
  get calibrated() { return !!this.grip; }

  /** Giro del DC-17m respecto a la muñeca derecha del comando (para el comandante de la cañonera), o null si aún no se ha calculado. */
  static gripRotation() {
    const g = CommandoModel.grips.get('commando/dc17m');
    if (!g) return null;
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    g.decompose(p, q, sc);
    return q;
  }

  /**
   * Postura de una animación (o dos mezcladas, `b.w` de 0 a 1) más unos retoques encima, para la cinemática de paso a la arena:
   * `helmet` 0..1 = la mano izquierda suelta el arma y va al lado del casco (la radio) · `lookUp` = levanta la cabeza (rad) ·
   * `lookSide` = gira la cabeza (rad, + hacia su izquierda) · `leftOnGun` = cuánto se ajusta la mano izquierda a la empuñadura.
   */
  animateMix(a: { clip: BakedClip; t: number; loop?: boolean }, b: { clip: BakedClip; t: number; loop?: boolean; w: number; hips?: boolean } | null,
    o: { helmet?: number; lookUp?: number; lookSide?: number; leftOnGun?: number } = {}) {
    const r = this.rig, bn = this.B;
    r.reset();
    applyClip(r, a.clip, a.t, a.loop ?? false);
    if (b && b.w > 0.001) applyClip(r, b.clip, b.t, b.loop ?? false, Math.min(1, b.w), b.hips ?? true);
    this.group.updateMatrixWorld(true);
    const right = new THREE.Vector3(1, 0, 0).transformDirection(this.group.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(this.group.matrixWorld);
    const lu = o.lookUp ?? 0, ls = o.lookSide ?? 0;
    if (lu) { turnWorld(bn.chest, right, lu * 0.18); turnWorld(bn.neck, right, lu * 0.35); turnWorld(bn.head, right, lu * 0.5); }
    if (ls) { turnWorld(bn.neck, up, ls * 0.4); turnWorld(bn.head, up, ls * 0.6); }
    const helmet = Math.min(1, Math.max(0, o.helmet ?? 0));
    this.holdRifle((o.leftOnGun ?? 1) * (1 - helmet));
    if (helmet > 0) {
      // la mano izquierda al lado izquierdo del casco, a la altura de la oreja (donde va la radio)
      const head = bn.head.getWorldPosition(new THREE.Vector3());
      const fwd = new THREE.Vector3().crossVectors(up, right).normalize();
      const target = head.clone().addScaledVector(right, -0.16).addScaledVector(up, 0.07).addScaledVector(fwd, 0.02);
      const wl = bn.leftwrist.getWorldPosition(new THREE.Vector3());
      const pole = bn.leftelbow.getWorldPosition(new THREE.Vector3()).addScaledVector(right, -0.4).addScaledVector(up, -0.2);
      reach(bn.leftarm, bn.leftelbow, bn.leftwrist, wl.lerp(target, helmet), pole);
      aimBone(bn.leftwrist, bn.middlefinger1l, up.clone().multiplyScalar(0.8).addScaledVector(fwd, 0.4).addScaledVector(right, 0.2)); // dedos hacia arriba, la palma contra el casco
    }
    r.root.updateMatrixWorld(true);
  }

  /** Oscurece al comando (1 = normal, 0 = negro): a contraluz en el túnel se ve como una silueta. Sus materiales son propios (no afecta a nadie más). */
  setShade(k: number) {
    if (!this.shadeMats) {
      this.shadeMats = [];
      for (const m of this.rig.meshes) {
        const list = Array.isArray(m.material) ? m.material : [m.material];
        const own = list.map((mat) => {
          const c = mat.clone() as THREE.MeshLambertMaterial;
          this.shadeMats!.push({ m: c, c: c.color.clone(), e: c.emissive ? c.emissive.clone() : null });
          return c;
        });
        m.material = Array.isArray(m.material) ? own : own[0];
      }
    }
    for (const s of this.shadeMats) { s.m.color.copy(s.c).multiplyScalar(k); if (s.e) s.m.emissive.copy(s.e).multiplyScalar(Math.max(k, 0.6)); }
  }
  private shadeMats: Array<{ m: THREE.MeshLambertMaterial; c: THREE.Color; e: THREE.Color | null }> | null = null;

  /** Punta del cañón del bláster en el mundo (de donde salen los disparos). */
  muzzle(out: THREE.Vector3) {
    this.rifle.updateMatrixWorld(true);
    return out.set(0, 0, -RIFLE_HOLD.largo * 0.56).applyMatrix4(this.rifle.matrixWorld);
  }

  /** Posición de la cadera en el mundo (para medir cuánto avanza una animación). */
  hipsWorld(out: THREE.Vector3) { return this.B.hips.getWorldPosition(out); }

  /** Solo para pruebas: los huesos del comando. */
  get debugBones() { return this.B;
  }

  /** Coloca el bláster en la mano derecha y lleva la izquierda a la empuñadura delantera (`leftOnGun` 0..1). */
  private holdRifle(leftOnGun: number) {
    const b = this.B, grip = this.grip;
    if (grip) {
      this.group.updateMatrixWorld(true);
      const m = this.group.matrixWorld.clone().invert().multiply(b.rightwrist.matrixWorld).multiply(grip);
      m.decompose(this.rifle.position, this.rifle.quaternion, this.rifle.scale);
      this.rifle.rotation.setFromQuaternion(this.rifle.quaternion);
      this.rifle.updateMatrixWorld(true);
    } else {
      this.placeRifleBetween(b.leftwrist.getWorldPosition(new THREE.Vector3()).sub(b.rightwrist.getWorldPosition(new THREE.Vector3())));
    }
    if (leftOnGun > 0) {
      const wl = b.leftwrist.getWorldPosition(new THREE.Vector3());
      const target = wl.lerp(this.gripL.getWorldPosition(new THREE.Vector3()), leftOnGun);
      reach(b.leftarm, b.leftelbow, b.leftwrist, target, b.leftelbow.getWorldPosition(new THREE.Vector3())); // el codo se dobla hacia donde ya estaba
    }
  }

  /** Centro de la palma derecha (entre la muñeca y el nudillo del dedo corazón). */
  private palmR() {
    const b = this.B;
    return b.rightwrist.getWorldPosition(new THREE.Vector3()).lerp(b.middlefinger1r.getWorldPosition(new THREE.Vector3()), 0.55);
  }

  /** Arma apuntando a `dir` (en el mundo), horizontal de lado, con el centro del mango en la palma derecha. */
  private placeRifleBetween(dir: THREE.Vector3) {
    const fwd = dir.clone().normalize();
    const palm = this.palmR();
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(fwd, -fwd.y).normalize();
    const z = fwd.clone().negate(), x = new THREE.Vector3().crossVectors(up, z);
    const qWorld = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z));
    this.group.updateMatrixWorld(true);
    const gq = this.group.getWorldQuaternion(new THREE.Quaternion());
    this.rifle.quaternion.copy(gq.invert().multiply(qWorld));
    this.rifle.rotation.setFromQuaternion(this.rifle.quaternion);
    this.rifle.scale.set(1, 1, 1);
    this.rifle.position.copy(this.group.worldToLocal(palm.sub(this.gripHand.position.clone().applyQuaternion(qWorld))));
    this.rifle.updateMatrixWorld(true);
  }

  /** Igual que el provisional: `crouch` 1 = agachado → 0 = de pie; `peek` = se asoma; `tap` = mano izquierda al casco. */
  pose(crouch: number, peek: number, tap: number, t = 0) {
    const b = this.B, c = crouch;
    const L = (a: number, z: number, k: number) => a + (z - a) * k;
    const W = (x: number, y: number, z: number) => this.group.localToWorld(new THREE.Vector3(x, y, z)); // punto del marco del comando → mundo
    this.rig.reset();
    this.group.updateMatrixWorld(true);
    this.right.set(1, 0, 0).transformDirection(this.group.matrixWorld);
    // 1) Cadera: baja al agacharse y sube un poco al asomarse
    const hipY = L(0.99, 0.56, c) + peek * 0.22 * c + Math.sin(t * 1.6) * 0.008;
    b.hips.position.copy(b.hips.parent!.worldToLocal(W(0, hipY, L(-0.03, 0.06, c))));
    b.hips.updateMatrixWorld(true);
    // 2) Tronco inclinado hacia delante (menos al asomarse); la cabeza compensa para mirar al frente
    const lean = c * (0.42 - 0.32 * peek);
    turnWorld(b.spine, this.right, -lean * 0.5);
    turnWorld(b.chest, this.right, -lean * 0.5);
    turnWorld(b.neck, this.right, lean * 0.6);
    turnWorld(b.head, this.right, lean * 0.3 - peek * 0.1 * c);
    if (tap > 0.85) turnWorld(b.head, new THREE.Vector3(0, 0, 1).transformDirection(this.group.matrixWorld), -(tap - 0.85) * 0.8);
    // 3) Piernas: el pie izquierdo plantado delante y la rodilla derecha en el suelo (de pie: los pies bajo la cadera)
    reach(b.leftleg, b.leftknee, b.leftankle, W(-0.12, 0.1, L(0.03, -0.38, c)), W(-0.12, 0.6, -2));
    reach(b.rightleg, b.rightknee, b.rightankle, W(0.12, L(0.1, 0.14, c), L(0.03, 0.42, c)), W(0.12, L(0.6, -0.3, c), -2));
    aimBone(b.leftankle, b.lefttoe, W(0, -0.35, -1).sub(W(0, 0, 0)));
    aimBone(b.rightankle, b.righttoe, W(0, L(-0.35, -0.9, c), L(-1, 0.4, c)).sub(W(0, 0, 0)));
    // 4) Bláster delante del pecho, algo bajado
    const chest = b.chest.getWorldPosition(this.v);
    const lc = this.group.worldToLocal(chest.clone());
    this.rifle.position.set(lc.x + RIFLE_HOLD.x, lc.y + RIFLE_HOLD.y, lc.z + RIFLE_HOLD.z);
    this.rifle.rotation.set(-L(RIFLE_HOLD.bajoDePie, RIFLE_HOLD.bajoAgachado, c) - lean * 0.3, 0, 0);
    this.rifle.updateMatrixWorld(true);
    // 5) Brazos: la derecha al mango; la izquierda a la empuñadura… o al casco (golpe a la radio)
    reach(b.rightarm, b.rightelbow, b.rightwrist, this.gripR.getWorldPosition(new THREE.Vector3()), W(0.55, 0.6, 0.3));
    const head = b.head.getWorldPosition(new THREE.Vector3());
    const lh = this.group.worldToLocal(head.clone());
    const helmet = W(lh.x - 0.2, lh.y + 0.08, lh.z - 0.02);
    const fore = this.gripL.getWorldPosition(new THREE.Vector3());
    reach(b.leftarm, b.leftelbow, b.leftwrist, fore.lerp(helmet, tap), L(0, 1, tap) > 0.5 ? W(-0.8, lh.y + 0.2, 0.2) : W(-0.55, 0.6, 0.3));
  }
}
