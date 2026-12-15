import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA_A, ARENA_B, FURROW } from './layout';
import { arenaMaterial, lookBase, type Look } from './look';
import { Parts, type Part } from './arenaKit';
import { buildCliff, buildColumns, buildFloor, buildPebbles, buildPosts, buildStairs, buildWallAndTiers } from './arenaStands';
import { buildDoors, buildPalco } from './arenaGates';
import { blockers, buildDecals, buildPillars, buildRocks, buildRubble } from './arenaProps';
import { ARENA_COLORS, SHADE, SunBake, floorAO, partColor } from './arenaBake';

// Se siguen ofreciendo desde aquí (otros archivos los importan de './arena')
export { ARENA_COLORS } from './arenaBake';
export { standsHeight } from './arenaKit';

// ARENA DE GEONOSIS — versión con materiales, luz y profundidad (en pruebas).
// La arquitectura geonosiana parece excavada y modelada en la roca: bordes redondeados, sin juntas de ladrillo; torre del palco de formas
// orgánicas apiladas; columnas de roca con abultamientos que nacen de las gradas; puertas en arco con túnel, reja y polvo; un surco de
// impacto en la arena y restos de chapa de la batalla. Todo el oscurecimiento (huecos, rincones, bases) y las sombras del sol
// se calculan UNA vez al cargar y quedan pintados en el color de cada vértice: al jugar no cuestan nada.
// Las piezas están repartidas en: arenaKit.ts (medidas y utilidades comunes), arenaStands.ts (suelo, gradas, pared y columnas),
// arenaGates.ts (puertas y palco), arenaProps.ts (rocas, restos y marcas) y arenaBake.ts (colores y sombras pintadas al cargar).

/** Qué pieza es cada cosa: su aspecto (material) y su color. */
const PARTS: Record<Part, { look: Look; side?: THREE.Side; noSun?: boolean }> = {
  floor: { look: 'sand' },
  pebbles: { look: 'rock' },
  seats: { look: 'seats', side: THREE.DoubleSide },
  risers: { look: 'seats', side: THREE.DoubleSide },
  wall: { look: 'sculpt', side: THREE.DoubleSide },
  steps: { look: 'sculpt' },
  frame: { look: 'sculpt', side: THREE.DoubleSide },
  tunnel: { look: 'sculpt', side: THREE.DoubleSide, noSun: true },
  tunnelEnd: { look: 'sculpt', side: THREE.DoubleSide, noSun: true },
  cliff: { look: 'cliff', side: THREE.DoubleSide },
  column: { look: 'column' },
  rock: { look: 'rock' },
  rubble: { look: 'rock' },
  pillar: { look: 'column' },
  palco: { look: 'sculpt' },
  post: { look: 'sculpt' },
  gate: { look: 'plain' },
  scrap: { look: 'plain' },
  plates: { look: 'plain', side: THREE.DoubleSide },
  dark: { look: 'plain', noSun: true },
};

export interface ArenaBuild { group: THREE.Group; triangles: number; bakeMs: number }

/** Monta la arena con materiales, luz y profundidad (de una vez). */
export function buildArena(): ArenaBuild {
  const it = buildArenaSteps();
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * Lo mismo, pero a trozos: cada `yield` es un buen momento para parar y seguir en la imagen siguiente.
 * Así la arena se puede preparar durante la cinemática de paso sin que el juego se trabe (ver ArenaPrep en ArenaWorld.ts).
 */
export function* buildArenaSteps(): Generator<void, ArenaBuild, void> {
  let busy = 0; // tiempo de trabajo de verdad (sin contar las pausas)
  let mark = performance.now();
  const pause = function* () { busy += performance.now() - mark; yield; mark = performance.now(); };
  const group = new THREE.Group();
  group.name = 'arena';
  const extras = new THREE.Group();
  const parts = new Parts();
  buildFloor(parts); yield* pause();
  buildPebbles(parts); yield* pause();
  buildWallAndTiers(parts); yield* pause();
  buildStairs(parts); yield* pause();
  buildPosts(parts); yield* pause();
  buildDoors(parts, extras); yield* pause();
  const topH = buildCliff(parts); yield* pause();
  const columns = buildColumns(parts, topH); yield* pause();
  buildRubble(parts); yield* pause();
  buildPillars(parts); yield* pause();
  buildRocks(parts); yield* pause();
  buildPalco(parts); yield* pause();

  const small = blockers();
  const sun = new SunBake(small);
  for (const _ of sun.fill(topH, columns)) yield* pause();
  yield* pause();
  const col = new THREE.Color();
  const dustC = new THREE.Color(ARENA_COLORS.dust);
  let triangles = 0;
  for (const [part, list] of parts.geos) {
    const cfg = PARTS[part];
    const g = mergeGeometries(list);
    yield* pause();
    const p = g.attributes.position, n = g.attributes.normal, ao = g.attributes.ao, du = g.attributes.dust;
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      if (i % 2500 === 2499) yield* pause();
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      partColor(part, x, y, z, col);
      const dust = du.getX(i);
      if (dust > 0) col.lerp(dustC, 0.45 * dust);
      let k = ao.getX(i);
      if (part === 'floor') k *= floorAO(x, z, small);
      col.multiplyScalar(k);
      if (!cfg.noSun) {
        const s = sun.shadow(x, y, z, n.getX(i), n.getY(i), n.getZ(i));
        if (s > 0) { col.r *= 1 + (SHADE.r - 1) * s; col.g *= 1 + (SHADE.g - 1) * s; col.b *= 1 + (SHADE.b - 1) * s; }
      }
      colors.set([col.r, col.g, col.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute('ao');
    g.deleteAttribute('dust');
    const base = lookBase(cfg.look);
    g.setAttribute('texAmt', new THREE.BufferAttribute(new Float32Array(p.count).fill(base.tex), 1));
    g.setAttribute('texKind', new THREE.BufferAttribute(new Float32Array(p.count).fill(base.kind), 1));
    const m = new THREE.Mesh(g, arenaMaterial(cfg.look, cfg.side));
    m.name = part;
    m.receiveShadow = true;
    m.castShadow = part !== 'floor';
    group.add(m);
    triangles += (g.index ? g.index.count : p.count) / 3;
  }

  buildDecals(group);
  // suelo de debajo de todo (tapa las juntas entre la arena, el muro y los túneles)
  const under = new THREE.Mesh(new THREE.PlaneGeometry((ARENA_A + 40) * 2, (ARENA_B + 40) * 2), new THREE.MeshLambertMaterial({ color: 0x4a3426 }));
  under.rotation.x = -Math.PI / 2;
  under.position.y = -0.04;
  under.name = 'under';
  group.add(under);
  group.add(extras);
  void FURROW;
  busy += performance.now() - mark;
  return { group, triangles, bakeMs: busy };
}
