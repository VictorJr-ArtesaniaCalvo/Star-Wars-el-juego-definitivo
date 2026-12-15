import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { doorHalfAngle, tierFront, tierTop } from './greybox';
import { ARENA_A, ARENA_B, DOORS, TIERS, WALL, doorAngle, ovalAngle, ovalDist, ovalPoint } from './layout';

// ARENA — PIEZAS COMUNES: medidas derivadas, utilidades de forma y el almacén de piezas que usan todos los trozos de la arena
// (gradas, puertas, rocas…). Antes iba todo en arena.ts; se separó solo para que cada archivo sea más corto (nada cambia).

export const TAU = Math.PI * 2;
export const WALKWAY = 2.5;
export const DOOR_TIERS = 2;
export const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Qué pieza es cada cosa: su aspecto (material) y su color. */
export type Part = 'floor' | 'pebbles' | 'seats' | 'risers' | 'wall' | 'steps' | 'frame' | 'tunnel' | 'tunnelEnd' | 'cliff' | 'column' | 'rock' | 'rubble'
  | 'pillar' | 'palco' | 'post' | 'gate' | 'scrap' | 'plates' | 'dark';

// ── Geometría con datos extra por vértice ──────────────────────────────────
// ao: oscurecimiento por huecos y rincones (1 = nada; más de 1 = desgaste más claro); dust: polvo acumulado (0–1);
// aOval: posición a lo largo del óvalo y distancia al borde (para dibujar filas y grietas sin saltos)

export function setAttr(g: THREE.BufferGeometry, name: string, fill: (i: number) => number[] | number) {
  const size = name === 'aOval' ? 2 : 1;
  const n = g.attributes.position.count;
  const a = new Float32Array(n * size);
  for (let i = 0; i < n; i++) {
    const v = fill(i);
    if (typeof v === 'number') a[i] = v; else a.set(v, i * size);
  }
  g.setAttribute(name, new THREE.BufferAttribute(a, size));
}

/** Posición en el óvalo de cada vértice de una pieza pequeña (sin saltos en la costura del óvalo: se mide desde su centro). */
function ovalAttr(g: THREE.BufferGeometry) {
  if (g.attributes.aOval) return;
  const p = g.attributes.position;
  g.computeBoundingSphere();
  const c = g.boundingSphere!.center;
  const dc = ovalDist(c.x, c.z), tc = ovalAngle(c.x, c.z, dc);
  setAttr(g, 'aOval', (i) => {
    const x = p.getX(i), z = p.getZ(i), d = ovalDist(x, z);
    const t = tc + wrap(ovalAngle(x, z, d) - tc);
    return [t * (ARENA_A + ARENA_B + 2 * d) / 2, d];
  });
}

/** Oscurece la base de una pieza que toca el suelo (a la altura `baseY`). */
export function contactAO(g: THREE.BufferGeometry, baseY = 0, k = 0.5, h = 0.9) {
  const p = g.attributes.position;
  const old = g.attributes.ao as THREE.BufferAttribute | undefined;
  setAttr(g, 'ao', (i) => (old ? old.getX(i) : 1) * (1 - k * (1 - smooth(0, h, p.getY(i) - baseY))));
}

