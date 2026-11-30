import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { Game } from './core/Game';

// La aplicación busca versiones nuevas al abrirse, cada minuto y cada vez que vuelves a ella (en el iPhone una app abierta no se recarga sola);
// cuando hay una nueva, se recarga sola en cuanto está descargada.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => { reg.update().catch(() => undefined); };
    setInterval(check, 60_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  },
});
const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = 'Versión ' + __BUILD__;

// Sonido «ligero» (ajuste del menú de pruebas, encendido por defecto): el sonido del juego se crea a 32.000 muestras por segundo en
// vez de 48.000. Los sonidos ya cargados ocupan un tercio menos de memoria (en el iPhone, la falta de memoria cierra la web) y solo
// se pierden tonos agudísimos (por encima de 16.000 Hz) que casi no se oyen. Se hace antes de que se cree el sonido del juego.
lightAudio();
function lightAudio() {
  let on = true;
  try { on = JSON.parse(localStorage.getItem('geonosis.settings.v1') ?? '{}').lightAudio !== false; } catch { /* por defecto, ligero */ }
  const Native = window.AudioContext;
  if (!on || !Native) return;
  const Light = function (opts?: AudioContextOptions) {
    try { return new Native({ ...opts, sampleRate: 32000 }); } catch { return new Native(opts); } // si el navegador no deja, el normal
  } as unknown as typeof AudioContext;
  Light.prototype = Native.prototype;
  window.AudioContext = Light;
}

const game = new Game(document.getElementById('game') as HTMLCanvasElement);
(window as unknown as { __game: Game }).__game = game;
game.init().catch((err) => {
  console.error(err);
  document.getElementById('loading')!.textContent = 'No se ha podido iniciar el juego: ' + (err?.message ?? err);
});
