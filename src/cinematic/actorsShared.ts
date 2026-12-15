import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { withLightFloor } from '../world/lightFill';

// Piezas comunes a los actores de la cinemática (cañonera, clones, comando provisional): material sencillo y «horneado» de figuras.

export const lambert = (color: number, extra: THREE.MeshLambertMaterialParameters = {}) => withLightFloor(new THREE.MeshLambertMaterial({ color, ...extra }));

/** Un solo material para todas las figuras hechas con formas: el color va en cada vértice. */
const BAKED = withLightFloor(new THREE.MeshLambertMaterial({ vertexColors: true }));

/**
 * Junta las piezas sueltas de cada articulación en una sola malla con el color en los vértices (las articulaciones siguen moviéndose).
 * Así una figura de 40 piezas se dibuja con una docena de llamadas en vez de 40 (y la mitad con sombras): importante para los 60 FPS.
 */
export function bake(root: THREE.Object3D, shadow = false) {
  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => { if (!(o as THREE.Mesh).isMesh) nodes.push(o); });
  for (const node of nodes) {
    const meshes = node.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
    if (!meshes.length) continue;
    const geos = meshes.map((m) => {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrix);
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      const mat = m.material as THREE.MeshLambertMaterial;
      const c = mat.color.clone().add(mat.emissive ?? new THREE.Color(0));
      const n = g.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      return g;
    });
    const merged = new THREE.Mesh(mergeGeometries(geos, false)!, BAKED);
    for (const g of geos) g.dispose();
    merged.castShadow = shadow;
    merged.frustumCulled = false;
    for (const m of meshes) node.remove(m);
    node.add(merged);
  }
}
