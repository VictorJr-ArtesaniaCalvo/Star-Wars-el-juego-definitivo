import * as THREE from 'three';
import { box, tierFront } from './greybox';
import { DOOR, DOORS, PALCO, type Door } from './layout';
import { dustMaterial } from './look';
import { DOOR_TIERS, ROOF_TOP, contactAO, lerp, lumpy, setAttr, smooth, type Parts } from './arenaKit';

// ARENA — PUERTAS Y PALCO: arcos de roca, túneles con luz al fondo, polvo, rejas y la torre del palco (separado de arena.ts sin cambiar nada).

// ── Puertas: arco de roca, túnel con luz al fondo, polvo y reja ────────────

const TUNNEL_L = 16;
const LEG_H = DOOR.height - DOOR.width / 2; // altura recta antes de empezar el arco

/** Matriz del sistema de una puerta: X = de lado, Y = arriba, Z = hacia fuera (hacia el túnel). */
function doorFrame(d: Door, s0 = 0) {
  const ox = d.out[0], oz = d.out[1];
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(-oz, 0, ox), new THREE.Vector3(0, 1, 0), new THREE.Vector3(ox, 0, oz))
    .setPosition(d.x + ox * s0, 0, d.z + oz * s0);
}

/** Silueta del hueco de la puerta (patas rectas y arco de medio punto), de abajo a la izquierda a abajo a la derecha. */
function archPoints(halfW: number, legH: number, nArc = 14) {
  const pts: THREE.Vector2[] = [new THREE.Vector2(-halfW, 0), new THREE.Vector2(-halfW, legH)];
  for (let i = 1; i < nArc; i++) { const a = Math.PI - (i / nArc) * Math.PI; pts.push(new THREE.Vector2(Math.cos(a) * halfW, legH + Math.sin(a) * halfW)); }
  pts.push(new THREE.Vector2(halfW, legH), new THREE.Vector2(halfW, 0));
  return pts;
}

