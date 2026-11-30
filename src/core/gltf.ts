import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Cargador de modelos .glb para todo el juego.
//
// Por defecto el cargador guarda las texturas de los modelos como «ImageBitmap». En el iPhone (Safari), cuando falta memoria gráfica
// Safari vacía la memoria del dibujo y el juego tiene que volver a subir las texturas; las de tipo ImageBitmap a veces ya no se pueden
// recuperar y el modelo se queda negro (le pasó a Víctor en la segunda cinemática: personaje, arma y naves grandes en negro, el resto bien).
// Aquí se cargan como imágenes normales, igual que las de los droides, que siempre se recuperan. No cambia cómo se ven.

export function gltfLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.register((parser) => {
    const tl = new THREE.TextureLoader(parser.options.manager);
    tl.setCrossOrigin(parser.options.crossOrigin);
    tl.setWithCredentials(parser.options.withCredentials);
    tl.setRequestHeader(parser.options.requestHeader);
    parser.textureLoader = tl;
    return { name: 'geonosis_imagenes_normales' };
  });
  return loader;
}

/** Borra del todo un modelo que ya no se va a usar: sus formas, materiales y texturas (libera la memoria del dibujo). */
export function releaseModel(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[]) {
      if (!mat) continue;
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
  root.removeFromParent();
}
