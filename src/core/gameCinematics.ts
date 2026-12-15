// Cinemática inicial (empezar, acabar, seguir tras volver a la app), su paso de cada imagen y la pantalla «TOCA PARA EMPEZAR»
// (sacado de Game.ts sin cambiar nada).
import type { FrameInput } from '../input/InputManager';
import { EYE_STAND } from '../player/PlayerController';
import { COMANDO } from '../cinematic/script';
import { ensureLaatInterior, releaseLaatInterior } from '../audio/CineSounds';
import { PREVIEW_SHOT, testArenaCinematic } from './gameArena';
import { FOV_HIP } from './gameLoop';
import type { Game } from './Game';

/**
 * «TOCA PARA EMPEZAR»: lo primero al abrir. Ese toque arranca la música de la pantalla principal (el iPhone no deja sonar antes)
 * y la pantalla se funde dejando ver el menú. Sigue tapando unos instantes mientras se funde, para que el mismo toque no pulse un botón.
 */
export function setupTapStart(g: Game) {
  const el = document.getElementById('tapStart');
  if (!el) return;
  if (!matchMedia('(pointer: coarse)').matches) document.getElementById('tapHint')!.textContent = 'PULSA PARA EMPEZAR';
  let done = false;
  const go = (e: Event) => {
    if (done) return;
    done = true;
    e.preventDefault();
    g.audio.unlock();
    g.audio.startMenuMusic();
    el.classList.add('out');
    document.removeEventListener('keydown', go);
    window.setTimeout(() => el.remove(), 750);
    // ¿se pidió ver una toma del cañón estando en la arena? (hubo que recargar): se pone ahora
    let pending: string | null = null;
    try { pending = sessionStorage.getItem(PREVIEW_SHOT); sessionStorage.removeItem(PREVIEW_SHOT); } catch { /* nada */ }
    if (pending !== null) window.setTimeout(() => testArenaCinematic(g, Number(pending)), 800);
  };
  el.addEventListener('touchend', go);
  el.addEventListener('click', go);
  document.addEventListener('keydown', go);
}

/** Cinemática inicial: sin controles ni HUD; la música empieza ya y sigue en la partida. */
export function beginCinematic(g: Game, shot: number) {
  g.mode = 'cinematic';
  g.medkits.clear();
  g.menu.hide();
  g.gameOver.hide();
  g.hud.hideBanner();
  g.hud.setVisible(false, false);
  g.input.touch?.reset();
  if (document.pointerLockElement) document.exitPointerLock();
  g.viewModel.lowerNow();
  g.audio.start(); // tras el toque en JUGAR: iOS ya deja sonar
  g.audio.startMusic();
  g.activeCine = 'intro';
  g.diag.event('Cinemática inicial');
  ensureLaatInterior(); // por si se soltó al acabar una cinemática anterior
  g.cine.start(shot);
  g.dirty = true;
}

/** Fin de la cinemática (o se ha omitido): el comando ya está de pie y empieza la ronda en primera persona desde su sitio. */
export function endCinematic(g: Game) {
  releaseLaatInterior(); // ya no hace falta: se libera memoria
  g.localPlayer.teleport(COMANDO.x, COMANDO.z);
  g.yaw = 0; // mirando al norte, por donde venían los droides
  g.pitch = -0.03;
  g.wantCrouch = false;
  g.eye = EYE_STAND;
  g.camera.fov = FOV_HIP;
  g.camera.updateProjectionMatrix();
  g.viewModel.lowerNow(); // los brazos con el bláster suben a la imagen
  g.mode = 'menu'; // para que resume() haga todo el arranque
  g.waves.start(g.settings.data.testRound);
  g.resume();
  g.hud.fadeIn();
  g.syncCamera(1);
}

/** La app vuelve a primer plano durante la cinemática: sigue donde estaba. */
export function unholdCinematic(g: Game) {
  if (g.mode !== 'cinematic' || document.hidden) return;
  (g.activeCine === 'arena' ? g.cine2 : g.cine).hold(false);
  g.audio.resume();
}

/** Una imagen de la cinemática que se esté viendo (la inicial o la de paso a la arena). */
export function updateCinematic(g: Game, inp: FrameInput, dt: number) {
  const cine = g.activeCine === 'arena' ? g.cine2 : g.cine;
  if (inp.pausePressed || inp.jumpPressed) cine.skip(); // Esc / Espacio / botón del mando
  cine.update(dt);
  if (g.mode === 'cinematic') {
    g.effects.update(dt);
    g.world.tick(dt);
    g.audio.setWindLevel(g.world.gust);
    const gustHit = g.world.consumeGust(); // golpe de viento al empezar cada ráfaga
    if (gustHit > 0) g.audio.windGust(gustHit);
    const plan = g.world.consumeGustPlan(); // la próxima ráfaga: el sonido grabado empieza antes, con su subida
    if (plan) g.audio.windGustPlanned(plan.k, plan.inSec);
    g.world.follow(g.camera.position);
    const f = g.camera.getWorldDirection(g.v3);
    g.audio.listener(g.camera.position.x, g.camera.position.y, g.camera.position.z, Math.atan2(-f.x, -f.z), Math.asin(Math.max(-1, Math.min(1, f.y))));
    g.dirty = true;
  }
}
