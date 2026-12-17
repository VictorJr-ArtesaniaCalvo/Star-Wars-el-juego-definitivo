import * as THREE from 'three';
import type { Settings } from '../core/Settings';
import { CommandoModel, trooperReady } from '../cinematic/actors';
import { getClip, loadTrooperClips } from '../anim/mixamo';
import { blasterModelData, detonatorModelData } from '../weapons/ViewModel';
import { BLASTER } from '../weapons/Blaster';
import { EQUIP_POSE, SQUAD_POSE_KEYS, isSquadKey, type PoseKey } from './equipPose';
import type { PoseTuner } from './PoseTuner';
import { ensureTrooper, ON_DEMAND_TROOPERS, releaseTrooper, setChosenTrooper, TROOPER_NAMES, tuneKind, type TrooperModel } from '../player/commandoModel';

// ============================================================================
//  MENÚ «EQUIPO» (desde la pantalla principal; nunca en la pausa)
// ============================================================================
// Menú fijo a la izquierda con cuatro apartados: PERSONAJE (el que se abre al entrar), ARMAS, ARROJADIZOS y REFUERZOS (los compañeros).
// En el centro se ve el modelo 3D de cada opción girando despacio sobre la imagen de la sala de clonación (de Víctor) con un círculo de luz tenue en el suelo; se pasa de una a otra con las flechas ‹ › o deslizando el dedo deprisa, y se gira el
// modelo arrastrando despacio. Las que aún no existen salen como silueta negra con un candado y «PRÓXIMAMENTE».
// De momento solo cambia algo de verdad el PERSONAJE (mi clon en las cinemáticas; en primera persona, en la fase 2). La elección se
// guarda en los ajustes. Todo se dibuja con el mismo dibujador del juego (no se crea otro: ahorra memoria).
// ============================================================================

export type EquipCat = 'armas' | 'arrojadizos' | 'personaje' | 'companeros';
/** Desde la sala de mando se entra por la ARMERÍA (armas, arrojadizos y mejoras, aún «Próximamente») o por las TAQUILLAS
 *  (personajes y refuerzos): cada una enseña solo sus apartados. */
export type EquipGroup = 'armeria' | 'taquillas';
const GROUPS: Record<EquipGroup, { title: string; cats: EquipCat[]; soon: string[] }> = {
  armeria: { title: 'ARMERÍA', cats: ['armas', 'arrojadizos'], soon: ['mejoras'] },
  taquillas: { title: 'TAQUILLAS', cats: ['personaje', 'companeros'], soon: [] },
};

const TITLES: Record<EquipCat, string> = { armas: 'ARMAS', arrojadizos: 'ARROJADIZOS', personaje: 'PERSONAJE', companeros: 'REFUERZOS' };
/** Tamaño del E-5 de los clones compañeros (REFUERZOS) respecto al normal: un 20 % más pequeño (Víctor). Sus manos van tal cual
 *  vienen de la animación (el arma sigue a la mano derecha; la izquierda no se lleva al arma): luego se verá cómo cuadrar el arma. */
const SQUAD_WEAPON_SCALE = 0.8;
/** Fondo (sala de clonación): dónde está el centro del pasillo en la imagen (0 = borde izquierdo, 1 = derecho; las luces del fondo,
 *  en el píxel 708 de 1200; los modelos se ponen ahí, Víctor 2026-12-15), su forma (ancho / alto) y cuántos píxeles más abajo del
 *  centro del hueco se ponen los modelos (Víctor: quedaban un poco altos). */
const EQUIP_FONDO = { pasillo: 0.59, forma: 1200 / 510, bajar: 16 };

/** Sitio que se deja abajo para EQUIPAR y los puntos (px): el modelo se coloca entre el título y eso. */
const EQUIP_FILL = { abajo: 76 };
/** Cuánto más grande se ve cada apartado que antes (1 = como antes; Víctor pidió al menos un 50 % más en personajes, armas y
 *  refuerzos). Nunca más de lo que cabe entre el título y EQUIPAR. */
