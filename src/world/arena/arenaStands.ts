import * as THREE from 'three';
import { makeRng } from '../terrain';
import { box, tierFront, tierTop } from './greybox';
import { ARENA_A, ARENA_B, CLIFF, DOORS, DOOR, POSTS, TIERS, WALL, doorAngle, floorHeight, ovalDist, ovalPoint } from './layout';
import {
  CLIFF_BASE, CLIFF_Y0, DOOR_TIERS, H_MAIN, LIP_T, STAIRS, STEP_RISE, TAU, WALKWAY, contactAO, lerp, nearAngle, setAttr, smooth, standsHeight, sweep, wrap,
  type PP, type Parts,
} from './arenaKit';

// ARENA — SUELO, GRADAS Y COLUMNAS: suelo con el surco, piedrecitas, muro bajo, anillos de gradas, escaleras, postes,
// pared de roca alta y columnas orgánicas (separado de arena.ts sin cambiar nada).

// ── Suelo (con el surco de impacto) y piedrecitas ──────────────────────────

export function buildFloor(parts: Parts) {
  const NR = 40, NT = 160;
  const pos: number[] = [], idx: number[] = [];
  pos.push(0, floorHeight(0, 0), 0);
  for (let r = 1; r <= NR; r++) {
    const s = r / NR;
    for (let i = 0; i < NT; i++) {
      const t = (i / NT) * TAU;
      const x = Math.cos(t) * (ARENA_A + 0.6) * s, z = Math.sin(t) * (ARENA_B + 0.6) * s;
      pos.push(x, floorHeight(x, z), z);
    }
  }
  for (let i = 0; i < NT; i++) idx.push(0, 1 + ((i + 1) % NT), 1 + i);
  for (let r = 1; r < NR; r++) {
    const a0 = 1 + (r - 1) * NT, b0 = 1 + r * NT;
    for (let i = 0; i < NT; i++) {
      const i1 = (i + 1) % NT;
      idx.push(a0 + i, a0 + i1, b0 + i, b0 + i, a0 + i1, b0 + i1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  setAttr(g, 'aOval', () => [0, 0]);
  parts.add('floor', g);
}

export function buildPebbles(parts: Parts) {
  const rng = makeRng(8088);
  const base = new THREE.OctahedronGeometry(1, 0);
  for (let i = 0; i < 650; i++) {
    // la mitad, en la franja junto al muro (donde se acumulan); el resto, sueltas por toda la arena
    let x: number, z: number;
    if (i < 330) { const [px, pz] = ovalPoint(rng() * TAU, -0.6 - Math.pow(rng(), 1.6) * 6); x = px; z = pz; }
    else { const a = rng() * TAU, r = Math.sqrt(rng()) * 0.95; x = Math.cos(a) * r * ARENA_A; z = Math.sin(a) * r * ARENA_B; }
    if (DOORS.some((d) => Math.hypot(x - d.x, z - d.z) < 4)) continue;
    const s = 0.035 + Math.pow(rng(), 2.4) * 0.13;
    const g = base.clone();
    g.scale(s * (0.8 + rng() * 0.6), s * (0.45 + rng() * 0.3), s * (0.8 + rng() * 0.6));
    g.rotateY(rng() * TAU);
    g.translate(x, floorHeight(x, z) + s * 0.15, z);
    contactAO(g, floorHeight(x, z), 0.45, s * 0.6);
    parts.add('pebbles', g);
  }
}

// ── Muro bajo, pasillo y gradas (bordes redondeados) ──────────────────────

export function buildWallAndTiers(parts: Parts) {
  const h = WALL.height;
  // muro bajo con la parte de arriba redondeada
  const wallProf: PP[] = [
    { d: 0, y: 0, ao: 0.5, dust: 0.6, sharp: true }, { d: 0, y: h * 0.5, ao: 0.95 }, { d: 0, y: h - 0.32, ao: 0.92 },
    { d: -0.06, y: h - 0.14, ao: 1.0 }, { d: 0.12, y: h + 0.02, ao: 1.1 }, { d: 0.5, y: h + 0.07, ao: 1.08 },
    { d: 0.88, y: h + 0.02, ao: 1.0 }, { d: WALL.thick, y: h, ao: 0.85, sharp: true }, { d: WALKWAY, y: h, ao: 0.55, dust: 0.8 },
  ];
  for (const g of sweep(wallProf, 168, true)) parts.add('wall', g);
  for (let k = 0; k < TIERS.count; k++) {
    const d = tierFront(k), y0 = k === 0 ? h : tierTop(k - 1), top = y0 + H_MAIN;
    // muro del anillo, oscuro en el rincón de abajo (con polvo) y justo bajo el borde
    const prof: PP[] = [
      { d, y: y0, ao: 0.5, dust: 0.85, sharp: true }, { d, y: y0 + H_MAIN * 0.45, ao: 0.92 }, { d, y: top - 0.2, ao: 0.62 },
      // borde redondeado que vuela (bocel), con el canto desgastado más claro
      { d: d - 0.1, y: top - 0.12, ao: 0.6 }, { d: d - 0.2, y: top - 0.02, ao: 0.82 }, { d: d - 0.2, y: top + LIP_T * 0.6, ao: 1.08 },
      { d: d - 0.08, y: top + LIP_T, ao: 1.12 }, { d: d + 0.15, y: top + LIP_T, ao: 1.0 },
    ];
    let yy = top + LIP_T;
    for (const e of [0.9, 1.7, 2.5]) {
      prof.push({ d: d + e, y: yy, ao: 0.72, dust: 0.9, sharp: true });
      yy += STEP_RISE;
      prof.push({ d: d + e, y: yy - 0.07, ao: 1.0 }, { d: d + e + 0.08, y: yy, ao: 1.1 });
    }
    prof.push({ d: d + TIERS.depth, y: yy, ao: 0.6, dust: 0.7 });
    // los anillos de arriba se ven de lejos: menos detalle a lo largo
    const segs = k < 3 ? 128 : 92;
    for (const g of sweep(prof, segs, k < DOOR_TIERS)) parts.add('seats', g);
  }
}


/** Escaleras: tres peldaños ante el muro de cada anillo (las filas de asientos ya hacen de peldaños). */
export function buildStairs(parts: Parts) {
  for (const s of STAIRS) {
    if (Math.abs(wrap(s.t)) < 0.35) continue;
    const W = s.big ? 4.2 : 2.4;
    const yaw = Math.atan2(Math.cos(s.t), Math.sin(s.t));
    for (let k = s.big ? DOOR_TIERS : 0; k < TIERS.count; k++) {
      const y0 = k === 0 ? WALL.height : tierTop(k - 1);
      const rise = (H_MAIN + LIP_T) / 3;
      for (let i = 0; i < 3; i++) {
        const [x, z] = ovalPoint(s.t, tierFront(k) - 0.8 + (i + 0.5) * 0.27);
        const top = y0 + rise * (i + 1);
        const g = box(W, top - y0 + 0.2, 0.29, x, (top + y0 - 0.2) / 2, z, yaw);
        contactAO(g, y0, 0.35, 0.5);
        parts.add('steps', g);
      }
    }
  }
}

export function buildPosts(parts: Parts) {
  const N = 720;
  const pts: Array<[number, number, number]> = [];
  let len = 0, px = 0, pz = 0;
  for (let i = 0; i <= N; i++) {
    const [x, z] = ovalPoint((i / N) * TAU, WALL.thick / 2);
    if (i > 0) len += Math.hypot(x - px, z - pz);
    pts.push([x, z, len]);
    px = x; pz = z;
  }
  const count = Math.round(len / POSTS.spacing), step = len / count;
  for (let k = 0; k < count; k++) {
    const p = pts.find((q) => q[2] >= (k + 0.5) * step)!;
    if (DOORS.some((d) => Math.hypot(p[0] - d.x, p[1] - d.z) < DOOR.width / 2 + 3.5)) continue;
    // poste modelado: base ancha, cuerpo que se estrecha y remate redondeado
    const g = new THREE.LatheGeometry([
      new THREE.Vector2(0.42, 0), new THREE.Vector2(0.36, 0.25), new THREE.Vector2(0.26, 0.6), new THREE.Vector2(0.24, 1.1),
      new THREE.Vector2(0.3, 1.4), new THREE.Vector2(0.24, 1.6), new THREE.Vector2(0.001, 1.72),
    ], 9);
    g.translate(p[0], WALL.height, p[1]);
    contactAO(g, WALL.height, 0.4, 0.5);
    parts.add('post', g);
  }
}

// ── Pared de roca con borde irregular ──────────────────────────────────────

export function buildCliff(parts: Parts) {
  const rng = makeRng(4242);
  const NT = 330, NY = 18;
  const waves = [7, 13, 29, 61, 113].map((f, i) => ({ f, a: [2.4, 1.6, 1.0, 0.6, 0.35][i], ph: rng() * TAU }));
  const topWaves = [3, 5, 11, 19, 31].map((f, i) => ({ f, a: [6, 4, 2.8, 1.6, 1.0][i], ph: rng() * TAU }));
  const bumps = Array.from({ length: 34 }, () => ({ t: rng() * TAU, w: 0.012 + rng() * 0.035, h: (rng() < 0.6 ? 1 : -0.8) * (3 + rng() * 7) }));
  const groove = (t: number) => waves.reduce((s, w) => s + w.a * Math.sin(w.f * t + w.ph), 0);
  const topH = (t: number) => CLIFF.height + topWaves.reduce((s, w) => s + w.a * Math.sin(w.f * t + w.ph), 0)
    + bumps.reduce((sum, b) => sum + b.h * Math.max(0, 1 - Math.abs(wrap(t - b.t)) / b.w), 0);
  const pos: number[] = [], ao: number[] = [], ov: number[] = [], idx: number[] = [];
  const cols = NY + 2;
  for (let i = 0; i <= NT; i++) {
    const t = (i / NT) * TAU;
    const g = groove(t), top = topH(t);
    for (let j = 0; j <= NY; j++) {
      const h = j / NY;
      const y = CLIFF_Y0 + (top - CLIFF_Y0) * h;
      const strata = 0.7 * Math.sin(y * 0.9) + 0.5 * Math.sign(Math.sin(y * 0.35));
      const d = j === 0 ? CLIFF_BASE : CLIFF_BASE + 1.5 + 5 * h - 8 * h * h * h + g * (0.6 + 0.4 * h) + strata;
      const [x, z] = ovalPoint(t, d);
      pos.push(x, y, z);
      ao.push((j === 0 ? 0.55 : 1) * (0.7 + 0.3 * smooth(-2.5, 1.8, g)) * (0.85 + 0.15 * smooth(-1, 1, strata)));
      ov.push(t * (ARENA_A + ARENA_B + 2 * d) / 2, d);
    }
    const [bx, bz] = ovalPoint(t, CLIFF_BASE + CLIFF.thick + 6);
    pos.push(bx, top + 1.5, bz);
    ao.push(1);
    ov.push(t * (ARENA_A + ARENA_B) / 2, CLIFF_BASE + CLIFF.thick + 6);
  }
  for (let i = 0; i < NT; i++) for (let j = 0; j < cols - 1; j++) {
    const a = i * cols + j, b = a + 1, c = a + cols, e = c + 1;
    idx.push(a, c, b, b, c, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
  geo.setAttribute('aOval', new THREE.Float32BufferAttribute(ov, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  parts.add('cliff', geo);
  return topH;
}

// ── Columnas de roca orgánicas ─────────────────────────────────────────────

/**
 * Columna de roca modelada: grosor irregular con abultamientos y estrechamientos, más fina arriba, y una raíz que se ensancha mucho
 * abajo y baja por las gradas (así se ve dónde se apoya). `root`: cuántos metros baja la raíz por debajo de su base.
 */
function organicColumn(r: number, h: number, root: number, rng: () => number, radial = 16, rows = 24) {
  const bulges = Array.from({ length: 5 }, () => ({ y: rng() * h, w: 2.5 + rng() * 5, a: (rng() - 0.35) * 0.45 }));
  const lob = [rng() * TAU, rng() * TAU, rng() * TAU];
  const leanX = (rng() - 0.5) * 0.06, leanZ = (rng() - 0.5) * 0.06;
  const pos: number[] = [], ao: number[] = [], idx: number[] = [];
  const radiusAt = (y: number) => {
    const v = Math.max(0, y) / h;
    let k = 1 - 0.38 * v;
    for (const b of bulges) k *= 1 + b.a * Math.exp(-(((y - b.y) / b.w) ** 2));
    // raíz: se ensancha mucho al bajar
    k *= 1 + 0.8 * Math.exp(-(((y + root * 0.2) / (root * 0.6 + 1.5)) ** 2)) + (y < 0 ? 0.9 * Math.min(1, -y / root) : 0);
    return r * k;
  };
  for (let j = 0; j <= rows; j++) {
    const u = j / rows;
    const y = -root + (h + root) * Math.pow(u, 1.15);
    const rr = radiusAt(y), dr = radiusAt(y + 0.6) - radiusAt(y - 0.6);
    // debajo de cada abultamiento queda más oscuro; arriba del todo, redondeado
    const a = (1 - 0.35 * smooth(0, 0.5, dr)) * (y < 1 ? lerp(0.6, 1, smooth(-root, 1, y)) : 1);
    for (let i = 0; i <= radial; i++) {
      const t = (i / radial) * TAU;
      const lobe = 1 + 0.12 * Math.sin(2 * t + lob[0] + y * 0.06) + 0.08 * Math.sin(3 * t + lob[1] - y * 0.09) + 0.05 * Math.sin(5 * t + lob[2] + y * 0.2);
      const taperTop = u > 0.97 ? Math.sqrt(Math.max(0, (1 - u) / 0.03)) * 0.6 + 0.4 : 1;
      pos.push(Math.cos(t) * rr * lobe * taperTop + leanX * y, y, Math.sin(t) * rr * lobe * taperTop + leanZ * y);
      ao.push(a);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < radial; i++) {
    const a = j * (radial + 1) + i, b = a + 1, c = a + radial + 1, e = c + 1;
    idx.push(a, c, b, b, c, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const top = radiusAt(h) * 0.4;
  const cap = new THREE.SphereGeometry(Math.max(0.6, top), radial, 5, 0, TAU, 0, Math.PI / 2);
  cap.scale(1, 0.6, 1);
  cap.translate(leanX * h, h - 0.1, leanZ * h);
  return [g, cap];
}

export interface ColumnInfo { x: number; z: number; r: number; top: number }

export function buildColumns(parts: Parts, topH: (t: number) => number): ColumnInfo[] {
  const rng = makeRng(777);
  const out: ColumnInfo[] = [];
  const stairTs = STAIRS.map((s) => s.t);
  const place = (t: number, d: number, r: number, top: number, root: number, skirt = true) => {
    const [x, z] = ovalPoint(t, d);
    const base = standsHeight(d);
    for (const g of organicColumn(r, top - base, root, rng)) {
      g.translate(x, base, z);
      // la raíz se derrama sobre las gradas como una masa de roca con grosor: cerca de la columna, dos metros y pico por encima de los
      // escalones; en el borde, a ras. Así desde la arena se ve la roca bajando por los escalones hasta la columna (no «cuelga»).
      const p = g.attributes.position;
      let rsk = 0;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < base - root + 0.01) rsk = Math.max(rsk, Math.hypot(p.getX(i) - x, p.getZ(i) - z));
      for (let i = 0; i < p.count; i++) {
        const py = p.getY(i);
        if (py > base + 3) continue;
        const dist = Math.hypot(p.getX(i) - x, p.getZ(i) - z);
        const ground = standsHeight(ovalDist(p.getX(i), p.getZ(i)));
        const mound = skirt ? ground - 0.15 + 2.6 * smooth(rsk, r * 1.1, dist) : Math.min(py, ground - 0.3);
        const w = 1 - smooth(base - root * 0.5, base + 3, py);
        p.setY(i, lerp(py, mound, w));
      }
      g.computeVertexNormals();
      parts.add('column', g);
    }
    out.push({ x, z, r: r * 0.85, top });
  };
  // columnas que nacen de los primeros anillos de gradas, justo detrás del muro bajo: desde la arena se ve bien su base
  const N1 = 8;
  for (let i = 0; i < N1; i++) {
    let t = ((i + 0.5 + (rng() - 0.5) * 0.3) / N1) * TAU;
    if (Math.abs(wrap(t)) < 0.55) t += 0.6;
    for (let k = 0; k < 40 && (nearAngle(t, stairTs, 0.1) || DOORS.some((dr) => Math.abs(wrap(t - doorAngle(dr))) < 0.32)); k++) t += 0.03; // ni encima de una puerta ni sobre una escalera
    const d = tierFront(1) + 0.9 + rng() * 0.6;
    place(t, d, 2.0 + rng() * 0.6, topH(t) + 4 + rng() * 10, 3);
  }
  // columnas fundidas con la pared, medio metidas en la roca (como un relieve de la propia pared)
  const N2 = 9;
  for (let i = 0; i < N2; i++) {
    const t = ((i + (rng() - 0.5) * 0.5) / N2) * TAU;
    if (Math.abs(wrap(t)) < 0.35) continue;
    place(t, CLIFF_BASE + 2.4 + rng() * 1.2, 2.8 + rng() * 1.3, topH(t) + 2 + rng() * 14, 4, false);
  }
  return out;
}
