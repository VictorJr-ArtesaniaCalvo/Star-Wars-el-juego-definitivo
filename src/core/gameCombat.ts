// Combate del jugador (sacado de Game.ts sin cambiar nada): disparo del bláster, puntería (desvío y ayuda táctil),
// granadas (sacar, lanzar, explosión) y daño recibido.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EYE_CROUCH, EYE_STAND } from '../player/PlayerController';
import { BLASTER } from '../weapons/Blaster';
import { GRENADE } from '../weapons/Grenade';
import { NOT_ALLIES } from '../allies/Ally';
import type { Game } from './Game';

const SPREAD_HIP = (1.6 * Math.PI) / 180; // desvío máximo de un disparo desde la cadera
const SPREAD_ADS = (0.12 * Math.PI) / 180;
const ASSIST_CONE = (6 * Math.PI) / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Botón de granada pulsado: la mano izquierda suelta el rifle y coge una granada del cinturón (se lanza al volver a disparar; pulsar otra vez el botón la guarda). */
export function startGrenade(g: Game) {
  if (g.mode !== 'playing' || g.state.players[0].grenades <= 0 || g.grenadeCd > 0) return;
  g.viewModel.grenadeStart();
}

/** La granada sale de la mano (`from`, en el mundo; null = desde los ojos) hacia donde miras. */
export function throwGrenade(g: Game, from: THREE.Vector3 | null) {
  const p = g.state.players[0];
  if (g.mode !== 'playing' || p.grenades <= 0) return;
  p.grenades--;
  g.grenadeCd = GRENADE.cooldown;
  g.hud.setGrenades(p.grenades);
  const eye = eyePos(g, g.v1);
  const cp = Math.cos(g.pitch);
  const dir = g.v2.set(-Math.sin(g.yaw) * cp, Math.sin(g.pitch), -Math.cos(g.yaw) * cp);
  if (from) {
    // desde la mano, hacia el punto al que apunta la mira (a 25 m), para que caiga donde miras aunque salga de la izquierda
    const aim = g.v3.copy(eye).addScaledVector(dir, 25);
    g.grenadeSys.throwFrom(from, dir.copy(aim).sub(from).normalize());
  } else g.grenadeSys.throwFrom(eye, dir);
  g.audio.grenadeThrow();
}

/** Explosión de área: daño a los droides (y a ti si estás cerca), menos si hay rocas o muros por medio. A los compañeros, nada (sin fuego amigo). */
export function explodeGrenade(g: Game, at: THREE.Vector3) {
  const R = GRENADE.radius;
  const origin = new THREE.Vector3(at.x, at.y + 0.25, at.z);
  // Solo cuentan las rocas y el terreno como pantalla (los droides no tapan la onda).
  const covered = (to: THREE.Vector3, dist: number) => {
    const dir = to.clone().sub(origin).normalize();
    const hit = g.physics.castRay(new RAPIER.Ray(origin, dir), dist, true, undefined, NOT_ALLIES, undefined, g.localPlayer.body, (c) => !g.enemies.find(c.handle));
    return !!hit && hit.timeOfImpact < dist - 0.35;
  };
  const falloff = (d: number) => Math.max(0, 1 - d / R);

  for (const d of g.enemies.droids) {
    if (!d.state.alive) continue;
    const chest = d.aimPoint(new THREE.Vector3());
    const dist = chest.distanceTo(origin);
    if (dist >= R) continue;
    let dmg = GRENADE.maxDamage * falloff(dist);
    if (dist > 1 && covered(chest, dist)) dmg *= 0.4;
    if (dmg < 1) continue;
    const killed = d.hit(dmg, g.enemies.context, true); // las granadas atraviesan el escudo
    g.hud.hit(killed);
    if (killed) registerKill(g);
  }

  const p = g.localPlayer.state;
  const body = new THREE.Vector3(p.x, p.y + (p.crouching ? 0.6 : 1.2), p.z);
  const dp = body.distanceTo(origin);
  if (dp < R) {
    let dmg = GRENADE.selfDamage * falloff(dp);
    if (dp > 1 && covered(body, dp)) dmg *= 0.4;
    if (dmg >= 1) damagePlayer(g, dmg, at.x, at.z);
  }
  g.shake = Math.max(g.shake, Math.min(1, 1.2 - dp / 28));
  g.effects.explosion(at.x, at.y, at.z, R);
  g.hud.flash(Math.max(0, 1 - dp / 18)); // fogonazo en pantalla si estalla cerca
  g.audio.grenadeExplosion(at.x, at.y, at.z); // la explosión grabada del detonador, en el mismo instante
}

/** Una baja más. */
export function registerKill(g: Game) {
  g.state.kills++;
}

