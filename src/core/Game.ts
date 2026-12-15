import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initKtx2, restoreFreedTextures, uploadCompressedTextures } from './ktx2';
import { loadB1Model } from '../enemies/B1Rig';
import { loadB2Model } from '../enemies/B2Rig';
import { loadDekaModel } from '../enemies/DroidekaRig';
import { loadWorldTextures } from '../world/materials';
import { loadParticleAtlas } from '../world/crashFx';
import { loadLaat } from '../world/laat';
import { loadCapitalShips } from '../world/skyLife';
import { loadConsular } from '../world/consular';
import { EnemyManager } from '../enemies/EnemyManager';
import { Allies } from '../allies/Allies';
import { AudioEngine } from '../audio/AudioEngine';
import { InputManager } from '../input/InputManager';
import { EYE_CROUCH, EYE_STAND, PlayerController } from '../player/PlayerController';
import { TICK, type GameState } from '../sim/types';
import { GameOver } from '../ui/GameOver';
import { Hud } from '../ui/Hud';
import { Menu } from '../ui/Menu';
import { EquipMenu } from '../ui/EquipMenu';
import { Wipe, WIPE_TIME } from '../ui/Wipe';
import { WaveManager } from '../waves/WaveManager';
import { SPAWN } from '../world/defenseZone';
import { setWallDetail } from '../world/terrain';
import { Blaster } from '../weapons/Blaster';
import { GRENADE, GrenadeSystem } from '../weapons/Grenade';
import { MEDKIT, MedkitSystem } from '../weapons/Medkits';
import { Effects } from '../weapons/Effects';
import { ViewModel, loadBlasterModel, loadDetonatorModel } from '../weapons/ViewModel';
import { World } from '../world/World';
import { SUN_DIR } from '../world/sky';
import { QUALITY, Settings, type Quality } from './Settings';
import { Cinematic } from '../cinematic/Cinematic';
import { loadCommandoModel, loadTrooperModel, setChosenTrooper } from '../player/commandoModel';
import { ANIM_CLIPS, loadClips } from '../anim/mixamo';
import type { TestPanels } from '../ui/testPanels';
import { ShipSounds } from '../audio/ShipSounds';
import { DroidVoices } from '../audio/DroidVoices';
import { currentZone } from '../world/zone';
import { ArenaPrep } from '../world/arena/ArenaWorld';
import { ArenaCinematic } from '../cinematic/ArenaCinematic';
import { loadLaatSounds } from '../audio/CineSounds';
import type { CUEVA } from '../world/cave';
import { ARENA_ENTRY, ARENA_ROUND } from '../world/arena/layout';
import { Diagnostics } from './diagnostics';
// El juego está repartido en varios archivos (solo se movió el código, sin cambiarlo):
import * as arena from './gameArena'; // paso del cañón a la arena
import * as cinema from './gameCinematics'; // cinemática inicial y «TOCA PARA EMPEZAR»
import * as combat from './gameCombat'; // disparo, granadas y daño
import * as dbg from './gameDebug'; // modo de pruebas y funciones debug*
import { FOV_HIP, updatePlaying } from './gameLoop'; // una imagen de la partida en juego

export type Mode = 'menu' | 'cinematic' | 'playing' | 'paused' | 'gameover' | 'transition';
const HEAL_BETWEEN_ROUNDS = 30;

/**
 * El juego. Los miembros sin `private` los usan también gameArena.ts, gameCinematics.ts, gameCombat.ts, gameLoop.ts y
 * gameDebug.ts (y algunos las pruebas automáticas a través de `window.__game`).
 */
