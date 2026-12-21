// Prepara la arena de Geonosis de Sketchfab (StrangeUsernames1, CC-BY 4.0) para el juego, como prueba frente a la arena hecha por código.
//
//   node tools/convert-arena.mjs [entrada.glb] [--escala=1.15]
//   (entrada por defecto: assets/arena/geonosis_arena.glb; salida: public/models/arena-geonosis.glb)
//   Después: node tools/compress-textures.mjs   (hace public/models/arena-geonosis.ktx2.glb con las texturas comprimidas)
//
// Qué hace:
//  1. Quita lo que sobra: objetos sueltos (casco de Jango Fett, una Jedi caída, un carro, ganchos con carne), una lona que flota a
//     65 m de altura y las marcas de quemado y rejillas del suelo (salían como cuadrados negros: perdieron su transparencia).
//  2. Coloca la arena como la nuestra (y rellena de arena las dos esquinas del oeste, donde se veía un hoyo junto al muro): en metros (escala 1 = puertas de unos 7 m y postes de 4,5 m; --escala la agranda entera),
//     norte = −z (la puerta grande queda al sur, por donde entras; el palco al este), el centro del suelo de juego en (0, 0) y el
//     suelo a la altura 0 (y plano dentro del muro, para que pisar y la forma dibujada coincidan).
//  3. Junta las piezas que comparten imagen y color (de 141 piezas a unas pocas decenas: el iPhone dibuja menos veces por imagen).
//  4. Pinta en cada vértice la luz al cargar (como la arena hecha por código): sombras del sol (sol de la arena, por el suroeste) y
//     oscurecido de huecos y rincones. Al jugar no cuesta nada.
//  4b. Mapa de choques (forma invisible «colision») y la reja del arco grande en su propia pieza («rastrillo», para subirla).
//  5. Texturas en JPG (las PNG pesaban mucho para lo que son), como mucho de 1024 px.
// Escribe también las medidas que usa el juego (suelo de juego, puertas, postes) al final, para copiarlas a `src/world/arena/modelLayout.ts`.
import fs from 'node:fs';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import RAPIER from '@dimforge/rapier3d-compat';
import { MeshoptSimplifier } from 'meshoptimizer';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const SRC = args[0] || 'assets/arena/geonosis_arena.glb';
const OUT = 'public/models/arena-geonosis.glb';
const ESCALA = Number(opt.escala || 1.15);
const MAX_TEX = 1024;

/** Piezas que se quitan (por nombre). */
const QUITAR = [/^Jango_Fett/, /^deadjedi/, /^geo_chariot/, /^Pal_Drum/, /^deser_Tarp\.001_/, /setka/, /^Floor0_/, /^Floor\.(003|004|005|139)_/,
  /^WallsArena\.490_/, // la reja del arco pequeño del norte (por ahí salen los droides)
];
/**
 * Mapa de choques (lo que se puede tocar): solo hasta un poco por encima del muro bajo que rodea el suelo (3,4 m; lo de más arriba
 * no se alcanza) y hasta `COL_FONDO` m por detrás de su cara (lo que hay dentro de los arcos). Esquinas del suelo de juego: `COL_ESQUINA`
 * (las mismas que `MODEL_FLOOR.r` en modelLayout.ts).
 */
const COL_ALTO = 3.6, COL_FONDO = 2.6, COL_ESQUINA = 5.5, COL_ERROR = 0.04;
/**
 * Pasillos de salida de los droides, sin choques (para que los pelotones no se atasquen en el arco): las puertas de `MODEL_DOORS`
 * (modelLayout.ts; si cambian, cambiarlas aquí también y volver a pasar el conversor), medio ancho `COL_PASILLO` y desde 2,2 m por
 * dentro del borde del suelo (la cara del muro) hacia fuera.
 */
const PUERTAS_DROIDES = [{ x: 3.42, z: -26.77, out: [0, -1] }, { x: 32.13, z: -0.33, out: [1, 0] }, { x: -32.13, z: 0.47, out: [-1, 0] }];
const COL_PASILLO = 3.4 / 2 + 0.6;
/** La reja (rastrillo) del arco grande del sur: va en una pieza aparte, «rastrillo», que la cinemática de paso sube para que entres. */
const RASTRILLO = /^FrontEntrance_Material\.012_/;
/** Túnel de detrás del arco grande del sur (por donde llega corriendo el comando en la cinemática): su suelo también se aplana. */
const TUNEL_SUR = { x0: 0, x1: 15, z1: 50 };
/** Sol de la arena (el mismo que `ARENA_SUN` en layout.ts) y color de la sombra (`SHADE` en arenaBake.ts). */
const SUN = norm([-0.707, 1.28, 0.707]);
const SHADE = [0.5, 0.5, 0.63];

