import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Obstacle } from '../rocks';
import { loadGlb } from '../../core/gltf';
import { DOORS } from './layout';
import { addCoverBodies } from './ArenaWorld';
import { buildModelCovers } from './modelCovers';
import { MODEL_COLUMNS, MODEL_DOOR, MODEL_FLOOR, MODEL_POSTS, MODEL_SOUTH_GATE, MODEL_TUNNEL, MODEL_WALL, rectOutline, roundedRectDist } from './modelLayout';

// ARENA NUEVA (PRUEBA): el modelo de Sketchfab en el juego, en vez de la arena hecha por código. Se elige en el menú de pruebas.
// El modelo ya viene preparado (tools/convert-arena.mjs): colocado, con las piezas juntadas y la luz pintada en cada vértice.
// Aquí: se carga, se le pone un material sencillo (el mismo tipo que la arena de siempre: con la luz del sol del juego y la niebla),
// se tapan con un pasillo oscuro los huecos de detrás de los arcos del muro (en el modelo no hay nada detrás: se veía el cielo)
// y se le ponen los cuerpos sólidos: el suelo (una caja plana) y el MAPA DE CHOQUES que trae el modelo (la forma «colision»: la
// pared de verdad, los postes, las columnas, la puerta grande… solo hasta algo por encima del muro bajo, que es lo que se alcanza),
// sin los arcos por los que salen los droides (ahí, un pasillo recto e invisible, para que no se atasquen; si cambian las puertas,
// hay que cambiarlas también en el conversor y volver a pasarlo).

const URL_MODEL = 'models/arena-geonosis.glb';
let loading: Promise<THREE.Group> | null = null;
let group: THREE.Group | null = null;
let triangles = 0;
/** Mapa de choques del modelo (posiciones e índices), sacado de la escena al cargar. */
let collision: { pos: Float32Array; idx: Uint32Array } | null = null;
/** Reja (rastrillo) del arco grande del sur: bajada al jugar; la cinemática de paso la sube para que entre el comando. */
let gate: THREE.Object3D | null = null;
let gateY = 0;
/** Cuánto se sube la reja abierta (m): así queda escondida dentro del muro, por los dos lados. */
const GATE_LIFT = 4.2;

