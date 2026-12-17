import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import { CineSounds } from '../audio/CineSounds';
import { Voices } from '../audio/Voices';
import type { Effects } from '../weapons/Effects';
import { CommandoModel, PLAYER_CLIPS } from './actors';
import type { B1Bones } from '../enemies/B1Rig';
import type { DekaBones } from '../enemies/DroidekaRig';
import { groundHeight } from '../world/zone';
import { commandoModelReady } from '../player/commandoModel';
import { getClip, type BakedClip } from '../anim/mixamo';
import { SALIDA2, TOMAS2, VOCES2, type Evento2, type Toma2 } from './script2';
import { arena2, clamp01, smooth } from './arenaCineUtil';
import { animateShot, buildArenaActors } from './arenaShots';
import { flushImpacts } from './arenaCineFx';
import { setArenaGate } from '../world/arena/ArenaModel';

// ============================================================================
//  CINEMÁTICA DE PASO A LA ARENA: reproductor
// ============================================================================
// Sigue el guion de script2.ts segundo a segundo: cámaras, actores (comando con las animaciones de Mixamo, cañonera, droides B1,
// droidekas), disparos, polvo, sonidos, voces con subtítulos, y lo que va encima de la imagen (barras, fundidos, textos, omitir).
// Usa la misma pantalla que la cinemática inicial (#cine) y la cortinilla de la pantalla de inicio para pasar del cañón a la arena.
// Mientras se ve el cañón, la arena se va montando escondida, a trozos (deps.prepStep); con la pantalla en negro de la cortinilla
// se cambia una por otra (deps.swap).
// Repartido en tres archivos: este (empezar, omitir, acabar, el bucle y lo que va encima de la imagen), arenaShots.ts (los actores
// y lo que pasa en cada toma: cámaras y posturas) y arenaCineFx.ts (disparos, cañonera y su sonido, polvo y haces de luz de la arena).
// ============================================================================

const $ = (id: string) => document.getElementById(id)!;
const SKIP_FADE = 0.35;

export interface ArenaCineDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  audio: AudioEngine;
  effects: Effects;
  /** Pasa la cortinilla negra; con la pantalla en negro llama a `covered`. */
  wipe: (covered: () => void) => void;
  /** Avanza la preparación de la arena (máximo `budgetMs` ms); devuelve true cuando está lista. */
  prepStep: (budgetMs: number) => boolean;
  /** Cambia el cañón por la arena (acaba de prepararla si hace falta). */
  swap: () => void;
  /** Fin (o se ha omitido): dónde queda el comando, para empezar a jugar desde ahí. */
  onEnd: (at: { x: number; z: number; yaw: number }) => void;
  /** Fin de una vista previa (modo de pruebas: una sola toma; el juego vuelve a donde estaba). */
  onPreviewEnd: () => void;
}

interface Scheduled { at: number; fire: () => void }
interface Sub { from: number; to: number; quien: string; texto: string }
export interface Pending { at: number; p: THREE.Vector3; d: THREE.Vector3; kind: 'ground' | 'droid' | 'enemy' }
export interface B1Actor { mesh: THREE.SkinnedMesh; bones: B1Bones; x: number; z: number; yaw: number; phase: number }
export interface DekaActor { mesh: THREE.SkinnedMesh; bones: DekaBones; shield: THREE.Mesh; shieldR: number }

export class ArenaCinematic {
  // Lo que no lleva «private» lo usan también arenaShots.ts y arenaCineFx.ts (son partes de esta misma cinemática);
  // desde el resto del juego solo se usa lo de siempre (start, skip, hold, update, voices, shotId, debug…).
  active = false;
  readonly voices = new Voices();
  sounds = new CineSounds();
  starts: number[] = [];
  private total = 0;
  t = 0;
  shot = -1;
  private queue: Scheduled[] = [];
  private qi = 0;
  private subs: Sub[] = [];
  private subShown = -1;
  impulse = 0;
  private skipT = -1;
  private held = false;
  private swapped = false;
  private wiping = false;
  private musicOn = false;
  shieldsAt = -1;
  pending: Pending[] = [];
  nextDroidShot = 0;
  nextOwnShot = 0;
  burst = 0;
  stepPhase = 0;
  lastShipDist = -1;
  flybyOn = false;
  flybyAt = 0;
  endAt = { x: 0, z: 0, yaw: 0 };
  /** Vista previa del modo de pruebas: solo una toma, sin pasar a la arena ni cambiar la música. */
  private preview = false;
  private previewEnd = 0;

