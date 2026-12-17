import * as THREE from 'three';
import { buildFlyingLaat, CommandoModel, playerTrooper } from './actors';
import { createB1, poseB1 } from '../enemies/B1Rig';
import { createDroideka, dekaBounds, poseDroideka, ROLL } from '../enemies/DroidekaRig';
import { DROID_SCALE } from '../enemies/sizes';
import { withDroidWear } from '../enemies/droidWear';
import { withLightFloor } from '../world/lightFill';
import { caveMouth } from '../world/cave';
import { clipDuration, getClip } from '../anim/mixamo';
import { ARENA2, CARRERA, CLON2, COMANDO2, DROIDES_CAÑON, GUNPLAY2, TOMAS2, VUELO2, type Toma2 } from './script2';
import { trooperModelReady } from '../player/commandoModel';
import { COMPANEROS } from '../allies/allyConfig';
import { crateMesh } from '../world/wreckage';
import type { ArenaCinematic, B1Actor } from './ArenaCinematic';
import { arena2, clamp01, durOf, lerp, orbitTime, RUN_NATURAL, smooth } from './arenaCineUtil';
import {
  allyFire, buildArenaFx, distantFire, droidFires, enemyFire, engineByDistance, flybySound, flyPass, orbitShip, ownFire, showArenaFx,
} from './arenaCineFx';

// ============================================================================
//  CINEMÁTICA DE PASO A LA ARENA: actores y tomas
// ============================================================================
// Parte del reproductor (ArenaCinematic.ts): monta los actores (comando, cañonera, B1, droidekas) y, en cada imagen, coloca
// la cámara y las posturas según la toma que toca. Las funciones reciben la cinemática (`c`) y usan sus datos.
// ============================================================================