function norm(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SRC);
const root = doc.getRoot();

// ---------- 1. Leer las piezas en coordenadas del mundo ----------
const mul = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const mulDir = (m, d) => [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
const pieces = [];
let removed = 0;
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const name = node.getName();
  if (QUITAR.some((r) => r.test(name))) { removed++; continue; }
  const W = node.getWorldMatrix();
  // normales: con la inversa traspuesta (aquí las escalas son iguales en los tres ejes, así que basta girar y normalizar)
  const det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]);
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue;
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0');
    const n = P.getCount();
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const t = [0, 0, 0], t2 = [0, 0];
    for (let i = 0; i < n; i++) {
      pos.set(mul(W, P.getElement(i, t)), i * 3);
      if (N) nor.set(norm(mulDir(W, N.getElement(i, t))), i * 3);
      if (U) uv.set(U.getElement(i, t2), i * 2);
    }
    const I = prim.getIndices();
    let idx = I ? Uint32Array.from(I.getArray()) : Uint32Array.from({ length: n }, (_, k) => k);
    if (det < 0) for (let k = 0; k < idx.length; k += 3) { const x = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = x; }
    pieces.push({ name, mat: prim.getMaterial(), pos, nor, uv, idx, hasN: !!N, hasUV: !!U });
  }
}
console.log(`piezas: ${pieces.length} (quitadas ${removed})`);

// ---------- 2. Colocar: escala, giro (la puerta grande al sur), centro y altura del suelo ----------
const floorP = pieces.find((p) => /^Floor\.002_/.test(p.name));
const wallP = pieces.find((p) => /^WallsArena\.041_/.test(p.name));
const box = (p) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p.pos[i + k]); mx[k] = Math.max(mx[k], p.pos[i + k]); } return { mn, mx }; };
const fb = box(floorP);
// escala 1: el suelo grande del modelo mide 83 m de largo (así las puertas salen de unos 7 m y los postes de 4,5 m)
const K = (83 / Math.max(fb.mx[0] - fb.mn[0], fb.mx[2] - fb.mn[2])) * ESCALA;
// giro de 90° alrededor de la vertical: (x, z) → (z, −x)
const place = (p) => [p[2] * K, p[1] * K, -p[0] * K];
const placeDir = (d) => [d[2], d[1], -d[0]];
for (const p of pieces) for (let i = 0; i < p.pos.length; i += 3) {
  p.pos.set(place(p.pos.subarray(i, i + 3)), i);
  p.nor.set(placeDir(p.nor.subarray(i, i + 3)), i);
}
// centro del suelo de juego = centro del muro de dentro; suelo a la altura 0
const wb = box(wallP);
const cx = (wb.mn[0] + wb.mx[0]) / 2, cz = (wb.mn[2] + wb.mx[2]) / 2;
const ys = [];
for (let i = 0; i < floorP.pos.length; i += 3) {
  const x = floorP.pos[i], z = floorP.pos[i + 2];
  if (x > wb.mn[0] + 2 && x < wb.mx[0] - 2 && z > wb.mn[2] + 2 && z < wb.mx[2] - 2) ys.push(floorP.pos[i + 1]);
}
ys.sort((a, b) => a - b);
const cy = ys[Math.floor(ys.length / 2)];
for (const p of pieces) for (let i = 0; i < p.pos.length; i += 3) { p.pos[i] -= cx; p.pos[i + 1] -= cy; p.pos[i + 2] -= cz; }
const half = { x: (wb.mx[0] - wb.mn[0]) / 2, z: (wb.mx[2] - wb.mn[2]) / 2 };
// suelo plano dentro del muro (las pequeñas ondas del modelo hacían que se pisara por encima o por debajo de lo que se ve)
let flat = 0;
for (let i = 0; i < floorP.pos.length; i += 3) {
  const x = floorP.pos[i], z = floorP.pos[i + 2];
  const inside = Math.abs(x) < half.x + 0.5 && Math.abs(z) < half.z + 0.5;
  const tunnel = x > TUNEL_SUR.x0 && x < TUNEL_SUR.x1 && z > half.z && z < TUNEL_SUR.z1;
  if ((inside || tunnel) && Math.abs(floorP.pos[i + 1]) < 1.2) { floorP.pos[i + 1] = 0; flat++; }
}
console.log(`escala ${ESCALA} · suelo de juego (dentro del muro) ${(half.x * 2).toFixed(1)} × ${(half.z * 2).toFixed(1)} m · ${flat} puntos del suelo aplanados (subían o bajaban hasta ${((ys[ys.length - 1] - ys[0])).toFixed(2)} m)`);

