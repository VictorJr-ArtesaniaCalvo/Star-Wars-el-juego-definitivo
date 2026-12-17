import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Obstacle } from '../rocks';
import { loadGlb } from '../../core/gltf';
import { DOORS } from './layout';
import { MODEL_COLUMNS, MODEL_DOOR, MODEL_FLOOR, MODEL_POSTS, MODEL_TUNNEL, MODEL_WALL, rectOutline, roundedRectDist } from './modelLayout';

// ARENA NUEVA (PRUEBA): el modelo de Sketchfab en el juego, en vez de la arena hecha por código. Se elige en el menú de pruebas.
// El modelo ya viene preparado (tools/convert-arena.mjs): colocado, con las piezas juntadas y la luz pintada en cada vértice.
// Aquí: se carga, se le pone un material sencillo (el mismo tipo que la arena de siempre: con la luz del sol del juego y la niebla),
// se tapan con un pasillo oscuro los huecos de detrás de los arcos del muro (en el modelo no hay nada detrás: se veía el cielo)
// y se le ponen cuerpos sólidos sencillos (suelo, muro con los huecos de las puertas, pasillos, postes y columnas).

const URL_MODEL = 'models/arena-geonosis.glb';
let loading: Promise<THREE.Group> | null = null;
let group: THREE.Group | null = null;
let triangles = 0;

/** Empieza a cargar la arena nueva (si no se había empezado). */
export function loadArenaModel(): Promise<THREE.Group> {
  loading ??= loadGlb(import.meta.env.BASE_URL + URL_MODEL).then((gltf) => {
    const g = new THREE.Group();
    g.name = 'arena-modelo';
    triangles = 0;
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const old = m.material as THREE.MeshStandardMaterial;
      m.material = new THREE.MeshLambertMaterial({ map: old.map, color: old.color, vertexColors: true, side: old.side });
      old.dispose();
      m.castShadow = false; // sus sombras ya van pintadas
      m.receiveShadow = true; // las de los droides, sí
      triangles += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    });
    g.add(gltf.scene);
    g.add(backdrop());
    group = g;
    return g;
  }).catch((e) => { loading = null; throw e; });
  return loading;
}

/** La arena nueva ya cargada (o null). */
export const arenaModel = () => group;
export const arenaModelTriangles = () => triangles;

/**
 * Pasillo oscuro detrás del muro: una franja que da toda la vuelta a la distancia del fondo de los pasillos, con su techo.
 * Tapa los huecos de los arcos (en el modelo, detrás no hay nada) y es por donde aparecen los droides.
 */
function backdrop(): THREE.Mesh {
  const pts = rectOutline(2, MODEL_TUNNEL.depth);
  const inner = rectOutline(2, 0.3);
  const H = MODEL_WALL.height + 0.6;
  const pos: number[] = [], idx: number[] = [];
  const n = pts.length;
  // pared del fondo (mirando hacia dentro) y techo (mirando hacia abajo), en una sola forma
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = inner[Math.round((i / n) * inner.length) % inner.length];
    pos.push(p.x, -0.1, p.z, p.x, H, p.z, q.x, H, q.z);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 3, b = ((i + 1) % n) * 3;
    idx.push(a, b, a + 1, a + 1, b, b + 1); // fondo
    idx.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); // techo
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: MODEL_TUNNEL.color, side: THREE.DoubleSide }));
  mesh.name = 'pasillo-oscuro';
  return mesh;
}

const yawQuat = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

/** Cuerpos sólidos de la arena nueva y su lista de coberturas para los droides (postes y columnas). */
export function addArenaModelPhysics(rapier: typeof RAPIER, physics: RAPIER.World): Obstacle[] {
  const fixed = (desc: RAPIER.ColliderDesc) => physics.createCollider(desc);
  const F = MODEL_FLOOR, D = MODEL_TUNNEL.depth;
  // suelo plano (dentro del muro el modelo ya es plano a la altura 0) y más allá
  fixed(rapier.ColliderDesc.cuboid(F.hx + D + 20, 0.5, F.hz + D + 20).setTranslation(0, -0.5, 0));
  // muro: bloques altos a lo largo del borde, con los huecos de los arcos por los que salen los droides
  const inGap = (x: number, z: number, half: number) => DOORS.some((d) => {
    const lat = Math.abs(-(x - d.x) * d.out[1] + (z - d.z) * d.out[0]);
    const s = Math.abs((x - d.x) * d.out[0] + (z - d.z) * d.out[1]);
    return lat < half && s < 3;
  });
  const wall = (d: number, gapHalf: number) => {
    const pts = rectOutline(1.5, d);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, len = Math.hypot(b.x - a.x, b.z - a.z);
      if (gapHalf > 0 && inGap(cx, cz, gapHalf)) continue;
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
      fixed(rapier.ColliderDesc.cuboid(len / 2 + 0.2, 5, 0.6).setTranslation(cx, 5, cz).setRotation(yawQuat(yaw)));
    }
  };
  wall(0.6, MODEL_DOOR.width / 2 + 0.3); // el muro (con los arcos)
  wall(D + 0.6, 0); // el fondo de los pasillos (de ahí no se sale)
  // paredes a los lados de cada pasillo de puerta (para que los droides salgan por el arco y no se vayan por detrás del muro)
  for (const d of DOORS) {
    const yaw = Math.atan2(d.out[0], d.out[1]);
    for (const side of [-1, 1]) {
      const lat = side * (MODEL_DOOR.width / 2 + 0.5);
      const x = d.x + d.out[0] * (D / 2 + 0.6) - d.out[1] * lat, z = d.z + d.out[1] * (D / 2 + 0.6) + d.out[0] * lat;
      fixed(rapier.ColliderDesc.cuboid(0.5, 5, D / 2 + 0.6).setTranslation(x, 5, z).setRotation(yawQuat(yaw)));
    }
  }
  // postes y columnas
  const obstacles: Obstacle[] = [];
  for (const p of [...MODEL_POSTS, ...MODEL_COLUMNS]) {
    fixed(rapier.ColliderDesc.cylinder(p.h / 2, p.r + 0.1).setTranslation(p.x, p.h / 2, p.z));
    if (roundedRectDist(p.x, p.z) < -0.5) obstacles.push({ x: p.x, z: p.z, radius: p.r + 0.35, height: p.h });
  }
  return obstacles;
}