// ---------- Actores ----------
export function buildArenaActors(c: ArenaCinematic) {
  const { scene } = c.d;
  const root = new THREE.Group();
  root.name = 'cinematica-arena';
  c.root = root;
  // mi personaje (el elegido en EQUIPO › PERSONAJE) con sus animaciones
  const kind = playerTrooper();
  c.clips = {
    run: getClip('Rifle_Run', kind)!, stop: getClip('Rifle_Run_To_Stop', kind)!, crouch: getClip('Crouch_Rapid_Fire', kind)!,
    kneel: getClip('Rifle_Kneel_To_Stand', kind)!, idle: getClip('Rifle_Idle', kind)!, aim: getClip('Rifle_Aiming_Idle', kind)!,
    gunplay: getClip('Gunplay', kind) ?? getClip('Crouch_Rapid_Fire', kind)!, // (si faltara, la de antes)
  };
  // comando (con el agarre del arma calculado con la postura de disparo agachado)
  const cmd = new CommandoModel(1.85, kind);
  cmd.calibrateGrip(c.clips.crouch, 0);
  for (const m of cmd.group.children) m.traverse((o) => { o.castShadow = true; });
  root.add(cmd.group);
  c.cmd = cmd;
  // Soldado Clon Fase 1 a un lado, tras su propia caja, disparando agachado con el E-5 (como los compañeros; Víctor, 2026-12-16)
  const allyClip = getClip('Crouch_Rapid_Fire', 'clone');
  if (trooperModelReady('clone') && allyClip) {
    const ally = new CommandoModel(COMPANEROS.altura, 'clone', 'e5', COMPANEROS.tamanoArma);
    ally.calibrateGrip(allyClip, 0);
    for (const m of ally.group.children) m.traverse((o) => { o.castShadow = true; });
    root.add(ally.group);
    c.ally = ally;
    const crate = crateMesh('long', 11);
    root.add(crate);
    c.allyCrate = crate;
  }
  // cuánto avanza «correr y pararse» (al pasar luego a la de reposo, el comando se queda donde frenó)
  cmd.group.position.set(0, 0, 0); cmd.group.rotation.set(0, 0, 0);
  cmd.animateMix({ clip: c.clips.stop, t: clipDuration(c.clips.stop) }, null);
  const a = cmd.hipsWorld(new THREE.Vector3());
  cmd.animateMix({ clip: c.clips.idle, t: 0 }, null);
  const b = cmd.hipsWorld(new THREE.Vector3());
  c.stopShift.set(a.x - b.x, 0, a.z - b.z);
  // cañonera en vuelo (la misma de la cinemática inicial)
  c.ship = buildFlyingLaat();
  root.add(c.ship);
  // droides: material como en la partida
  const mat = withDroidWear(withLightFloor(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 28, specular: 0x3a342e })));
  const b1 = (x: number, z: number, lod: number): B1Actor => {
    const { mesh, bones } = createB1(mat);
    if (bones.lods?.[lod]) mesh.geometry = bones.lods[lod];
    mesh.scale.setScalar(DROID_SCALE.b1);
    mesh.rotation.order = 'YXZ';
    mesh.castShadow = true;
    root.add(mesh);
    return { mesh, bones, x, z, yaw: 0, phase: Math.random() * 6 };
  };
  c.canyonB1 = DROIDES_CAÑON.map(([x, z]) => b1(x, z, 1));
  c.arenaB1 = ARENA2.b1.map((p) => b1(p.x, p.z, 0));
  const dekaMat = withDroidWear(withLightFloor(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 30, specular: 0x4a443c })));
  c.dekas = ARENA2.dekas.map(() => {
    const { mesh, bones } = createDroideka(dekaMat);
    mesh.scale.setScalar(DROID_SCALE.droideka);
    mesh.rotation.order = 'YXZ';
    mesh.castShadow = true;
    const bd = bones.lods ? dekaBounds(bones.lods[1]) : { y: 0.95, z: 0, r: 1 };
    const shield = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    shield.position.set(0, bd.y, bd.z);
    shield.visible = false;
    mesh.add(shield);
    root.add(mesh);
    return { mesh, bones, shield, shieldR: bd.r };
  });
  // polvo en el aire de la arena y haces de luz que entran por arriba
  c.arenaFx = buildArenaFx(c);
  root.add(c.arenaFx);
  // camino de la carrera: los puntos del guion, la boca de la cueva y unos metros dentro
  const m = caveMouth();
  const pts = CARRERA.puntos.map(([x, z]) => new THREE.Vector3(x, 0, z));
  pts.push(new THREE.Vector3(m.x + m.out[0] * 1.6, 0, m.z), new THREE.Vector3(m.x, 0, m.z), new THREE.Vector3(m.x - m.out[0] * CARRERA.dentro, 0, m.z));
  c.path = pts;
  c.pathLen = [0];
  for (let i = 1; i < pts.length; i++) c.pathLen.push(c.pathLen[i - 1] + pts[i].distanceTo(pts[i - 1]));
  // la carrera va de forma que cruce la boca en el segundo `cruza` de la toma 5 (antes de que la tape la cortinilla)
  const mouthS = c.pathLen[pts.length - 2];
  c.runStart = mouthS - CARRERA.velocidad * CARRERA.cruza;
  for (const o of root.children) o.visible = false;
  c.arenaFx.visible = false;
  scene.add(root);
}

