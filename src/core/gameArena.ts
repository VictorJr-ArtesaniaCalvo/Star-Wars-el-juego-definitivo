// Paso del cañón a la arena (sacado de Game.ts sin cambiar nada): fin del cañón, cinemática de paso, fundido sin cinemática,
// cambio de escenario (`swapToArena`), recarga para volver al cañón y la vista previa de tomas del modo de pruebas.
import RAPIER from '@dimforge/rapier3d-compat';
import { EYE_STAND } from '../player/PlayerController';
import { GRENADE } from '../weapons/Grenade';
import { SUN_DIR } from '../world/sky';
import { currentZone, setTunnelDepth, setZone } from '../world/zone';
import { addArenaPhysics, ArenaPrep } from '../world/arena/ArenaWorld';
import { addArenaModelPhysics, arenaModel, arenaModelTriangles, loadArenaModel } from '../world/arena/ArenaModel';
import { MODEL_TUNNEL } from '../world/arena/modelLayout';
import { ArenaCinematic } from '../cinematic/ArenaCinematic';
import { ARENA_B, ARENA_ENTRY, ARENA_ROUND, ARENA_SUN, useModelLayout, usingModelLayout } from '../world/arena/layout';
import { FOV_HIP } from './gameLoop';
import type { Game, Mode } from './Game';

/** Fundido a negro al cambiar de zona (segundos): bajar, texto en negro, subir. */
const ZONE_FADE_OUT = 1.6;
const ZONE_HOLD = 2.2;
/** La cinemática de paso a la arena ya se ha visto en esta sesión (al reintentar no se repite). */
const CINE2_SEEN = 'geonosis.cine2Seen';
/** Vista previa pendiente tras recargar (una toma del cañón pedida desde la arena). */
export const PREVIEW_SHOT = 'geonosis.previewShot';
const ZONE_FADE_IN = 1.6;

/** Vuelve a cargar el juego para tener otra vez el cañón (se borró al pasar a la arena): sale la pantalla principal. */
export function reloadForCanyon(g: Game) {
  g.diag.markReload();
  window.location.reload();
}

/**
 * Se ha completado la última ronda del cañón. La primera vez en esta sesión: la cinemática de paso a la arena (si están el modelo
 * del comando y sus animaciones). Si no (al reintentar, o si faltan archivos): el fundido a negro de siempre.
 */
export function arenaReached(g: Game, round: number) {
  let seen = false;
  try { seen = sessionStorage.getItem(CINE2_SEEN) === '1'; } catch { /* sin almacenamiento: se pone */ }
  if (!seen && ArenaCinematic.ready() && (g.mode === 'playing' || g.mode === 'paused')) {
    try { sessionStorage.setItem(CINE2_SEEN, '1'); } catch { /* nada */ }
    beginArenaCinematic(g, round, 0);
  }
  else enterArena(g, round);
}

/** Cinemática de paso a la arena: sin controles ni HUD; la arena se prepara mientras se ve el cañón. */
function beginArenaCinematic(g: Game, round: number, shot: number) {
  g.mode = 'cinematic';
  g.activeCine = 'arena';
  g.diag.event('Cinemática de paso a la arena (se monta la arena)');
  g.arenaRound = round;
  g.waves.stop();
  g.enemies.clear();
  g.allies.setShown(false); // los compañeros no salen en la cinemática: al acabar, aparecen a tu lado
  g.effects.clear();
  g.grenadeSys.clear();
  g.menu.hide();
  g.gameOver.hide();
  g.hud.hideBanner();
  g.hud.setVisible(false, false);
  g.input.touch?.reset();
  if (document.pointerLockElement) document.exitPointerLock();
  g.viewModel.lowerNow();
  g.audio.start();
  // la arena se va preparando mientras se ve el cañón: la nueva (el modelo) se descarga; la de siempre se monta a trozos
  if (g.settings.data.arenaModel) void loadArenaModel().catch((e) => console.warn('Arena nueva no disponible; se usará la de siempre.', e));
  else if (!g.arenaPrep && currentZone() === 'canyon') g.arenaPrep = new ArenaPrep();
  g.audio.prefetchAmbience('arena'); // los audios de la arena se van cargando ya
  g.cine2.start(shot);
  g.dirty = true;
}