/** El jugador recibe un disparo. `fx, fz` = de dónde viene. */
export function damagePlayer(g: Game, amount: number, fx: number, fz: number) {
  if (g.mode !== 'playing') return;
  const p = g.state.players[0];
  // Dirección de donde viene el disparo, respecto a hacia dónde mira el jugador.
  const dx = fx - p.x, dz = fz - p.z;
  const fwd = dx * -Math.sin(g.yaw) + dz * -Math.cos(g.yaw);
  const right = dx * Math.cos(g.yaw) + dz * -Math.sin(g.yaw);
  g.hud.damaged(amount, (Math.atan2(right, fwd) * 180) / Math.PI);
  if (g.settings.data.invincible) return;
  p.health = Math.max(0, p.health - amount);
  if (p.health <= 0) g.endRun();
}

function eyePos(g: Game, out: THREE.Vector3) {
  const p = g.localPlayer.state;
  return out.set(p.x, p.y + (p.crouching ? EYE_CROUCH : EYE_STAND), p.z);
}

/** Dispara un rayo en línea recta desde los ojos hacia donde se mira. */
export function shoot(g: Game) {
  const eye = eyePos(g, g.v1);
  const dir = aimDirection(g, g.v2);
  // los disparos atraviesan a los compañeros (sin fuego amigo)
  const hit = g.physics.castRay(new RAPIER.Ray(eye, dir), BLASTER.range, true, undefined, NOT_ALLIES, undefined, g.localPlayer.body);
  const dist = hit ? hit.timeOfImpact : BLASTER.range;
  const end = g.v3.copy(eye).addScaledVector(dir, dist);

  g.shots++;
  let kind: 'ground' | 'droid' | 'shield' = 'ground';
  if (hit) {
    g.effects.flash(end);
    const droid = g.enemies.find(hit.collider.handle);
    if (droid) {
      const killed = droid.hit(BLASTER.damage, g.enemies.context);
      g.hits++;
      if (killed) registerKill(g);
      g.hud.hit(killed, droid.lastShielded);
      kind = droid.lastShielded ? 'shield' : 'droid';
    }
    g.effects.impact(end, dir, kind);
  }
  g.camera.updateMatrixWorld();
  const muzzlePos = g.viewModel.muzzle.getWorldPosition(g.v1);
  g.effects.bolt(muzzlePos, end);
  g.viewModel.shot();
  g.audio.playerShot();
}

/** Hacia dónde sale el disparo: donde miras, con un pequeño desvío al azar si disparas desde la cadera. */
function aimDirection(g: Game, out: THREE.Vector3) {
  const cp = Math.cos(g.pitch);
  out.set(-Math.sin(g.yaw) * cp, Math.sin(g.pitch), -Math.cos(g.yaw) * cp);
  const spread = g.ads ? SPREAD_ADS : SPREAD_HIP;
  const r = spread * Math.sqrt(Math.random());
  const a = Math.random() * Math.PI * 2;
  // vectores "derecha" y "arriba" respecto a la mirada
  const rx = Math.cos(g.yaw), rz = -Math.sin(g.yaw);
  const ux = -Math.sin(g.pitch) * -Math.sin(g.yaw), uy = cp, uz = -Math.sin(g.pitch) * -Math.cos(g.yaw);
  const k1 = Math.tan(r) * Math.cos(a), k2 = Math.tan(r) * Math.sin(a);
  out.x += rx * k1 + ux * k2;
  out.y += uy * k2;
  out.z += rz * k1 + uz * k2;
  return out.normalize();
}

/**
 * Ayuda ligera al apuntar (solo táctil): cerca de un enemigo visible la mira se mueve
 * más despacio y se acerca un poco a él.
 */
export function aimAssist(g: Game, inp: { yaw: number; pitch: number }, dt: number) {
  const eye = eyePos(g, g.v1);
  let best = ASSIST_CONE, bestYaw = 0, bestPitch = 0;
  for (const d of g.enemies.droids) {
    if (!d.state.alive) continue;
    const to = d.aimPoint(g.v2).sub(eye);
    const dist = to.length();
    if (dist > 90) continue;
    const yawErr = wrap(Math.atan2(-to.x, -to.z) - g.yaw);
    const pitchErr = Math.asin(to.y / dist) - g.pitch;
    const ang = Math.hypot(yawErr, pitchErr);
    if (ang >= best) continue;
    // ¿Hay algo en medio?
    const hit = g.physics.castRay(new RAPIER.Ray(eye, to.divideScalar(dist)), dist, true, undefined, NOT_ALLIES, undefined, g.localPlayer.body);
    if (hit && hit.collider.handle !== d.collider.handle) continue;
    best = ang; bestYaw = yawErr; bestPitch = pitchErr;
  }
  if (best >= ASSIST_CONE) return;
  inp.yaw *= 0.6;
  inp.pitch *= 0.6;
  const pull = Math.min(1, dt * 2.2);
  inp.yaw -= bestYaw * pull;
  inp.pitch -= bestPitch * pull;
}
