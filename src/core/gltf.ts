import * as THREE from 'three';
import { GLTFLoader, type GLTF, type GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { freeAfterUpload, glbCandidates, glbTextureReload, ktx2Loader, setGlbReparser } from './ktx2';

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
  const k = ktx2Loader();
  if (k) loader.setKTX2Loader(k); // modelos con texturas comprimidas (.ktx2.glb)
  return loader;
}

/** Carga un modelo .glb: primero su versión con texturas comprimidas (<nombre>.ktx2.glb) y, si no hay o falla, el original. */
export async function loadGlb(url: string): Promise<GLTF> {
  const tries = glbCandidates(url);
  for (let i = 0; i < tries.length; i++) {
    try {
      const gltf = await gltfLoader().loadAsync(tries[i]);
      // texturas comprimidas del modelo: se suelta su copia al subirlas (y se sabe cómo recuperarlas)
      for (const [obj, ref] of gltf.parser.associations) {
        const idx = (ref as { textures?: number } | undefined)?.textures; // (las piezas sin material, como un mapa de choques, no tienen)
        if ((obj as THREE.Texture).isTexture && idx !== undefined) freeAfterUpload(obj as THREE.Texture, glbTextureReload(tries[i], idx));
      }
      return gltf;
    } catch (e) {
      if (i === tries.length - 1) throw e;
      console.warn('Modelo con texturas comprimidas no disponible; se usa el original:', tries[i], e);
    }
  }
  throw new Error('sin modelo');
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

// Para recuperar texturas de un modelo si Safari vacía la memoria del dibujo: se vuelve a leer el .glb (del almacén de la app).
setGlbReparser((url) => new Promise<GLTFParser>((resolve, reject) => {
  fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status))))
    .then((buf) => gltfLoader().parse(buf, url.replace(/[^/]*$/, ''), (g) => resolve(g.parser), reject))
    .catch(reject);
}));