const EQUIP_ZOOM: Record<EquipCat, number> = { personaje: 1.55, armas: 1.32, arrojadizos: 0.69, companeros: 1.5 }; // arrojadizos: un 40 % más pequeños que con 1,15; armas: un 15 % más pequeñas que con 1,55 (Víctor)

/** Animación de reposo de los personajes en esta pantalla (Mixamo, de Víctor). */
const MENU_IDLE = 'Rifle_Idle_2';

/** Barras del arma (0..1). De momento, solo para ver: se ajustarán con el sistema de mejoras. */
export const WEAPON_STATS = {
  dano: BLASTER.damage / 50,
  cadencia: BLASTER.fireRate / 10,
  calor: Math.min(1, (BLASTER.heatPerShot * BLASTER.fireRate) / 0.6), // lo deprisa que se calienta disparando sin parar
};

interface Item {
  name: string;
  locked: boolean;
  obj: THREE.Object3D;
  /** Valor que se guarda al equiparlo (solo el personaje, de momento). */
  id?: TrooperModel;
  stats?: typeof WEAPON_STATS;
  /** Clones animados (reposo de Mixamo), con un desfase para que no se muevan igual. */
  /** `freeHands`: las manos tal cual vienen de la animación (la izquierda no se lleva al arma). */
  /** `tweak`: con los retoques de postura de ese personaje o clon de la escuadra (EQUIP_POSE; los bloqueados no tienen). */
  rigs?: Array<{ m: CommandoModel; phase: number; clip?: string; freeHands?: boolean; tweak?: PoseKey }>;
  /** Personaje que aún no se ha descargado: se descarga al verlo (y entonces se rehace el apartado). */
  loading?: TrooperModel;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SIL = new THREE.MeshBasicMaterial({ color: 0x000000 });

/** Pone en negro todo un modelo (opciones bloqueadas). */
function silhouette(o: THREE.Object3D) {
  o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.material = SIL; m.castShadow = false; } });
}