// Esquinas del oeste: allí el suelo grande acaba en curva pero el muro hace esquina, y en medio se veía un hoyo (el terreno de
// debajo, casi 3 m más bajo; Víctor). Se rellena con un abanico de triángulos del mismo suelo, desde la esquina (bajo el muro) hasta
// su borde, 1 cm por debajo (así, donde ya hay suelo, manda el de siempre), con la textura continuada; y lo de debajo se baja un poco.
const ESQUINAS_RELLENO = [[-1, 1], [-1, -1]];
let relleno = 0;
{
  const P = floorP;
  // vértices del borde del suelo (aristas que usa un solo triángulo; los repetidos por las costuras se juntan por posición)
  const id = new Map(), vid = (i) => { const k = [0, 1, 2].map((j) => P.pos[i * 3 + j].toFixed(3)).join(','); if (!id.has(k)) id.set(k, i); return id.get(k); };
  const cnt = new Map();
  for (let k = 0; k < P.idx.length; k += 3) for (let e = 0; e < 3; e++) {
    const a = vid(P.idx[k + e]), b = vid(P.idx[k + (e + 1) % 3]);
    const kk = a < b ? a + ',' + b : b + ',' + a;
    cnt.set(kk, (cnt.get(kk) || 0) + 1);
  }
  const border = new Set();
  for (const [kk, n] of cnt) if (n === 1) for (const v of kk.split(',')) border.add(+v);
  const pos = [...P.pos], nor = [...P.nor], uv = [...P.uv], idx = [...P.idx];
  for (const [sx, sz] of ESQUINAS_RELLENO) {
    const C = [sx * (half.x + 0.3), sz * (half.z + 0.3)];
    const inCorner = (x, z) => sx * x > half.x - 12 && sz * z > half.z - 16;
    const pts = [...border].filter((i) => inCorner(P.pos[i * 3], P.pos[i * 3 + 2]))
      .map((i) => [P.pos[i * 3], P.pos[i * 3 + 2]])
      .sort((a, b) => Math.atan2(a[1] - C[1], a[0] - C[0]) - Math.atan2(b[1] - C[1], b[0] - C[0]));
    // textura: la que tiene el suelo de alrededor, continuada (ajuste lineal de (x, z) a (u, v) con los puntos cercanos)
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], Bu = [0, 0, 0], Bv = [0, 0, 0];
    for (let i = 0; i < P.pos.length / 3; i++) {
      const x = P.pos[i * 3], z = P.pos[i * 3 + 2];
      if (Math.hypot(x - C[0], z - C[1]) > 16) continue;
      const r = [x, z, 1];
      for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) A[a][b] += r[a] * r[b]; Bu[a] += r[a] * P.uv[i * 2]; Bv[a] += r[a] * P.uv[i * 2 + 1]; }
    }
    const solve = (M, y) => { // Cramer 3×3
      const d = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const D = d(M);
      return [0, 1, 2].map((c) => d(M.map((row, r) => row.map((v, k) => (k === c ? y[r] : v)))) / D);
    };
    const cu = solve(A, Bu), cv = solve(A, Bv);
    const base = pos.length / 3;
    for (const [x, z] of [C, ...pts]) {
      pos.push(x, -0.01, z); nor.push(0, 1, 0);
      uv.push(cu[0] * x + cu[1] * z + cu[2], cv[0] * x + cv[1] * z + cv[2]);
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = base + 1 + k, b = base + 2 + k;
      // que miren hacia arriba
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      const up = (ax - C[0]) * (bz - C[1]) - (az - C[1]) * (bx - C[0]) < 0;
      idx.push(base, up ? a : b, up ? b : a);
      relleno++;
    }
    // el terreno de debajo (el del hoyo): que no asome por encima del relleno
    for (const q of pieces) {
      if (q === P || !/^Floor/.test(q.name)) continue;
      for (let i = 0; i < q.pos.length; i += 3) {
        const x = q.pos[i], z = q.pos[i + 2];
        if (inCorner(x, z) && Math.abs(x) < half.x + 0.6 && Math.abs(z) < half.z + 0.6 && q.pos[i + 1] > -0.05) q.pos[i + 1] = -0.05;
      }
    }
  }
  P.pos = Float32Array.from(pos); P.nor = Float32Array.from(nor); P.uv = Float32Array.from(uv); P.idx = Uint32Array.from(idx);
}
console.log(`esquinas del oeste rellenadas: ${relleno} triángulos de suelo`);
if (opt.borde) {
  // borde del suelo grande (aristas que usa un solo triángulo) en una caja [x0,x1,z0,z1] (para ver los huecos de las esquinas)
  const [x0, x1, z0, z1] = JSON.parse(opt.borde);
  for (const P of pieces.filter((q) => /^Floor/.test(q.name))) {
    const cnt = new Map();
    const key = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
    // los vértices repetidos (costuras de la textura) se juntan por posición
    const id = new Map(), vid = (i) => { const k = [0, 1, 2].map((j) => P.pos[i * 3 + j].toFixed(3)).join(','); if (!id.has(k)) id.set(k, i); return id.get(k); };
    for (let k = 0; k < P.idx.length; k += 3) for (let e = 0; e < 3; e++) { const a = vid(P.idx[k + e]), b = vid(P.idx[k + (e + 1) % 3]); const kk = key(a, b); cnt.set(kk, (cnt.get(kk) || 0) + 1); }
    const pts = new Set();
    for (const [kk, n] of cnt) if (n === 1) for (const v of kk.split(',')) pts.add(+v);
    const out = [...pts].map((i) => [P.pos[i * 3], P.pos[i * 3 + 1], P.pos[i * 3 + 2]]).filter(([x, , z]) => x > x0 && x < x1 && z > z0 && z < z1);
    if (out.length) console.log('BORDE', P.name, JSON.stringify(out.map((v) => v.map((n) => +n.toFixed(2)))));
  }
  process.exit(0);
}
if (opt.sondas) {
  // qué piezas tienen triángulos dentro de cada caja [x0,x1,y0,y1,z0,z1] (para encontrar rejas y puertas de los arcos)
  for (const [name, bx] of Object.entries(JSON.parse(opt.sondas))) {
    const out = [];
    let up = -1;
    for (const p of pieces) {
      let n = 0;
      for (let k = 0; k < p.idx.length; k += 3) {
        const c = [0, 1, 2].map((j) => (p.pos[p.idx[k] * 3 + j] + p.pos[p.idx[k + 1] * 3 + j] + p.pos[p.idx[k + 2] * 3 + j]) / 3);
        if (c[0] > bx[0] && c[0] < bx[1] && c[1] > bx[2] && c[1] < bx[3] && c[2] > bx[4] && c[2] < bx[5]) {
          n++;
          // altura del suelo más alto que pisa (triángulos que miran hacia arriba)
          const a = p.idx[k] * 3, b = p.idx[k + 1] * 3, cc = p.idx[k + 2] * 3;
          const u = [0, 1, 2].map((j) => p.pos[b + j] - p.pos[a + j]), v = [0, 1, 2].map((j) => p.pos[cc + j] - p.pos[a + j]);
          const ny = u[2] * v[0] - u[0] * v[2], nl = Math.hypot(u[1] * v[2] - u[2] * v[1], ny, u[0] * v[1] - u[1] * v[0]);
          if (nl > 0 && ny / nl > 0.6) up = Math.max(up, c[1]);
        }
      }
      if (n) out.push(`${p.name}:${n}/${p.idx.length / 3}`);
    }
    console.log('SONDA', name, up >= 0 ? `(suelo más alto ${up.toFixed(2)} m)` : '', out.join('  '));
  }
  process.exit(0);
}
if (opt.lista) {
  // lista de piezas con su caja (ya colocadas), para buscar cuáles quitar
  fs.writeFileSync(opt.lista, JSON.stringify(pieces.map((p) => { const b = box(p); return { name: p.name, tris: p.idx.length / 3, mn: b.mn.map((v) => +v.toFixed(2)), mx: b.mx.map((v) => +v.toFixed(2)) }; }), null, 0));
  console.log('lista de piezas en', opt.lista);
  process.exit(0);
}

