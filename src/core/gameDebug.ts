// Modo de pruebas (sacado de Game.ts sin cambiar nada): paneles del menú oculto, panel de los brazos, saltar de ronda desde la pausa
// y las funciones `debug*` que usan las pruebas automáticas a través de `window.__game` (Game las llama desde sus métodos).
import * as THREE from 'three';
import { TICK, type InputCommand } from '../sim/types';
import { GRENADE } from '../weapons/Grenade';
import { b1Params, b2Params, droidekaParams } from '../waves/WaveManager';
import { groundHeight, currentZone } from '../world/zone';
import { buildCave, CUEVA } from '../world/cave';
import { ARENA_ENTRY, ARENA_ROUND } from '../world/arena/layout';
import { arenaReached, reloadForCanyon } from './gameArena';
import { damagePlayer, registerKill } from './gameCombat';
import type { Game } from './Game';

/** Paneles del menú de pruebas: se cargan la primera vez que se abre uno (src/ui/testPanels.ts). */
export function loadPanels(g: Game) {
  return (g.panelsLoading ??= import('../ui/testPanels').then((m) => (g.panels = m.createTestPanels({
    voice: {
      retune: () => { g.cine.voices.retune(); g.cine2.voices.retune(); },
      play: (what) => {
        g.audio.resume();
        if (what === 'piloto') g.cine2.voices.say('c2_piloto_1', 'piloto', 4.6); // el piloto del paso a la arena
        else g.cine.testVoice(what);
      },
    },
    hand: {
      toggleAim: () => { g.adsToggled = !g.adsToggled; },
      look: (d) => { g.pitch = d * 0.75; },
      close: () => closeHandTuner(g),
      freezeGrenade: (on) => { g.viewModel.grenadeFreeze(on); return g.viewModel.grenadeFrozen; },
      previewGrenade: () => g.viewModel.grenadePreview(),
      setKind: (k) => g.viewModel.setArmsKind(k),
    },
    droidVoice: {
      test: (dist) => { g.audio.resume(); const c = g.camera.position; g.droidVoices.test(dist, { x: c.x, y: c.y, z: c.z, yaw: g.yaw }); },
    },
    audio: g.audio, shipSounds: g.shipSounds, camera: g.camera,
  }))));
}

/** Modo de pruebas: panel para ajustar las manos en directo (sin droides mientras está abierto). */
export function openHandTuner(g: Game) {
  if (g.mode === 'menu' || g.mode === 'gameover') g.startRun();
  else if (g.mode === 'paused') g.resume();
  g.waves.stop();
  g.enemies.clear();
  g.hud.hideBanner();
  if (document.pointerLockElement) document.exitPointerLock();
  void loadPanels(g).then((p) => p.tuner.show());
}

function closeHandTuner(g: Game) {
  g.panels?.tuner.hide();
  if (g.viewModel.grenadeFrozen) g.viewModel.grenadeFreeze(false); // la mano vuelve al rifle sin lanzar
  g.waves.start(Math.max(1, g.waves.round));
}

/** Desde la pausa: salta directamente a otra ronda (vida y granadas al máximo). Cuenta como partida de pruebas. */
export function jumpToRound(g: Game, round: number) {
  if (g.mode !== 'paused') return;
  // a una ronda del cañón desde la arena: hay que recargar; a una de la arena desde el cañón: se pasa a la arena
  if (round < ARENA_ROUND && currentZone() === 'arena') { reloadForCanyon(g); return; }
  g.testMode = true;
  g.enemies.clear();
  g.effects.clear();
  g.grenadeSys.clear();
  const p = g.state.players[0];
  p.health = 100;
  p.grenades = GRENADE.perGame;
  g.viewModel.grenadeReset();
  g.swapT = 0;
  g.grenadeCd = 0;
  g.hud.setWeapon('blaster');
  g.hud.setHealth(p.health);
  g.hud.setGrenades(p.grenades);
  g.hud.setTestTag(true);
  if (round >= ARENA_ROUND && currentZone() === 'canyon') {
    g.menu.hide();
    arenaReached(g, round); // la cinemática de paso si aún no se ha visto en esta sesión; si no, el fundido
    return;
  }
  if (currentZone() === 'arena') g.localPlayer.teleport(ARENA_ENTRY.x, ARENA_ENTRY.z);
  g.waves.start(round);
  g.resume();
}

/** Solo para pruebas: coloca la cámara en un punto cualquiera y dibuja una imagen. */
export function debugShot(g: Game, x: number, y: number, z: number, yaw: number, pitch: number) {
  g.camera.position.set(x, y, z);
  g.camera.rotation.set(pitch, yaw, 0);
  g.world.follow(g.camera.position);
  g.renderer.render(g.scene, g.camera);
}

/** Solo para pruebas: mueve al jugador y fija hacia dónde mira. */
export function debugPlace(g: Game, x: number | null, z: number | null, yaw: number, pitch: number) {
  if (x !== null && z !== null) g.localPlayer.teleport(x, z);
  g.yaw = yaw;
  g.pitch = pitch;
}

/** Solo para pruebas: hace daño al jugador desde un punto del mapa. */
export function debugHurt(g: Game, amount: number, fx: number, fz: number) {
  damagePlayer(g, amount, fx, fz);
}