// ---------- Lo que pasa en cada toma ----------
export function animateShot(c: ArenaCinematic, s: Toma2, u: number, dt: number) {
  const C = c.clips!, cmd = c.cmd!;
  const cx = COMANDO2.x, cz = COMANDO2.z;
  const head = (x: number, z: number) => c.G(x, 1.15, z);
  switch (s.id) {
    case 'pasada': {
      flyPass(c, c.t - c.starts[c.shot]);
      const cam = c.G(VUELO2.camara[0], VUELO2.camara[1], VUELO2.camara[2]);
      // la cámara sigue a la nave con algo de retraso (sin llegar a mirar justo arriba)
      const target = c.ship!.position.clone();
      const k = smooth(u / 1.2);
      const start = c.G(VUELO2.camara[0] - 2, 20, VUELO2.camara[2] + 40);
      c.look(cam, start.lerp(target, 0.35 + 0.65 * k));
      if (c.sounds.hasFlyby()) flybySound(c, u, dt);
      else engineByDistance(c, dt);
      break;
    }
    case 'combate': {
      c.place(cmd.group, cx, cz, 0);
      // se asoma por encima de la caja, dispara y se vuelve a agachar («Gunplay»; antes «Crouch_Rapid_Fire», que ahora lleva el clon)
      cmd.animateMix({ clip: C.gunplay, t: GUNPLAY2.desde + u }, null);
      showCanyonDroids(c, c.t);
      showAlly(c, c.t);
      if (cmd.hipsWorld(c.v1).y - c.gh(cx, cz) > 0.75) ownFire(c, u, 0.55); // solo dispara asomado
      enemyFire(c, head(cx, cz), 2.2, 0.1, 0.28);
      // de lado, algo girada hacia el norte: los disparos azules y rojos cruzan la imagen
      c.look(c.G(cx + 3.7, 1.15, cz + 0.7), c.G(cx - 0.4, 1.05, cz - 2.5));
      orbitShip(c, u - durOf('combate'), true); // la cañonera, lejos, ya vuelve hacia aquí
      break;
    }
    case 'radioA': case 'radioB': {
      const k = s.id === 'radioA' ? u : durOf('radioA') + u; // segundos desde que empezó la toma 3A
      c.place(cmd.group, cx, cz, 0);
      showCanyonDroids(c, c.t);
      // deja de disparar: de la postura de disparo pasa a la de rodilla en tierra; la mano al casco; mira al cielo siguiendo a la nave
      const shipP = orbitShip(c, k, true);
      const me = head(cx, cz);
      const rel = shipP.clone().sub(me);
      const elev = Math.atan2(rel.y, Math.hypot(rel.x, rel.z));
      const az = Math.atan2(-rel.x, -rel.z); // 0 = al frente (norte), + = a su izquierda
      const lookK = smooth((k - 1.0) / 1.2);
      showAlly(c, c.t);
      // (sale de donde le dejó la toma 2: agachado tras la caja al acabar «Gunplay»)
      const gp = Math.min(clipDuration(C.gunplay), GUNPLAY2.desde + durOf('combate') + k);
      cmd.animateMix({ clip: C.kneel, t: 0.02 }, { clip: C.gunplay, t: gp, w: 1 - smooth(k / 0.45) }, {
        helmet: smooth((k - 0.3) / 0.5),
        lookUp: lookK * Math.min(0.8, elev * 0.85),
        lookSide: lookK * Math.max(-0.9, Math.min(0.9, az * 0.6)),
      });
      if (k < 2.5 * durOf('radioA') / 4) enemyFire(c, head(cx, cz), 3.0, 0.55, 1.2); else distantFire(c, dt); // los disparos cercanos paran a media toma 3A
      if (s.id === 'radioA') {
        const e = smooth(u / s.duracion);
        c.look(c.G(cx + 1.25 - 0.25 * e, 1.38, cz - 2.75 + 0.4 * e), c.G(cx, 1.12, cz));
      } else {
        // desde abajo, junto al comando: la cañonera da vueltas sobre el cañón
        const cam = c.G(cx - 0.75, 0.45, cz + 1.1);
        const tgt = shipP.clone().lerp(c.G(cx, 1.3, cz), 0.12);
        c.look(cam, tgt);
      }
      engineByDistance(c, dt);
      break;
    }
    case 'respuesta': {
      showCanyonDroids(c, c.t);
      showAlly(c, c.t);
      orbitShip(c, orbitTime() + u, true);
      distantFire(c, dt);
      // se levanta (la mano baja del casco) y arranca a correr hacia la cueva
      const kt = Math.max(0, u - 0.3);
      const standDur = clipDuration(C.kneel);
      const runW = smooth((u - 1.7) / 0.35);
      const first = c.v2;
      c.pathAt(c.runStart, c.v1, first);
      const yaw = lerp(0, Math.atan2(-first.x, -first.z), smooth((u - 1.35) / 0.7));
      const pos = c.v1.set(cx, 0, cz).addScaledVector(first, Math.max(0, u - 1.75) * CARRERA.velocidad * 0.6);
      c.place(cmd.group, pos.x, pos.z, yaw);
      cmd.animateMix({ clip: C.kneel, t: Math.min(standDur, kt) }, runW > 0 ? { clip: C.run, t: (u - 1.7) * CARRERA.velocidad / RUN_NATURAL, loop: true, w: runW } : null,
        { helmet: 1 - smooth((u - 0.05) / 0.45), lookUp: 0.5 * (1 - smooth(u / 0.6)) });
      c.look(c.G(cx + 2.5, 1.4, cz + 2.7), c.G(cx - 0.3, 1.05 + 0.25 * smooth((u - 0.4) / 1.2), cz - 0.4));
      engineByDistance(c, dt);
      break;
    }
    case 'entrada': {
      // llega corriendo, esquivando disparos, y se mete en la cueva; la cámara, fija junto a la boca, le sigue y se queda en la entrada
      const T = u;
      const sPath = c.runStart + T * CARRERA.velocidad;
      const p = c.pathAt(sPath, c.v1, c.v2).clone();
      const dir = c.v2.clone();
      c.place(cmd.group, p.x, p.z, Math.atan2(-dir.x, -dir.z));
      cmd.animateMix({ clip: C.run, t: T * CARRERA.velocidad / RUN_NATURAL, loop: true }, null);
      const m = caveMouth();
      const inside = (m.x - p.x) * m.out[0]; // metros dentro de la cueva
      cmd.setShade(lerp(1, 0.18, smooth(inside / 2.5)));
      showCanyonDroids(c, c.t);
      if (inside < 0.5 && c.t >= c.nextDroidShot) {
        c.nextDroidShot = c.t + 0.14 + Math.random() * 0.22;
        const ahead = p.clone().addScaledVector(dir, 1 + Math.random() * 3);
        ahead.x += (Math.random() - 0.5) * 4; ahead.z += (Math.random() - 0.5) * 4;
        droidFires(c, ahead, 0.5, true);
      }
      const cam = new THREE.Vector3(m.x + m.out[0] * 7.5, 0, m.z + 6.5);
      cam.y = c.gh(cam.x, cam.z) + 1.6;
      const runner = new THREE.Vector3(p.x, c.gh(p.x, p.z) + 1.2, p.z);
      const door = new THREE.Vector3(m.x - m.out[0] * 0.8, m.y + 1.8, m.z);
      c.look(cam, runner.lerp(door, smooth((T - 0.6) / 2.0)));
      break;
    }
    case 'tunel': {
      const A = arena2().tunel;
      const z = lerp(A.desde, A.hasta, u / s.duracion);
      const speed = (A.desde - A.hasta) / s.duracion;
      c.place(cmd.group, A.x, z, 0);
      cmd.animateMix({ clip: C.run, t: u * speed / RUN_NATURAL * 1.15, loop: true }, null);
      cmd.setShade(0.1); // silueta a contraluz
      // pasos con eco: dos por cada vuelta de la animación de correr
      const phase = (u * speed / RUN_NATURAL * 1.15) / clipDuration(C.run) * 2;
      if (Math.floor(phase) !== Math.floor(c.stepPhase)) c.sounds.echoStep(0.9);
      c.stepPhase = phase;
      c.look(new THREE.Vector3(A.x + 0.55, 1.45, z + 3.1), new THREE.Vector3(...A.mira));
      showArenaFx(c, dt);
      showArenaB1(c, 0, false);
      break;
    }
    case 'arena': {
      const e = smooth(u / s.duracion), A = arena2().aerea;
      c.look(new THREE.Vector3(...A.desde).lerp(c.v1.set(...A.hasta), e), new THREE.Vector3(...A.miraDesde).lerp(c.v2.set(...A.miraHasta), e));
      showArenaFx(c, dt);
      showArenaB1(c, 0, false);
      break;
    }
    case 'droides': {
      const A = arena2();
      c.place(cmd.group, A.tunel.x, A.frena, 0);
      cmd.setShade(1);
      const stopDur = clipDuration(C.stop);
      if (u < stopDur) cmd.animateMix({ clip: C.stop, t: u }, null);
      else idleAfterStop(c, u - stopDur, u);
      showArenaB1(c, u, true);
      c.look(new THREE.Vector3(A.tunel.x + 0.9, 1.75, A.frena + 1.6), new THREE.Vector3(...A.mira.droides));
      showArenaFx(c, dt);
      break;
    }
    case 'dekas': case 'escudos': case 'cierre': {
      const T = c.t - c.starts[TOMAS2.findIndex((q) => q.id === 'dekas')];
      const tDroides = TOMAS2.find((q) => q.id === 'droides')!.duracion;
      const stopDur = clipDuration(C.stop);
      const end = c.stopEnd();
      if (s.id === 'cierre') {
        c.place(cmd.group, end.x, end.z, 0);
        const w = smooth(u / 0.45);
        cmd.animateMix({ clip: C.aim, t: u, loop: true }, { clip: C.idle, t: tDroides - stopDur + T, loop: true, w: 1 - w });
      } else idleAfterStop(c, tDroides - stopDur + T, tDroides + T);
      showArenaB1(c, tDroides + T, true);
      const P = dekaUpdate(c, T);
      const M = arena2().mira;
      if (s.id === 'dekas') c.look(new THREE.Vector3(end.x + 1.5, 1.3, end.z + 2.3), new THREE.Vector3(...M.dekas));
      else if (s.id === 'escudos') {
        // primer plano del primer droideka; el otro, detrás y desenfocado por la distancia
        const p0 = P[0], toCmd = new THREE.Vector3(end.x - p0.x, 0, end.z - p0.z).normalize();
        const side = new THREE.Vector3(-toCmd.z, 0, toCmd.x);
        const cam = p0.clone().addScaledVector(toCmd, 3.6).addScaledVector(side, -1.2);
        cam.y = 1.15;
        c.look(cam, new THREE.Vector3(p0.x, 0.92, p0.z).addScaledVector(side, 0.25));
      } else c.look(new THREE.Vector3(end.x + 1.2, 1.7, end.z + 2.4), new THREE.Vector3(...M.cierre));
      showArenaFx(c, dt);
      break;
    }
    case 'ronda':
      break;
  }
}