// ---------- 2b. Mapa de choques: los triángulos que se pueden tocar, soldados y simplificados (sin imagen ni color) ----------
const rrDist = (x, z) => {
  const qx = Math.abs(x) - (half.x - COL_ESQUINA), qz = Math.abs(z) - (half.z - COL_ESQUINA);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - COL_ESQUINA;
};
const colPos = [], colIdx = [], vmap = new Map();
const vid = (x, y, z) => {
  const k = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
  let i = vmap.get(k);
  if (i === undefined) { i = colPos.length / 3; colPos.push(x, y, z); vmap.set(k, i); }
  return i;
};
for (const p of pieces) {
  const isFloor = p === floorP;
  for (let k = 0; k < p.idx.length; k += 3) {
    const v = [p.idx[k], p.idx[k + 1], p.idx[k + 2]].map((i) => [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]]);
    const ymin = Math.min(v[0][1], v[1][1], v[2][1]);
    if (ymin > COL_ALTO) continue;
    if (isFloor && v.every((q) => Math.abs(q[1]) < 0.02)) continue; // el suelo plano: en el juego es una caja
    const cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cz = (v[0][2] + v[1][2] + v[2][2]) / 3;
    if (rrDist(cx, cz) > COL_FONDO) continue;
    if (PUERTAS_DROIDES.some((d) => {
      const s = (cx - d.x) * d.out[0] + (cz - d.z) * d.out[1], lat = Math.abs(-(cx - d.x) * d.out[1] + (cz - d.z) * d.out[0]);
      return lat < COL_PASILLO && s > -2.2;
    })) continue;
    const a = vid(...v[0]), b = vid(...v[1]), c = vid(...v[2]);
    if (a !== b && b !== c && a !== c) colIdx.push(a, b, c);
  }
}
await MeshoptSimplifier.ready;
const colP = new Float32Array(colPos);
const [simp] = MeshoptSimplifier.simplify(new Uint32Array(colIdx), colP, 3, 0, COL_ERROR, ['ErrorAbsolute']);
// quitar los puntos que ya no usa ningún triángulo
const remap = new Map(), cPos = [], cIdx = new Uint32Array(simp.length);
for (let i = 0; i < simp.length; i++) {
  let j = remap.get(simp[i]);
  if (j === undefined) { j = cPos.length / 3; cPos.push(colP[simp[i] * 3], colP[simp[i] * 3 + 1], colP[simp[i] * 3 + 2]); remap.set(simp[i], j); }
  cIdx[i] = j;
}
console.log(`mapa de choques: ${colIdx.length / 3} triángulos → ${cIdx.length / 3} simplificados (error ${COL_ERROR * 100} cm), ${cPos.length / 3} puntos`);