/** Textura de un degradado redondo (círculo de luz del suelo y resplandor del fondo). */
function radial(stops: Array<[number, string]>) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [k, col] of stops) gr.addColorStop(k, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class EquipMenu {
  /** ¿Se está viendo un apartado (con modelos 3D)? Entonces el juego dibuja esta escena en vez de la partida. */
  get rendering() { return !this.screen.hidden; }

  private screen = $('equipScreen');
  private center = $('equipCenter');
  private stage = $('equipStage');
  private lock = $('equipLock');
  private nameEl = $('equipName');
  private statsEl = $('equipStats');
  private btn = $<HTMLButtonElement>('equipBtn');
  private dots = $('equipDots');
  private title = $('equipTitle');
  private action = $('equipAction');

  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 60);
  private turn = new THREE.Group(); // gira (sola, o con el dedo)
  private floor: THREE.Mesh;
  private glow: THREE.Sprite;
  private cat: EquipCat = 'armas';
  private items: Item[] = [];
  private index = 0;
  private yaw = 0.5;
  private spinPause = 0; // tras girarlo con el dedo, espera un poco antes de volver a girar solo
  private t = 0;
  private slide = 0; // entrada de la opción nueva (de −1/1 a 0)
  private frame = { tall: 2, w: 1, y: 1, lift: 0 };
  /** Panel de pruebas para retocar la postura de los personajes (modo de pruebas). */
  // (se carga la primera vez que se abre: quien no entra en el modo de pruebas no lo descarga)
  private poseTuner?: PoseTuner;
  private async loadPoseTuner() {
    if (!this.poseTuner) {
      const { PoseTuner } = await import('./PoseTuner');
      this.poseTuner ??= new PoseTuner({
        setKind: (k) => this.showKind(k),
        view: (yaw) => { this.holdYaw = yaw !== null; if (yaw !== null) this.yaw = yaw; },
        hasPart: (k, bone) => !!this.items.flatMap((i) => i.rigs ?? []).find((r) => r.tweak === k)?.m.debugBones[bone],
        close: () => this.stopPosing(),
      });
    }
    return this.poseTuner;
  }
  private holdYaw = false;

  constructor(private settings: Settings, private onClose: () => void) {
    // fondo: la sala de los tanques de clonación (imagen de Víctor, `public/equipo-fondo.jpg`); se carga al abrir EQUIPO
    this.scene.background = new THREE.Color(0x000000);
    // luz blanca y azulada (como la de los tanques; antes anaranjada): ambiente suave, una principal desde delante y arriba y otra
    // por detrás que perfila las formas
    this.scene.add(new THREE.HemisphereLight(0xeef5ff, 0x0b1218, 1.1));
    const key = new THREE.DirectionalLight(0xf4f9ff, 2.3);
    key.position.set(1.5, 3, 3);
    const rim = new THREE.DirectionalLight(0x9fdcff, 1.8);
    rim.position.set(-2, 2.5, -3);
    this.scene.add(key, rim);
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({
      // círculo de luz del suelo, blanco azulado y tenue (Víctor: que no se vea tanto)
      map: radial([[0, 'rgba(215,240,255,0.26)'], [0.45, 'rgba(150,210,245,0.09)'], [1, 'rgba(120,200,240,0)']]), transparent: true, depthWrite: false,
    }));
    this.floor.rotation.x = -Math.PI / 2;
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radial([[0, 'rgba(170,225,255,0.22)'], [0.5, 'rgba(80,150,190,0.08)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false,
    }));
    this.scene.add(this.floor, this.glow, this.turn);

    $('btnEquipBack').addEventListener('click', () => this.close());
    document.querySelectorAll<HTMLButtonElement>('#equipNav [data-cat]').forEach((b) => b.addEventListener('click', () => this.openCat(b.dataset.cat as EquipCat)));
    $('equipPrev').addEventListener('click', () => this.go(-1));
    $('equipNext').addEventListener('click', () => this.go(1));
    this.btn.addEventListener('click', () => this.equip());
    window.addEventListener('keydown', (e) => {
      if (!this.rendering) return;
      if (e.key === 'ArrowLeft') this.go(-1);
      else if (e.key === 'ArrowRight') this.go(1);
      else if (e.key === 'Escape') this.close();
    });
    // arrastrar despacio = girar el modelo; deslizar deprisa = pasar a la siguiente
    let down: { x: number; t: number; yaw: number } | null = null;
    this.stage.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('button')) return; down = { x: e.clientX, t: performance.now(), yaw: this.yaw }; this.stage.setPointerCapture(e.pointerId); });
    this.stage.addEventListener('pointermove', (e) => {
      if (!down) return;
      this.yaw = down.yaw + (e.clientX - down.x) * 0.012;
      this.spinPause = 2.5;
    });
    const up = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - down.x, dt = performance.now() - down.t;
      if (dt < 300 && Math.abs(dx) > 50) { this.yaw = down.yaw; this.go(dx < 0 ? 1 : -1); }
      down = null;
    };
    this.stage.addEventListener('pointerup', up);
    this.stage.addEventListener('pointercancel', up);
  }

  /** Abre la Armería (por ARMAS) o las Taquillas (por PERSONAJE). */
  open(group: EquipGroup = 'taquillas') {
    const g = GROUPS[group];
    this.screen.hidden = false;
    document.querySelector<HTMLElement>('#equipNav .equipNavTitle')!.textContent = g.title;
    document.querySelectorAll<HTMLButtonElement>('#equipNav [data-cat]').forEach((b) => (b.hidden = !g.cats.includes(b.dataset.cat as EquipCat)));
    document.querySelectorAll<HTMLButtonElement>('#equipNav [data-soon]').forEach((b) => (b.hidden = !g.soon.includes(b.dataset.soon!)));
    this.openCat(g.cats[0]);
  }

  /**
   * Descarga un personaje de los que no se cargan al empezar (Guardia, Wolffe, 104.ª: solo al verlo aquí, para no gastar memoria con
   * los que no se miran). Al llegar, rehace PERSONAJE sin mover lo que se está viendo. Si EQUIPO ya se cerró y no es el elegido, se borra.
   */
  private fetching = new Set<TrooperModel>();
  private fetchTrooper(id: TrooperModel) {
    if (this.fetching.has(id)) return; // (ya se está descargando)
    this.fetching.add(id);
    void ensureTrooper(id, import.meta.env.BASE_URL, loadTrooperClips).then((ok) => {
      this.fetching.delete(id);
      if (this.screen.hidden) { releaseTrooper(id); return; }
      if (this.cat !== 'personaje') return;
      const cur = this.items[this.index];
      if (!ok) { if (cur?.loading === id) this.btn.textContent = 'NO DISPONIBLE'; return; }
      const seen = cur?.id ?? this.equippedCharacter();
      const posing = this.poseTuner?.open;
      const yaw = this.yaw;
      this.openCat('personaje');
      const n = this.items.findIndex((x) => x.id === seen);
      if (n >= 0 && n !== this.index) { this.index = n; this.show(0); }
      this.slide = 0;
      this.yaw = yaw;
      if (posing) this.poseTuner!.setKind(tuneKind(this.items[this.index]?.id ?? 'commando'));
    });
  }

  /** Modo de pruebas: abre EQUIPO por PERSONAJE con el panel para retocar la postura (el del personaje elegido). */
  openPoseTuner() {
    this.open('taquillas');
    this.screen.classList.add('posing');
    this.holdYaw = true;
    this.yaw = 0;
    void this.loadPoseTuner().then((t) => t.show(tuneKind(this.items[this.index]?.id ?? 'commando')));
  }

  private stopPosing() {
    this.poseTuner?.hide();
    this.screen.classList.remove('posing');
    this.holdYaw = false;
  }

  /** Enseña a ese personaje o a la escuadra de refuerzos (panel de postura). */
  private showKind(k: PoseKey) {
    if (isSquadKey(k)) {
      if (this.cat !== 'companeros') this.openCat('companeros');
      if (this.index !== 0) { this.index = 0; this.show(0); }
      return;
    }
    if (this.cat !== 'personaje') this.openCat('personaje');
    if (this.items[this.index]?.id && tuneKind(this.items[this.index].id!) === k) return; // (ya se ve uno con esos ajustes: Wolffe, 104.ª)
    const i = this.items.findIndex((x) => x.id === k);
    if (i >= 0 && i !== this.index) { this.index = i; this.show(0); }
  }

  close() {
    this.stopPosing();
    this.clearItems();
    this.screen.hidden = true;
    // en la partida solo queda en la memoria el personaje elegido: los demás que se han mirado se borran (si vuelven a hacer falta,
    // se descargan otra vez del almacén de la app)
    for (const k of ON_DEMAND_TROOPERS) releaseTrooper(k);
    this.onClose();
  }

  private openCat(cat: EquipCat) {
    this.cat = cat;
    this.clearItems();
    this.items = this.build(cat);
    this.index = cat === 'personaje' ? Math.max(0, this.items.findIndex((i) => i.id === this.equippedCharacter())) : 0;
    this.measure();
    this.yaw = cat === 'companeros' ? 0 : 0.35; // los refuerzos empiezan tal cual el dibujo; el resto, algo girados
    $('equipTitle').textContent = TITLES[cat];
    document.querySelectorAll<HTMLButtonElement>('#equipNav [data-cat]').forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
    this.show(0);
    // con el panel de postura abierto, pasa a ajustar lo que se ve
    const pt = this.poseTuner;
    if (pt?.open) {
      const cur = pt.current;
      if (cat === 'companeros' && !isSquadKey(cur)) pt.setKind('refuerzo1');
      else if (cat === 'personaje' && isSquadKey(cur)) pt.setKind(tuneKind(this.items[this.index]?.id ?? 'commando'));
    }
  }

  private equippedCharacter(): TrooperModel { const c = this.settings.data.character; return c === 'clone' || ON_DEMAND_TROOPERS.includes(c) ? c : 'commando'; }

  /** Las opciones de cada apartado (la primera o las primeras disponibles; el resto, siluetas bloqueadas). */
  private build(cat: EquipCat): Item[] {
    const out: Item[] = [];
    if (cat === 'armas') {
      const make = (locked: boolean): THREE.Object3D => {
        const bm = blasterModelData();
        const g = new THREE.Group();
        if (bm) {
          const mat = new THREE.MeshLambertMaterial({ map: bm.map, color: 0xffffff });
          if (bm.map) mat.color.setScalar(bm.bright * 0.8);
          const mesh = new THREE.Mesh(bm.geo, mat);
          mesh.rotation.y = Math.PI / 2; // de lado, el cañón a la derecha
          g.add(mesh);
        } else g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.8), new THREE.MeshLambertMaterial({ color: 0x3b3f45 })));
        if (locked) silhouette(g);
        return g;
      };
      out.push({ name: 'DC-17m', locked: false, obj: make(false), stats: WEAPON_STATS });
      out.push({ name: '???', locked: true, obj: make(true) }, { name: '???', locked: true, obj: make(true) });
    } else if (cat === 'arrojadizos') {
      const make = (locked: boolean): THREE.Object3D => {
        const src = detonatorModelData();
        const g = new THREE.Group();
        if (src) { const d = src.clone(); d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.setScalar(1); g.add(d); }
        else g.add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshLambertMaterial({ color: 0x8a8a86 })));
        if (locked) silhouette(g);
        return g;
      };
      out.push({ name: 'Detonador térmico', locked: false, obj: make(false) });
      out.push({ name: '???', locked: true, obj: make(true) }, { name: '???', locked: true, obj: make(true) });
    } else if (cat === 'personaje') {
      const one = (kind: TrooperModel, locked: boolean, phase: number): Item['rigs'] => {
        if (!trooperReady(kind)) return [];
        const m = new CommandoModel(1.85, kind, 'dc17m');
        const ref = getClip('Crouch_Rapid_Fire', kind);
        if (ref) m.calibrateGrip(ref, 0);
        m.group.rotation.y = Math.PI; // de cara a la cámara
        if (locked) silhouette(m.group);
        return [{ m, phase, freeHands: true, tweak: locked ? undefined : tuneKind(kind) }]; // manos tal cual la animación (Víctor), con los retoques de postura
      };
      const item = (name: string, kind: TrooperModel, locked: boolean, phase: number, id?: TrooperModel): Item => {
        const rigs = one(kind, locked, phase)!;
        const g = new THREE.Group();
        for (const r of rigs) g.add(r.m.group);
        return { name, locked, obj: g, rigs, id };
      };
      out.push(item(TROOPER_NAMES.commando, 'commando', false, 0, 'commando'));
      if (trooperReady('clone')) out.push(item(TROOPER_NAMES.clone, 'clone', false, 1.3, 'clone'));
      // Guardia de Coruscant, Comandante Wolffe y soldado de la 104.ª (Víctor, 2026-12-16): se descargan al verlos
      ON_DEMAND_TROOPERS.forEach((k, i) => {
        if (trooperReady(k)) out.push(item(TROOPER_NAMES[k], k, false, 2.1 + i * 0.9, k));
        else out.push({ name: TROOPER_NAMES[k], locked: false, obj: new THREE.Group(), id: k, loading: k });
      });
      out.push(item('???', 'commando', true, 3.4));
    } else {
      // escuadra de tres clones normales con el E-5 de antes, colocados como en el dibujo de Víctor (vista desde arriba, la cámara abajo):
      // uno detrás a la izquierda mirando a la izquierda, uno delante mirando a la cámara y uno a la derecha mirando adelante-derecha;
      // cada uno con su animación. [x, z (+ = hacia la cámara), hacia dónde mira (x, z), animación]
      const SQUAD: Array<[number, number, number, number, string]> = [
        [-0.67, -0.41, -1, 0, 'Rifle_Idle_3'],
        [-0.36, 0.9, -0.4, 1, 'Idle_Crouching_Aiming'],
        [0.72, 0.27, 0.8, 1, 'Rifle_Idle_2'],
      ];
      const squad = (locked: boolean, seed: number): Item => {
        const g = new THREE.Group();
        const rigs: NonNullable<Item['rigs']> = [];
        if (trooperReady('clone')) {
          const ref = getClip('Crouch_Rapid_Fire', 'clone');
          SQUAD.forEach(([x, z, dx, dz, clip], i) => {
            const m = new CommandoModel(1.85, 'clone', 'e5', SQUAD_WEAPON_SCALE);
            if (ref) m.calibrateGrip(ref, 0);
            m.group.position.set(x, 0, z);
            m.group.rotation.y = Math.atan2(-dx, -dz); // el modelo mira a −z
            if (locked) silhouette(m.group);
            g.add(m.group);
            rigs.push({ m, phase: seed + i * 1.7, clip, freeHands: true, tweak: locked ? undefined : SQUAD_POSE_KEYS[i] });
          });
        }
        return { name: locked ? '???' : 'Escuadra de clones', locked, obj: g, rigs };
      };
      out.push(squad(false, 0), squad(true, 5), squad(true, 9));
    }
    return out;
  }

  /** Encuadre del apartado: el mismo para todas sus opciones (así no «salta» al pasar de una a otra). */
  private measure() {
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    let h = 0, w = 0;
    for (const it of this.items) {
      this.pose(it, 0);
      it.obj.updateMatrixWorld(true);
      box.setFromObject(it.obj, true).getSize(size);
      h = Math.max(h, size.y);
      w = Math.max(w, size.x, size.z);
    }
    const small = this.cat === 'armas' || this.cat === 'arrojadizos';
    // armas y granadas flotan sobre el círculo de luz; los clones están de pie en él
    for (const it of this.items) {
      box.setFromObject(it.obj, true);
      const c = box.getCenter(new THREE.Vector3());
      it.obj.position.x -= c.x;
      it.obj.position.z -= c.z;
      if (small) it.obj.position.y -= c.y;
    }
    const lift = small ? Math.max(h, w) * 0.42 : 0;
    const tall = small ? Math.max(h, w * 0.55) : h;
    // un poco de aire por arriba para el candado y «PRÓXIMAMENTE» (la distancia se calcula al dibujar: depende del hueco del centro)
    this.frame = { tall, w, y: small ? lift * 1.15 : h * 0.6, lift };
    const big = Math.max(h, w);
    this.floor.scale.setScalar(Math.max(w, small ? big : 1) * (small ? 0.75 : 0.85));
    this.glow.scale.setScalar(big * 3.2);
    this.glow.position.set(0, small ? lift : h * 0.52, -big * 0.9); // resplandor detrás: así se ven también las siluetas negras
  }

  /** Postura de reposo animada de los clones. */
  private pose(it: Item, t: number) {
    if (!it.rigs) return;
    for (const r of it.rigs) {
      const clip = getClip(r.clip ?? MENU_IDLE, r.m.kind) ?? getClip('Rifle_Idle', r.m.kind);
      if (clip) r.m.animate(clip, t + r.phase, true, r.freeHands ? 0 : 1, r.tweak ? EQUIP_POSE[r.tweak] : undefined);
    }
  }

  private go(d: number) {
    if (this.items.length < 2) return;
    this.index = (this.index + d + this.items.length) % this.items.length;
    this.show(d);
  }

  /** Enseña la opción actual (entra desde el lado `from`). */
  private show(from: number) {
    this.turn.clear();
    const it = this.items[this.index];
    this.turn.add(it.obj);
    this.slide = from;
    this.nameEl.textContent = it.locked ? '???' : it.name;
    if (this.poseTuner?.open && it.id) this.poseTuner.setKind(tuneKind(it.id)); // con las flechas se ajusta al que se ve (Wolffe y el de la 104.ª, con los del guardia)
    this.lock.hidden = !it.locked;
    // barras del arma
    this.statsEl.hidden = !it.stats;
    if (it.stats) {
      const set = (id: string, v: number) => (($(id).firstElementChild as HTMLElement).style.width = `${Math.round(v * 100)}%`);
      set('statDano', it.stats.dano); set('statCadencia', it.stats.cadencia); set('statCalor', it.stats.calor);
    }
    // botón: EQUIPAR / EQUIPADO (las bloqueadas no tienen)
    const equipped = it.id ? it.id === this.equippedCharacter() : this.index === 0;
    this.btn.style.visibility = it.locked ? 'hidden' : ''; // (sigue ocupando su sitio: las flechas no se mueven)
    this.btn.textContent = equipped ? 'EQUIPADO' : 'EQUIPAR';
    this.btn.classList.toggle('done', equipped);
    this.btn.disabled = equipped;
    if (it.loading) {
      // aún no está: se descarga ahora (se puede equipar en cuanto llegue)
      this.btn.textContent = 'CARGANDO…';
      this.btn.disabled = true;
      this.fetchTrooper(it.loading);
    }
    this.dots.innerHTML = this.items.map((x, i) => `<i class="${i === this.index ? 'on' : ''}${x.locked ? ' lk' : ''}"></i>`).join('');
  }

  private equip() {
    const it = this.items[this.index];
    if (it.locked || !it.id || it.loading) return;
    this.settings.set({ character: it.id });
    setChosenTrooper(it.id);
    this.show(0);
  }

  private clearItems() {
    this.turn.clear();
    this.items = []; // las formas y texturas son las del juego (compartidas): no se borran
  }

  /** Cada imagen, mientras se ve un apartado: gira el modelo, anima los clones y lo dibuja. */
  private bg?: THREE.Texture;
  /** Dónde se ve el modelo (px desde la izquierda). */
  private modelX = 0;
  /**
   * Fondo de la sala de clonación: llena la pantalla sin deformarse (centrado; se recorta lo que sobra por los lados o por arriba y
   * abajo). Devuelve dónde cae el centro del pasillo en la pantalla (de 0 a 1 de ancho): ahí se pone el modelo.
   */
  private fitBackground(aspect: number) {
    if (!this.bg) {
      this.bg = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}equipo-fondo.jpg`, (t) => { this.scene.background = t; });
      this.bg.colorSpace = THREE.SRGBColorSpace;
    }
    const img = this.bg.image as HTMLImageElement | undefined;
    const ia = img?.width ? img.width / img.height : EQUIP_FONDO.forma;
    const vw = Math.min(1, aspect / ia), vh = Math.min(1, ia / aspect);
    this.bg.repeat.set(vw, vh);
    this.bg.offset.set((1 - vw) / 2, (1 - vh) / 2);
    return (EQUIP_FONDO.pasillo - (1 - vw) / 2) / vw;
  }

  render(renderer: THREE.WebGLRenderer, dt: number) {
    this.t += dt;
    if (this.holdYaw) { /* quieto en la vista elegida en el panel de postura (se puede girar con el dedo) */ }
    else if (this.spinPause > 0) this.spinPause -= dt; else this.yaw += dt * 0.35;
    this.slide *= Math.max(0, 1 - dt * 9);
    if (Math.abs(this.slide) < 0.002) this.slide = 0;
    const it = this.items[this.index];
    if (it) this.pose(it, this.t);
    const small = this.cat === 'armas' || this.cat === 'arrojadizos';
    this.turn.rotation.y = this.yaw;
    // hueco del centro (entre el menú de la izquierda y la columna de la derecha, y entre el título y EQUIPAR): el modelo se ve
    // EQUIP_ZOOM veces más grande que antes, sin salirse del hueco, y centrado en él
    const canvas = renderer.domElement;
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    const box = this.center.getBoundingClientRect();
    const top = this.title.getBoundingClientRect().bottom + 4, bottom = h - EQUIP_FILL.abajo; // (fijo: no salta si EQUIPAR se esconde)
    const areaH = Math.max(80, bottom - top);
    const cw = Math.max(120, box.width - 100); // (la medida de antes, con las flechas a los lados: con ella se calculó EQUIP_ZOOM)
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const before = Math.max((this.frame.tall * 2.05) / (2 * tanV), (this.frame.w * 1.2) / (2 * tanV * (cw / h))) + this.frame.w * 0.35; // la de antes
    let dist = before / EQUIP_ZOOM[this.cat];
    // centrado en el pasillo del fondo: que no se meta en el menú de la izquierda ni en la columna de la derecha (nombre y barras)
    const modelX = this.fitBackground(w / h) * w;
    const half = Math.max(60, Math.min(modelX - box.left, box.right - modelX));
    dist = Math.max(dist, (this.frame.w * 1.05) / (2 * tanV * ((2 * half) / h)));
    const lift = small ? this.frame.lift + Math.sin(this.t * 1.4) * this.frame.lift * 0.04 : 0;
    // lo que ocupa el modelo (de los pies, o de abajo del objeto, a lo más alto; y su anchura al girar)
    const r = this.frame.w * (this.cat === 'personaje' ? 0.22 : 0.5); // (un personaje solo: sus pies quedan cerca del centro)
    const y0 = small ? this.frame.lift - this.frame.tall / 2 : 0, y1 = small ? this.frame.lift + this.frame.tall / 2 : this.frame.tall;
    this.camera.aspect = w / h;
    this.camera.clearViewOffset();
    let lo = 0, hi = 0;
    const _p = new THREE.Vector3();
    for (let k = 0; k < 3; k++) {
      // cámara: un poco por encima, mirando al modelo
      this.camera.position.set(0, this.frame.y + dist * 0.16, dist);
      this.camera.lookAt(0, this.frame.y, 0);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      lo = Infinity; hi = -Infinity;
      for (const y of [y0, y1]) for (const z of [-r, r]) { const v = _p.set(0, y, z).project(this.camera).y; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const px = ((hi - lo) / 2) * h;
      if (px <= areaH) break;
      dist *= px / areaH; // no cabe: se aleja lo justo
    }
    this.turn.position.set(this.slide * dist * 0.6, lift, 0);
    // la imagen se corre para que el modelo quede en el centro del pasillo del fondo (a lo ancho) y en el hueco, algo más abajo
    // del centro (a lo alto)
    if (Math.abs(modelX - this.modelX) > 0.5) { this.modelX = modelX; this.action.style.left = `${modelX - box.left}px`; } // los puntos, EQUIPAR y las flechas, debajo del modelo
    const modelY = ((1 - (lo + hi) / 2) / 2) * h;
    this.camera.setViewOffset(w, h, w / 2 - modelX, modelY - (top + bottom) / 2 - EQUIP_FONDO.bajar, w, h);
    this.camera.updateProjectionMatrix();
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
    // «PRÓXIMAMENTE» con el candado, flotando sobre el centro de la silueta (encima ya no hay sitio: el modelo llena el hueco)
    if (it?.locked) {
      const bb = new THREE.Box3().setFromObject(this.turn, true);
      const p = bb.getCenter(new THREE.Vector3()).project(this.camera);
      this.lock.style.left = `${((p.x + 1) / 2) * w}px`;
      this.lock.style.top = `${((1 - p.y) / 2) * h}px`;
    }
  }
}
