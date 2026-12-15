// Buscador de caminos para un clon compañero atascado: una cuadrícula pequeña alrededor de él y de su destino, donde cada casilla
// está libre si cabe un clon (sin rocas, muros ni cajas). Solo se usa cuando se atasca (unas pocas veces por partida), no a cada paso.

const CELL = 1; // metros por casilla
const MARGIN = 6; // metros de más alrededor del clon y su destino
const MAX_CHECKS = 300; // tope de casillas que comprueba (cada una, una consulta a la física; si no encuentra camino, se rinde)

/** Cuántas veces se ha buscado un camino y cuánto ha tardado en total (para las pruebas). */
export const pathStats = { calls: 0, ms: 0, maxMs: 0 };

/**
 * Camino de (sx, sz) a (tx, tz) como una lista de puntos (sin el de salida), o null si no hay. `free(x, z)` dice si cabe un clon.
 * Si el destino no está libre, vale llegar a la casilla libre más cercana a él.
 */
let lastAt = -1e9;
/** Solo una búsqueda cada cuarto de segundo entre todos los compañeros (así nunca coinciden dos en la misma imagen). */
export const pathBusy = () => performance.now() - lastAt < 250;

export function findPath(sx: number, sz: number, tx: number, tz: number, free: (x: number, z: number) => boolean) {
  const t0 = performance.now();
  lastAt = t0;
  const r = search(sx, sz, tx, tz, free);
  const ms = performance.now() - t0;
  pathStats.calls++; pathStats.ms += ms; pathStats.maxMs = Math.max(pathStats.maxMs, ms);
  return r;
}

function search(sx: number, sz: number, tx: number, tz: number, free: (x: number, z: number) => boolean): Array<{ x: number; z: number }> | null {
  const x0 = Math.min(sx, tx) - MARGIN, z0 = Math.min(sz, tz) - MARGIN;
  const nx = Math.ceil((Math.abs(tx - sx) + MARGIN * 2) / CELL) + 1, nz = Math.ceil((Math.abs(tz - sz) + MARGIN * 2) / CELL) + 1;
  if (nx * nz > 6000) return null; // demasiado lejos para esto
  const idx = (i: number, j: number) => j * nx + i;
  const cx = (i: number) => x0 + i * CELL, cz = (j: number) => z0 + j * CELL;
  const si = Math.round((sx - x0) / CELL), sj = Math.round((sz - z0) / CELL);
  const ti = Math.round((tx - x0) / CELL), tj = Math.round((tz - z0) / CELL);
  const state = new Int8Array(nx * nz); // 0 = sin mirar, 1 = libre, 2 = ocupada
  const isFree = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return false;
    const k = idx(i, j);
    if (!state[k]) {
      if (checks >= MAX_CHECKS) return false;
      checks++;
      // junto a la salida vale todo (el clon ya está ahí, aunque roce una roca)
      state[k] = Math.hypot(cx(i) - sx, cz(j) - sz) < 1.6 || free(cx(i), cz(j)) ? 1 : 2;
    }
    return state[k] === 1;
  };
  const g = new Float32Array(nx * nz).fill(Infinity);
  const from = new Int32Array(nx * nz).fill(-1);
  const closed = new Uint8Array(nx * nz);
  const open: number[] = [];
  const h = (i: number, j: number) => Math.hypot(i - ti, j - tj);
  const W = 1.5; // va algo más directo al destino (mira menos casillas; el camino sale casi igual de corto)
  let checks = 0;
  const start = idx(si, sj);
  g[start] = 0;
  open.push(start);
  let best = start, bestH = h(si, sj);
  while (open.length && checks < MAX_CHECKS) {
    // la casilla abierta con menos coste estimado (lista pequeña: basta con buscarla)
    let bi = 0, bf = Infinity;
    for (let n = 0; n < open.length; n++) {
      const k = open[n], f = g[k] + W * h(k % nx, (k / nx) | 0);
      if (f < bf) { bf = f; bi = n; }
    }
    const k = open[bi];
    open[bi] = open[open.length - 1]; open.pop();
    if (closed[k]) continue;
    closed[k] = 1;
    const i = k % nx, j = (k / nx) | 0;
    const hk = h(i, j);
    if (hk < bestH) { bestH = hk; best = k; }
    if (i === ti && j === tj) { best = k; break; }
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (!isFree(ni, nj)) continue;
      if (di && dj && (!isFree(i + di, j) || !isFree(i, j + dj))) continue; // sin cortar esquinas
      const nk = idx(ni, nj);
      if (closed[nk]) continue;
      const ng = g[k] + (di && dj ? 1.414 : 1);
      if (ng < g[nk]) { g[nk] = ng; from[nk] = k; open.push(nk); }
    }
  }
  if (best === start || bestH > 3) return null; // no se acerca (a menos de 3 casillas del destino)
  const cells: number[] = [];
  for (let k = best; k !== -1 && k !== start; k = from[k]) cells.push(k);
  cells.reverse();
  // solo los puntos donde el camino gira (menos paradas)
  const pts: Array<{ x: number; z: number }> = [];
  let pdi = 0, pdj = 0, prev = start;
  for (let n = 0; n < cells.length; n++) {
    const k = cells[n];
    const di = (k % nx) - (prev % nx), dj = ((k / nx) | 0) - ((prev / nx) | 0);
    if (n > 0 && (di !== pdi || dj !== pdj)) pts.push({ x: cx(prev % nx), z: cz((prev / nx) | 0) });
    pdi = di; pdj = dj; prev = k;
  }
  pts.push({ x: cx(prev % nx), z: cz((prev / nx) | 0) });
  return pts;
}