// ---------- 3. Juntar piezas con el mismo aspecto (imagen + color + doble cara) ----------
const groups = new Map();
for (const p of pieces) {
  const m = p.mat;
  const tex = m?.getBaseColorTexture() ?? null;
  const f = m ? m.getBaseColorFactor().map((v) => v.toFixed(3)).join(',') : '1,1,1,1';
  const gate = RASTRILLO.test(p.name);
  const key = `${gate ? 'rastrillo|' : ''}${tex ? root.listTextures().indexOf(tex) : -1}|${f}|${m?.getDoubleSided() ? 2 : 1}|${p.hasUV && tex ? 1 : 0}`;
  if (!groups.has(key)) groups.set(key, { tex, factor: m ? m.getBaseColorFactor() : [1, 1, 1, 1], double: !!m?.getDoubleSided(), useUV: !!(p.hasUV && tex), list: [] });
  groups.get(key).list.push(p);
}
const merged = [];
for (const g of groups.values()) {
  let nv = 0, ni = 0;
  for (const p of g.list) { nv += p.pos.length / 3; ni += p.idx.length; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = g.useUV ? new Float32Array(nv * 2) : null, idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const p of g.list) {
    pos.set(p.pos, ov * 3); nor.set(p.nor, ov * 3); if (uv) uv.set(p.uv, ov * 2);
    for (let k = 0; k < p.idx.length; k++) idx[oi + k] = p.idx[k] + ov;
    // piezas sin normales: se calculan por cara
    if (!p.hasN) for (let k = 0; k < p.idx.length; k += 3) {
      const [a, b, c] = [p.idx[k] + ov, p.idx[k + 1] + ov, p.idx[k + 2] + ov];
      const u = [0, 1, 2].map((j) => pos[b * 3 + j] - pos[a * 3 + j]), v = [0, 1, 2].map((j) => pos[c * 3 + j] - pos[a * 3 + j]);
      const nn = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
      for (const q of [a, b, c]) nor.set(nn, q * 3);
    }
    ov += p.pos.length / 3; oi += p.idx.length;
  }
  merged.push({ ...g, pos, nor, uv, idx, names: g.list.map((p) => p.name) });
}
console.log(`aspectos distintos (piezas que se dibujan): ${merged.length}`);