/** Fin de la cinemática de paso (o se ha omitido): empieza la ronda en la arena desde donde se quedó el comando. */
export function endArenaCinematic(g: Game, at: { x: number; z: number; yaw: number }) {
  resetForArena(g);
  g.localPlayer.teleport(at.x, at.z);
  g.yaw = at.yaw;
  g.pitch = 0;
  g.eye = EYE_STAND;
  g.camera.fov = FOV_HIP;
  g.camera.updateProjectionMatrix();
  g.viewModel.lowerNow();
  g.physics.step();
  g.mode = 'menu'; // para que resume() haga todo el arranque
  g.waves.start(g.arenaRound || ARENA_ROUND);
  g.resume();
  g.hud.fadeIn();
  g.syncCamera(1);
}

/** Vida llena, granadas repuestas y el bláster en la mano (al llegar a la arena). */
function resetForArena(g: Game) {
  const p = g.state.players[0];
  p.health = 100;
  p.grenades = GRENADE.perGame;
  g.hud.setHealth(p.health);
  g.hud.setGrenades(p.grenades);
  g.viewModel.grenadeReset();
  g.swapT = 0;
  g.hud.setWeapon('blaster');
  g.wantCrouch = false;
}

/**
 * Cambia el cañón por la arena (sin fundido; quien llama ya tiene la pantalla en negro): borra el cañón entero, pone la arena
 * (preparada poco a poco durante la cinemática, o de golpe si no lo estaba), sus cuerpos sólidos, su sol y la zona.
 */
export function swapToArena(g: Game) {
  if (currentZone() === 'arena') return;
  const model = g.settings.data.arenaModel ? arenaModel() : null;
  g.diag.event(model ? 'Se borra el cañón y entra la arena nueva (modelo, prueba)' : 'Se borra el cañón y entra la arena');
  const t0 = performance.now();
  const prep = model ? null : g.arenaPrep ?? new ArenaPrep();
  const wasDone = !!prep?.done;
  const built = prep ? prep.finishNow() : { group: model!, triangles: arenaModelTriangles(), bakeMs: 0 };
  g.arenaPrep = null;
  g.waves.stop();
  g.enemies.clear();
  g.effects.clear();
  g.medkits.clear();
  g.grenadeSys.clear();
  g.world.disposeCanyon(g.physics);
  if (model) { useModelLayout(); setTunnelDepth(MODEL_TUNNEL.depth); }
  g.scene.add(built.group);
  const obstacles = model ? addArenaModelPhysics(RAPIER, g.physics) : addArenaPhysics(built.group, RAPIER, g.physics);
  setZone('arena', obstacles);
  g.enemies.changeZone();
  g.allies.zoneChanged(); // los compañeros pasan contigo: al empezar la ronda, a tu lado a la salida del túnel
  SUN_DIR.set(ARENA_SUN.x, ARENA_SUN.y, ARENA_SUN.z).normalize();
  g.viewModel.setSun(SUN_DIR);
  g.world.setQuality(g.settings.data.quality);
  console.info(`Arena: ${Math.round(built.triangles)} triángulos · montada en ${Math.round(built.bakeMs)} ms de trabajo` + (model ? ' (arena nueva: modelo ya preparado)' : wasDone ? ` (a trozos, en ${prep!.frames} imágenes)` : ' (de golpe)') + ` · cambio ${Math.round(performance.now() - t0)} ms`);
}

/**
 * PASO A LA ARENA SIN CINEMÁTICA (al reintentar, en el modo de pruebas o si faltan archivos): fundido suave a negro con el nombre
 * de la arena; en negro se borra el cañón y se monta la arena; entras por la puerta sur con la vida y las granadas repuestas.
 */