  // actores (se crean al empezar y se quitan al acabar)
  root: THREE.Group | null = null;
  ship: THREE.Group | null = null;
  cmd: CommandoModel | null = null;
  /** Soldado Clon Fase 1 que combate al lado (tomas 2 a 4) y su caja; null si su modelo no cargó. */
  ally: CommandoModel | null = null;
  allyCrate: THREE.Object3D | null = null;
  nextAllyShot = 0;
  allyBurst = 0;
  canyonB1: B1Actor[] = [];
  arenaB1: B1Actor[] = [];
  dekas: DekaActor[] = [];
  arenaFx: THREE.Group | null = null;
  dust: THREE.Points | null = null;
  clips: Record<'run' | 'stop' | 'crouch' | 'kneel' | 'idle' | 'aim' | 'gunplay', BakedClip> | null = null;
  path: THREE.Vector3[] = [];
  pathLen: number[] = [];
  runStart = 0;
  stopShift = new THREE.Vector3();

  // pantalla
  private rootEl = $('cine');
  private fadeEl = $('cineFade');
  private titleEl = $('cineTitle');
  private locEl = $('cineLoc');
  private subEl = $('cineSub');
  private subWho = $('cineWho');
  private subText = $('cineText');
  private skipBtn = $('btnSkip');
  private outroTimer = 0;

  v1 = new THREE.Vector3();
  v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  up = new THREE.Vector3(0, 1, 0);

  constructor(readonly d: ArenaCineDeps) {
    let acc = 0;
    for (const s of TOMAS2) { this.starts.push(acc); acc += s.duracion; }
    this.total = acc;
    this.skipBtn.addEventListener('click', (e) => { e.stopPropagation(); if (this.active) this.skip(); });
    window.addEventListener('keydown', (e) => { if (this.active && (e.code === 'Enter' || e.code === 'NumpadEnter')) this.skip(); });
  }

  /** Archivos de voz de esta cinemática. */
  static voiceIds() { return VOCES2; }

  /** ¿Se puede poner? (hace falta el modelo del comando y sus animaciones; si no, el juego hace el fundido de siempre). */
  static ready() {
    return commandoModelReady() && PLAYER_CLIPS.every((n) => !!getClip(n));
  }

  /** Primera toma que ya es en la arena (las de antes necesitan el cañón). */
  static arenaShot() { return TOMAS2.findIndex((s) => s.id === 'tunel'); }

  get duration() { return this.total; }
  /** ¿Ya se ha pasado a la arena? */
  get inArena() { return this.swapped; }

  // ---------- Empezar, omitir, acabar ----------
  /** Empieza (desde la toma `from`; las demás sirven para revisar una toma en el modo de pruebas). */
  start(from = 0, opts: { preview?: boolean } = {}) {
    if (!this.root) buildArenaActors(this);
    from = Math.max(0, Math.min(TOMAS2.length - 1, from));
    this.preview = !!opts.preview;
    this.previewEnd = this.starts[from] + TOMAS2[from].duracion;
    this.active = true;
    this.held = false;
    this.t = this.starts[from];
    this.shot = -1;
    this.skipT = -1;
    this.impulse = 0;
    this.subs = [];
    this.subShown = -1;
    this.pending = [];
    this.wiping = false;
    this.musicOn = false;
    this.shieldsAt = -1;
    this.lastShipDist = -1;
    this.flybyOn = false;
    // revisar desde una toma de la arena: se pasa ya
    const arenaFrom = TOMAS2.findIndex((s) => s.id === 'tunel');
    if (from >= arenaFrom && !this.swapped) this.doSwap();
    // eventos y diálogos ordenados por tiempo (los de antes del punto de inicio se saltan)
    this.queue = [];
    TOMAS2.forEach((s, i) => {
      const t0 = this.starts[i];
      for (const e of s.eventos ?? []) this.queue.push({ at: t0 + e.en, fire: () => this.event(e) });
      for (const dl of s.dialogos ?? []) {
        this.queue.push({
          at: t0 + dl.en,
          fire: () => {
            const dur = this.voices.say(dl.voz, dl.filtro, dl.dura);
            this.subs.push({ from: this.t, to: this.t + dur + 0.2, quien: dl.quien, texto: dl.texto });
          },
        });
      }
    });
    this.queue.sort((a, b) => a.at - b.at);
    this.qi = this.queue.findIndex((q) => q.at >= this.t);
    if (this.qi < 0) this.qi = this.queue.length;
    // pantalla: negro, barras, botón de omitir
    clearTimeout(this.outroTimer);
    this.rootEl.hidden = false;
    this.rootEl.classList.remove('outro');
    this.rootEl.classList.add('on');
    this.fadeEl.style.transition = '';
    this.fadeEl.style.opacity = '1';
    this.titleEl.style.opacity = '0';
    this.locEl.style.opacity = '0';
    this.subEl.classList.remove('show');
    this.skipBtn.hidden = false;
    this.d.camera.near = 0.05;
    this.d.camera.updateProjectionMatrix();
    // la música de la arena empieza con la cinemática (la del cañón se apaga antes, poco a poco); en la vista previa no se toca
    if (!this.preview) this.d.audio.fadeOutGameMusic(0.9);
    this.musicOn = this.preview;
    if (!this.swapped) this.sounds.startEngine(0.0001, 0.2);
    // prepara de una vez los sombreadores de lo que va a salir (evita tirones al cambiar de toma)
    for (const o of this.root!.children) o.visible = true;
    this.d.renderer.compile(this.d.scene, this.d.camera);
    this.hideAll();
    this.update(0);
  }