/** Solo para pruebas: altura del terreno en un punto. */
export function debugHeight(x: number, z: number) {
  return groundHeight(x, z);
}

/** Solo para pruebas: pone (o quita, con null) la maqueta de la entrada de la cueva (src/world/cave.ts). */
export function debugCave(g: Game, opts: Partial<typeof CUEVA> | null) {
  if (g.caveMock) { g.scene.remove(g.caveMock); g.caveMock = null; }
  if (!opts) return null;
  const c = buildCave(opts);
  g.caveMock = c.group;
  g.scene.add(c.group);
  return { triangulos: c.triangles, boca: c.mouth.toArray().map((v) => +v.toFixed(2)) };
}

/** Solo para pruebas: dibuja el mapa visto desde arriba (arriba = hacia el enemigo). */
export function debugTopDown(g: Game, cx: number, cz: number, halfWidth: number) {
  const aspect = g.camera.aspect;
  const hh = halfWidth / aspect;
  const cam = new THREE.OrthographicCamera(-halfWidth, halfWidth, hh, -hh, 1, 800);
  cam.position.set(cx, 300, cz);
  cam.up.set(0, 0, -1);
  cam.lookAt(cx, 0, cz);
  const fog = g.scene.fog;
  g.scene.fog = null;
  g.world.sky.visible = false;
  g.viewModel.group.visible = false;
  g.renderer.setClearColor(0x2a1a14);
  g.renderer.render(g.scene, cam);
  g.scene.fog = fog;
  g.world.sky.visible = true;
  g.viewModel.group.visible = true;
}

/** Solo para pruebas: deja un kit médico en un punto. */
export function debugKit(g: Game, x: number, z: number, heal: number) {
  g.medkits.drop(x, z, heal);
}

/** Solo para pruebas: hace aparecer un droide de un tipo en un punto. */
export function debugSpawn(g: Game, kind: 'b1' | 'b2' | 'droideka', x: number, z: number) {
  const params = kind === 'b2' ? b2Params(g.waves.round || 1) : kind === 'droideka' ? droidekaParams(g.waves.round || 1) : b1Params(g.waves.round || 1);
  return g.enemies.spawnAt(kind, params, x, z);
}

/** Solo para pruebas: qué objeto se ve en un punto de la pantalla (-1..1). */
export function debugPick(g: Game, nx: number, ny: number) {
  g.camera.updateMatrixWorld();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(nx, ny), g.camera);
  return rc.intersectObjects(g.scene.children, true).slice(0, 3).map((h) => ({
    dist: +h.distance.toFixed(1),
    type: (h.object as THREE.Mesh).geometry?.type,
    verts: (h.object as THREE.Mesh).geometry?.attributes?.position?.count,
    point: h.point.toArray().map((v) => +v.toFixed(1)),
  }));
}

/** Solo para pruebas: avanza la simulación unos segundos de golpe, sin dibujar (jugador quieto). */
export function debugSim(g: Game, seconds: number, crouch: boolean, moveX: number, moveZ: number) {
  const cmd: InputCommand = { moveX, moveZ, yaw: g.yaw, pitch: g.pitch, crouch, jump: false, fire: false };
  const t0 = performance.now();
  let n = 0;
  for (; n < Math.round(seconds / TICK) && g.mode === 'playing'; n++) {
    g.localPlayer.step(cmd, TICK);
    g.enemies.update(TICK);
    g.allies.step(TICK);
    g.medkits.update(TICK, g.localPlayer.state.x, g.localPlayer.state.y, g.localPlayer.state.z, true, (heal) => {
      const pl = g.state.players[0];
      pl.health = Math.min(100, pl.health + heal);
      g.hud.healPop(`+${heal} VIDA`);
      g.audio.pickup();
    });
    g.physics.step();
    g.grenadeSys.update(TICK);
    g.waves.update(TICK);
    g.effects.update(TICK);
  }
  return { ticks: n, msPerTick: (performance.now() - t0) / Math.max(1, n) };
}

/** Solo para pruebas: destruye a todos los droides vivos. */
export function debugKillAll(g: Game) {
  for (const d of g.enemies.droids) if (d.state.alive) { d.hit(9999, g.enemies.context); registerKill(g); }
}

/** Solo para pruebas automáticas: el estado del juego de un vistazo. */
export function debugState(g: Game) {
  return { cine: g.activeCine === 'arena' ? g.cine2?.debug() : g.cine?.debug(), kits: g.medkits.list().length, audio: { jugados: g.audio.played, estadisticas: g.audio.stats }, arma: g.viewModel?.grenadeBusy ? 'granada' : 'blaster', grenades: g.state.players[0].grenades, grenadesInFlight: g.grenadeSys?.inFlight ?? 0, shake: g.shake, ads: g.ads, adsToggled: g.adsToggled, fov: g.camera.fov, round: g.waves?.round, phase: g.waves?.phase, remaining: g.waves?.remaining, kills: g.state.kills, health: g.state.players[0].health, testMode: g.testMode, heat: g.blaster.heat, locked: g.blaster.locked, shots: g.shots, hits: g.hits, enemies: g.state.enemies.map((e) => ({ ...e })), allies: g.allies?.debug(), mode: g.mode, player: { ...g.localPlayer.state }, eye: g.eye, gamepad: g.input.gamepadActive };
}
