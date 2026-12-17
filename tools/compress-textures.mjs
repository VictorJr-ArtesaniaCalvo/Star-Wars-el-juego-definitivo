// Comprime las texturas del juego a KTX2 (Basis Universal): la tarjeta gráfica del iPhone las usa sin descomprimir, así que ocupan
// de 4 a 8 veces menos memoria gráfica que los JPG/PNG (que se descomprimen del todo al usarlos).
//
//   node tools/compress-textures.mjs            → convierte lo que falte o haya cambiado
//   node tools/compress-textures.mjs --todo     → vuelve a convertirlo todo
//   node tools/compress-textures.mjs --modelos  → vuelve a convertir los modelos .glb
//
// Deja los originales donde están (el juego los usa si una textura comprimida no carga) y escribe al lado:
//   · imágenes sueltas: <nombre>.ktx2           (p. ej. public/models/b1-atlas.ktx2)
//   · modelos .glb:     <nombre>.ktx2.glb       (el mismo modelo con sus texturas ya comprimidas)
//
// Dos niveles:
//   · «fina» (UASTC → en el iPhone, ASTC 4×4): 4 veces menos memoria, casi sin pérdida. Para lo que se ve de cerca y para los
//     «datos» (relieve y brillo del suelo, mapas de relieve).
//   · «fuerte» (ETC1S → ETC2): 8 veces menos memoria, con algo de pérdida. Para lo que solo se ve de lejos (naves y crucero).
//
// «volteo»: las imágenes que el juego cargaba con flipY = true (las que no son de modelos) se guardan ya volteadas, porque las
// texturas comprimidas no se pueden voltear al subirlas.

import { readFile, writeFile, stat } from 'node:fs/promises';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';
import { NodeIO, VertexLayout } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ktx2 } from 'ktx2-encoder/gltf-transform';

const P = 'public/';
const all = process.argv.includes('--todo');
const allModels = all || process.argv.includes('--modelos');

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};

const FINA = { enableDebug: false, isUASTC: true, needSupercompression: true, uastcLDRQualityLevel: 2 };
const FUERTE = { enableDebug: false, isUASTC: false, qualityLevel: 160, compressionLevel: 2 };

/** Imágenes sueltas: [archivo, nivel, color (sRGB) o datos, volteo] */
const SUELTAS = [
  // Parte 1: droides (se ven de cerca)
  ['models/b1-atlas.jpg', FINA, 'color', false],
  ['models/b2-atlas.jpg', FINA, 'color', false],
  // Parte 2: suelo y paredes (datos: relieve en rojo/verde y brillo en azul) y clon normal de la cinemática
  ...['ground-extra', 'ground-red', 'ground-rocky', 'ground-sand', 'ground-slabs', 'rock-cracks', 'rock-pits', 'rock-pitted', 'rock-slab', 'rock-strata', 'rock-wall']
    .map((n) => [`textures/${n}.jpg`, FINA, 'datos', true]),
  ...['Clone_P1_Armor', 'Helmet_Phase1', 'Undersuit'].flatMap((n) => [
    [`models/clone/${n}_baseColor.jpg`, FINA, 'color', false],
    [`models/clone/${n}_normal.jpg`, FINA, 'relieve', false],
  ]),
  ['models/clone/Helmet_Phase1_emissive.jpg', FINA, 'color', false],
  // Parte 3: cañonera estrellada, bláster de respaldo y partículas
  ['models/laat-casco.jpg', FINA, 'color', false],
  ['models/laat-bahia.jpg', FINA, 'color', false],
  ['models/laat-cabina.jpg', FINA, 'color', false],
  ['models/blaster-color.jpg', FINA, 'color', false],
  ['particles/atlas.png', FINA, 'datos', true],
];

/** Modelos .glb: [archivo, nivel] (los mapas de relieve, siempre en «fina» y como datos) */
const MODELOS = [
  ['models/commando.glb', FINA], // parte 1: personaje y brazos
  ['models/guard.glb', FINA], // personaje elegible: Guardia de Coruscant
  ['models/wolffe.glb', FINA], // personaje elegible: Comandante Wolffe
  ['models/wolfpack.glb', FINA], // personaje elegible: soldado de la 104.ª
  ['models/dc17m.glb', FINA], // parte 3: arma
  ['models/detonator.glb', FINA], // parte 3: granada
  ['models/frigate.glb', FUERTE], // parte 3: fragata (lejos)
  ['models/consular.glb', FUERTE], // parte 3: crucero (lejos)
  ['models/arena-geonosis.glb', FINA], // arena nueva (modelo de Sketchfab, en prueba; tools/convert-arena.mjs)
];

const kb = (n) => `${Math.round(n / 1024)} KB`;
const newer = async (src, dst, force = all) => {
  if (force) return true;
  try { return (await stat(src)).mtimeMs > (await stat(dst)).mtimeMs; } catch { return true; }
};

for (const [file, nivel, tipo, volteo] of SUELTAS) {
  const src = P + file, dst = src.replace(/\.(jpg|png)$/, '.ktx2');
  if (!(await newer(src, dst))) continue;
  const input = new Uint8Array(await readFile(src));
  const out = await encodeToKTX2(input, {
    ...nivel,
    generateMipmap: true,
    isYFlip: volteo,
    isPerceptual: tipo === 'color',
    isSetKTX2SRGBTransferFunc: tipo === 'color',
    isNormalMap: tipo === 'relieve',
    imageDecoder,
  });
  await writeFile(dst, out);
  console.log(`${file}: ${kb(input.length)} → ${kb(out.length)}`);
}

// formas por separado, como en los originales (el juego junta piezas leyendo sus listas de puntos tal cual)
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setVertexLayout(VertexLayout.SEPARATE);
for (const [file, nivel] of MODELOS) {
  const src = P + file, dst = src.replace(/\.glb$/, '.ktx2.glb');
  if (!(await newer(src, dst, allModels))) continue;
  const doc = await io.read(src);
  // los mapas de relieve, como datos y con el ajuste para relieve; el resto, como color
  await doc.transform(ktx2({ ...FINA, generateMipmap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, isNormalMap: true, slots: /^normalTexture$/, imageDecoder }));
  await doc.transform(ktx2({ ...nivel, generateMipmap: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, imageDecoder }));
  await io.write(dst, doc);
  console.log(`${file}: ${kb((await stat(src)).size)} → ${kb((await stat(dst)).size)}`);
}
