import * as THREE from 'three';
import { tierFront } from './greybox';
import { ARENA_A, ARENA_B, ARENA_SUN, CLIFF, DOOR, DOORS, PALCO, PILLAR, WALL, floorHeight, ovalAngle, ovalDist } from './layout';
import { CLIFF_BASE, CLIFF_Y0, DOOR_TIERS, ROOF_TOP, TAU, smooth, standsHeight, type Part } from './arenaKit';
import type { ColumnInfo } from './arenaStands';

// ARENA — COLORES Y SOMBRAS PINTADAS AL CARGAR: colores de cada pieza, sombras del sol y oscurecimiento del suelo
// (separado de arena.ts sin cambiar nada).

// ── Colores (todo ajustable) ────────────────────────────────────────────────
export const ARENA_COLORS = {
  sand: 0xd6bc9a, // arena clara del centro
  sandEdge: 0x9e7a5a, // arena más oscura y rojiza junto al muro
  sandTrodden: 0xbb9c7c, // caminos pisados de las puertas al centro
  soot: 0x3a2a20, // hollín en el surco de impacto
  seats: 0xc79a6a, // gradas: ocre arenoso cálido (algo más claro que la pared de roca)
  risers: 0xb3855a, // muros de cada anillo
  seatsDirt: 0x8a6142, // suciedad de los anillos de abajo
  dust: 0xd8b88e, // polvo acumulado en los rincones de los escalones
  stone: 0xae9274, // piedra modelada (muro, puertas, escaleras): algo más gris
  steps: 0xa4825e,
  tunnel: 0x8a7058,
  tunnelEnd: 0xd9b080, // pared del fondo del túnel, iluminada por la luz que entra de lado
  cliffLow: 0x7a3820, // pared alta: abajo, oscura y rojiza…
  cliffHigh: 0xb4643c, // …y arriba, donde da el sol, más clara
  columnLow: 0x6a341e,
  columnHigh: 0xbc7c50,
  rock: 0x8a4a30,
  pebbles: 0xa48466, // piedrecitas: casi del color de la arena
  pillar: 0x8a5a3a,
  palco: 0xc09a70,
  post: 0x8a6a4c,
  gate: 0x3a312a, // reja de metal oscuro
  scrap: 0x6e665c, // chatarra quemada en el montón del surco
  plates: 0x77726a, // restos de chapa de las coberturas (metal gris sucio y quemado)
  dark: 0x140c08,
};
/** Tono de las zonas a la sombra del sol: oscuro y algo frío (violáceo). */
export const SHADE = new THREE.Color(0.5, 0.5, 0.63);

// ── Sombras del sol calculadas al cargar ───────────────────────────────────

/** Rejilla de alturas de todo lo que rodea la arena (gradas, pared, columnas, palco, puertas y el surco) para mirar hacia el sol. */
export class SunBake {
  private readonly step = 0.6;
  private readonly x0 = -(ARENA_A + 42);
  private readonly z0 = -(ARENA_B + 42);
  private readonly nx: number;
  private readonly nz: number;
  private readonly h: Float32Array;
  private readonly dir: THREE.Vector3;
  private readonly hx: number; private readonly hz: number; private readonly tan: number;

  constructor(private small: Array<{ x: number; z: number; r: number; h: number }>) {
    this.nx = Math.ceil((-2 * this.x0) / this.step) + 1;
    this.nz = Math.ceil((-2 * this.z0) / this.step) + 1;
    this.h = new Float32Array(this.nx * this.nz);
    this.dir = new THREE.Vector3(ARENA_SUN.x, ARENA_SUN.y, ARENA_SUN.z).normalize();
    const hl = Math.hypot(this.dir.x, this.dir.z);
    this.hx = this.dir.x / hl; this.hz = this.dir.z / hl; this.tan = this.dir.y / hl;
  }