export function buildDoors(parts: Parts, extras: THREE.Group) {
  const W = DOOR.width, hw = W / 2;
  const dust = dustMaterial();
  for (const d of DOORS) {
    const east = d.name === 'este';
    // frente: una placa gruesa con el hueco en arco (tapa el corte recto de las gradas)
    const face = new THREE.Shape();
    const fw = hw + (east ? 2.4 : 1.8);
    face.moveTo(-fw, 0); face.lineTo(fw, 0); face.lineTo(fw, ROOF_TOP + 0.25); face.lineTo(-fw, ROOF_TOP + 0.25); face.closePath();
    face.holes.push(new THREE.Path(archPoints(hw, LEG_H, 16)));
    const fg = new THREE.ExtrudeGeometry(face, { depth: 1.2, bevelEnabled: false, curveSegments: 4 });
    fg.applyMatrix4(doorFrame(d, -0.5));
    contactAO(fg, 0, 0.45, 1);
    parts.add('frame', fg);
    // marco: un lomo de roca grueso y abultado que rodea el arco
    const frameR = east ? 1.0 : 0.8;
    const path = new THREE.CatmullRomCurve3(archPoints(hw + frameR * 0.55, LEG_H, 10).map((p) => new THREE.Vector3(p.x, p.y, 0)));
    const tube = lumpy(new THREE.TubeGeometry(path, 40, frameR, 9, false), 0.16, 1.1, d.x + d.z);
    tube.applyMatrix4(doorFrame(d, -0.55));
    contactAO(tube, 0, 0.45, 1.1);
    parts.add('frame', tube);
    // dos abultamientos al pie del arco
    for (const side of [-1, 1]) {
      const b0 = new THREE.SphereGeometry(1, 12, 8);
      b0.scale(1.3 * frameR, 1.5, 1.1 * frameR);
      const b = lumpy(b0, 0.12, 1.6, side + d.x);
      b.translate(side * (hw + frameR * 0.6), 0.6, -0.6);
      b.applyMatrix4(doorFrame(d));
      contactAO(b, 0, 0.5, 1);
      parts.add('frame', b);
    }
    // túnel: bóveda en arco, oscura a la entrada, más oscura en medio y aclarándose hacia el fondo, donde entra la luz de lado
    const sec = archPoints(hw, LEG_H, 12);
    const NS = 10;
    const pos: number[] = [], ao: number[] = [], idx: number[] = [];
    for (let j = 0; j <= NS; j++) {
      const s = 0.7 + (j / NS) * (TUNNEL_L - 0.7);
      const light = s < TUNNEL_L * 0.55 ? lerp(0.55, 0.26, smooth(0.7, TUNNEL_L * 0.55, s)) : lerp(0.26, 0.95, smooth(TUNNEL_L * 0.55, TUNNEL_L, s));
      for (const p of sec) { pos.push(p.x, p.y, s); ao.push(light * (1 - 0.3 * (1 - smooth(0, 0.7, p.y)))); }
    }
    const M = sec.length;
    for (let j = 0; j < NS; j++) for (let i = 0; i < M - 1; i++) { const a = j * M + i; idx.push(a, a + 1, a + M, a + 1, a + M + 1, a + M); }
    // suelo del túnel
    const fb = pos.length / 3;
    for (let j = 0; j <= NS; j++) {
      const s = 0.7 + (j / NS) * (TUNNEL_L - 0.7);
      const light = s < TUNNEL_L * 0.55 ? lerp(0.5, 0.24, smooth(0.7, TUNNEL_L * 0.55, s)) : lerp(0.24, 1.0, smooth(TUNNEL_L * 0.55, TUNNEL_L, s));
      pos.push(-hw, 0.02, s, hw, 0.02, s); ao.push(light, light);
    }
    for (let j = 0; j < NS; j++) { const a = fb + j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
    tg.setIndex(idx);
    tg.computeVertexNormals();
    tg.applyMatrix4(doorFrame(d));
    parts.add('tunnel', tg);
    // pared del fondo, iluminada de lado (no un rectángulo brillante): más clara por un lado que por el otro
    const end = new THREE.ShapeGeometry(new THREE.Shape(archPoints(hw, LEG_H, 12)), 4);
    const ep = end.attributes.position;
    setAttr(end, 'ao', (i) => lerp(0.45, 1.0, smooth(-hw, hw * 0.8, ep.getX(i))) * lerp(1.0, 0.7, ep.getY(i) / DOOR.height));
    end.translate(0, 0, TUNNEL_L);
    end.applyMatrix4(doorFrame(d));
    parts.add('tunnelEnd', end);
    // polvo flotando en la luz del fondo y a lo largo del túnel
    for (let k = 0; k < 4; k++) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.8, DOOR.height * 0.7), dust);
      const s = 2.5 + k * 3.6;
      pl.position.set(d.x + d.out[0] * s, DOOR.height * 0.38, d.z + d.out[1] * s);
      pl.rotation.y = Math.atan2(-d.out[0], -d.out[1]) + (k % 2 ? 0.25 : -0.25);
      pl.renderOrder = 2;
      extras.add(pl);
    }
    // reja geonosiana medio subida: barrotes que cuelgan del arco con puntas abajo, y dos travesaños
    const bottom = 4.9;
    for (let bx = -hw + 0.55; bx <= hw - 0.5; bx += 0.62) {
      const top = LEG_H + Math.sqrt(Math.max(0, hw * hw - bx * bx));
      if (top - bottom < 0.4) continue;
      const bar = new THREE.CylinderGeometry(0.055, 0.07, top - bottom, 6);
      bar.translate(bx, (top + bottom) / 2, 0.9);
      const tip = new THREE.ConeGeometry(0.08, 0.32, 6);
      tip.rotateX(Math.PI);
      tip.translate(bx, bottom - 0.16, 0.9);
      for (const g of [bar, tip]) { g.applyMatrix4(doorFrame(d)); parts.add('gate', g); }
    }
    for (const y of [5.25, 6.25]) {
      const halfAt = Math.sqrt(Math.max(0, hw * hw - (y - LEG_H) ** 2)) - 0.1;
      const g = box(halfAt * 2, 0.12, 0.12, 0, y, 0.9);
      g.applyMatrix4(doorFrame(d));
      parts.add('gate', g);
    }
    // repisa de roca por encima de la puerta (sobre el hueco cortado de las gradas)
    const reach = tierFront(DOOR_TIERS) + 0.5;
    const ledge = new THREE.CapsuleGeometry(0.9, W + 2.2, 3, 8);
    ledge.rotateZ(Math.PI / 2);
    ledge.scale(1, 0.55, 1);
    ledge.translate(0, ROOF_TOP + 0.05, 0.4);
    ledge.applyMatrix4(doorFrame(d));
    parts.add('frame', ledge);
    const roof = box(W + 2.4, 0.5, reach, 0, ROOF_TOP - 0.1, reach / 2 + 0.3);
    roof.applyMatrix4(doorFrame(d));
    parts.add('frame', roof);
  }
}

