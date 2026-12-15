// Lo que ve un droide: si cabe en un punto y si desde un punto del suelo se ve al jugador o a un compañero (sacado de DroidBrain.ts).
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { groundHeight } from '../world/zone';
import type { BrainContext } from './DroidBrain';

/** A quién puede disparar un droide: el jugador o un compañero (pies, postura y cuerpo sólido). */
export interface AimTarget { x: number; y: number; z: number; crouching: boolean; collider: number }

const _dir = new THREE.Vector3(), _org = new THREE.Vector3();
let _probe: RAPIER.Capsule | null = null;
/** ¿Cabe un droide de pie en ese punto (sin rocas ni muros; los demás droides no cuentan)? */
export function freeSpot(x: number, z: number, ctx: BrainContext) {
  _probe ??= new ctx.rapier.Capsule(0.55, 0.35);
  let blocked = false;
  ctx.physics.intersectionsWithShape({ x, y: groundHeight(x, z) + 1.3, z }, { x: 0, y: 0, z: 0, w: 1 }, _probe, (c) => {
    if (ctx.isDroid(c.handle)) return true;
    blocked = true;
    return false;
  });
  return !blocked;
}
/** ¿Se vería al jugador desde ese punto del suelo (a la altura del pecho de un droide)? */
export function losFrom(x: number, z: number, ctx: BrainContext, T: { x: number; y: number; z: number; crouching: boolean }) {
  const R = ctx.rapier;
  const oy = groundHeight(x, z) + 1.4;
  const tx = T.x, ty = T.y + (T.crouching ? 0.6 : 1.2), tz = T.z;
  _dir.set(tx - x, ty - oy, tz - z);
  const len = _dir.length();
  if (len < 0.5) return true;
  _dir.divideScalar(len);
  _org.set(x, oy, z);
  const h = ctx.physics.castRay(new R.Ray(_org, _dir), len + 1, true, undefined, undefined, undefined, undefined, (c) => !ctx.isDroid(c.handle));
  return !!h && h.collider.handle === ctx.playerCollider();
}

/** ¿Se ve a ese objetivo (jugador o compañero) desde ese punto del suelo, a la altura del pecho de un droide? */
export function losTo(x: number, z: number, ctx: BrainContext, T: AimTarget) {
  const R = ctx.rapier;
  const oy = groundHeight(x, z) + 1.4;
  _dir.set(T.x - x, T.y + (T.crouching ? 0.6 : 1.2) - oy, T.z - z);
  const len = _dir.length();
  if (len < 0.5) return true;
  _dir.divideScalar(len);
  _org.set(x, oy, z);
  const h = ctx.physics.castRay(new R.Ray(_org, _dir), len + 1, true, undefined, undefined, undefined, undefined, (c) => !ctx.isDroid(c.handle));
  return !!h && h.collider.handle === T.collider;
}