// ---------- 4. Luz pintada: sombras del sol y huecos ----------
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
// (el rastrillo no hace sombra pintada: en la cinemática se sube y su sombra se quedaría en el suelo del túnel)
for (const m of merged) if (!m.names.some((n) => RASTRILLO.test(n))) world.createCollider(RAPIER.ColliderDesc.trimesh(m.pos, m.idx));
world.step();
// direcciones del hemisferio para el oscurecido de huecos (repartidas, siempre las mismas)
const AO_RAYS = 14, AO_DIST = 5 * Math.max(1, ESCALA);
const hemi = [];
for (let i = 0; i < AO_RAYS; i++) {
  const u = (i + 0.5) / AO_RAYS, a = i * 2.39996;
  const r = Math.sqrt(u), y = Math.sqrt(1 - u);
  hemi.push([Math.cos(a) * r, y, Math.sin(a) * r]);
}
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
const hit = (o, d, max) => { ray.origin = { x: o[0], y: o[1], z: o[2] }; ray.dir = { x: d[0], y: d[1], z: d[2] }; return world.castRay(ray, max, false) !== null; };
const t0 = Date.now();
let shadowed = 0, total = 0;
for (const m of merged) {
  const n = m.pos.length / 3, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    let nn = [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]];
    // piezas de doble cara: la cara que mira al sol (o hacia arriba) es la que cuenta
    if (m.double && nn[0] * SUN[0] + nn[1] * SUN[1] + nn[2] * SUN[2] < 0 && nn[1] < 0) nn = nn.map((v) => -v);
    const o = [p[0] + nn[0] * 0.06, p[1] + nn[1] * 0.06, p[2] + nn[2] * 0.06];
    const facing = nn[0] * SUN[0] + nn[1] * SUN[1] + nn[2] * SUN[2];
    const sh = facing > 0.02 && hit(o, SUN, 400) ? 1 : 0;
    // huecos: rayos alrededor de la normal (base ortonormal a partir de la normal)
    const tx = Math.abs(nn[1]) < 0.9 ? norm([nn[2], 0, -nn[0]]) : norm([0, -nn[2], nn[1]]);
    const bx = [nn[1] * tx[2] - nn[2] * tx[1], nn[2] * tx[0] - nn[0] * tx[2], nn[0] * tx[1] - nn[1] * tx[0]];
    let occ = 0;
    for (const h of hemi) {
      const d = [0, 1, 2].map((k) => tx[k] * h[0] + nn[k] * h[1] + bx[k] * h[2]);
      if (hit(o, d, AO_DIST)) occ++;
    }
    const ao = 1 - 0.55 * (occ / AO_RAYS);
    const s = sh ? SHADE : [1, 1, 1];
    col.set([ao * s[0], ao * s[1], ao * s[2]], i * 3);
    shadowed += sh; total++;
  }
  m.col = col;
}
console.log(`luz pintada en ${total} puntos (${Math.round((shadowed / total) * 100)} % a la sombra) en ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------- 5. Escribir el GLB nuevo (texturas en JPG) ----------
const out = new Document();
out.getRoot().getAsset().generator = 'tools/convert-arena.mjs';
out.getRoot().getAsset().extras = root.getAsset().extras; // autor, licencia y enlace
const buf = out.createBuffer();
const scene = out.createScene('arena');
const texCache = new Map();
async function jpg(tex) {
  if (texCache.has(tex)) return texCache.get(tex);
  let img = sharp(Buffer.from(tex.getImage()));
  const meta = await img.metadata();
  if (Math.max(meta.width, meta.height) > MAX_TEX) img = img.resize({ width: meta.width >= meta.height ? MAX_TEX : undefined, height: meta.height > meta.width ? MAX_TEX : undefined });
  const data = await img.removeAlpha().jpeg({ quality: 85, mozjpeg: true }).toBuffer();
  const t = out.createTexture(tex.getName()).setImage(new Uint8Array(data)).setMimeType('image/jpeg');
  texCache.set(tex, t);
  return t;
}
let tris = 0;
for (const [i, m] of merged.entries()) {
  const mat = out.createMaterial(`arena_${i}`).setBaseColorFactor(m.factor).setDoubleSided(m.double).setMetallicFactor(0).setRoughnessFactor(1);
  if (m.useUV) mat.setBaseColorTexture(await jpg(m.tex));
  const prim = out.createPrimitive()
    .setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(m.pos).setBuffer(buf))
    .setAttribute('NORMAL', out.createAccessor().setType('VEC3').setArray(m.nor).setBuffer(buf))
    .setAttribute('COLOR_0', out.createAccessor().setType('VEC3').setArray(Uint8Array.from(m.col, (v) => Math.round(Math.min(1, v) * 255))).setNormalized(true).setBuffer(buf))
    .setIndices(out.createAccessor().setType('SCALAR').setArray(m.pos.length / 3 > 65535 ? m.idx : Uint16Array.from(m.idx)).setBuffer(buf))
    .setMaterial(mat);
  if (m.uv) prim.setAttribute('TEXCOORD_0', out.createAccessor().setType('VEC2').setArray(m.uv).setBuffer(buf));
  const name = m.names.some((n) => /^Floor\.002_/.test(n)) ? 'suelo' : m.names.some((n) => RASTRILLO.test(n)) ? 'rastrillo' : `pieza_${i}`;
  scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
  tris += m.idx.length / 3;
}
// mapa de choques: una forma invisible aparte (solo posiciones), que el juego convierte en cuerpo sólido y quita de la escena
const colPrim = out.createPrimitive()
  .setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(new Float32Array(cPos)).setBuffer(buf))
  .setIndices(out.createAccessor().setType('SCALAR').setArray(cPos.length / 3 > 65535 ? cIdx : Uint16Array.from(cIdx)).setBuffer(buf));
scene.addChild(out.createNode('colision').setMesh(out.createMesh('colision').addPrimitive(colPrim)));
await io.write(OUT, out);
console.log(`${OUT}: ${tris} triángulos, ${merged.length} piezas, ${texCache.size} imágenes, ${Math.round(fs.statSync(OUT).size / 1024)} KB`);

// ---------- Medidas para el juego ----------
const centerOf = (re) => pieces.filter((p) => re.test(p.name)).map((p) => { const b = box(p); return { x: +((b.mn[0] + b.mx[0]) / 2).toFixed(2), z: +((b.mn[2] + b.mx[2]) / 2).toFixed(2), r: +(Math.max(b.mx[0] - b.mn[0], b.mx[2] - b.mn[2]) / 2).toFixed(2), alto: +(b.mx[1] - b.mn[1]).toFixed(2) }; });
const boxOf = (re) => pieces.filter((p) => re.test(p.name)).map((p) => { const b = box(p); return { name: p.name, mn: b.mn.map((v) => +v.toFixed(2)), mx: b.mx.map((v) => +v.toFixed(2)) }; });
console.log('MEDIDAS', JSON.stringify({
  escala: ESCALA, medio: { x: +half.x.toFixed(2), z: +half.z.toFixed(2) },
  postesCadenas: centerOf(/^ArenaTowerChained\.00[1357]_/),
  columnas: centerOf(/^ArenaTower\.0/),
  tuneles: boxOf(/^TunnelSide|^FrontEntrance\.003_|^FrontEntrance_/),
}, null, 1));