/** De pie en reposo donde frenó (con un paso suave desde la última postura de «correr y pararse»). */
export function idleAfterStop(c: ArenaCinematic, ti: number, _total: number) {
  const C = c.clips!, cmd = c.cmd!;
  const end = c.stopEnd();
  c.place(cmd.group, end.x, end.z, 0);
  const w = 1 - smooth(ti / 0.35);
  cmd.animateMix({ clip: C.idle, t: ti, loop: true }, w > 0 ? { clip: C.stop, t: clipDuration(C.stop), w, hips: false } : null);
  c.endAt = { x: end.x, z: end.z, yaw: 0 };
}

/** El clon de al lado, agachado tras su caja y disparando ráfagas a los B1 (tomas 2 a 4). `t`: segundos para su animación. */
export function showAlly(c: ArenaCinematic, t: number) {
  const a = c.ally;
  if (!a) return;
  const clip = getClip('Crouch_Rapid_Fire', 'clone');
  if (!clip) return;
  const x = COMANDO2.x + CLON2.x, z = COMANDO2.z + CLON2.z;
  a.group.visible = true;
  c.place(a.group, x, z, c.yawTo(x, z, x - 0.3, z - 6)); // mirando al norte, un poco hacia los droides
  a.animateMix({ clip, t: t + 0.37, loop: true }, null);
  const k = c.allyCrate!;
  k.visible = true;
  const kx = COMANDO2.x + CLON2.caja.x, kz = COMANDO2.z + CLON2.caja.z;
  k.position.set(kx, c.gh(kx, kz) - 0.06, kz);
  k.rotation.set(0, THREE.MathUtils.degToRad(CLON2.caja.giro), 0);
  allyFire(c);
}