export function enterArena(g: Game, round: number) {
  g.audio.prefetchAmbience('arena');
  if (currentZone() === 'arena') return;
  g.diag.event('Fundido a la arena');
  g.mode = 'transition';
  g.input.touch?.reset();
  g.hud.hideBanner();
  g.hud.setVisible(false, false);
  const fade = document.getElementById('zoneFade')!;
  g.audio.fadeOutGameMusic(ZONE_FADE_OUT); // la música del cañón se apaga con el fundido; en negro empieza la de la arena
  fade.hidden = false;
  fade.style.transitionDuration = `${ZONE_FADE_OUT}s`;
  void fade.offsetWidth;
  fade.classList.add('on');
  // arena nueva de prueba: se empieza a cargar ya (mientras se funde a negro); en negro se espera a que esté
  const modelReady = g.settings.data.arenaModel ? loadArenaModel().then(() => true, (e) => { console.warn('Arena nueva no disponible; se usa la de siempre.', e); return false; }) : Promise.resolve(true);
  window.setTimeout(() => {
    fade.classList.add('text');
    // dos imágenes en negro antes del trabajo pesado (si no, el iPhone no llega a pintar el negro)
    void modelReady.then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      const t0 = performance.now();
      swapToArena(g);
      g.audio.setGameMusic('arena');
      g.audio.startMusic(); // «Jango's Escape», en bucle durante toda la arena
      resetForArena(g);
      g.localPlayer.teleport(ARENA_ENTRY.x, ARENA_ENTRY.z);
      g.yaw = ARENA_ENTRY.yaw;
      g.pitch = 0;
      g.physics.step();
      g.syncCamera(1);
      g.renderFrame();
      const spent = (performance.now() - t0) / 1000;
      window.setTimeout(() => {
        fade.style.transitionDuration = `${ZONE_FADE_IN}s`;
        fade.classList.remove('text');
        fade.classList.remove('on');
        g.mode = 'menu'; // para que resume() haga todo el arranque
        g.resume();
        g.hud.fadeIn();
        g.waves.start(round);
        window.setTimeout(() => { fade.hidden = true; }, ZONE_FADE_IN * 1000 + 100);
      }, Math.max(300, (ZONE_HOLD - spent) * 1000));
    })));
  }, ZONE_FADE_OUT * 1000);
}

/**
 * Modo de pruebas: VISTA PREVIA de una toma de la cinemática de paso a la arena. Solo esa toma, encima de lo que haya (la partida se
 * queda como estaba, escondida y quieta) y al acabar se vuelve al mismo menú. Las tomas del cañón necesitan el cañón: si ya estás en
 * la arena, se recarga el juego y se pone la toma al volver. Las de la arena, si estás en el cañón, pasan a la arena (sin vuelta atrás).
 */
export function testArenaCinematic(g: Game, shot: number) {
  if (g.mode === 'cinematic' || g.mode === 'transition') return;
  const arenaShot = shot >= ArenaCinematic.arenaShot();
  if (!arenaShot && currentZone() === 'arena') {
    try { sessionStorage.setItem(PREVIEW_SHOT, String(shot)); } catch { /* nada */ }
    reloadForCanyon(g);
    return;
  }
  const prev: Mode = g.mode === 'paused' ? 'paused' : 'menu';
  const play = () => {
    g.previewReturn = prev;
    g.mode = 'cinematic';
    g.activeCine = 'arena';
    g.menu.hide();
    g.gameOver.hide();
    g.hud.hideBanner();
    g.hud.setVisible(false, false);
    g.input.touch?.reset();
    if (document.pointerLockElement) document.exitPointerLock();
    g.enemies.setShown(false);
    g.allies.setShown(false);
    g.effects.clear();
    g.audio.start();
    g.audio.resume(); // en pausa el sonido está parado
    g.cine2.start(shot, { preview: true });
    g.dirty = true;
  };
  if (!arenaShot || currentZone() === 'arena') { play(); return; }
  // una toma de la arena desde el cañón: en negro se pasa a la arena (tarda un poco) y la partida sigue allí, en la ronda 7
  const fade = document.getElementById('zoneFade')!;
  g.mode = 'transition';
  g.menu.hide();
  fade.hidden = false;
  fade.style.transitionDuration = '0s';
  fade.classList.add('on', 'text');
  const modelReady = g.settings.data.arenaModel ? loadArenaModel().then(() => true, () => false) : Promise.resolve(true);
  void modelReady.then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    g.waves.stop();
    swapToArena(g);
    resetForArena(g);
    if (usingModelLayout()) g.localPlayer.teleport(ARENA_ENTRY.x, ARENA_ENTRY.z);
    else g.localPlayer.teleport(0.3, ARENA_B - 1.5);
    g.yaw = 0;
    g.pitch = 0;
    g.physics.step();
    if (prev === 'paused') g.waves.start(ARENA_ROUND);
    g.mode = prev;
    play();
    fade.style.transitionDuration = '0.6s';
    fade.classList.remove('on', 'text');
    window.setTimeout(() => { fade.hidden = true; }, 700);
  })));
}

/** Fin de la vista previa: se vuelve al menú en el que estabas, con la partida tal cual. */
export function endArenaPreview(g: Game) {
  g.enemies.setShown(true);
  g.allies.setShown(true);
  g.camera.fov = FOV_HIP;
  g.camera.updateProjectionMatrix();
  g.syncCamera(1);
  if (g.previewReturn === 'paused') {
    g.mode = 'paused';
    g.audio.suspend();
    g.menu.show(true);
  } else {
    g.mode = 'menu';
    g.menu.show(false);
  }
}
