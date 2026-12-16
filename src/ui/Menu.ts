import type { Quality, Settings } from '../core/Settings';
import { ARENA_ROUND } from '../world/arena/layout';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface MenuActions {
  onPlay: () => void;
  /** Pantalla EQUIPO (solo desde la pantalla principal) */
  onEquip?: () => void;
  onQuit: () => void;
  onGoRound: (round: number) => void;
  /** Modo de pruebas: empezar (o, en pausa, saltar) directamente en la arena. */
  onArena: () => void;
  /** Se toca el control de música (arranca la música para oírla) */
  onMusicTouch?: () => void;
  /** Se suelta el control de efectos (suena un disparo de muestra) */
  onSfxPreview?: () => void;
  /** Modo de pruebas: ver la cinemática desde la toma `shot` (0 = el principio) y después a jugar */
  onCinematic?: (shot: number) => void;
  /** Modo de pruebas: ver una toma de la cinemática de paso a la arena (0 = la primera). */
  onArenaCinematic?: (shot: number) => void;
  /** Abre el panel de ajuste de las manos en primera persona (modo de pruebas) */
  onTuneHands?: () => void;
  /** Abre EQUIPO con el panel para retocar la postura de los personajes (modo de pruebas) */
  onTunePose?: () => void;
  /** Abre el panel del filtro de radio de las voces (modo de pruebas) */
  onTuneVoice?: () => void;
  onTuneDroidVoice?: () => void;
  onTuneShips?: () => void;
  onTuneMix?: (group: 'viento' | 'combate' | 'cine' | 'musica') => void;
}

// Pantalla principal (fondo de Geonosis; JUGAR, AJUSTES, AGRADECIMIENTOS) y menú de pausa (CONTINUAR, AJUSTES, ABANDONAR).
// Los ajustes van en su propia pantalla. El panel oculto de pruebas sale con 5 toques en el título.
export class Menu {
  private root = $('menu');
  private sub = $('menuSub');
  private btnPlay = $<HTMLButtonElement>('btnPlay');
  private btnQuit = $<HTMLButtonElement>('btnQuit');
  private help = $('help');
  private testPanel = $('testPanel');

