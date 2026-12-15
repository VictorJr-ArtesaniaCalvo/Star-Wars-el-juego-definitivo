import * as THREE from 'three';
import { withLightFloor } from '../world/lightFill';
import { createB1, poseB1, type B1Bones } from '../enemies/B1Rig';
import { DROID_SCALE } from '../enemies/sizes';
import { withDroidWear } from '../enemies/droidWear';
import { terrainHeight } from '../world/terrain';

// ---------- Droides B1 de la toma de la neblina ----------
/** Cuánto se oscurecen (1 = como en la partida, 0 = negros). */
export const SILUETA = 0.2;
export class B1Walkers {
  readonly group = new THREE.Group();
  private list: Array<{ mesh: THREE.SkinnedMesh; bones: B1Bones; x: number; z: number; phase: number; speed: number }> = [];

  /** `spots`: posiciones de salida [x, z]; todos avanzan hacia +Z (hacia el jugador). */
  constructor(spots: Array<[number, number]>) {
    const mat = withDroidWear(withLightFloor(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 28, specular: 0x3a342e })));
    for (const [x, z] of spots) {
      const { mesh, bones } = createB1(mat);
      mesh.geometry = bones.lods[1]; // se ven lejos: la versión ligera
      mesh.rotation.y = Math.PI; // el modelo mira a −Z: se gira para que avance hacia +Z
      mesh.scale.setScalar(DROID_SCALE.b1); // a su altura real, como en la partida
      this.group.add(mesh);
      this.list.push({ mesh, bones, x, z, phase: Math.random() * 6, speed: 1.1 + Math.random() * 0.25 });
    }
    mat.color.multiplyScalar(SILUETA); // más oscuros que en la partida: se leen como siluetas contra la neblina clara
  }

  /** Los coloca `t` segundos después de echar a andar. */
  update(t: number) {
    for (const w of this.list) {
      const z = w.z + t * w.speed;
      w.mesh.position.set(w.x, terrainHeight(w.x, z), z);
      poseB1(w.bones, 1, 1, w.phase + t * w.speed * 2.2); // mismo ritmo de paso que en la partida
    }
  }
}
