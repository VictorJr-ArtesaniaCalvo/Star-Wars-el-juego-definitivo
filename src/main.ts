import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { Game } from './core/Game';
import { audioStats, installAudioStats } from './audio/audioStats';
import { installHowlerCleanup } from './audio/soundKit';

// La aplicación busca versiones nuevas al abrirse, cada minuto y cada vez que vuelves a ella (en el iPhone una app abierta no se recarga sola).
// Cuando hay una nueva ya descargada, NO se recarga sola (antes lo hacía, también en mitad de una partida): sale el aviso
// «Hay una versión nueva · toca para actualizar», solo en la pantalla principal, en pausa o al perder; al tocarlo se recarga.
let needUpdate = false;
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { needUpdate = true; },
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => { reg.update().catch(() => undefined); };
    setInterval(check, 60_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  },
});
const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = 'Versión ' + __BUILD__;

// Sonido «ligero» (siempre; Víctor lo prefirió a la calidad completa): el sonido del juego se crea a 32.000 muestras por segundo en
// vez de 48.000. Los sonidos ya cargados ocupan un tercio menos de memoria (en el iPhone, la falta de memoria cierra la web) y solo
// se pierden tonos agudísimos (por encima de 16.000 Hz) que casi no se oyen. Se hace antes de que se cree el sonido del juego.
lightAudio();
installHowlerCleanup(); // los sonidos de Howler también se desmontan del todo al retirarse (soundKit.ts)
installAudioStats(); // cuenta las piezas de sonido (caja negra y contadores del modo pruebas)
(window as unknown as { __audioStats: typeof audioStats }).__audioStats = audioStats; // para las pruebas
function lightAudio() {
  const Native = window.AudioContext;
  if (!Native) return;
  const Light = function (opts?: AudioContextOptions) {
    try { return new Native({ ...opts, sampleRate: 32000 }); } catch { return new Native(opts); } // si el navegador no deja, el normal
  } as unknown as typeof AudioContext;
  Light.prototype = Native.prototype;
  window.AudioContext = Light;
}

const game = new Game(document.getElementById('game') as HTMLCanvasElement);
(window as unknown as { __game: Game }).__game = game;
const updateBtn = document.getElementById('updateBtn') as HTMLButtonElement;
if (!matchMedia('(pointer: coarse)').matches) updateBtn.innerHTML = 'Hay una versión nueva · <b>pulsa para actualizar</b>'; // en el ordenador
setInterval(() => { updateBtn.hidden = !(needUpdate && game.canOfferUpdate); }, 500);
updateBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  updateBtn.disabled = true;
  game.markReload(); // es una recarga a propósito, no un cierre
  void updateSW(true);
  setTimeout(() => window.location.reload(), 4000); // por si no se recargara sola
});
game.init().catch((err) => {
  console.error(err);
  document.getElementById('loading')!.textContent = 'No se ha podido iniciar el juego: ' + (err?.message ?? err);
});
