// ARENA NUEVA (PRUEBA): el modelo de la arena de Geonosis de Sketchfab (StrangeUsernames1, CC-BY 4.0), preparado con
// `node tools/convert-arena.mjs` (→ public/models/arena-geonosis.glb). Se elige en el menú de pruebas («Arena»: nueva / la de siempre).
// Todas sus medidas, en metros y en un solo sitio (las da el conversor al final: «MEDIDAS»). Norte = −z, este = +x.
// Si se cambia la escala del conversor (--escala), hay que volver a copiar aquí sus medidas.

/** Escala con la que se preparó el modelo (1 = puertas de unos 7 m y postes de 4,5 m; con 1,15 todo es un 15 % más grande). */
export const MODEL_SCALE = 1.15;

/** Suelo de juego: rectángulo con esquinas redondeadas (medio ancho este-oeste, medio largo norte-sur, radio de las esquinas). */
export const MODEL_FLOOR = { hx: 32.13, hz: 26.77, r: 5.5 };

/** Muro bajo que rodea el suelo (los cuerpos sólidos lo hacen más alto: no se puede saltar). */
export const MODEL_WALL = { height: 3.4 };

/**
 * Puertas por las que salen los droides: los arcos pequeños del muro (uno por lado; el arco grande del sur tiene la reja bajada).
 * Detrás de cada arco hay un pasillo oscuro (`MODEL_TUNNEL`), donde aparecen.
 */
export const MODEL_DOORS = [
  { name: 'norte', x: 3.42, z: -26.77, out: [0, -1] as [number, number] },
  { name: 'este', x: 32.13, z: -0.33, out: [1, 0] as [number, number] },
  { name: 'oeste', x: -32.13, z: 0.47, out: [-1, 0] as [number, number] },
];
/** Hueco de los arcos en el muro (ancho y alto), ancho por el que se puede andar y fondo del pasillo de detrás. */
export const MODEL_DOOR = { width: 3.0, walkWidth: 3.4, height: 3.0 };
export const MODEL_TUNNEL = { depth: 6, color: 0x140d09 };

/**
 * Arco grande del sur: centro (x), su cara hacia la arena (z) y medio ancho del túnel de roca que tiene detrás (por ahí llega el
 * comando en la cinemática de paso; el pasillo oscuro de detrás del muro no lo tapa).
 */
export const MODEL_SOUTH_GATE = { x: 7.47, face: 22.57, tunnelHalf: 6.5 };

/** Dónde apareces: delante del arco grande del sur, mirando al norte. */
export const MODEL_ENTRY = { x: 7.47, z: 19.5, yaw: 0 };

/** Postes con cadenas (los de la película) y columnas altas junto al muro: cuerpos sólidos y coberturas para los droides. */
export const MODEL_POSTS = [
  { x: 25.48, z: -8.44 }, { x: 25.48, z: -2.91 }, { x: 25.48, z: 2.54 }, { x: 25.48, z: 8.27 },
].map((p) => ({ ...p, r: 0.45, h: 5.13 }));
export const MODEL_COLUMNS = [
  { x: 25.76, z: 20.32 }, { x: 29.33, z: 13.17 }, { x: 27.22, z: -18.15 }, { x: 16.72, z: -24.29 }, { x: -2, z: -24.29 },
  { x: -20.27, z: -24.29 }, { x: -28.64, z: -17.41 }, { x: -27.48, z: 20.82 }, { x: -10.14, z: 23.95 },
].map((p) => ({ ...p, r: 0.93, h: 11.56 }));

/**
 * Coberturas de la arena nueva (2026-12-18, Víctor): las rocas caídas y restos de chapa de la arena de siempre (mismas piezas, mismos
 * cuerpos sólidos), en 8 sitios repartidos alrededor del centro, que queda abierto, y sin tapar las salidas de los droides ni tu
 * entrada. `rot` = giro en radianes. Para moverlas, quitarlas o añadir más, basta con cambiar esta lista.
 */