  skip() {
    if (!this.active || this.skipT >= 0) return;
    this.skipT = 0;
    this.skipBtn.hidden = true;
    this.voices.stopAll();
    this.sounds.stopAll();
  }

  hold(on: boolean) { this.held = on; }

  private doSwap() {
    if (this.swapped) return;
    this.swapped = true;
    this.d.swap();
    setArenaGate(1); // arena nueva: la reja del arco grande, subida para que entre corriendo por el túnel
    this.d.effects.clear();
    // con la pantalla en negro se salta al principio de la toma del túnel (así todo cuadra aunque el móvil vaya lento)
    const tunnelAt = this.starts[TOMAS2.findIndex((q) => q.id === 'tunel')];
    if (this.active && this.t < tunnelAt) this.t = tunnelAt;
    this.pending = [];
    this.sounds.stopEngine(0.2);
  }

  private finish() {
    if (!this.active) return;
    this.active = false;
    if (!this.swapped) this.doSwap();
    setArenaGate(0); // y bajada al empezar a jugar (ya está dentro)
    this.startMusic();
    // se empieza a jugar donde se queda el comando: a la salida del túnel sur, mirando a la arena (también si se ha omitido)
    const end = this.stopEnd();
    this.endAt = { x: end.x, z: end.z, yaw: 0 };
    this.d.camera.up.set(0, 1, 0);
    this.d.camera.near = 0.08;
    this.d.camera.updateProjectionMatrix();
    this.subEl.classList.remove('show');
    this.titleEl.style.opacity = '0';
    this.locEl.style.opacity = '0';
    this.skipBtn.hidden = true;
    this.fadeEl.style.opacity = '1';
    this.sounds.stopAll();
    // fuera los actores (sus formas se comparten con el resto del juego: no se borran de la memoria)
    if (this.root) {
      this.d.scene.remove(this.root);
      this.root = null;
      this.cmd = null;
      this.ally = null;
      // la caja del clon es solo de esta cinemática: se borra
      const crate = this.allyCrate as THREE.Mesh | null;
      if (crate) { crate.geometry.dispose(); (crate.material as THREE.Material).dispose(); }
      this.allyCrate = null;
    }
    this.d.onEnd(this.endAt);
    void this.fadeEl.offsetWidth;
    this.rootEl.classList.add('outro');
    this.rootEl.classList.remove('on');
    this.fadeEl.style.transition = `opacity ${SALIDA2.fundido}s ease-out`;
    this.fadeEl.style.opacity = '0';
    this.outroTimer = window.setTimeout(() => {
      this.rootEl.hidden = true;
      this.rootEl.classList.remove('outro');
      this.fadeEl.style.transition = '';
    }, SALIDA2.fundido * 1000 + 700);
  }