  /** Rellena el mapa de alturas (a trozos: cada `yield` es una pausa posible, para prepararlo durante la cinemática). */
  *fill(topH: (t: number) => number, columns: ColumnInfo[]): Generator<void, void, void> {
    for (let j = 0; j < this.nz; j++) {
      if (j % 24 === 23) yield;
      for (let i = 0; i < this.nx; i++) {
      const x = this.x0 + i * this.step, z = this.z0 + j * this.step;
      const d = ovalDist(x, z);
      let y = d < 0 ? floorHeight(x, z) : standsHeight(d);
      if (d >= CLIFF_BASE + 1) y = topH(((ovalAngle(x, z, d) % TAU) + TAU) % TAU);
      for (const door of DOORS) {
        const s = (x - door.x) * door.out[0] + (z - door.z) * door.out[1];
        const lat = Math.abs(-(x - door.x) * door.out[1] + (z - door.z) * door.out[0]);
        if (s > -1.4 && s < tierFront(DOOR_TIERS) + 0.5 && lat < DOOR.width / 2 + 2.4) y = Math.max(y, ROOF_TOP);
      }
      this.h[j * this.nx + i] = y;
      }
    }
    const disc = (cx: number, cz: number, r: number, top: number) => {
      for (let j = Math.floor((cz - r - this.z0) / this.step); j <= Math.ceil((cz + r - this.z0) / this.step); j++) {
        for (let i = Math.floor((cx - r - this.x0) / this.step); i <= Math.ceil((cx + r - this.x0) / this.step); i++) {
          if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
          if (Math.hypot(this.x0 + i * this.step - cx, this.z0 + j * this.step - cz) <= r) this.h[j * this.nx + i] = Math.max(this.h[j * this.nx + i], top);
        }
      }
    };
    for (const c of columns) disc(c.x, c.z, c.r, c.top);
    disc(PALCO.x, PALCO.z, 4.6, PALCO.height + 3);
  }

