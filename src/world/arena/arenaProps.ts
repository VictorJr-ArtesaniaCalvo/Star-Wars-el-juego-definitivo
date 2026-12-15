import * as THREE from 'three';
import { makeRng } from '../terrain';
import { box, rockGeometry } from './greybox';
import { ARENA_A, ARENA_B, COVERS, DOOR, DOORS, PILLAR, PILLARS, floorHeight, ovalDist, ovalPoint } from './layout';
import { DECAL_UV, decalMaterial } from './look';
import { CLIFF_BASE, TAU, contactAO, standsHeight, wrap, type Parts } from './arenaKit';

// ARENA — ROCAS Y RESTOS: escombros, pilares del centro, coberturas (rocas, chapa, chatarra), sus huellas para las sombras
// y las marcas del suelo (separado de arena.ts sin cambiar nada).

// ── Escombros y rocas caídas ───────────────────────────────────────────────

export function buildRubble(parts: Parts) {
  const rng = makeRng(31337);
  const piece = (x: number, y: number, z: number, s: number, flat: number, detail: 0 | 1) => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    if (detail) { const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i) * (0.85 + rng() * 0.3), Math.max(-0.35, q.getY(i)), q.getZ(i) * (0.85 + rng() * 0.3)); g.computeVertexNormals(); }
    g.scale(s * (0.8 + rng() * 0.6), s * flat, s * (0.8 + rng() * 0.6));
    g.rotateY(rng() * TAU);
    g.translate(x, y + s * flat * 0.3, z);
    contactAO(g, y, 0.5, s * flat);
    parts.add('rubble', g);
  };
  for (let i = 0; i < 46; i++) {
    const t = rng() * TAU;
    if (Math.abs(wrap(t)) < 0.3) continue;
    const d = CLIFF_BASE - 0.5 - rng() * 2.5;
    const [x, z] = ovalPoint(t, d);
    piece(x, standsHeight(d), z, 1.2 + rng() * 1.8, 0.7, 1);
    for (let k = 0; k < 3; k++) {
      const [x2, z2] = ovalPoint(t + (rng() - 0.5) * 0.05, d + (rng() - 0.5) * 2.5);
      piece(x2, standsHeight(ovalDist(x2, z2)), z2, 0.3 + rng() * 0.6, 0.6, 0);
    }
  }
  for (let i = 0; i < 70; i++) {
    const t = rng() * TAU;
    const [x, z] = ovalPoint(t, -0.35 - rng() * 1.0);
    if (DOORS.some((d) => Math.hypot(x - d.x, z - d.z) < DOOR.width / 2 + 4)) continue;
    piece(x, 0, z, 0.15 + rng() * 0.3, 0.55, 0);
  }
}

// ── Centro: pilares, rocas y el montón del surco ───────────────────────────

export function buildPillars(parts: Parts) {
  for (const p of PILLARS) {
    const g = new THREE.LatheGeometry([
      new THREE.Vector2(PILLAR.baseRadius, 0), new THREE.Vector2(PILLAR.baseRadius * 0.92, 0.5), new THREE.Vector2(PILLAR.radius * 1.15, 0.9),
      new THREE.Vector2(PILLAR.radius, 2.5), new THREE.Vector2(PILLAR.radius * 1.08, 4.2), new THREE.Vector2(PILLAR.radius * 0.88, 6.3),
      new THREE.Vector2(PILLAR.radius * 1.35, PILLAR.height), new THREE.Vector2(PILLAR.radius * 1.2, PILLAR.height + 0.45), new THREE.Vector2(0.001, PILLAR.height + 0.55),
    ], 14);
    g.translate(p.x, 0, p.z);
    contactAO(g, 0, 0.5, 0.7);
    parts.add('pillar', g);
  }
}