  /** Fin de la vista previa: todo como estaba (sin pasar a la arena) y el juego vuelve a su menú. */
  private finishPreview() {
    if (!this.active) return;
    this.active = false;
    this.preview = false;
    setArenaGate(0);
    this.voices.stopAll();
    this.sounds.stopAll();
    this.hideAll();
    this.d.camera.up.set(0, 1, 0);
    this.d.camera.near = 0.08;
    this.d.camera.updateProjectionMatrix();
    this.subEl.classList.remove('show');
    this.titleEl.style.opacity = '0';
    this.locEl.style.opacity = '0';
    this.skipBtn.hidden = true;
    this.rootEl.hidden = true;
    this.rootEl.classList.remove('on', 'outro');
    this.d.onPreviewEnd();
  }

  private startMusic() {
    if (this.musicOn) return;
    this.musicOn = true;
    this.d.audio.setGameMusic('arena');
    this.d.audio.startMusic();
  }

  private event(e: Evento2) {
    switch (e.tipo) {
      case 'chisporroteo': this.voices.static('casco', e.dura, 0.05, undefined, true); this.voices.click('casco', true); break;
      case 'radioVuelve': this.voices.staticFade('piloto', e.dura, 0.11, 0.012); this.voices.click('piloto', false); break;
      case 'escudos': this.shieldsAt = this.t; this.sounds.shieldOn(1); break;
      case 'cañonazo': this.d.audio.boomNow(0.25 + 0.5 * e.fuerza); this.impulse = Math.max(this.impulse, 0.25 * e.fuerza); break;
      case 'cortinilla':
        if (this.swapped || this.wiping) break;
        this.wiping = true;
        this.d.wipe(() => { if (!this.active) return; if (this.preview) this.finishPreview(); else this.doSwap(); });
        break;
    }
  }

  // ---------- Bucle ----------
  update(dt: number) {
    if (!this.active || this.held) return;
    if (this.skipT >= 0) {
      this.skipT += dt;
      this.fadeEl.style.opacity = String(clamp01(this.skipT / SKIP_FADE));
      if (this.skipT >= SKIP_FADE + 0.05) { if (this.preview) this.finishPreview(); else this.finish(); }
      return;
    }
    this.t += dt;
    if (this.preview && this.t >= this.previewEnd) { this.finishPreview(); return; }
    // la toma del túnel ya es en la arena: hasta que la cortinilla no tape la pantalla y se haga el cambio, se espera al final de la toma 6
    const tunnelAt = this.starts[TOMAS2.findIndex((q) => q.id === 'tunel')];
    if (!this.swapped && this.t >= tunnelAt) this.t = tunnelAt - 0.0005;
    if (!this.musicOn && this.t > 0.95) this.startMusic();
    if (this.t >= this.total) { this.finish(); return; }
    let i = this.starts.length - 1;
    while (i > 0 && this.starts[i] > this.t) i--;
    const s = TOMAS2[i];
    if (i !== this.shot) this.enterShot(i);
    const u = this.t - this.starts[i];
    while (this.qi < this.queue.length && this.queue[this.qi].at <= this.t) this.queue[this.qi++].fire();
    // la arena se va montando escondida (unos milisegundos por imagen) mientras se ve el cañón
    if (!this.swapped && !this.preview) this.d.prepStep(5);
    this.impulse = Math.max(0, this.impulse - dt * 1.6);
    flushImpacts(this);
    animateShot(this, s, u, dt);
    this.shake(s);
    this.overlay(s, u);
  }

  private enterShot(i: number) {
    this.shot = i;
    const s = TOMAS2[i];
    const cam = this.d.camera;
    if (cam.fov !== s.angulo) { cam.fov = s.angulo; cam.updateProjectionMatrix(); }
    this.hideAll();
  }

  private hideAll() {
    if (!this.root) return;
    for (const o of this.root.children) o.visible = false;
  }

  // ---------- Ayudas ----------
  gh(x: number, z: number) { return groundHeight(x, z); }
  place(o: THREE.Object3D, x: number, z: number, yaw: number) {
    o.position.set(x, this.gh(x, z), z);
    o.rotation.y = yaw;
    o.visible = true;
  }
  look(pos: THREE.Vector3, at: THREE.Vector3) {
    const cam = this.d.camera;
    cam.up.set(0, 1, 0);
    cam.position.copy(pos);
    cam.lookAt(at);
  }
  /** Punto a `h` metros sobre el suelo. */
  G(x: number, h: number, z: number, out = new THREE.Vector3()) { return out.set(x, this.gh(x, z) + h, z); }
  /** Ángulo de giro (yaw) para mirar de (x, z) hacia (tx, tz): el modelo mira a −Z cuando el giro es 0. */
  yawTo(x: number, z: number, tx: number, tz: number) { return Math.atan2(-(tx - x), -(tz - z)); }