export class Game {
  settings = new Settings();
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(72, 1, 0.08, 800);
  physics!: RAPIER.World;
  world!: World;
  input: InputManager;
  menu: Menu;
  private equip!: EquipMenu;
  private wipe = new Wipe();
  hud: Hud;
  /** Caja negra y contadores de estabilidad (modo pruebas). */
  diag: Diagnostics;
  gameOver: GameOver;
  waves!: WaveManager;
  testMode = false;
  cine!: Cinematic;
  /** Cinemática de paso a la arena (al acabar la ronda 6) y la arena que se va preparando mientras se ve. */
  cine2!: ArenaCinematic;
  activeCine: 'intro' | 'arena' = 'intro';
  arenaPrep: ArenaPrep | null = null;
  arenaRound = 0;
  /** A qué volver al acabar una vista previa de la cinemática (modo de pruebas). */
  previewReturn: Mode = 'menu';
  /** Paneles del menú de pruebas: se cargan la primera vez que se abre uno (src/ui/testPanels.ts; gameDebug.ts). */
  panels?: TestPanels;
  panelsLoading?: Promise<TestPanels>;
  /** ¿Está abierto el panel de los brazos? */
  get handTunerOpen() { return !!this.panels?.tuner.open; }

  state: GameState = { players: [], enemies: [], round: 0, kills: 0 };
  enemies!: EnemyManager;
  /** Clones compañeros. */
  allies!: Allies;
  blaster = new Blaster();
  effects!: Effects;
  viewModel!: ViewModel;
  adsToggled = false;
  ads = false;
  adsZoom = 0;
  audio = new AudioEngine();
  /** Voces de los droides (B1 y, cuando haya archivos, B2): src/audio/DroidVoices.ts. */
  droidVoices = new DroidVoices();
  private droidsTalk = false;
  /** Sonido de las naves del cielo (motores de la Venator y disparos): src/audio/ShipSounds.ts. */
  shipSounds = new ShipSounds();
  prevLocked = false;
  grenadeSys!: GrenadeSystem;
  grenadeCd = 0;
  swapT = 0;
  prevFire = false;
  /** ¿Muestran los botones de disparo el icono de lanzar? (granada en la mano) */
  nadeHud = false;
  shake = 0;
  medkits!: MedkitSystem;
  jumpBuffer = 0;
  shots = 0;
  hits = 0;
  localPlayer!: PlayerController;
  wantCrouch = false;
  yaw = 0;
  pitch = 0;
  eye = EYE_STAND;

  mode: Mode = 'menu';
  private last = 0;
  acc = 0;
  v1 = new THREE.Vector3();
  v2 = new THREE.Vector3();
  v3 = new THREE.Vector3();
  private builtWallDetail = true; // con qué forma de paredes se construyó el escenario (baja = recta)
  private lastQuality: Quality | null = null;
  dirty = true; // hay que volver a dibujar aunque esté en pausa
  private gpuLost = false; // Safari ha vaciado la memoria del dibujo (el juego espera quieto)
  /** Solo para pruebas: la maqueta de la entrada de la cueva (`debugCave`). */
  caveMock: THREE.Group | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // bordes suaves en las sombras (Alta; esta versión de Three.js ya usaba esta aunque se pidiera la «Soft»)
    initKtx2(this.renderer, import.meta.env.BASE_URL); // texturas comprimidas (antes de cargar nada)
    setChosenTrooper(this.settings.data.character === 'clone' ? 'clone' : 'commando'); // mi personaje (EQUIPO › PERSONAJE)
    // En el iPhone, si falta memoria gráfica, Safari puede vaciar la memoria del dibujo («contexto perdido»). Mientras tanto la
    // imagen se queda quieta: el juego se para sin menú (nadie se mueve ni te dispara; la cinemática espera) y, cuando Safari la
    // devuelve, se vuelven a subir todas las texturas y materiales (para que nada se quede negro) y todo sigue solo.
    canvas.addEventListener('webglcontextlost', () => {
      console.warn('Memoria del dibujo perdida (Safari): el juego espera.');
      this.gpuLost = true;
      if (this.mode === 'cinematic') (this.activeCine === 'arena' ? this.cine2 : this.cine).hold(true);
    });
    canvas.addEventListener('webglcontextrestored', () => this.refreshGpu());
    this.camera.rotation.order = 'YXZ';