/** B1 del tiroteo del cañón, de pie disparando (se balancean un poco). */
export function showCanyonDroids(c: ArenaCinematic, t: number) {
  for (const b of c.canyonB1) {
    b.mesh.visible = true;
    b.mesh.position.set(b.x, c.gh(b.x, b.z), b.z);
    b.mesh.rotation.y = c.yawTo(b.x, b.z, COMANDO2.x, COMANDO2.z);
    poseB1(b.bones, 1, 0.15, b.phase + t * 1.3);
  }
}

/** B1 de la arena: de espaldas; a partir de su segundo `gira` se vuelven hacia el comando, dando unos pasos y subiendo el arma. */
export function showArenaB1(c: ArenaCinematic, u: number, turning: boolean) {
  const end = c.stopEnd();
  arena2().b1.forEach((p, i) => {
    const b = c.arenaB1[i];
    b.mesh.visible = true;
    const k = turning ? smooth((u - p.gira) / 0.6) : 0;
    const away = Math.PI * 0 + (i % 2 ? 0.25 : -0.2); // mirando al norte (de espaldas al túnel), cada uno algo distinto
    const face = c.yawTo(p.x, p.z, end.x, end.z);
    let dy = face - away;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    b.mesh.position.set(p.x, 0, p.z);
    b.mesh.rotation.y = away + dy * k;
    const walk = turning ? Math.sin(Math.PI * clamp01((u - p.gira) / 0.6)) * 0.8 : 0;
    poseB1(b.bones, lerp(0.84, 1, k), walk, b.phase + u * 4);
  });
}