  /** Punto del camino de la carrera a `s` metros (antes del primer punto, siguiendo el primer tramo hacia atrás) y hacia dónde va. */
  pathAt(s: number, out: THREE.Vector3, dir: THREE.Vector3) {
    const P = this.path, L = this.pathLen;
    let i = 0;
    while (i < P.length - 2 && L[i + 1] < s) i++;
    const seg = L[i + 1] - L[i];
    const k = (s - L[i]) / seg;
    dir.copy(P[i + 1]).sub(P[i]).normalize();
    out.copy(P[i]).lerp(P[i + 1], k);
    // esquinas suaves: cerca del final de un tramo, la dirección se va girando hacia la del siguiente
    if (i < P.length - 2) {
      const next = this.v3.copy(P[i + 2]).sub(P[i + 1]).normalize();
      const blend = smooth((s - (L[i + 1] - 2.5)) / 5);
      dir.lerp(next, blend * 0.5).normalize();
    }
    return out;
  }

  /** Dónde se queda el comando al acabar de frenar a la salida del túnel. */
  stopEnd() { const A = arena2(); return { x: A.tunel.x + this.stopShift.x, z: A.frena + this.stopShift.z }; }

  // ---------- Encima de la imagen ----------
  private shake(s: Toma2) {
    const cam = this.d.camera;
    const A = (s.temblor ?? 0) + this.impulse * 2.2;
    if (A <= 0.001) return;
    const T = this.t;
    const n1 = Math.sin(T * 7.3) * 0.6 + Math.sin(T * 13.1 + 1) * 0.4;
    const n2 = Math.sin(T * 6.1 + 2) * 0.6 + Math.sin(T * 11.7 + 4) * 0.4;
    const j = this.impulse > 0.01 ? Math.sin(T * 41) * this.impulse : 0;
    cam.rotateX((n1 * 0.006 + j * 0.02) * A);
    cam.rotateY((n2 * 0.006 + j * 0.015) * A);
    cam.position.y += (Math.sin(T * 9.7) * 0.012 + j * 0.03) * A;
  }

  private overlay(s: Toma2, u: number) {
    let fade = s.negro ? 1 : 0;
    if (s.fundidoEntrada && u < s.fundidoEntrada) fade = Math.max(fade, 1 - u / s.fundidoEntrada);
    if (s.fundidoSalida && u > s.duracion - s.fundidoSalida) fade = Math.max(fade, (u - (s.duracion - s.fundidoSalida)) / s.fundidoSalida);
    this.fadeEl.style.opacity = fade.toFixed(3);
    if (s.titulo) {
      const a = clamp01((u - s.titulo.entra) / 0.35) * (1 - clamp01((u - s.titulo.sale) / 0.3));
      this.titleEl.textContent = s.titulo.texto;
      this.titleEl.style.opacity = a.toFixed(3);
      this.titleEl.style.letterSpacing = (0.5 + 0.08 * u) + 'em';
    } else this.titleEl.style.opacity = '0';
    if (s.rotulo) {
      const a = clamp01((u - s.rotulo.entra) / 0.6) * (1 - clamp01((u - s.rotulo.sale) / 0.5));
      this.locEl.textContent = s.rotulo.texto;
      this.locEl.style.opacity = a.toFixed(3);
    } else this.locEl.style.opacity = '0';
    let cur = -1;
    for (let k = 0; k < this.subs.length; k++) if (this.subs[k].from <= this.t && this.t < this.subs[k].to) cur = k;
    if (cur !== this.subShown) {
      this.subShown = cur;
      if (cur >= 0) {
        this.subWho.textContent = this.subs[cur].quien;
        this.subText.textContent = this.subs[cur].texto;
        this.subEl.classList.add('show');
      } else this.subEl.classList.remove('show');
    }
  }

  /** Solo para pruebas. */
  /** Toma que se está viendo (su id), o null si no hay cinemática. */
  get shotId(): string | null { return this.active ? TOMAS2[this.shot]?.id ?? null : null; }

  debug() { return { active: this.active, t: +this.t.toFixed(2), toma: this.shot + 1, nombre: TOMAS2[this.shot]?.nombre, total: +this.total.toFixed(1), arena: this.swapped }; }
}