    this.input = new InputManager(canvas, document.getElementById('touch')!);
    this.menu = new Menu(this.settings, {
      onPlay: () => (this.mode === 'paused' ? this.resume() : this.playFromMenu()),
      onEquip: () => { if (this.mode !== 'menu' && this.mode !== 'gameover') return; this.menu.hide(); this.equip.open(); },
      onTunePose: () => { if (this.mode !== 'menu' && this.mode !== 'gameover') return; this.menu.hide(); this.equip.openPoseTuner(); },
      onTuneHands: () => dbg.openHandTuner(this),
      onTuneVoice: () => { this.audio.resume(); void dbg.loadPanels(this).then((p) => p.voiceTuner.show()); },
      onTuneDroidVoice: () => { this.audio.resume(); void dbg.loadPanels(this).then((p) => p.droidVoiceTuner.show()); },
      onTuneShips: () => { this.audio.resume(); void dbg.loadPanels(this).then((p) => p.shipTuner.show()); },
      onTuneMix: (g) => { this.audio.resume(); void dbg.loadPanels(this).then((p) => p.mixTuners[g].show()); },
      onCinematic: (shot) => { if (this.mode === 'menu' || this.mode === 'gameover') this.startRun(true, shot); },
      onArenaCinematic: (shot) => this.testArenaCinematic(shot),
      onQuit: () => this.quitToMenu(),
      onGoRound: (round) => dbg.jumpToRound(this, round),
      onArena: () => (this.mode === 'paused' ? dbg.jumpToRound(this, this.settings.data.testRound) : this.mode === 'menu' || this.mode === 'gameover' ? this.startRun(true) : undefined),
      onMusicTouch: () => (this.mode === 'menu' ? this.audio.startMenuMusic() : this.audio.startMusic()), // un toque del jugador: ya puede sonar (iOS)
      onSfxPreview: () => this.audio.previewSfx(),
    });
    this.equip = new EquipMenu(this.settings, () => { this.menu.show(false); this.dirty = true; });
    this.hud = new Hud(() => this.pause());
    this.diag = new Diagnostics({
      scene: this.scene, renderer: this.renderer, hud: () => this.hud, mode: () => this.mode, zone: () => currentZone(),
      round: () => this.waves?.round ?? 0, phase: () => this.waves?.phase ?? '', quality: () => this.settings.data.quality,
      character: () => this.settings.data.character, droidsAlive: () => this.enemies?.aliveCount() ?? 0,
    }, __BUILD__);
    this.gameOver = new GameOver(() => this.startRun(), () => this.quitToMenu());

    // Música de la pantalla principal: empieza con el primer toque (iOS no deja sonar antes). Ojo: en el iPhone solo vale
    // al LEVANTAR el dedo (touchend/click); al apoyarlo (pointerdown/touchstart) iOS no deja que suene.
    const menuTouch = () => { if (this.mode === 'menu' && !this.wipe.busy) this.audio.startMenuMusic(); };
    for (const ev of ['touchend', 'pointerup', 'click', 'keydown']) document.addEventListener(ev, menuTouch, true);
    cinema.setupTapStart(this);