/** Droidekas: ruedan hasta su sitio, frenan, se despliegan y encienden el escudo. Devuelve dónde están. */
export function dekaUpdate(c: ArenaCinematic, T: number) {
  const A = arena2();
  const end = c.stopEnd();
  const ring = ROLL.ring * DROID_SCALE.droideka;
  const out: THREE.Vector3[] = [];
  A.dekas.forEach((dk, i) => {
    const a = c.dekas[i];
    a.mesh.visible = true;
    const [x0, z0] = dk.desde, [x1, z1] = dk.hasta;
    const k = clamp01(T / A.rueda);
    const e = 1 - (1 - k) * (1 - k); // frena al llegar
    const x = lerp(x0, x1, e), z = lerp(z0, z1, e);
    const dist = Math.hypot(x1 - x0, z1 - z0) * e;
    const dep = clamp01((T - A.rueda - 0.05) / A.despliega);
    const rollYaw = c.yawTo(x0, z0, x1, z1), faceYaw = c.yawTo(x1, z1, end.x, end.z);
    let dy = faceYaw - rollYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    a.mesh.position.set(x, 0, z);
    a.mesh.rotation.y = rollYaw + dy * smooth(dep * 1.6);
    poseDroideka(a.bones, smooth(dep), dist / ring, c.t);
    // escudo: aparece de golpe y se asienta
    if (c.shieldsAt >= 0) {
      const st = c.t - c.shieldsAt;
      const pop = clamp01(st / 0.22);
      a.shield.visible = true;
      a.shield.scale.setScalar(a.shieldR * lerp(0.55, 1, 1 - (1 - pop) * (1 - pop)) * (1 + 0.05 * Math.exp(-st * 5) * Math.sin(st * 40)));
      (a.shield.material as THREE.MeshBasicMaterial).opacity = (0.13 + 0.45 * Math.exp(-st * 3.2)) * 0.8;
    } else a.shield.visible = false;
    out.push(new THREE.Vector3(x, 0, z));
  });
  return out;
}
