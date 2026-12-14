// PELOTONES DE DROIDES B1: todos los números para ajustarlos en un solo sitio (valores de partida, 2026-12-14).
// Los B1 de cada ronda se reparten en pelotones que aparecen juntos, siguen a un guía invisible y avanzan en formación.
// (Los B2 y los droidekas siguen sueltos, como siempre.)

export const PELOTON = {
  // --- Tamaño de cada pelotón (droides) ---
  tamanoMin: 4,
  tamanoMax: 10,
  /** Tamaño buscado en la ronda 1; crece `crecePorRonda` en cada ronda (hasta `tamanoMax`). */
  tamanoRonda1: 4.5,
  crecePorRonda: 0.6,

  // --- Más B1 por ronda (al ir agrupados son más fáciles de abatir) ---
  /** +30 % en la ronda 1, que baja poco a poco hasta +10 % en la ronda `rondaExtraFinal` y siguientes. */
  extraPrimeras: 0.3,
  extraAltas: 0.1,
  rondaExtraFinal: 10,

  // --- Llegada escalonada ---
  /** Segundos entre un pelotón y el siguiente (al azar entre los dos). Si no queda ninguno vivo, el siguiente sale antes. */
  retraso: [6, 9] as [number, number],
  /** Máximo de B1 vivos a la vez: `vivosBase` + `vivosPorRonda` × ronda, sin pasar de `vivosTope` (cuida el iPhone). */
  vivosBase: 8,
  vivosPorRonda: 1,
  vivosTope: 18,

  // --- Formación ---
  /** Separación entre droides (m), al azar entre los dos para cada pelotón. */
  separacion: [1.75, 2.3] as [number, number], // un 15 % más que al principio (1,5–2 m), pedido por Víctor para que choquen menos
  /** Margen de movimiento libre de cada droide alrededor de su sitio (m), que va cambiando despacio. */
  holgura: 0.35,
  /** Ningún droide se aleja más de esto del guía (m); si alguno se queda atrás, el guía frena o espera. */
  distanciaMax: 6,
  /** El guía va un poco más despacio que los droides (para que puedan seguirle y recuperar su sitio). */
  velocidadGuia: 0.8,

  // --- Rutas ---
  /** Los pelotones alternan: uno por el centro y otros por fuera, a esta distancia de lado (m) del camino recto. */
  carrilAbierto: [8, 14] as [number, number],

  // --- Combate ---
  /** Con el jugador a la vista y a menos de esto (m), el pelotón frena y dispara desde sus sitios. */
  distanciaCombate: 40,
  /** En combate avanza a saltos cortos: espera entre saltos (s) y metros de cada salto. */
  esperaCombate: [3.5, 6] as [number, number],
  pasoCombate: 3.5,
  /** No se acerca más que esto al jugador (m). */
  distanciaMinima: 14,

  // --- Bajas ---
  /** Si un pelotón se queda con estos droides o menos, se unen al pelotón más cercano (si queda alguno). */
  unirseConMenosDe: 2,

  // --- Rendimiento ---
  /** Veces por segundo que se recalcula el pelotón (rutas, huecos, uniones); el movimiento sí va en cada fotograma. */
  calculosPorSegundo: 5,
  /** Reserva de droides B1 (vivos + los que se están desplomando). */
  reserva: 26,
};

/** Cuántos B1 trae la ronda con el extra de los pelotones (`base` = los de siempre). */
export function b1WithSquadBonus(base: number, round: number) {
  const k = Math.min(1, Math.max(0, (round - 1) / Math.max(1, PELOTON.rondaExtraFinal - 1)));
  const extra = PELOTON.extraPrimeras + (PELOTON.extraAltas - PELOTON.extraPrimeras) * k;
  return Math.round(base * (1 + extra));
}

/** Reparte `total` B1 en pelotones de entre tamanoMin y tamanoMax, más grandes en rondas altas. */
export function squadSizes(total: number, round: number): number[] {
  if (total <= 0) return [];
  const want = Math.min(PELOTON.tamanoMax, PELOTON.tamanoRonda1 + PELOTON.crecePorRonda * (round - 1));
  let k = Math.max(1, Math.round(total / want));
  k = Math.max(Math.ceil(total / PELOTON.tamanoMax), Math.min(k, Math.floor(total / PELOTON.tamanoMin)));
  k = Math.max(1, k);
  const out: number[] = [];
  for (let i = 0; i < k; i++) out.push(Math.floor(total / k) + (i < total % k ? 1 : 0));
  return out.sort(() => Math.random() - 0.5);
}

/** Máximo de B1 vivos a la vez en esta ronda. */
export const maxB1Alive = (round: number) => Math.min(PELOTON.vivosTope, PELOTON.vivosBase + PELOTON.vivosPorRonda * round);
