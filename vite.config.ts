import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

// Identificador de esta versión (se ve al final del menú): así se comprueba qué versión se está usando en el móvil.
const sha = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'local'; } })();
const BUILD = `${sha} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;

// base './' → funciona igual en GitHub Pages (subcarpeta) que en local.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  plugins: [
    VitePWA({
      registerType: 'prompt', // la versión nueva se instala cuando Víctor toca el aviso (nunca en mitad de una partida)
      includeAssets: ['apple-touch-icon.png', 'favicon.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,jpg,webp,svg,wasm,glb,ktx2,mp3,ogg,bin,json}'],
        // las imágenes y modelos que tienen versión comprimida (.ktx2 / .ktx2.glb) no se guardan para jugar sin conexión:
        // solo se descargan si la comprimida fallara
        globIgnores: [
          'models/b1-atlas.jpg', 'models/b2-atlas.jpg', 'models/laat-*.jpg', 'models/blaster-color.jpg', 'models/clone/*.jpg',
          'textures/*.jpg', 'particles/atlas.png',
          'models/commando.glb', 'models/dc17m.glb', 'models/detonator.glb', 'models/frigate.glb', 'models/consular.glb',
          // personajes que se descargan solo cuando hacen falta (Guardia, Wolffe, 104.ª: 11–18 MB cada uno): no se bajan todos al
          // instalar; se guardan la primera vez que se usan (abajo, «personajes»)
          'models/guard*.glb', 'models/wolffe*.glb', 'models/wolfpack*.glb',
          // arena nueva en prueba (17 MB): solo se descarga si se elige en el menú de pruebas
          'models/arena-geonosis*.glb',
        ],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        runtimeCaching: [{
          urlPattern: /\/models\/(guard|wolffe|wolfpack)(\.ktx2)?\.glb$/,
          handler: 'CacheFirst',
          options: { cacheName: 'personajes', expiration: { maxEntries: 8 } },
        }, {
          urlPattern: /\/models\/arena-geonosis(\.ktx2)?\.glb$/,
          handler: 'CacheFirst',
          options: { cacheName: 'arena-nueva', expiration: { maxEntries: 2 } },
        }],
      },
      manifest: {
        name: 'STAR WARS: Frentes de la República',
        short_name: 'Star Wars FDR',
        description: 'Defensa por oleadas en primera persona. Proyecto personal.',
        lang: 'es',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#1a0d08',
        theme_color: '#1a0d08',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