  private height(x: number, z: number): number | null {
    const fx = (x - this.x0) / this.step, fz = (z - this.z0) / this.step;
    if (fx < 0 || fz < 0 || fx >= this.nx - 1 || fz >= this.nz - 1) return null;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, g = this.h, n = this.nx;
    const a = g[j * n + i], b = g[j * n + i + 1], c = g[(j + 1) * n + i], d = g[(j + 1) * n + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /** 0 = al sol, 1 = a la sombra. Las caras que no miran al sol no se oscurecen aquí (ya las oscurece la luz). */
  shadow(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const D = this.dir;
    if (nx * D.x + ny * D.y + nz * D.z < 0.06) return 0;
    const ox = x + nx * 0.35, oy = y + ny * 0.35 + 0.1, oz = z + nz * 0.35;
    let worst = -1e9;
    for (let t = 0.6; t < 190; t += t < 12 ? 0.5 : t < 45 ? 1.1 : 2.4) {
      const h = this.height(ox + this.hx * t, oz + this.hz * t);
      if (h === null) break;
      const e = h - (oy + this.tan * t);
      if (e > worst) worst = e;
      if (worst > 1.2) break;
    }
    let s = smooth(-0.25, 1.0, worst);
    for (const b of this.small) {
      if (s >= 1) break;
      const px = ox - b.x, pz = oz - b.z;
      const proj = px * this.hx + pz * this.hz;
      if (proj > 0) continue;
      const t = -proj;
      const miss = Math.hypot(px + this.hx * t, pz + this.hz * t);
      if (miss > b.r + 0.3 || oy + this.tan * t > b.h) continue;
      s = Math.max(s, 1 - smooth(b.r - 0.3, b.r + 0.3, miss));
    }
    return s;
  }
}

/** Color de cada pieza según su altura y posición (antes de oscurecer). */
export function partColor(part: Part, x: number, y: number, z: number, out: THREE.Color) {
  const C = ARENA_COLORS;
  switch (part) {
    case 'floor': {
      const d = ovalDist(x, z);
      out.set(C.sand);
      out.lerp(new THREE.Color(C.sandEdge), 0.85 * smooth(-10, -0.4, d));
      let tr = 0;
      for (const door of DOORS) {
        const s = -((x - door.x) * door.out[0] + (z - door.z) * door.out[1]);
        const lat = Math.abs(-(x - door.x) * door.out[1] + (z - door.z) * door.out[0]);
        if (s > 0) tr = Math.max(tr, (1 - smooth(1.5, 4.5, lat)) * (1 - smooth(18, 30, s)));
      }
      out.lerp(new THREE.Color(C.sandTrodden), 0.5 * tr);
      // hollín y arena removida en el surco de impacto
      const fh = floorHeight(x, z);
      if (fh < -0.02) out.lerp(new THREE.Color(C.soot), Math.min(0.4, -fh * 0.9)); // suave: arena quemada, no una franja negra
      return;
    }
    case 'pebbles': out.set(C.pebbles).multiplyScalar(0.8 + 0.4 * ((Math.sin(x * 12.9 + z * 78.2) * 43758.5) % 1 + 1) % 1); return;
    case 'rock': case 'rubble': out.set(C.rock); return;
    case 'seats': case 'risers': {
      out.set(C.seats);
      // los anillos de abajo, más sucios y oscuros
      out.lerp(new THREE.Color(C.seatsDirt), 0.55 * (1 - smooth(WALL.height, 11, y)));
      return;
    }
    case 'wall': out.set(C.stone).lerp(new THREE.Color(C.seatsDirt), 0.35 * (1 - smooth(0, 1.6, y))); return;
    case 'frame': out.set(C.stone); return;
    case 'steps': out.set(C.steps); return;
    case 'tunnel': out.set(C.tunnel); return;
    case 'tunnelEnd': out.set(C.tunnelEnd); return;
    case 'cliff': {
      out.set(C.cliffLow).lerp(new THREE.Color(C.cliffHigh), smooth(CLIFF_Y0, CLIFF.height + 6, y));
      out.multiplyScalar(1 + 0.08 * Math.sin(y * 0.55 + Math.sin(x * 0.05 + z * 0.04) * 1.2));
      return;
    }
    case 'column': out.set(C.columnLow).lerp(new THREE.Color(C.columnHigh), smooth(6, CLIFF.height + 10, y)); return;
    case 'pillar': out.set(C.pillar).multiplyScalar(0.8 + 0.2 * smooth(0, PILLAR.height, y)); return;
    case 'palco': out.set(C.palco).multiplyScalar(0.85 + 0.15 * smooth(ROOF_TOP, PALCO.height, y)); return;
    case 'post': out.set(C.post); return;
    case 'gate': out.set(C.gate); return;
    case 'scrap': out.set(C.scrap); return;
    case 'plates': {
      // metal sucio: más oscuro y pardo abajo (arena pegada), con manchas de quemado
      out.set(C.plates).multiplyScalar(0.75 + 0.25 * smooth(0, 1.2, y));
      const burn = Math.max(0, Math.sin(x * 2.3 + z * 1.7) * Math.sin(z * 2.9 - x * 0.8));
      out.multiplyScalar(1 - 0.5 * burn);
      return;
    }
    case 'dark': out.set(C.dark); return;
  }
}

/** Oscurecimiento del suelo alrededor de lo que se apoya en él (pie del muro, coberturas, pilares, marcos de las puertas). */
export function floorAO(x: number, z: number, small: Array<{ x: number; z: number; r: number }>) {
  const d = ovalDist(x, z);
  let ao = 1 - 0.45 * smooth(-2.0, 0, d);
  for (const b of small) ao *= 1 - 0.42 * (1 - smooth(b.r * 0.7, b.r + 1.4, Math.hypot(x - b.x, z - b.z)));
  for (const door of DOORS) {
    const s = (x - door.x) * door.out[0] + (z - door.z) * door.out[1];
    const lat = Math.abs(-(x - door.x) * door.out[1] + (z - door.z) * door.out[0]);
    const e = Math.abs(lat - (DOOR.width / 2 + 0.9));
    if (e < 2.4 && s > -3.5) ao *= 1 - 0.38 * (1 - smooth(0.8, 2.4, e)) * (1 - smooth(-3.5, -1.2, -s));
  }
  // el fondo del surco, algo más oscuro
  ao *= 1 - 0.3 * smooth(0, 0.5, -floorHeight(x, z));
  return Math.max(0.35, ao);
}