// ── Palco: formas orgánicas apiladas ───────────────────────────────────────

export function buildPalco(parts: Parts) {
  const { x, z, height } = PALCO;
  // bulbos apilados, cada uno más estrecho y algo desplazado; se funden entre sí
  const stack = [
    { y: ROOF_TOP + 2.2, rx: 6.0, ry: 3.0, off: 0.2 }, { y: ROOF_TOP + 6.4, rx: 5.4, ry: 2.8, off: -0.3 }, { y: ROOF_TOP + 10.4, rx: 4.8, ry: 2.6, off: 0.25 },
    { y: ROOF_TOP + 14.2, rx: 4.2, ry: 2.5, off: -0.2 }, { y: ROOF_TOP + 17.8, rx: 3.6, ry: 2.3, off: 0.15 }, { y: ROOF_TOP + 21.2, rx: 2.9, ry: 2.2, off: -0.1 },
    { y: height + 0.8, rx: 2.1, ry: 2.6, off: 0 },
  ];
  stack.forEach((b, i) => {
    const g0 = new THREE.SphereGeometry(1, 26, 14);
    g0.scale(b.rx * 0.9, b.ry, b.rx * 1.1);
    const g = lumpy(g0, 0.18, 0.9, i + 3);
    g.translate(x + b.off, b.y, z);
    parts.add('palco', g);
    // un cuello más estrecho entre bulbo y bulbo
    if (i > 0) {
      const n = new THREE.CylinderGeometry(b.rx * 0.75, stack[i - 1].rx * 0.75, b.y - stack[i - 1].y, 20, 1, true);
      n.scale(0.9, 1, 1.1);
      n.translate(x, (b.y + stack[i - 1].y) / 2, z);
      parts.add('palco', n);
    }
    // aberturas de borde suave mirando a la arena (huecos oscuros con un reborde redondeado)
    if (i >= 1 && i <= 4) {
      const hx = x + b.off - b.rx * 0.88, hy = b.y + 0.1;
      const hole = new THREE.SphereGeometry(1, 14, 10);
      hole.scale(0.45, b.ry * 0.42, b.rx * 0.34);
      hole.translate(hx, hy, z);
      parts.add('dark', hole);
      const rim = new THREE.TorusGeometry(1, 0.22, 6, 16);
      rim.scale(b.rx * 0.38, b.ry * 0.47, 1);
      rim.rotateY(Math.PI / 2);
      rim.translate(hx - 0.05, hy, z);
      parts.add('palco', rim);
    }
  });
  // remate puntiagudo y orgánico
  const spire = lumpy(new THREE.ConeGeometry(0.9, 5.5, 10, 4), 0.08, 2, 7);
  spire.translate(x, height + 5, z);
  parts.add('palco', spire);
}