/** Desplaza cada vértice hacia fuera o hacia dentro según un ruido suave (para que nada parezca hecho a máquina). */
export function lumpy(src: THREE.BufferGeometry, amp: number, freq: number, seed: number) {
  // se juntan los vértices repetidos (costuras) para que al deformar no se abran grietas
  for (const k of Object.keys(src.attributes)) if (k !== 'position') src.deleteAttribute(k);
  const g = mergeVertices(src, 1e-4);
  const p = g.attributes.position;
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const ph = [seed * 1.7, seed * 2.3, seed * 3.1];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = amp * (Math.sin(x * freq + ph[0]) * Math.sin(y * freq * 1.3 + ph[1]) + 0.6 * Math.sin(z * freq * 0.9 + y * freq * 0.5 + ph[2]));
    p.setXYZ(i, x + n.getX(i) * k, y + n.getY(i) * k, z + n.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export class Parts {
  readonly geos = new Map<Part, THREE.BufferGeometry[]>();
  add(part: Part, g: THREE.BufferGeometry) {
    if (!g.index) {
      const idx: number[] = [];
      for (let i = 0; i < g.attributes.position.count; i++) idx.push(i);
      g.setIndex(idx);
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'ao', 'aOval', 'dust'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.ao) setAttr(g, 'ao', () => 1);
    if (!g.attributes.dust) setAttr(g, 'dust', () => 0);
    ovalAttr(g);
    if (!this.geos.has(part)) this.geos.set(part, []);
    this.geos.get(part)!.push(g);
  }
}

// ── Barrido de perfiles alrededor del óvalo ────────────────────────────────

/** Punto de un perfil: distancia al borde del suelo, altura, oscurecimiento, polvo y si es una esquina viva (no se suaviza). */
export interface PP { d: number; y: number; ao: number; dust?: number; sharp?: boolean }

/**
 * Barre un perfil alrededor del óvalo y lo convierte en una superficie continua: las curvas (bordes redondeados) se ven suaves y solo
 * las esquinas marcadas como vivas hacen arista. Con `gaps` deja libres las puertas con un corte recto.
 */
export function sweep(profile: PP[], segs: number, gaps: boolean): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const doorTs = DOORS.map((d) => ((doorAngle(d) % TAU) + TAU) % TAU).sort((a, b) => a - b);
  const ranges: Array<(d: number) => [number, number]> = gaps
    ? doorTs.map((ta, i) => {
        const tb = i + 1 < doorTs.length ? doorTs[i + 1] : doorTs[0] + TAU;
        const ax0 = Math.abs(Math.cos(ta)) > 0.5, ax1 = Math.abs(Math.cos(tb)) > 0.5;
        return (d: number) => [ta + doorHalfAngle(ax0, d), tb - doorHalfAngle(ax1, d)];
      })
    : [() => [0, TAU]];
  // columnas del perfil: las esquinas vivas se duplican para que cada lado tenga su propia normal
  const cols: Array<{ p: PP; id: number }> = [];
  profile.forEach((p, i) => {
    cols.push({ p, id: i });
    if (p.sharp && i > 0 && i < profile.length - 1) cols.push({ p, id: i });
  });
  for (const range of ranges) {
    const [a0, a1] = range(0);
    const n = Math.max(4, Math.round((segs * (a1 - a0)) / TAU));
    const pos: number[] = [], ao: number[] = [], du: number[] = [], ov: number[] = [], idx: number[] = [];
    const C = cols.length;
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      for (const { p } of cols) {
        const r = range(p.d);
        const t = r[0] + (r[1] - r[0]) * s;
        const [x, z] = ovalPoint(t, p.d);
        pos.push(x, p.y, z);
        ao.push(p.ao); du.push(p.dust ?? 0);
        ov.push(t * (ARENA_A + ARENA_B + 2 * p.d) / 2, p.d);
      }
    }
    for (let i = 0; i < n; i++) for (let c = 0; c < C - 1; c++) {
      if (cols[c].id === cols[c + 1].id) continue; // las dos copias de una esquina viva no se unen
      const a = i * C + c, b = a + 1, e = a + C, f = e + 1;
      idx.push(a, e, b, b, e, f);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
    g.setAttribute('dust', new THREE.Float32BufferAttribute(du, 1));
    g.setAttribute('aOval', new THREE.Float32BufferAttribute(ov, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

// ── Medidas derivadas ──────────────────────────────────────────────────────

export const H_MAIN = 0.45 * TIERS.rise; // muro principal de cada anillo (bajo el borde)
export const LIP_T = 0.14; // grosor del borde que vuela
export const STEP_RISE = (TIERS.rise - H_MAIN - LIP_T) / 3; // tres filas de asientos
export const CLIFF_BASE = tierFront(TIERS.count);
export const CLIFF_Y0 = tierTop(TIERS.count - 1);
export const ROOF_TOP = tierTop(DOOR_TIERS - 1);

/** Altura de las gradas a una distancia `d` del borde del suelo (para colocar cosas y para las sombras). */
export function standsHeight(d: number): number {
  if (d < 0) return 0;
  if (d < WALKWAY) return WALL.height;
  const k = Math.floor((d - WALKWAY) / TIERS.depth);
  if (k >= TIERS.count) return CLIFF_Y0;
  const y0 = k === 0 ? WALL.height : tierTop(k - 1);
  const l = d - tierFront(k);
  const base = y0 + H_MAIN + LIP_T;
  if (l < 0.9) return base;
  if (l < 1.7) return base + STEP_RISE;
  if (l < 2.5) return base + 2 * STEP_RISE;
  return y0 + TIERS.rise;
}

/** Ángulos de las escaleras (las grandes encima de las puertas, menos la este, que tiene el palco). */
export const STAIRS: Array<{ t: number; big: boolean }> = [];
for (let q = 0; q < 4; q++) {
  const t0 = (q * Math.PI) / 2;
  if (q !== 0) STAIRS.push({ t: t0, big: true });
  for (let k = 1; k <= 3; k++) STAIRS.push({ t: t0 + (k * Math.PI) / 8, big: false });
}
export const nearAngle = (t: number, list: number[], tol: number) => list.some((u) => Math.abs(wrap(t - u)) < tol);