    this.settings.onChange(() => this.applySettings());
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));

    // Pausa automática al salir de la app o cambiar de pestaña.
    const auto = () => { if (document.hidden) this.pause(); else cinema.unholdCinematic(this); };
    document.addEventListener('visibilitychange', auto);
    window.addEventListener('focus', () => cinema.unholdCinematic(this));
    // Ordenador: si al acabar la cinemática el ratón no quedó capturado, un clic en la imagen lo captura
    canvas.addEventListener('click', () => { if (this.mode === 'playing' && !this.input.hasTouch && !document.pointerLockElement) this.lockPointer(); });
    window.addEventListener('pagehide', () => this.pause());
    window.addEventListener('blur', () => this.pause());
    document.addEventListener('pointerlockchange', () => {
      // (en una cinemática se suelta el ratón a propósito: eso no es una pausa)
      if (!document.pointerLockElement && !this.input.hasTouch && !this.input.gamepadActive && !this.handTunerOpen && this.mode !== 'cinematic') this.pause();
    });
  }

  async init() {
    await RAPIER.init();
    await Promise.all([loadB1Model(`${import.meta.env.BASE_URL}models/b1.bin`), loadB2Model(`${import.meta.env.BASE_URL}models/b2.bin`), loadLaat(`${import.meta.env.BASE_URL}models/laat.bin`), loadBlasterModel(`${import.meta.env.BASE_URL}models/blaster.bin`), loadDekaModel(`${import.meta.env.BASE_URL}models/droideka.bin`), loadWorldTextures(import.meta.env.BASE_URL), loadParticleAtlas(import.meta.env.BASE_URL), loadCommandoModel(`${import.meta.env.BASE_URL}models/commando.glb`), loadTrooperModel('clone', `${import.meta.env.BASE_URL}models/clone/clone.fbx`), loadClips(import.meta.env.BASE_URL, ANIM_CLIPS), loadClips(import.meta.env.BASE_URL, ANIM_CLIPS, 'clone'), loadCapitalShips(import.meta.env.BASE_URL), loadDetonatorModel(`${import.meta.env.BASE_URL}models/detonator.glb`), loadConsular(import.meta.env.BASE_URL)]);
    uploadCompressedTextures(this.renderer); // texturas comprimidas: a la tarjeta gráfica ya, y se sueltan sus copias
    this.physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.physics.timestep = TICK;
    this.audio.init();
    void this.droidVoices.load(import.meta.env.BASE_URL);
    void this.shipSounds.load(import.meta.env.BASE_URL);
    setWallDetail(this.settings.data.quality !== 'low'); // la forma de las paredes se fija al cargar (baja = recta)
    this.builtWallDetail = this.settings.data.quality !== 'low';
    // disparos de las naves del cielo: el sonido grabado de cada nave (verde = Venator, rojo = fragata); si no cargó, el cañonazo de antes
    this.world = new World(this.scene, RAPIER, this.physics, { skyFire: (x, y, z, side) => { if (this.shipSounds.hasShots) { if (this.audio.isStarted) this.shipSounds.shot(side === 0 ? 'venator' : 'fragata', x, y, z); } else this.audio.distantBoom(x, y, z); } });

    this.state.players.push({ id: 0, x: SPAWN.x, y: 0, z: SPAWN.z, yaw: 0, pitch: 0, crouching: false, health: 100, grenades: GRENADE.perGame });
    this.localPlayer = new PlayerController(RAPIER, this.physics, this.state.players[0]);
    this.effects = new Effects(this.scene);
    this.medkits = new MedkitSystem(this.scene);
    const pl = this.localPlayer;
    this.grenadeSys = new GrenadeSystem(this.scene, this.physics, pl.body, (at) => combat.explodeGrenade(this, at), (at) => this.audio.grenadeBounce(at.x, at.y, at.z), {
      start: (at) => this.audio.grenadeArmed(at.x, at.y, at.z),
      move: (id, at) => this.audio.grenadeArmedMove(id, at.x, at.y, at.z),
      stop: (id) => this.audio.grenadeArmedStop(id),
    });
    this.enemies = new EnemyManager(this.scene, RAPIER, this.physics, this.state, {
      effects: this.effects,
      player: () => pl.state,
      playerCollider: () => pl.collider.handle,
      damagePlayer: (amount, fx, fz) => combat.damagePlayer(this, amount, fx, fz),
      audio: (kind, x, y, z, dist) => this.audio.enemyShot(kind, x, y, z, dist),
      died: (kind, x, z) => {
        if (Math.random() < MEDKIT.chance[kind]) this.medkits.drop(x, z, MEDKIT.heal[kind]);
        this.droidVoices.died(x, z, this.enemies.droids, pl.state); // un compañero cercano puede decir «baja» (cuando haya esa frase)
      },
      appear: (kind, x, y, z) => { if (kind === 'b1' || kind === 'b2') this.audio.droidAppear(x, y, z); },
      allies: () => this.allies.targets(), // los droides disparan al que tengan más cerca y a la vista: tú o un compañero
      hurtAlly: (h, amount) => this.allies.hurt(h, amount),
    });
    // clones compañeros: te siguen y disparan a los droides (src/allies)
    this.allies = new Allies(this.scene, RAPIER, this.physics, {
      physics: this.physics, rapier: RAPIER, effects: this.effects,
      player: () => pl.state, playerYaw: () => this.yaw, playerCollider: () => pl.collider.handle,
      droids: () => this.enemies.droids, findDroid: (h) => this.enemies.find(h), droidCtx: () => this.enemies.context,
      shot: (x, y, z) => this.audio.allyShot(x, y, z),
      invincible: () => this.settings.data.alliesInvincible,
      showTargets: () => this.settings.data.showAllyTargets,
      announce: (text) => this.hud.healPop(text),
    });
    this.waves = new WaveManager(this.enemies, {
      onEnterArena: (round) => this.arenaReached(round),
      onRoundStart: (round) => this.allies.roundStart(round),
      onBanner: (title, sub, sec) => this.hud.showBanner(title, sub, sec),
      onRoundCleared: () => {
        const p = this.state.players[0];
        p.health = Math.min(100, p.health + HEAL_BETWEEN_ROUNDS);
      },
    });
    this.scene.add(this.camera);
    this.viewModel = new ViewModel(this.camera, SUN_DIR);
    // la granada sale de la mano a mitad del gesto de lanzar (las pruebas del panel de ajuste no lanzan de verdad)
    this.viewModel.onGrenadeRelease = (at, preview) => { if (!preview) combat.throwGrenade(this, at); };
    this.cine = new Cinematic({ scene: this.scene, camera: this.camera, renderer: this.renderer, audio: this.audio, effects: this.effects, onEnd: () => cinema.endCinematic(this) });
    this.cine.voices.preload(Cinematic.voiceIds()); // las voces que existan (public/audio/voces); si no hay, solo subtítulos
    this.cine2 = new ArenaCinematic({
      scene: this.scene, camera: this.camera, renderer: this.renderer, audio: this.audio, effects: this.effects,
      wipe: (covered) => this.wipe.run(covered),
      prepStep: (ms) => (this.arenaPrep ??= new ArenaPrep()).step(ms),
      swap: () => arena.swapToArena(this),
      onEnd: (at) => arena.endArenaCinematic(this, at),
      onPreviewEnd: () => arena.endArenaPreview(this),
    });
    this.cine2.voices.preload(ArenaCinematic.voiceIds()); // c2_piloto_1, c2_piloto_2, c2_comando
    void loadLaatSounds(import.meta.env.BASE_URL); // sonidos grabados de la cañonera (pasada rasante e interior en vuelo)
    this.physics.step();

    this.applySettings();
    this.resize();
    this.menu.setHelp(
      this.input.hasTouch
        ? 'Izquierda: moverse · Derecha: deslizar para mirar · Puedes apuntar sin soltar el botón grande de disparo\nCon mando Bluetooth los botones táctiles se ocultan solos.\nPara pantalla completa: Compartir → «Añadir a pantalla de inicio».'
        : 'WASD moverse · Ratón mirar · Clic izq. disparar (cadera) · F disparar apuntando · Clic der./Q apuntar\nEspacio saltar · C agacharse · P pausa · Mando: RT disparar apuntando · RB cadera · LT apuntar · A saltar · B agacharse',
    );
    this.menu.ready();
    this.syncCamera(1);
    requestAnimationFrame((t) => this.frame(t));
  }

  private applySettings() {
    // Entre «baja» y las demás cambia la forma de las paredes (y su colisión): se recarga el juego, avisando si hay una partida en curso
    const wantDetail = this.settings.data.quality !== 'low';
    if (this.world && wantDetail !== this.builtWallDetail) {
      const idle = this.mode === 'menu' || this.mode === 'gameover';
      if (idle || window.confirm('Cambiar entre calidad Baja y las demás recarga el juego (las paredes cambian de forma) y se pierde la partida en curso. ¿Continuar?')) {
        this.diag.markReload();
        window.location.reload();
        return;
      }
      if (this.lastQuality) this.settings.set({ quality: this.lastQuality });
      return;
    }
    this.lastQuality = this.settings.data.quality;
    const q = QUALITY[this.settings.data.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    this.world?.setQuality(this.settings.data.quality);
    this.audio.setVolume(this.settings.data.volume);
    this.audio.setSfxVolume(this.settings.data.sfxVolume);
    this.audio.setMusicVolume(this.settings.data.musicVolume);
    this.hud?.setFpsVisible(this.settings.data.showFps);
    this.enemies?.setSquadDebug(this.settings.data.showSquadGuides); // marcador del guía de cada pelotón (modo pruebas)
    this.dirty = true;
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /**
   * Empieza una partida nueva desde cero (con las opciones del modo de pruebas, si las hay).
   * `fromMenu`: desde el botón JUGAR (la primera vez en esta apertura de la app va precedida de la cinemática; al reintentar, no).
   * `cineShot`: ver la cinemática desde esa toma (botón del menú o modo de pruebas), aunque ya se haya visto.
   */
  startRun(fromMenu = false, cineShot?: number) {
    this.audio.fadeOutMenuMusic(0.6); // por si se empieza desde el modo de pruebas, sin cortinilla
    const s = this.settings.data;
    const arenaStart = s.testRound >= ARENA_ROUND && cineShot === undefined;
    // El cañón se borró al pasar a la arena: para volver a él se recarga el juego (el menú vuelve a salir; la cinemática no se repite).
    if (currentZone() === 'arena' && !arenaStart) { arena.reloadForCanyon(this); return; }
    this.testMode = s.invincible || s.testRound > 1;
    this.enemies.clear();
    this.allies.clear(); // los compañeros aparecen al empezar la primera ronda
    this.effects.clear();
    const p = this.state.players[0];
    p.health = 100;
    if (currentZone() === 'arena') this.localPlayer.teleport(ARENA_ENTRY.x, ARENA_ENTRY.z);
    else this.localPlayer.teleport(SPAWN.x, SPAWN.z);
    this.yaw = 0;
    this.pitch = 0;
    this.wantCrouch = false;
    this.blaster = new Blaster();
    this.state.kills = 0;
    p.grenades = GRENADE.perGame;
    this.grenadeSys.clear();
    this.grenadeCd = 0;
    this.shake = 0;
    this.viewModel.grenadeReset();
    this.swapT = 0;
    this.hud.setWeapon('blaster');
    this.hud.setGrenades(p.grenades);
    this.adsToggled = false;
    this.ads = false;
    this.adsZoom = 0;
    this.camera.fov = FOV_HIP;
    this.camera.updateProjectionMatrix();
    this.jumpBuffer = 0;
    this.shots = 0;
    this.hits = 0;
    this.gameOver.hide();
    this.hud.setTestTag(this.testMode);
    this.hud.setHealth(p.health);
    // JUGAR en la pantalla principal empieza siempre con la cinemática (se puede omitir), también con «Invencible» encendido;
    // reintentar, no, y tampoco si en el menú de pruebas se ha elegido una ronda mayor que la 1 (se va directo a esa ronda)
    const wantCine = cineShot !== undefined || (fromMenu && s.testRound <= 1);
    if (wantCine) {
      cinema.beginCinematic(this, cineShot ?? 0);
      return;
    }
    // Modo de pruebas: empezar directamente en la arena (fundido, se borra el cañón y se monta la arena)
    if (arenaStart && currentZone() === 'canyon') {
      this.menu.hide();
      this.audio.start();
      this.audio.unlock(); // la música de la arena empezará en negro, ya montada la arena
      arena.enterArena(this, s.testRound);
      return;
    }
    this.waves.start(s.testRound);
    this.resume();
  }

  /**
   * JUGAR en la pantalla principal: cortinilla a negro de derecha a izquierda (al estilo Star Wars) y, ya en negro, empieza la partida.
   * El sonido se desbloquea en el mismo toque (iOS no deja sonar después).
   */
  private playFromMenu() {
    if (this.wipe.busy) return;
    this.audio.unlock();
    this.audio.fadeOutMenuMusic(WIPE_TIME); // la música baja poco a poco mientras cruza la cortina
    this.wipe.run(() => {
      if (this.mode === 'menu' || this.mode === 'gameover') this.startRun(true);
    });
  }

  /** ¿Se puede ofrecer ahora la versión nueva? (pantalla principal, pausa o al perder; nunca jugando ni en una cinemática) */
  get canOfferUpdate() { return (this.mode === 'menu' || this.mode === 'paused' || this.mode === 'gameover') && !this.wipe.busy; }

  /** El juego se va a recargar a propósito (para la caja negra: no es un cierre inesperado). */
  markReload() { this.diag.markReload(); }

  /** Se ha completado la última ronda del cañón (también para pruebas: `__game.arenaReached(7)`; ver gameArena.ts). */
  arenaReached(round: number) { arena.arenaReached(this, round); }

  /** Modo de pruebas: vista previa de una toma de la cinemática de paso a la arena (`__game.testArenaCinematic(n)`; gameArena.ts). */
  testArenaCinematic(shot: number) { arena.testArenaCinematic(this, shot); }

  private lockPointer() {
    try {
      const r = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (r && typeof r.catch === 'function') r.catch(() => undefined); // sin un clic reciente el navegador puede negarse: se captura con el siguiente clic
    } catch { /* ignorar */ }
  }

  private quitToMenu() {
    this.waves.stop();
    this.enemies.clear();
    this.allies.clear();
    this.effects.clear();
    this.grenadeSys.clear();
    this.medkits.clear();
    this.hud.hideBanner();
    this.hud.setVisible(false, false);
    this.gameOver.hide();
    this.mode = 'menu';
    this.menu.show(false);
    this.audio.startMenuMusic(); // vuelve la música de la pantalla principal (para la de la partida)
    this.dirty = true;
  }

  endRun() {
    this.mode = 'gameover';
    this.waves.stop();
    this.input.touch?.reset();
    if (document.pointerLockElement) document.exitPointerLock();
    this.hud.setVisible(false, false);
    const round = this.waves.round;
    const record = !this.testMode && round > this.settings.data.best;
    if (record) this.settings.set({ best: round });
    this.gameOver.show(round, this.state.kills, this.settings.data.best, record, this.testMode);
  }

  resume() {
    if (this.mode === 'playing') return;
    this.mode = 'playing';
    this.audio.start(); // tras un toque del jugador: iOS no deja sonar antes
    this.audio.startMusic();
    this.menu.hide();
    this.hud.setVisible(true, this.input.hasTouch);
    this.acc = 0;
    if (!this.input.hasTouch && !this.handTunerOpen) this.lockPointer();
  }

  /** Tras recuperar la memoria del dibujo: todas las texturas y materiales se vuelven a preparar y subir. */
  private refreshGpu() {
    // primero se recuperan las texturas comprimidas cuya copia se había soltado (si no, se subirían vacías)
    void restoreFreedTextures().then((k) => this.refreshGpuNow(k));
  }

  private refreshGpuNow(recovered: number) {
    let n = 0;
    const seen = new Set<THREE.Texture>();
    for (const sc of [this.scene, this.viewModel?.scene]) sc?.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const m of (Array.isArray(mats) ? mats : mats ? [mats] : []) as THREE.Material[]) {
        m.needsUpdate = true;
        for (const v of Object.values(m)) if (v instanceof THREE.Texture && !seen.has(v)) { seen.add(v); v.needsUpdate = true; n++; }
      }
    });
    console.info(`Memoria del dibujo recuperada: ${n} texturas vueltas a subir (${recovered} comprimidas recargadas).`);
    this.dirty = true;
    this.gpuLost = false; // la partida sigue sola
    if (this.mode === 'cinematic' && !document.hidden) (this.activeCine === 'arena' ? this.cine2 : this.cine).hold(false); // y la cinemática
  }

  private pause() {
    if (this.mode === 'cinematic') { (this.activeCine === 'arena' ? this.cine2 : this.cine).hold(true); this.audio.suspend(); return; }
    if (this.mode === 'transition') return;
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.audio.suspend();
    this.input.touch?.reset();
    if (document.pointerLockElement) document.exitPointerLock();
    this.hud.setVisible(false, false);
    this.menu.show(true);
  }

  private frame(t: number) {
    requestAnimationFrame((n) => this.frame(n));
    const dt = Math.min(0.1, (t - this.last) / 1000 || 0);
    this.last = t;
    this.diag.update(dt, this.mode === 'playing', this.settings.data.showStats);
    if (this.gpuLost) return; // Safari ha vaciado la memoria del dibujo: todo espera quieto hasta que la devuelva

    const inp = this.input.poll(dt, this.settings.data.sensitivity);
    // naves del cielo: motores de la Venator desde la nave (en el cañón); en la arena, disparos lejanos de vez en cuando
    if (this.audio.isStarted && this.world) {
      const ven = this.world.venatorPosition();
      this.shipSounds.setArena(!ven);
      if (ven) this.shipSounds.setEngine(ven);
      else this.shipSounds.tickArena(this.camera.position);
    }
    // los droides solo hablan en partida: en las cinemáticas, el menú o al perder, callan y olvidan lo que habían visto
    const talk = this.mode === 'playing' || this.mode === 'paused';
    if (!talk && this.droidsTalk) this.droidVoices.reset();
    this.droidsTalk = talk;
    // ambiente: cañón, túnel (en la toma del túnel del paso a la arena) o arena; el cambio se hace con fundido cruzado
    this.audio.setAmbienceScene(currentZone() === 'canyon' ? 'canyon' : this.mode === 'cinematic' && this.activeCine === 'arena' && this.cine2.shotId === 'tunel' ? 'tunnel' : 'arena');
    if (inp.pausePressed) {
      if (this.mode === 'playing') this.pause();
      else if (this.mode === 'paused' && this.input.gamepadActive) this.resume();
    }

    if (this.mode === 'cinematic') cinema.updateCinematic(this, inp, dt); // gameCinematics.ts
    if (this.mode === 'playing') updatePlaying(this, inp, dt); // gameLoop.ts

    if (this.equip.rendering) {
      this.equip.render(this.renderer, dt); // pantalla EQUIPO: su propia escena (el modelo elegido girando)
      this.dirty = true; // al volver, se redibuja la partida
    } else if (this.dirty) {
      this.renderFrame();
      this.dirty = false;
    }
  }

  /** Dibuja el escenario y, encima, la capa de los brazos y el arma (que así nunca atraviesan paredes ni rocas). */
  renderFrame() {
    this.renderer.render(this.scene, this.camera);
    if (this.mode === 'playing' || this.mode === 'paused') {
      this.viewModel.syncCamera(this.camera);
      const r = this.renderer;
      r.autoClear = false;
      r.clearDepth();
      r.render(this.viewModel.scene, this.viewModel.cam);
      r.autoClear = true;
    }
  }

  syncCamera(dt: number) {
    const p = this.localPlayer.state;
    const target = p.crouching ? EYE_CROUCH : EYE_STAND;
    this.eye += (target - this.eye) * Math.min(1, dt * 12);
    this.camera.position.set(p.x, p.y + this.eye, p.z);
    if (this.shake > 0.001) {
      const k = this.shake * this.shake * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * k;
      this.camera.position.y += (Math.random() - 0.5) * k;
      this.camera.position.z += (Math.random() - 0.5) * k;
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.world.follow(this.camera.position);
    this.viewModel.syncCamera(this.camera);
  }

  // Solo para pruebas (las usan las pruebas automáticas a través de `window.__game`; el código está en gameDebug.ts).
  debugShot(x: number, y: number, z: number, yaw: number, pitch: number) { dbg.debugShot(this, x, y, z, yaw, pitch); }
  debugPlace(x: number | null, z: number | null, yaw: number, pitch: number) { dbg.debugPlace(this, x, z, yaw, pitch); }
  debugHurt(amount: number, fx = 0, fz = -20) { dbg.debugHurt(this, amount, fx, fz); }
  debugHeight(x: number, z: number) { return dbg.debugHeight(x, z); }
  debugCave(opts: Partial<typeof CUEVA> | null = {}) { return dbg.debugCave(this, opts); }
  debugTopDown(cx: number, cz: number, halfWidth: number) { dbg.debugTopDown(this, cx, cz, halfWidth); }
  debugKit(x: number, z: number, heal = 25) { dbg.debugKit(this, x, z, heal); }
  debugSpawn(kind: 'b1' | 'b2' | 'droideka', x: number, z: number) { return dbg.debugSpawn(this, kind, x, z); }
  debugPick(nx: number, ny: number) { return dbg.debugPick(this, nx, ny); }
  debugSim(seconds: number, crouch = false, moveX = 0, moveZ = 0) { return dbg.debugSim(this, seconds, crouch, moveX, moveZ); }
  debugKillAll() { dbg.debugKillAll(this); }
  debug() { return dbg.debugState(this); }
}