export const MODEL_COVERS: Array<{ kind: 'roca' | 'chapa'; x: number; z: number; rot: number }> = [
  { kind: 'roca', x: -5, z: 7, rot: 0.4 }, // 1: delante a la izquierda de tu entrada
  { kind: 'chapa', x: 19, z: 6, rot: -0.5 }, // 2: delante a la derecha (fuera del camino de los droidekas de la cinemática)
  { kind: 'chapa', x: -14, z: 15, rot: 0.3 }, // 3: suroeste
  { kind: 'roca', x: 20, z: 16, rot: 2.2 }, // 4: sureste
  { kind: 'roca', x: -22, z: -9, rot: 1.1 }, // 8: oeste, al norte de la puerta
  { kind: 'chapa', x: -22, z: 9, rot: -1.3 }, // 9: oeste, al sur de la puerta
  { kind: 'roca', x: -10, z: -16, rot: 2.8 }, // 10: noroeste
  { kind: 'chapa', x: 13, z: -17, rot: 0.9 }, // 11: noreste, junto a la puerta norte
];

/**
 * Los dos lados macizos del arco grande del sur (con sus torres), que entran 4 m en el suelo de juego: cuentan como «fuera»
 * (rectángulos x0, x1, z0, z1). El mapa de choques solo tiene la superficie: sin esto, un punto dentro del bloque parecería libre
 * (y ahí se colocaban los compañeros). Entre los dos queda el paso de la puerta (x 5,6 a 9,35).
 */
export const MODEL_GATE_SIDES = [[-0.3, 5.6, 22.4, 30], [9.35, 15.2, 22.4, 30]] as const;

/**
 * Distancia (m) de un punto al borde del suelo de juego: 0 en el borde, negativa dentro, positiva hacia el muro y las gradas
 * (rectángulo con esquinas redondeadas, sin los lados del arco grande del sur).
 */
export function roundedRectDist(x: number, z: number): number {
  const F = MODEL_FLOOR;
  const qx = Math.abs(x) - (F.hx - F.r), qz = Math.abs(z) - (F.hz - F.r);
  let d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - F.r;
  // menos los lados macizos del arco grande del sur
  for (const [x0, x1, z0, z1] of MODEL_GATE_SIDES) {
    const bx = Math.abs(x - (x0 + x1) / 2) - (x1 - x0) / 2, bz = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2;
    d = Math.max(d, -(Math.hypot(Math.max(bx, 0), Math.max(bz, 0)) + Math.min(Math.max(bx, bz), 0)));
  }
  return d;
}

/** Punto del borde (agrandado `d` m) a la distancia `s` recorrida a lo largo de él, y la dirección del borde ahí. Para los muros. */
export function rectOutline(step: number, d = 0): Array<{ x: number; z: number; tx: number; tz: number }> {
  const F = MODEL_FLOOR, ax = F.hx - F.r, az = F.hz - F.r, R = F.r + d;
  const pts: Array<{ x: number; z: number; tx: number; tz: number }> = [];
  // cuatro esquinas (centro, ángulo inicial) recorridas en el sentido de las agujas vistas desde arriba (este → sur → oeste → norte)
  const corners = [[ax, az, 0], [-ax, az, Math.PI / 2], [-ax, -az, Math.PI], [ax, -az, (3 * Math.PI) / 2]] as const;
  for (let c = 0; c < 4; c++) {
    const [cx, cz, a0] = corners[c];
    const [nx, nz] = corners[(c + 1) % 4];
    const arc = (Math.PI / 2) * R, nArc = Math.max(2, Math.ceil(arc / step));
    for (let i = 0; i < nArc; i++) {
      const a = a0 + (i / nArc) * (Math.PI / 2);
      pts.push({ x: cx + Math.cos(a) * R, z: cz + Math.sin(a) * R, tx: -Math.sin(a), tz: Math.cos(a) });
    }
    // tramo recto hasta la esquina siguiente
    const a1 = a0 + Math.PI / 2;
    const sx = cx + Math.cos(a1) * R, sz = cz + Math.sin(a1) * R, ex = nx + Math.cos(a1) * R, ez = nz + Math.sin(a1) * R;
    const len = Math.hypot(ex - sx, ez - sz), n = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i < n; i++) pts.push({ x: sx + ((ex - sx) * i) / n, z: sz + ((ez - sz) * i) / n, tx: (ex - sx) / len, tz: (ez - sz) / len });
  }
  return pts;
}
