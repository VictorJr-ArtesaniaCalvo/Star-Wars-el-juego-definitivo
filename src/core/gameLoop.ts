// Una imagen de la partida en juego (sacado de Game.ts sin cambiar nada): apuntar, mirar, granada en la mano, pasos fijos de la
// simulación (jugador, droides, kits, granadas, física, bláster, oleadas), HUD, cámara, viento y brazos; y las marcas de la brújula.
import type { FrameInput } from '../input/InputManager';
import { TICK, type InputCommand } from '../sim/types';
import { chosenTrooper } from '../player/commandoModel';
import { aimAssist, shoot, startGrenade } from './gameCombat';
import type { Game } from './Game';

// Apuntar: acerca la vista y afina la puntería; desde la cadera se mueve más rápido pero el disparo se abre.
export const FOV_HIP = 72;
const FOV_ADS = 42;
const ADS_SENSITIVITY = 0.55; // sensibilidad de la mira al apuntar (multiplicador)
const ADS_MOVE = 0.7; // velocidad al apuntar (multiplicador)
const PITCH_LIMIT = (85 * Math.PI) / 180;

/** Una imagen jugando (`g.mode === 'playing'`). */
export function updatePlaying(g: Game, inp: FrameInput, dt: number) {
  // Apuntar: el botón alterna; el disparo principal apunta mientras se mantiene; mando/ratón: mantener.
  if (inp.aimToggled) g.adsToggled = !g.adsToggled;
  // Con la granada en la mano no se apunta con zoom ni se dispara el bláster.
  const ready = g.swapT <= 0;
  const nadeBusy = g.viewModel.grenadeBusy;
  g.ads = !nadeBusy && (g.adsToggled || inp.aimHeld || (inp.fire && ready));
  g.adsZoom += ((g.ads ? 1 : 0) - g.adsZoom) * Math.min(1, dt * 14);
  if (Math.abs(g.adsZoom - (g.ads ? 1 : 0)) < 0.002) g.adsZoom = g.ads ? 1 : 0;
  const fov = FOV_HIP + (FOV_ADS - FOV_HIP) * g.adsZoom;
  if (Math.abs(g.camera.fov - fov) > 0.01) { g.camera.fov = fov; g.camera.updateProjectionMatrix(); }
  const lookK = 1 + (ADS_SENSITIVITY - 1) * g.adsZoom;
  inp.yaw *= lookK;
  inp.pitch *= lookK;
  const moveK = 1 + (ADS_MOVE - 1) * g.adsZoom;

  if (inp.touchAim && g.settings.data.aimAssist) aimAssist(g, inp, dt);
  g.yaw -= inp.yaw;
  g.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, g.pitch - inp.pitch));
  if (inp.crouchPressed) g.wantCrouch = !g.wantCrouch;
  g.swapT = Math.max(0, g.swapT - dt);
  const fireNow = inp.fire || inp.fireHip;
  // Granada: el botón de granada la saca (la mano izquierda la coge del cinturón y la sujeta) o, si ya la tienes, la guarda;
  // con ella en la mano, disparar la lanza. (Con el panel de ajuste abierto, solo sus botones.)
  if (!g.handTunerOpen) {
    if (inp.grenadePressed) { if (g.viewModel.grenadeHolding) g.viewModel.grenadePutAway(); else startGrenade(g); }
    if (g.viewModel.grenadeHolding && fireNow && !g.prevFire) { g.viewModel.grenadeRelease(); g.swapT = 0.45; }
  }
  g.prevFire = fireNow;
  // los botones de disparo cambian su icono por el de lanzar mientras tienes la granada en la mano
  if (g.viewModel.grenadeHolding !== g.nadeHud) { g.nadeHud = g.viewModel.grenadeHolding; g.hud.setWeapon(g.nadeHud ? 'grenade' : 'blaster'); }
  g.grenadeCd = Math.max(0, g.grenadeCd - dt);
  g.shake = Math.max(0, g.shake - dt * 2.6);
  // Saltar: si estás agachado, primero te levantas.
  if (inp.jumpPressed) { if (g.wantCrouch) g.wantCrouch = false; else g.jumpBuffer = 0.14; }
  g.jumpBuffer = Math.max(0, g.jumpBuffer - dt);

  const cmd: InputCommand = { moveX: inp.moveX * moveK, moveZ: inp.moveZ * moveK, yaw: g.yaw, pitch: g.pitch, crouch: g.wantCrouch, jump: g.jumpBuffer > 0, fire: fireNow && !nadeBusy && g.swapT <= 0 };
  g.acc += dt;
  let steps = 0;
  while (g.acc >= TICK && steps < 5) {
    g.localPlayer.step(cmd, TICK);
    if (g.localPlayer.didJump) { g.localPlayer.didJump = false; g.jumpBuffer = 0; cmd.jump = false; }
    g.enemies.update(TICK);
    g.allies.step(TICK); // clones compañeros: te siguen y disparan
    g.droidVoices.update(TICK, g.enemies.droids, g.enemies.context, g.grenadeSys.positions()); // voces de los droides
    g.medkits.update(TICK, g.localPlayer.state.x, g.localPlayer.state.y, g.localPlayer.state.z, true, (heal) => {
      const pl = g.state.players[0];
      pl.health = Math.min(100, pl.health + heal);
      g.hud.healPop(`+${heal} VIDA`);
      g.audio.pickup();
    });
    g.grenadeSys.update(TICK);
    g.physics.step();
    if (g.blaster.update(TICK, cmd.fire)) shoot(g);
    if (g.blaster.locked !== g.prevLocked) {
      g.prevLocked = g.blaster.locked;
      if (g.blaster.locked) g.audio.overheat(); else g.audio.ready();
    }
    g.waves.update(TICK);
    if (g.mode !== 'playing') break; // la partida acaba en mitad del paso
    g.acc -= TICK;
    steps++;
  }
  if (steps === 5) g.acc = 0;
  // Si no había sitio para levantarse, el botón refleja la postura real.
  if (steps > 0) g.wantCrouch = g.localPlayer.state.crouching;

  g.hud.setAds(g.adsToggled, g.ads);
  g.hud.setCrouching(g.localPlayer.state.crouching);
  g.hud.setHeat(g.blaster.heat, g.blaster.locked);
  g.hud.setHealth(g.state.players[0].health);
  g.hud.setHeading(g.yaw, compassMarkers(g));
  g.hud.setRound(g.waves.round, g.waves.remaining);
  g.state.round = g.waves.round;
  g.hud.update(dt);
  g.syncCamera(dt);
  g.audio.listener(g.camera.position.x, g.camera.position.y, g.camera.position.z, g.yaw, g.pitch);
  g.effects.update(dt);
  g.allies.update(dt, g.camera); // sus animaciones y barras de vida
  g.world.tick(dt);
  g.audio.setWindLevel(g.world.gust);
  const gustHit = g.world.consumeGust(); // golpe de viento al empezar cada ráfaga
  if (gustHit > 0) g.audio.windGust(gustHit);
  const plan = g.world.consumeGustPlan(); // la próxima ráfaga: el sonido grabado empieza antes, con su subida
  if (plan) g.audio.windGustPlanned(plan.k, plan.inSec);
  if (!g.handTunerOpen) g.viewModel.setArmsKind(chosenTrooper()); // los brazos del personaje elegido (el panel elige los suyos)
  g.viewModel.update(dt, g.blaster.heat, g.adsZoom);
  g.dirty = true;
}

