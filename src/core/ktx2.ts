import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';

// Texturas comprimidas (KTX2 / Basis Universal; se preparan con `node tools/compress-textures.mjs`).
//
// Un JPG o PNG se descomprime del todo al subirlo a la tarjeta gráfica (4 bytes por punto). Las KTX2 se convierten al llegar al
// formato que la tarjeta entiende sin descomprimir (en el iPhone, ASTC o ETC2) y ocupan de 4 a 8 veces menos memoria gráfica.
// Así hay mucho más margen antes de que Safari se quede sin memoria (cierre de la web o modelos en negro).
//
// Para que el ahorro sea de verdad, en cuanto una textura comprimida se sube a la tarjeta gráfica se suelta la copia que quedaba en
// la memoria normal (si no, ocuparía casi lo mismo que se ahorra). Esa copia solo hace falta si Safari vacía la memoria del dibujo:
// entonces se vuelve a cargar (del almacén de la app, sin conexión) antes de que el juego siga (`restoreFreedTextures`).
//
// Siempre se usan las comprimidas (decisión de Víctor). Solo si una KTX2 no carga, se usa en silencio la imagen original.

let ktx2: KTX2Loader | null = null;

/** Se llama una vez, justo después de crear el dibujador (necesita saber qué formatos entiende la tarjeta gráfica). */
export function initKtx2(renderer: THREE.WebGLRenderer, base: string) {
  try {
    ktx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer);
  } catch (e) {
    console.warn('No se pueden usar texturas comprimidas; se usan las originales.', e);
    ktx2 = null;
  }
}

/** El cargador de KTX2 (para los modelos .glb), o null si no se usan. */
export const ktx2Loader = () => ktx2;

/**
 * Carga una imagen suelta: primero su versión comprimida (<nombre>.ktx2, ya volteada si hacía falta) y, si no hay o falla,
 * la original con el volteo de siempre (`flipY`).
 */
export async function loadTexture(url: string, flipY: boolean): Promise<THREE.Texture> {
  if (ktx2) {
    const k = ktx2, ku = url.replace(/\.(jpg|jpeg|png)$/i, '.ktx2');
    try {
      const t = await k.loadAsync(ku);
      freeAfterUpload(t, () => k.loadAsync(ku));
      return t;
    } catch (e) {
      console.info('Textura comprimida no disponible; se prueba la original:', url, String(e).slice(0, 80));
    }
  }
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.flipY = flipY;
  return t;
}

/** Modelos .glb que tienen versión con texturas comprimidas (la Venator no tiene texturas). */
const COMPRESSED_GLB = /\/(commando|guard|wolffe|wolfpack|dc17m|detonator|frigate|consular)\.glb$/i;

/** Modelos .glb que hay que probar, en orden: su versión con texturas comprimidas (<nombre>.ktx2.glb) si la hay, y el original. */
export const glbCandidates = (url: string) => (ktx2 && COMPRESSED_GLB.test(url) ? [url.replace(/\.glb$/i, '.ktx2.glb'), url] : [url]);

// ---------- Soltar la copia tras subirla, y recuperarla si Safari vacía la memoria del dibujo ----------

type Reload = () => Promise<THREE.Texture>;
const EMPTY = new Uint8Array(0);
/** Texturas cuya copia se ha soltado, con cómo volver a cargarlas. */
const freed = new Map<THREE.CompressedTexture, Reload>();
/** Texturas comprimidas que aún no se han subido a la tarjeta gráfica. */
const pending = new Set<THREE.CompressedTexture>();

function arm(t: THREE.CompressedTexture, reload: Reload) {
  pending.add(t);
  t.onUpdate = () => {
    // ya está en la tarjeta gráfica: se suelta la copia (se queda solo el tamaño de cada nivel)
    t.onUpdate = null;
    pending.delete(t);
    t.mipmaps = t.mipmaps.map((m) => ({ data: EMPTY, width: m.width, height: m.height }));
    freed.set(t, reload);
  };
}

/** Prepara una textura comprimida para soltar su copia en cuanto se suba a la tarjeta gráfica. */
export function freeAfterUpload(t: THREE.Texture, reload: Reload) {
  if (!(t as THREE.CompressedTexture).isCompressedTexture) return;
  const ct = t as THREE.CompressedTexture;
  arm(ct, reload);
  ct.addEventListener('dispose', () => { freed.delete(ct); pending.delete(ct); }); // borrada del todo (p. ej. las naves al pasar a la arena)
}

/**
 * Al acabar de cargar todo (ya con sus ajustes de repetición, color, etc.): sube ya a la tarjeta gráfica las texturas comprimidas
 * y suelta sus copias. Así no queda memoria repetida con lo que aún no ha salido en pantalla (droides que no han aparecido,
 * soldados de la cinemática…) y no hay tirones la primera vez que sale algo.
 */
export function uploadCompressedTextures(renderer: THREE.WebGLRenderer) {
  for (const t of [...pending]) {
    try { renderer.initTexture(t); } catch (e) { console.warn('No se pudo subir una textura comprimida.', e); }
  }
}

/** Modelos .glb ya vueltos a leer durante una recuperación (cada uno, una sola vez). */
const reparsed = new Map<string, Promise<GLTFParser>>();
export function setGlbReparser(fn: (url: string) => Promise<GLTFParser>) { reparseGlb = fn; }
let reparseGlb: ((url: string) => Promise<GLTFParser>) | null = null;
/** Cómo volver a cargar la textura número `index` de un modelo .glb. */
export const glbTextureReload = (url: string, index: number): Reload => async () => {
  if (!reparseGlb) throw new Error('sin lector de modelos');
  let p = reparsed.get(url);
  if (!p) { p = reparseGlb(url); reparsed.set(url, p); }
  return (await p).getDependency('texture', index) as Promise<THREE.Texture>;
};

/**
 * Tras vaciar Safari la memoria del dibujo: vuelve a cargar las copias soltadas (antes de que el juego dibuje nada), para que
 * las texturas se puedan subir otra vez. Devuelve cuántas se han recuperado.
 * RECUPERACIÓN SUAVE (Víctor, 2026-12-15): de una en una, y cada una se sube en el acto a la tarjeta gráfica (lo que suelta
 * su copia otra vez) antes de cargar la siguiente, con un respiro entre medias. Antes se cargaban todas a la vez y, justo cuando
 * el iPhone iba peor de memoria, se juntaban todas las copias.
 */
export async function restoreFreedTextures(renderer: THREE.WebGLRenderer): Promise<number> {
  const list = [...freed];
  let ok = 0;
  for (const [t, reload] of list) {
    try {
      const fresh = (await reload()) as THREE.CompressedTexture;
      t.mipmaps = fresh.mipmaps;
      freed.delete(t);
      arm(t, reload); // al subirla se suelta otra vez
      t.needsUpdate = true;
      renderer.initTexture(t); // se sube ya (y se suelta la copia)
      ok++;
    } catch (e) {
      console.warn('No se pudo recuperar una textura comprimida.', e);
    }
    await new Promise((r) => window.setTimeout(r, 0)); // un respiro entre una y otra
  }
  reparsed.clear();
  return ok;
}