/** Empieza a cargar la arena nueva (si no se había empezado). */
export function loadArenaModel(): Promise<THREE.Group> {
  loading ??= loadGlb(import.meta.env.BASE_URL + URL_MODEL).then((gltf) => {
    const g = new THREE.Group();
    g.name = 'arena-modelo';
    triangles = 0;
    const col = gltf.scene.getObjectByName('colision') as THREE.Mesh | undefined;
    if (col) {
      const geo = col.geometry;
      collision = { pos: Float32Array.from(geo.attributes.position.array), idx: Uint32Array.from(geo.index!.array) };
      col.removeFromParent();
      geo.dispose();
      (col.material as THREE.Material).dispose();
    }
    gate = gltf.scene.getObjectByName('rastrillo') ?? null;
    gateY = gate?.position.y ?? 0;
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

/** Sube (1) o baja (0) la reja del arco grande del sur (solo se ve: el muro invisible de detrás sigue cerrando el paso). */
export function setArenaGate(open: number) {
  if (gate) gate.position.y = gateY + GATE_LIFT * open;
}

/** La arena nueva ya cargada (o null). */
export const arenaModel = () => group;
export const arenaModelTriangles = () => triangles;

/**
 * Pasillo oscuro detrás del muro: una franja que da toda la vuelta a la distancia del fondo de los pasillos, con su techo.
 * Tapa los huecos de los arcos (en el modelo, detrás no hay nada) y es por donde aparecen los droides. Detrás del arco grande del
 * sur no lo hay: allí el modelo trae un túnel de roca.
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
    // sin tapar el túnel de verdad que hay detrás del arco grande del sur
    const p = pts[i], q = pts[(i + 1) % n];
    if (p.z > 0 && Math.abs((p.x + q.x) / 2 - MODEL_SOUTH_GATE.x) < MODEL_SOUTH_GATE.tunnelHalf) continue;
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

/** Gira (x, z) a lo largo / a lo ancho de una puerta: `s` = hacia fuera desde el borde del suelo, `lat` = de lado. */
const doorCoords = (d: (typeof DOORS)[number], x: number, z: number) => ({
  s: (x - d.x) * d.out[0] + (z - d.z) * d.out[1],
  lat: Math.abs(-(x - d.x) * d.out[1] + (z - d.z) * d.out[0]),
});

/** Cuerpos sólidos de la arena nueva (y sus coberturas, que también se dibujan aquí) y su lista de coberturas para los droides. */
export function addArenaModelPhysics(rapier: typeof RAPIER, physics: RAPIER.World): Obstacle[] {
  const fixed = (desc: RAPIER.ColliderDesc) => physics.createCollider(desc);
  const F = MODEL_FLOOR, D = MODEL_TUNNEL.depth;
  // las coberturas (rocas y restos de chapa, `MODEL_COVERS`): se dibujan con la arena (una sola vez: para volver al cañón se recarga)
  if (group && !group.getObjectByName('coberturas')) {
    const covers = buildModelCovers();
    group.add(covers.group);
    triangles += covers.triangles;
  }
  // suelo plano (dentro del muro el modelo ya es plano a la altura 0) y más allá
  fixed(rapier.ColliderDesc.cuboid(F.hx + D + 20, 0.5, F.hz + D + 20).setTranslation(0, -0.5, 0));
  // mapa de choques del modelo (ya viene sin los pasillos de salida de las puertas de los droides: lo quita el conversor)
  if (collision) fixed(rapier.ColliderDesc.trimesh(collision.pos, collision.idx));
  // tapón invisible justo detrás del muro (de borde a 1 m por fuera), con los huecos de las puertas: así no se sale por los otros
  // arcos (detrás no hay nada) ni por encima. La cara del muro (el mapa de choques) queda siempre algo por dentro de él.
  const pts = rectOutline(1.5, 0.5);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, len = Math.hypot(b.x - a.x, b.z - a.z);
    if (DOORS.some((d) => { const q = doorCoords(d, cx, cz); return q.lat < MODEL_DOOR.width / 2 + 0.3 && Math.abs(q.s) < 3; })) continue;
    const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    fixed(rapier.ColliderDesc.cuboid(len / 2 + 0.2, 5, 0.5).setTranslation(cx, 5, cz).setRotation(yawQuat(yaw)));
  }
  // el fondo de los pasillos (de ahí no se sale)
  const back = rectOutline(1.5, D + 0.6);
  for (let i = 0; i < back.length; i++) {
    const a = back[i], b = back[(i + 1) % back.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z), yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    fixed(rapier.ColliderDesc.cuboid(len / 2 + 0.2, 5, 0.6).setTranslation((a.x + b.x) / 2, 5, (a.z + b.z) / 2).setRotation(yawQuat(yaw)));
  }
  // paredes a los lados de cada pasillo de puerta (para que los droides salgan por el arco y no se vayan por detrás del muro)
  for (const d of DOORS) {
    const yaw = Math.atan2(d.out[0], d.out[1]);
    for (const side of [-1, 1]) {
      const lat = side * (MODEL_DOOR.width / 2 + 0.5);
      const x = d.x + d.out[0] * (D / 2 + 0.6) - d.out[1] * lat, z = d.z + d.out[1] * (D / 2 + 0.6) + d.out[0] * lat;
      fixed(rapier.ColliderDesc.cuboid(0.5, 5, D / 2 + 0.6).setTranslation(x, 5, z).setRotation(yawQuat(yaw)));
    }
  }
  // coberturas: las rocas y chapas (sus cuerpos sólidos) y, para los droides, también los postes y las columnas (los cuerpos
  // sólidos de estos ya van en el mapa de choques)
  const obstacles: Obstacle[] = addCoverBodies(rapier, physics);
  for (const p of [...MODEL_POSTS, ...MODEL_COLUMNS]) {
    if (roundedRectDist(p.x, p.z) < -0.5) obstacles.push({ x: p.x, z: p.z, radius: p.r + 0.35, height: p.h });
  }
  return obstacles;
}
