import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA_SUN, COVERS } from './layout';
import { arenaMaterial, lookBase, type Look } from './look';
import { Parts, type Part } from './arenaKit';
import { buildRocks } from './arenaProps';
import { SHADE, partColor } from './arenaBake';

// ARENA NUEVA — COBERTURAS: las rocas caídas y los restos de chapa de la arena de siempre (las mismas piezas y el mismo material),
// puestas en los sitios de `MODEL_COVERS` (modelLayout.ts). El modelo trae el sol ya pintado en el suelo, pero estas piezas no
// estaban: debajo de cada una se pone una sombra suave (una mancha oscura, un poco corrida hacia el noreste, hacia donde caen las
// sombras del sol de la arena). En calidad Alta, además, echan sombra de verdad cerca del jugador.

/** Aspecto de cada pieza (como en arena.ts). */
const LOOKS: Partial<Record<Part, { look: Look; side?: THREE.Side }>> = {
  rock: { look: 'rock' },
  plates: { look: 'plain', side: THREE.DoubleSide },
  scrap: { look: 'plain' },
};

/** Cuánto se oscurece cada pieza (la chapa, sin la sombra pintada de la arena de siempre, se veía casi blanca). */
const TONO: Partial<Record<Part, number>> = { rock: 0.92, plates: 0.62, scrap: 0.7 };

/** Sombra de cada cobertura en el suelo: medio largo y medio ancho (m), y cuánto se corre hacia el noreste. */
const SOMBRA = { roca: [3.4, 2.6], chapa: [2.6, 2.0], corre: 0.6, fuerza: 0.55 } as const;

const SUN = new THREE.Vector3(ARENA_SUN.x, ARENA_SUN.y, ARENA_SUN.z).normalize();

/** Monta las coberturas (`COVERS`, ya con las de la arena nueva) en un grupo «coberturas». Devuelve también sus triángulos. */
export function buildModelCovers(): { group: THREE.Group; triangles: number } {
  const group = new THREE.Group();
  group.name = 'coberturas';
  const parts = new Parts();
  buildRocks(parts);
  let triangles = 0;
  const col = new THREE.Color();
  for (const [part, list] of parts.geos) {
    const cfg = LOOKS[part];
    if (!cfg) continue;
    const g = mergeGeometries(list);
    const p = g.attributes.position, n = g.attributes.normal, ao = g.attributes.ao;
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      partColor(part, p.getX(i), p.getY(i), p.getZ(i), col);
      col.multiplyScalar(ao.getX(i) * (TONO[part] ?? 1));
      // las caras que no miran al sol, a la sombra (con el mismo tono azulado que la arena de siempre)
      const sun = n.getX(i) * SUN.x + n.getY(i) * SUN.y + n.getZ(i) * SUN.z;
      const s = Math.min(1, Math.max(0, -sun / 0.35));
      if (s > 0) { col.r *= 1 + (SHADE.r - 1) * s; col.g *= 1 + (SHADE.g - 1) * s; col.b *= 1 + (SHADE.b - 1) * s; }
      colors.set([col.r, col.g, col.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute('ao');
    g.deleteAttribute('dust');
    const base = lookBase(cfg.look);
    g.setAttribute('texAmt', new THREE.BufferAttribute(new Float32Array(p.count).fill(base.tex), 1));
    g.setAttribute('texKind', new THREE.BufferAttribute(new Float32Array(p.count).fill(base.kind), 1));
    const m = new THREE.Mesh(g, arenaMaterial(cfg.look, cfg.side));
    m.name = 'cobertura-' + part;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    triangles += g.index!.count / 3;
  }
  group.add(shadows());
  return { group, triangles: triangles + COVERS.length * 2 };
}

/** Las sombras suaves del suelo, todas en una sola forma (un rectángulo con una mancha difuminada por cobertura). */
function shadows(): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const c of COVERS) {
    const s = c.kind === 'roca' ? SOMBRA.roca : c.kind === 'chapa' ? SOMBRA.chapa : null;
    if (!s) continue;
    const co = Math.cos(c.rot), si = Math.sin(c.rot);
    // la roca grande lleva otra pequeña al lado: la sombra se centra entre las dos
    const cx = c.x + (c.kind === 'roca' ? 0.8 * co + 0.45 * si : 0) + SOMBRA.corre, cz = c.z + (c.kind === 'roca' ? -0.8 * si + 0.45 * co : 0) - SOMBRA.corre;
    const n = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const lx = (u * 2 - 1) * s[0], lz = (v * 2 - 1) * s[1];
      pos.push(cx + lx * co + lz * si, 0.03, cz - lx * si + lz * co);
      uv.push(u, v);
    }
    idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ map: blobTexture(), color: 0x000000, transparent: true, opacity: SOMBRA.fuerza, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sombras-coberturas';
  mesh.renderOrder = 1;
  return mesh;
}

/** Mancha difuminada (blanca en el centro, transparente en el borde): la usa la sombra como transparencia. */
function blobTexture(): THREE.Texture {
  const N = 64, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const gr = ctx.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