  constructor(private settings: Settings, actions: MenuActions) {
    this.btnPlay.addEventListener('click', actions.onPlay);
    this.btnQuit.addEventListener('click', actions.onQuit);
    $('btnEquip').addEventListener('click', () => actions.onEquip?.());
    $('btnSettings').addEventListener('click', () => this.showSettings(true));
    $('btnSettingsBack').addEventListener('click', () => this.showSettings(false));
    $('btnTuneHands').addEventListener('click', () => actions.onTuneHands?.());
    $('btnTunePose').addEventListener('click', () => actions.onTunePose?.());
    $('btnTuneVoice').addEventListener('click', () => actions.onTuneVoice?.());
    $('btnTuneDroidVoice').addEventListener('click', () => actions.onTuneDroidVoice?.());
    $('btnTuneShips').addEventListener('click', () => actions.onTuneShips?.());
    document.querySelectorAll<HTMLButtonElement>('#mixButtons [data-g]').forEach((b) => b.addEventListener('click', () => actions.onTuneMix?.(b.dataset.g as 'viento' | 'combate' | 'cine' | 'musica')));
    document.querySelectorAll<HTMLButtonElement>('#cineShots button').forEach((b) => b.addEventListener('click', () => actions.onCinematic?.(Number(b.dataset.s) - 1)));
    document.querySelectorAll<HTMLButtonElement>('#cine2Shots button').forEach((b) => b.addEventListener('click', () => actions.onArenaCinematic?.(Number(b.dataset.s) - 1)));
    $('btnCredits').addEventListener('click', () => ($('creditsScreen').hidden = false));
    $('btnCreditsBack').addEventListener('click', () => ($('creditsScreen').hidden = true));

    const sens = $<HTMLInputElement>('sens');
    const sensVal = $('sensVal');
    const showSens = () => (sensVal.textContent = Number(sens.value).toFixed(1));
    sens.value = String(settings.data.sensitivity);
    showSens();
    sens.addEventListener('input', () => {
      showSens();
      settings.set({ sensitivity: Number(sens.value) });
    });

    const vol = $<HTMLInputElement>('vol');
    const volVal = $('volVal');
    const showVol = () => (volVal.textContent = Math.round(Number(vol.value) * 100) + ' %');
    vol.value = String(settings.data.volume);
    showVol();
    vol.addEventListener('input', () => { showVol(); settings.set({ volume: Number(vol.value) }); });

    const mus = $<HTMLInputElement>('musicVol');
    const musVal = $('musicVal');
    const showMus = () => (musVal.textContent = Math.round(Number(mus.value) * 100) + ' %');
    mus.value = String(settings.data.musicVolume);
    showMus();
    mus.addEventListener('input', () => { showMus(); settings.set({ musicVolume: Number(mus.value) }); actions.onMusicTouch?.(); });

    const sfx = $<HTMLInputElement>('sfxVol');
    const sfxVal = $('sfxVal');
    const showSfx = () => (sfxVal.textContent = Math.round(Number(sfx.value) * 100) + ' %');
    sfx.value = String(settings.data.sfxVolume);
    showSfx();
    sfx.addEventListener('input', () => { showSfx(); settings.set({ sfxVolume: Number(sfx.value) }); });
    sfx.addEventListener('change', () => actions.onSfxPreview?.());

    const qButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#quality button'));
    const showQ = () => qButtons.forEach((b) => b.classList.toggle('on', b.dataset.q === settings.data.quality));
    showQ();
    qButtons.forEach((b) =>
      b.addEventListener('click', () => {
        settings.set({ quality: b.dataset.q as Quality });
        showQ();
      }),
    );

    this.bindToggle('#assist', 'a', () => settings.data.aimAssist, (v) => settings.set({ aimAssist: v }));
    this.bindToggle('#god', 'v', () => settings.data.invincible, (v) => settings.set({ invincible: v }));
    this.bindToggle('#fpsOpt', 'v', () => settings.data.showFps, (v) => settings.set({ showFps: v }));
    this.bindToggle('#squadGuideOpt', 'v', () => settings.data.showSquadGuides, (v) => settings.set({ showSquadGuides: v }));
    this.bindToggle('#allyInvOpt', 'v', () => settings.data.alliesInvincible, (v) => settings.set({ alliesInvincible: v }));
    this.bindToggle('#allyTargetOpt', 'v', () => settings.data.showAllyTargets, (v) => settings.set({ showAllyTargets: v }));
    this.bindToggle('#statsOpt', 'v', () => settings.data.showStats, (v) => settings.set({ showStats: v }));

    // Menú oculto: 5 toques seguidos sobre el título.
    let taps = 0, last = 0;
    $('title').addEventListener('click', () => {
      const now = performance.now();
      taps = now - last < 1500 ? taps + 1 : 1;
      last = now;
      if (taps >= 5) {
        taps = 0;
        this.testPanel.hidden = !this.testPanel.hidden;
      }
    });
    const roundVal = $('roundVal');
    const quick = Array.from(document.querySelectorAll<HTMLButtonElement>('#quickRounds button'));
    const showRound = () => {
      const r = settings.data.testRound;
      roundVal.textContent = String(r);
      $('goRoundNum').textContent = String(r);
      quick.forEach((q) => q.classList.toggle('on', Number(q.dataset.r) === r));
    };
    showRound();
    quick.forEach((q) => q.addEventListener('click', () => { settings.set({ testRound: Number(q.dataset.r) }); showRound(); }));
    $('btnGoRound').addEventListener('click', () => actions.onGoRound(settings.data.testRound));
    // empezar directamente en la arena: la ronda elegida, o la primera de la arena si es anterior
    $('btnArena').addEventListener('click', () => {
      if (settings.data.testRound < ARENA_ROUND) settings.set({ testRound: ARENA_ROUND });
      showRound();
      actions.onArena();
    });
    $('roundMinus').addEventListener('click', () => { settings.set({ testRound: Math.max(1, settings.data.testRound - 1) }); showRound(); });
    $('roundPlus').addEventListener('click', () => { settings.set({ testRound: Math.min(60, settings.data.testRound + 1) }); showRound(); });
  }

  private bindToggle(sel: string, attr: string, get: () => boolean, set: (v: boolean) => void) {
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(`${sel} button`));
    const show = () => buttons.forEach((b) => b.classList.toggle('on', (b.dataset[attr] === '1') === get()));
    show();
    buttons.forEach((b) =>
      b.addEventListener('click', () => {
        set(b.dataset[attr] === '1');
        show();
      }),
    );
  }

  ready() {
    $('loading').hidden = true;
    $('menuButtons').hidden = false;
  }

  /** Abre o cierra la pantalla de ajustes. */
  private showSettings(on: boolean) {
    $('settingsPanel').hidden = !on;
    $('mainPanel').hidden = on;
  }

  error(msg: string) {
    $('loading').textContent = msg;
  }

  setHelp(text: string) {
    this.help.textContent = text;
  }

  show(paused: boolean) {
    this.sub.textContent = paused ? 'EN PAUSA' : 'FRENTES DE LA REPÚBLICA';
    this.btnPlay.textContent = paused ? 'CONTINUAR' : 'JUGAR';
    this.btnQuit.hidden = !paused;
    $('btnCredits').hidden = paused; // los agradecimientos, solo en la pantalla principal
    $('btnEquip').hidden = paused; // EQUIPO, también solo ahí (nunca en partida)
    this.root.classList.toggle('main', !paused); // pantalla principal con el fondo de Geonosis; en pausa se ve la partida detrás
    this.showSettings(false);
    $('btnGoRound').hidden = !paused; // solo en pausa: saltar de ronda sin reiniciar
    const best = $('best');
    best.hidden = paused || this.settings.data.best < 1;
    best.textContent = `Mejor ronda: ${this.settings.data.best}`;
    this.root.hidden = false;
  }

  hide() {
    this.root.hidden = true;
  }
}
