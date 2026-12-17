import { ARENA2, ARENA2_NUEVA, TOMAS2, type Arena2 } from './script2';
import { usingModelLayout } from '../world/arena/layout';

// ============================================================================
//  CINEMÁTICA DE PASO A LA ARENA: ayudas compartidas
// ============================================================================
// Cuentas pequeñas que usan los tres archivos del reproductor (ArenaCinematic.ts, arenaShots.ts y arenaCineFx.ts).
// ============================================================================

/** Los números de la arena en la que se está (la de siempre o la nueva). */
export const arena2 = (): Arena2 => (usingModelLayout() ? ARENA2_NUEVA : ARENA2);

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (k: number) => { const t = clamp01(k); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Velocidad a la que corre el comando en la animación «Rifle_Run» tal cual (m/s): sirve para que los pies no resbalen. */
export const RUN_NATURAL = 4.6;

/** Duración de una toma del guion (por su id). Las vueltas de la cañonera duran lo que las tomas 3A y 3B juntas (se adaptan a las voces). */
export const durOf = (id: string) => TOMAS2.find((q) => q.id === id)!.duracion;
export const orbitTime = () => durOf('radioA') + durOf('radioB');
