import * as THREE from 'three';
import { withLightFloor } from '../world/lightFill';
import { createB1, poseB1, type B1Bones } from '../enemies/B1Rig';
import { DROID_SCALE, SIZE_CHANGE } from '../enemies/sizes';
import { withDroidWear } from '../enemies/droidWear';
import { terrainHeight } from '../world/terrain';

// ---------- Droides B1 de la toma de la neblina ----------
/** Cuánto se oscurecen (1 = como en la partida, 0 = negros). */
export const SILUETA = 0.2;
export class B1Walkers {
  readonly group = new THREE.Group();
  private list: Array<{ mesh: THREE.SkinnedMesh; bones: B1Bones; x: number; z: number; phase: number; speed: number; sway: number }> = [];
  /** Velocidad común del pelotón (m/s): todos al mismo paso, como en la partida. */
  private static SPEED = 1.2;

  private dirX: number;
  private dirZ: number;

  /** `spots`: posiciones de salida [x, z]; todos avanzan hacia +Z (hacia el jugador), girados `heading` grados (− = hacia −X). */
  constructor(spots: Array<[number, number]>, heading = 0) {
    const a = THREE.MathUtils.degToRad(heading);
    this.dirX = Math.sin(a);
    this.dirZ = Math.cos(a);
    const mat = withDroidWear(withLightFloor(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 28, specular: 0x3a342e })));
    for (const [x, z] of spots) {
      const { mesh, bones } = createB1(mat);
      mesh.geometry = bones.lods[1]; // se ven lejos: la versión ligera
      mesh.rotation.y = Math.PI + a; // el modelo mira a −Z: se gira para que mire hacia donde avanza
      mesh.scale.setScalar(DROID_SCALE.b1); // a su altura real, como en la partida
      this.group.add(mesh);
      // cada uno con su propio paso (Víctor: no deben pisar todos a la vez), a la misma velocidad para no romper la formación,
      // y un pequeño vaivén a los lados
      this.list.push({ mesh, bones, x, z, phase: Math.random() * Math.PI * 2, speed: B1Walkers.SPEED * (0.97 + Math.random() * 0.06), sway: Math.random() * 6 });
    }
    mat.color.multiplyScalar(SILUETA); // más oscuros que en la partida: se leen como siluetas contra la neblina clara
  }

  get count() { return this.list.length; }

  /** Hacia dónde andan (en el suelo, longitud 1). */
  heading(out: THREE.Vector3) { return out.set(this.dirX, 0, this.dirZ); }

  /** Boca del rifle del droide `i` (en el mundo). */
  muzzle(i: number, out: THREE.Vector3) {
    const m = this.list[i].mesh;
    const f = 0.65 * SIZE_CHANGE.b1;
    return out.set(m.position.x + this.dirX * f, m.position.y + 1.15 * SIZE_CHANGE.b1, m.position.z + this.dirZ * f);
  }

  /** Los coloca `t` segundos después de echar a andar. */
  update(t: number) {
    for (const w of this.list) {
      const d = t * w.speed, s = Math.sin(t * 0.7 + w.sway) * 0.12; // avance y vaivén a los lados
      const x = w.x + this.dirX * d + this.dirZ * s;
      const z = w.z + this.dirZ * d - this.dirX * s;
      w.mesh.position.set(x, terrainHeight(x, z), z);
      poseB1(w.bones, 1, 1, w.phase + t * w.speed * 2.2); // mismo ritmo de paso que en la partida
    }
  }
}