/** Dirección y distancia de cada droide vivo (marcas rojas de la brújula), de los kits (verdes) y de los compañeros (azules). */
function compassMarkers(g: Game) {
  const p = g.localPlayer.state;
  const out: Array<{ bearing: number; dist: number; kind: string }> = [];
  for (const k of g.medkits.list()) {
    const dx = k.x - p.x, dz = k.z - p.z, dist = Math.hypot(dx, dz);
    if (dist > 140) continue;
    out.push({ bearing: (((-Math.atan2(-dx, -dz) * 180) / Math.PI) % 360 + 360) % 360, dist: Math.min(dist, 60), kind: 'medkit' });
  }
  for (const a of g.allies.positions()) {
    const dx = a.x - p.x, dz = a.z - p.z, dist = Math.hypot(dx, dz);
    if (dist > 140) continue;
    out.push({ bearing: (((-Math.atan2(-dx, -dz) * 180) / Math.PI) % 360 + 360) % 360, dist, kind: 'ally' });
  }
  for (const d of g.enemies.droids) {
    if (!d.state.alive) continue;
    const dx = d.state.x - p.x, dz = d.state.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 140) continue;
    const bearing = (((-Math.atan2(-dx, -dz) * 180) / Math.PI) % 360 + 360) % 360;
    out.push({ bearing, dist, kind: d.kind });
  }
  return out;
}