export function buildRocks(parts: Parts) {
  const rng = makeRng(99);
  for (const c of COVERS) {
    if (c.kind === 'roca') {
      const place = (g: THREE.BufferGeometry) => {
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(c.rot).setPosition(c.x, floorHeight(c.x, c.z), c.z));
        contactAO(g, 0, 0.5, 0.7);
        parts.add('rock', g);
      };
      const a = rockGeometry(rng); a.scale(2.3, 1.7, 1.8); a.translate(0, 0.55, 0); place(a);
      const b = rockGeometry(rng); b.scale(1.2, 1.0, 1.1); b.translate(1.9, 0.3, 1.1); place(b);
    } else if (c.kind === 'chapa') {
      // restos de chapa de la batalla: dos planchas grandes dobladas y clavadas en la arena, una tumbada encima y un tubo
      const place = (g: THREE.BufferGeometry) => {
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(c.rot).setPosition(c.x, floorHeight(c.x, c.z), c.z));
        contactAO(g, floorHeight(c.x, c.z), 0.5, 0.6);
        parts.add('plates', g);
      };
      const bent = (w: number, h: number, bend: number) => {
        const g = new THREE.BoxGeometry(w, h, 0.12, 6, 3, 1);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) + bend * (x / w) ** 2 * 2 + (rng() - 0.5) * 0.05); }
        g.computeVertexNormals();
        return g;
      };
      const a = bent(2.6, 1.5, 0.5); a.rotateX(-0.25); a.translate(-0.3, 0.6, 0); place(a);
      const b = bent(1.8, 1.2, -0.4); b.rotateY(1.2); b.rotateZ(0.2); b.translate(1.2, 0.45, 0.5); place(b);
      const top = bent(2.0, 1.3, 0.3); top.rotateX(-Math.PI / 2 + 0.15); top.rotateY(0.4); top.translate(0.1, 1.15, 0.45); place(top);
      const tube = new THREE.CylinderGeometry(0.35, 0.35, 2.2, 10, 1, true); tube.rotateZ(Math.PI / 2); tube.rotateY(-0.6); tube.translate(-0.9, 0.3, 1.0); place(tube);
    } else if (c.kind === 'monticulo') {
      // chatarra clavada en el montón de arena del final del surco
      for (let i = 0; i < 6; i++) {
        const x = c.x + (rng() - 0.5) * 3.5, z = c.z + (rng() - 0.5) * 3;
        const g = box(0.25 + rng() * 0.9, 0.06 + rng() * 0.08, 0.3 + rng() * 0.8, 0, 0, 0, rng() * 6, (rng() - 0.5) * 1.6, (rng() - 0.5) * 1.6);
        g.translate(x, floorHeight(x, z) + 0.05, z);
        parts.add('scrap', g);
      }
    }
  }
}

/** Huella de cada obstáculo bajo (pilares, rocas, restos de chapa) para las sombras del sol y el oscurecimiento del suelo. */
export function blockers() {
  const out: Array<{ x: number; z: number; r: number; h: number }> = [];
  for (const p of PILLARS) out.push({ x: p.x, z: p.z, r: PILLAR.radius, h: PILLAR.height + 0.5 });
  for (const c of COVERS) {
    if (c.kind === 'roca') out.push({ x: c.x, z: c.z, r: 1.9, h: 1.9 }, { x: c.x + Math.cos(c.rot) * 1.9 + Math.sin(c.rot) * 1.1, z: c.z - Math.sin(c.rot) * 1.9 + Math.cos(c.rot) * 1.1, r: 1.0, h: 1.1 });
    else if (c.kind === 'chapa') out.push({ x: c.x, z: c.z, r: 1.5, h: 1.4 });
  }
  return out;
}

// ── Marcas en el suelo ─────────────────────────────────────────────────────

export function buildDecals(group: THREE.Group) {
  const rng = makeRng(2024);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const inFurrow = (x: number, z: number) => Math.abs(floorHeight(x, z)) > 0.04;
  const quad = (cx: number, cz: number, ang: number, w: number, l: number, u: readonly [number, number], v0 = 0, v1 = 1) => {
    if (inFurrow(cx, cz)) return;
    const c = Math.cos(ang), s = Math.sin(ang), b = pos.length / 3;
    for (const [a, bb, uu, vv] of [[-w / 2, -l / 2, u[0], v0], [w / 2, -l / 2, u[1], v0], [w / 2, l / 2, u[1], v1], [-w / 2, l / 2, u[0], v1]]) {
      pos.push(cx + a * c + bb * s, 0.02, cz - a * s + bb * c);
      uv.push(uu, vv);
    }
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  };
  // arena pisada y removida a manchas irregulares en los caminos de las puertas, con alguna huella suelta
  for (const d of DOORS) {
    for (let k = 0; k < 7; k++) {
      const s = 3 + k * 3.6 + rng() * 2, lat = (rng() - 0.5) * 5;
      const x = d.x - d.out[0] * s - d.out[1] * lat, z = d.z - d.out[1] * s + d.out[0] * lat;
      const w = 2.5 + rng() * 3;
      quad(x, z, rng() * TAU, w, w * (1.2 + rng() * 0.6), DECAL_UV.trample, 0, 1);
      if (rng() < 0.6) quad(x + (rng() - 0.5) * 3, z + (rng() - 0.5) * 3, rng() * TAU, 1.0, 2.0, DECAL_UV.prints, 0, 1);
    }
  }
  // arrastres anchos y suaves
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU, r = 7 + rng() * 16;
    quad(Math.cos(a) * r * 0.85, Math.sin(a) * r, rng() * TAU, 2.4, 6 + rng() * 5, DECAL_UV.drag);
  }
  // quemaduras de disparos y explosiones, más junto a las coberturas
  for (let i = 0; i < 14; i++) {
    let x: number, z: number;
    if (i < 9) { const c = COVERS[Math.floor(rng() * COVERS.length)]; x = c.x + (rng() - 0.5) * 7; z = c.z + (rng() - 0.5) * 7; }
    else { const a = rng() * TAU, r = rng() * 0.8; x = Math.cos(a) * r * ARENA_A; z = Math.sin(a) * r * ARENA_B; }
    const s = 1.2 + rng() * 3;
    quad(x, z, rng() * TAU, s, s, DECAL_UV.scorch, 0.25, 0.75);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, decalMaterial());
  m.renderOrder = 1;
  m.name = 'marcas';
  group.add(m);
}
