// RECUPERACIÓN CUANDO SAFARI VACÍA LA MEMORIA DEL DIBUJO («contexto perdido»; en el iPhone, cuando va justo de memoria gráfica).
// Mientras tanto la imagen se queda quieta: el juego se para sin menú (nadie se mueve ni te dispara; la cinemática espera).
// Cuando Safari la devuelve (recuperación suave, Víctor 2026-12-15):
//  1. Si se jugaba en Alta, se baja a Media hasta que se cierre el juego (sin sombras y menos píxeles: menos memoria gráfica),
//     con un aviso. No se guarda: la próxima vez vuelve la calidad elegida.
//  2. Las texturas comprimidas se recargan y se suben de una en una (no todas a la vez).
//  3. Se vuelven a preparar los materiales y el resto de texturas, y todo sigue solo.
// Cada paso se apunta en la caja negra.
import * as THREE from 'three';
import { restoreFreedTextures } from './ktx2';
import type { Game } from './Game';

export function setupGpuRecovery(g: Game, canvas: HTMLCanvasElement) {
  canvas.addEventListener('webglcontextlost', () => {
    console.warn('Memoria del dibujo perdida (Safari): el juego espera.');
    g.gpuLost = true;
    g.diag.event('Memoria de dibujo perdida (Safari la vacía)');
    if (g.mode === 'cinematic') (g.activeCine === 'arena' ? g.cine2 : g.cine).hold(true);
  });
  canvas.addEventListener('webglcontextrestored', () => { void recover(g); });
}

async function recover(g: Game) {
  const t0 = performance.now();
  g.diag.event('Memoria de dibujo devuelta: recuperando');
  if (g.settings.data.quality === 'high') {
    g.settings.lowerQualityForSession('medium');
    g.diag.event('Calidad bajada a Media hasta cerrar el juego');
    g.hud.showBanner('CALIDAD MEDIA', 'Iba justo de memoria gráfica', 4);
  }
  // primero las comprimidas cuya copia se había soltado (si no, se subirían vacías), de una en una
  const recovered = await restoreFreedTextures(g.renderer);
  let n = 0;
  const seen = new Set<THREE.Texture>();
  for (const sc of [g.scene, g.viewModel?.scene]) sc?.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    for (const m of (Array.isArray(mats) ? mats : mats ? [mats] : []) as THREE.Material[]) {
      m.needsUpdate = true;
      for (const v of Object.values(m)) {
        if (!(v instanceof THREE.Texture) || seen.has(v)) continue;
        seen.add(v);
        const c = v as THREE.CompressedTexture;
        if (c.isCompressedTexture && c.mipmaps?.[0] && !(c.mipmaps[0] as { data: ArrayLike<number> }).data.length) continue; // ya subida arriba
        v.needsUpdate = true;
        n++;
      }
    }
  });
  const ms = Math.round(performance.now() - t0);
  console.info(`Memoria del dibujo recuperada: ${recovered} comprimidas recargadas y ${n} texturas más vueltas a subir (${ms} ms).`);
  g.diag.event(`Recuperado: ${recovered} comprimidas + ${n} texturas en ${ms} ms`);
  g.dirty = true;
  g.gpuLost = false; // la partida sigue sola
  if (g.mode === 'cinematic' && !document.hidden) (g.activeCine === 'arena' ? g.cine2 : g.cine).hold(false); // y la cinemática
}
