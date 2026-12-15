import { Howl, Howler } from 'howler';
import { synthesizeAll, type SoundId, type SynthSet } from './Synth';
import { Ambience, type AmbScene } from './Ambience';
import { MIX_CINE, MIX_COMBATE, MIX_MUSICA, MIX_VIENTO, refreshMix } from './mix';
import { pan3D, tooManySounds } from './soundKit';

export type Sfx = 'b1' | 'b2' | 'droideka';

/** Una música: un <audio> en streaming con su control de volumen. */
interface Track { el: HTMLAudioElement; gain: GainNode | null; graph: boolean; wanted: boolean }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Volumen del viento de fondo (1 = el primero). Víctor lo bajó al 60 % y luego otra vez al 60 % (0,6 × 0,6): sonaba estridente. */
const WIND_VOLUME = 0.36;
/** Golpe de viento de las ráfagas: bajado un 30 % (pedido por Víctor). */
const GUST_VOLUME = 0.7;
/** La música ya está igualada de volumen; esto la deja por debajo de los efectos con el control a la mitad. */
const MUSIC_BASE = 0.7;

/**
 * Sonido del juego: ambiente (viento y cañonazos lejanos), disparos y granadas.
 * Los disparos enemigos y las explosiones suenan «con dirección» (si te disparan por la espalda, suena por detrás).
 * Hay tres músicas: la de la partida en el cañón (public/audio/musica.mp3), la de la arena (public/audio/arena.mp3, «Jango's Escape», elegida por Víctor)
 * y la de la pantalla principal (public/audio/menu.mp3). Van aparte de los efectos, con su propio volumen: se lee como un archivo en streaming (no se decodifica entera en memoria,
 * que en el iPhone pesaría más de 100 MB) y se pasa por un control de volumen de Web Audio, porque el volumen del propio <audio> no funciona en iOS.
 */
export class AudioEngine {
  private howls = {} as Record<SoundId, Howl[]>;
  // Disparos reales de los B1 (4 clips). Si alguno no carga, se usa el sonido sintético de respaldo.
  private b1Clips: Array<{ howl: Howl; ok: boolean }> = [];
  private lastB1 = -1;
  // Disparos reales del bláster del jugador (6 clips). Si alguno no carga, se usa el sonido sintético de respaldo.
  private clonClips: Array<{ howl: Howl; ok: boolean }> = [];
  private lastClon = -1;
  // Disparos reales del droideka (2 clips). Si no cargan, se usa el sonido sintético de respaldo.
  private dekaClips: Array<{ howl: Howl; ok: boolean }> = [];
  private lastDeka = -1;
  private loadSound: { howl: Howl; ok: boolean } | null = null;
  /** Detonador térmico (grabación de Víctor, preparada con tools/prepare-detonator-sound.py): pitido de armado (dura lo mismo que
   *  la mecha) y explosión aparte, que suena en el instante en que estalla la granada. */
  private detArmed: { howl: Howl; ok: boolean } | null = null;
  private detBoom: { howl: Howl; ok: boolean } | null = null;
  /** Pitidos de granadas que están sonando (para pararlos con la pausa). */
  private armedIds = new Set<number>();
  private heldArmed: number[] = [];
  private lastAppear = 0;
  private wind: Howl | null = null;
  private windId: number | undefined;
  /** Ambiente con los audios de Víctor (fondos en bucle con fundido cruzado y ráfagas grabadas). Si no carga o en el modo de
   *  comparar se elige «antes», suena el viento generado de antes. */
  readonly ambience = new Ambience();
  private ambScene: AmbScene = 'canyon';
  private started = false;
  /** ¿Ya arrancó el sonido de la partida? (tras el primer toque) */
  get isStarted() { return this.started; }
  private recentEnemyShots: number[] = [];
  private lastBoom = 0;
  private volume = 0.8; // general
  private sfxVol = 1;
  private musicVol = 0.5;
  private paused = false; // en pausa/menú: los efectos callan y la música baja
  private music: Track | null = null; // la de la partida que suena ahora (la del cañón o la de la arena)
  private canyonMusic: Track | null = null; // la del cañón (y la cinemática inicial)
  private arenaMusic: Track | null = null; // la de la arena (segunda parte del combate), en bucle
  private gameFade = 1; // la de la partida se apaga poco a poco al pasar a la arena (de 1 a 0)
  private gameFadeTimer = 0;
  private menuMusic: Track | null = null; // la de la pantalla principal
  private menuFade = 1; // la de la pantalla principal se apaga poco a poco al pulsar JUGAR (de 1 a 0)
  private menuFadeTimer = 0;
  /** Solo para pruebas */
  stats: SynthSet['stats'] = {};
  played: Record<string, number> = {};

  /** Genera los sonidos (unas décimas de segundo). Hay que llamarlo una vez al cargar. */
  init() {
    const set = synthesizeAll();
    this.stats = set.stats;
    for (const id of Object.keys(set.urls) as SoundId[]) {
      this.howls[id] = set.urls[id].map((url) => new Howl({ src: [url], format: ['wav'], preload: true, loop: id === 'wind' }));
    }
    this.wind = this.howls.wind[0];
    const base = import.meta.env.BASE_URL;
    void this.ambience.load(base).then(() => { if (this.started) this.ambience.setScene(this.ambScene); });
    for (let i = 1; i <= 6; i++) {
      const clip = { howl: null as unknown as Howl, ok: false };
      clip.howl = new Howl({ src: [`${base}audio/clon-${i}.mp3`], preload: true, onload: () => { clip.ok = true; }, onloaderror: () => { clip.ok = false; } });
      this.clonClips.push(clip);
    }
    for (let i = 1; i <= 2; i++) {
      const clip = { howl: null as unknown as Howl, ok: false };
      clip.howl = new Howl({ src: [`${base}audio/deka-${i}.mp3`], preload: true, onload: () => { clip.ok = true; }, onloaderror: () => { clip.ok = false; } });
      this.dekaClips.push(clip);
    }
    const clip = (file: string) => {
      const c = { howl: null as unknown as Howl, ok: false };
      c.howl = new Howl({ src: [`${base}audio/${file}`], preload: true, onload: () => { c.ok = true; }, onloaderror: () => { c.ok = false; } });
      return c;
    };
    this.detArmed = clip('detonador-armado.mp3');
    this.detBoom = clip('detonador-explosion.mp3');
    const ld = { howl: null as unknown as Howl, ok: false };
    ld.howl = new Howl({ src: [`${base}audio/b1-load.mp3`], preload: true, onload: () => { ld.ok = true; }, onloaderror: () => { ld.ok = false; } });
    this.loadSound = ld;
    for (let i = 1; i <= 4; i++) {
      const clip = { howl: null as unknown as Howl, ok: false };
      clip.howl = new Howl({ src: [`${base}audio/b1-${i}.mp3`], preload: true, onload: () => { clip.ok = true; }, onloaderror: () => { clip.ok = false; } });
      this.b1Clips.push(clip);
    }
    Howler.autoSuspend = false;
    // Músicas: archivos en streaming, en bucle; sin cargar hasta que se necesiten
    const track = (file: string): Track => {
      const el = new Audio(`${base}audio/${file}`);
      el.loop = true;
      el.preload = 'none';
      return { el, gain: null, graph: false, wanted: false };
    };
    this.canyonMusic = track('musica.mp3');
    this.arenaMusic = track('arena.mp3');
    this.music = this.canyonMusic;
    this.menuMusic = track('menu.mp3');
    // Al salir de la app (o cambiar de pestaña) la música se detiene; al volver, sigue
    document.addEventListener('visibilitychange', () => {
      for (const m of [this.canyonMusic, this.arenaMusic, this.menuMusic]) {
        if (!m) continue;
        if (document.hidden) m.el.pause();
        else if (m.wanted) void m.el.play().catch(() => undefined);
      }
    });
    this.applyVolumes();
  }

  private applyVolumes() {
    Howler.volume(this.paused ? 0 : this.volume * this.sfxVol);
    const g = Math.min(1, this.volume * this.musicVol * MUSIC_BASE);
    const mm = this.music === this.arenaMusic ? MIX_MUSICA.arena : MIX_MUSICA.canon; // mezcla de cada música (modo de pruebas)
    this.setTrackGain(this.music, g * (this.paused ? 0.6 : 1) * this.gameFade * mm);
    this.setTrackGain(this.menuMusic, g * this.menuFade * MIX_MUSICA.menu);
  }

  /** Los paneles de mezcla del modo de pruebas han cambiado algo: se aplica ya. */
  mixChanged() {
    this.applyVolumes();
    refreshMix();
  }

  private setTrackGain(m: Track | null, g: number) {
    if (!m) return;
    if (m.gain) m.gain.gain.value = g;
    else m.el.volume = Math.max(0, Math.min(1, g)); // si no hay Web Audio (en iOS esto no tendría efecto, pero allí sí hay)
  }

  /** Volumen general. */
  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyVolumes();
  }

  /** Volumen de los efectos (disparos, explosiones, viento…). */
  setSfxVolume(v: number) {
    this.sfxVol = Math.max(0, Math.min(1, v));
    this.applyVolumes();
  }

  /** Volumen de la música. */
  setMusicVolume(v: number) {
    this.musicVol = Math.max(0, Math.min(1, v));
    this.applyVolumes();
  }

  /**
   * Desbloquea el sonido en el momento del toque (iOS solo deja sonar si se pide justo al tocar), sin que suene nada todavía.
   * Se usa al pulsar JUGAR: la cinemática (y su música) empieza un segundo después, al acabar la cortinilla.
   */
  unlock() {
    const ctx = Howler.ctx;
    if (ctx && ctx.state !== 'running') void ctx.resume();
    // se «despiertan» las dos músicas de la partida en el mismo toque: así la de la arena podrá empezar luego sin otro toque
    for (const m of [this.canyonMusic, this.arenaMusic]) {
      if (m && m.el.paused && !m.wanted) {
        m.el.muted = true;
        void m.el.play().then(() => { if (!m.wanted) m.el.pause(); m.el.muted = false; }).catch(() => { m.el.muted = false; });
      }
    }
  }

  /** Apaga poco a poco la música de la partida que suena (al pasar a la arena, a la vez que el fundido a negro). */
  fadeOutGameMusic(seconds: number) {
    const m = this.music;
    if (!m || !m.wanted) return;
    window.clearInterval(this.gameFadeTimer);
    const t0 = performance.now();
    this.gameFadeTimer = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
      this.gameFade = (1 - k) * (1 - k);
      this.applyVolumes();
      if (k >= 1) window.clearInterval(this.gameFadeTimer);
    }, 30);
  }

  /** Cambia la música de la partida (cañón o arena). Si sonaba otra, se para; la nueva empieza desde el principio con `startMusic`. */
  setGameMusic(zone: 'canyon' | 'arena') {
    const next = zone === 'arena' ? this.arenaMusic : this.canyonMusic;
    if (!next || next === this.music) return;
    this.stopMusic();
    window.clearInterval(this.gameFadeTimer);
    this.gameFade = 1;
    this.music = next;
    next.el.currentTime = 0;
    this.applyVolumes();
  }

  /** Pasa el <audio> por un control de volumen de Web Audio (la primera vez que suena). */
  private connect(m: Track) {
    if (m.graph) return;
    m.graph = true;
    const ctx = Howler.ctx;
    try {
      if (ctx) {
        const src = ctx.createMediaElementSource(m.el);
        const gain = ctx.createGain();
        src.connect(gain);
        gain.connect(ctx.destination);
        m.gain = gain;
        m.el.volume = 1; // el volumen lo manda ahora el control de Web Audio (si no, se multiplicaría dos veces)
      }
    } catch {
      m.gain = null; // sin Web Audio: se usa el volumen del propio <audio>
    }
  }

  /**
   * Música de la pantalla principal: empieza desde el principio (tras un toque del jugador: iOS no deja sonar antes)
   * y para la de la partida, si sonaba.
   */
  startMenuMusic() {
    const m = this.menuMusic;
    if (!m || m.wanted) return;
    this.stopMusic();
    window.clearInterval(this.menuFadeTimer);
    this.menuFade = 1;
    this.connect(m);
    m.wanted = true;
    m.el.currentTime = 0;
    this.applyVolumes();
    const ctx = Howler.ctx;
    if (ctx && ctx.state !== 'running') void ctx.resume();
    if (!document.hidden) void m.el.play().catch(() => { m.wanted = false; }); // si iOS no la deja aún, se intenta en el próximo toque
  }

  /** Apaga poco a poco la música de la pantalla principal (al pulsar JUGAR, a la vez que la cortinilla). */
  fadeOutMenuMusic(seconds: number) {
    const m = this.menuMusic;
    if (!m || !m.wanted) return;
    m.wanted = false;
    window.clearInterval(this.menuFadeTimer);
    const t0 = performance.now();
    this.menuFadeTimer = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
      this.menuFade = (1 - k) * (1 - k); // baja suave (el oído nota más el final)
      this.applyVolumes();
      if (k >= 1) {
        window.clearInterval(this.menuFadeTimer);
        if (!m.wanted) m.el.pause();
      }
    }, 30);
  }

  /** Para la música de la partida (al volver a la pantalla principal). */
  stopMusic() {
    const m = this.music;
    if (!m || !m.wanted) return;
    m.wanted = false;
    m.el.pause();
    m.el.currentTime = 0;
  }

  /** Arranca la música (en bucle). Debe llamarse tras un toque del jugador: iOS no deja sonar antes. */
  startMusic() {
    const m = this.music;
    if (!m) return;
    const ctx = Howler.ctx;
    this.connect(m);
    m.wanted = true;
    this.applyVolumes();
    if (ctx && ctx.state !== 'running') void ctx.resume();
    if (m.el.paused && !document.hidden) void m.el.play().catch(() => undefined);
  }

  /** Suena un disparo con el volumen de efectos actual (para oírlo al mover el control del menú, aunque esté en pausa). */
  previewSfx() {
    this.start();
    Howler.volume(this.volume * this.sfxVol);
    this.play('blaster', 0.62, 1);
    window.setTimeout(() => this.applyVolumes(), 650);
  }

  /** El viento suena más fuerte durante las ráfagas de tormenta de arena (`k` de 0 a 1). */
  setWindLevel(k: number) {
    // con el ambiente nuevo, el viento generado de antes calla (se puede volver a él para comparar: modo de pruebas)
    const old = this.ambience.active ? 0 : 1;
    this.oldWind += (old - this.oldWind) * 0.03; // cambio suave entre los dos, sin cortes
    if (this.wind && this.windId !== undefined) this.wind.volume((0.2 + 0.3 * k) * WIND_VOLUME * this.oldWind * MIX_VIENTO.antesFondo, this.windId);
    this.ambience.setGust(k);
  }
  private oldWind = 0;

  /** Escena del ambiente: cañón, túnel (cinemática de paso) o arena. El cambio se hace con fundido cruzado. */
  setAmbienceScene(s: AmbScene) {
    this.ambScene = s;
    if (this.started) this.ambience.setScene(s);
  }

  /** Empieza a cargar los audios de ambiente de una escena que viene. */
  prefetchAmbience(s: AmbScene) { this.ambience.prefetch(s); }

  /** Modo de pruebas: ambiente nuevo (audios de Víctor) o el de antes (generado). */

  /** Se acaba de programar la próxima ráfaga de polvo: empieza dentro de `inSec` s con fuerza `k`. Con las ráfagas grabadas, su golpe
   *  más fuerte coincide con la ráfaga que se ve (empiezan a sonar antes, con su subida). */
  windGustPlanned(k: number, inSec: number) {
    if (this.started) this.ambience.gust(this.ambScene, k, inSec);
  }

  /** Arranca el ambiente. Debe llamarse tras un toque del jugador (iOS no deja sonar antes). */
  start() {
    if (!this.wind) return;
    if (this.paused) this.resume();
    if (!this.started) {
      this.started = true;
      this.wind.volume(0.2 * WIND_VOLUME * this.oldWind);
      this.windId = this.wind.play();
      this.ambience.setScene(this.ambScene);
    } else if (this.windId !== undefined && !this.wind.playing(this.windId)) {
      this.windId = this.wind.play();
    }
  }

  /** En pausa: los efectos callan y la música baja un poco (así se oye al ajustar el volumen en el menú). */
  suspend() {
    this.paused = true;
    this.applyVolumes();
    // el pitido de las granadas se detiene con la partida (si no, al volver ya habría terminado antes de la explosión)
    const h = this.detArmed?.howl;
    if (h) { this.heldArmed = [...this.armedIds].filter((id) => h.playing(id)); for (const id of this.heldArmed) h.pause(id); }
  }

  resume() {
    const ctx = Howler.ctx;
    if (ctx && ctx.state !== 'running') void ctx.resume();
    this.paused = false;
    this.applyVolumes();
    for (const id of this.heldArmed) this.detArmed?.howl.play(id);
    this.heldArmed = [];
  }

  /** Coloca al oyente donde está la cámara y mirando hacia donde mira. */
  listener(x: number, y: number, z: number, yaw: number, pitch: number) {
    Howler.pos(x, y, z);
    this.ear.set(x, y, z);
    const cp = Math.cos(pitch);
    Howler.orientation(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp, 0, 1, 0);
  }
  private ear = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };

  /** Golpe de viento de una ráfaga (`k` = su fuerza, 0–1): llega desde el oeste, de donde sopla el viento. */
  windGust(k: number) {
    if (this.ambience.hasGusts(this.ambScene)) return; // ya suena la ráfaga grabada (programada con windGustPlanned)
    const e = this.ear;
    this.play('gust', Math.min(1, 0.55 * k + 0.15) * WIND_VOLUME * 2.2 * GUST_VOLUME * MIX_VIENTO.antesRafaga, 0.92 + Math.random() * 0.16, [e.x - 14, e.y + 2, e.z], 10);
  }

  private pick(id: SoundId) {
    const list = this.howls[id];
    return list[Math.floor(Math.random() * list.length)];
  }

  private play(id: SoundId, volume: number, rate = 1, pos?: [number, number, number], ref = 8) {
    if (!this.started) return undefined;
    const h = this.pick(id);
    const sid = h.play();
    h.volume(volume, sid);
    h.rate(rate, sid);
    if (pos) {
      h.pannerAttr(pan3D(ref), sid);
      h.pos(pos[0], pos[1], pos[2], sid);
    }
    this.played[id] = (this.played[id] ?? 0) + 1;
    return sid;
  }

  /** Tu bláster. */
  playerShot() {
    const ok = this.clonClips.map((c, i) => (c.ok ? i : -1)).filter((i) => i >= 0);
    const pool = ok.filter((i) => i !== this.lastClon);
    const list = pool.length ? pool : ok;
    if (!list.length) { this.play('blaster', 0.62 * MIX_COMBATE.blaster, rnd(0.95, 1.06)); return; } // respaldo
    if (!this.started) return;
    const i = list[Math.floor(Math.random() * list.length)];
    this.lastClon = i;
    const h = this.clonClips[i].howl;
    const sid = h.play();
    h.volume(0.55 * MIX_COMBATE.blaster, sid);
    h.rate(rnd(0.97, 1.04), sid);
    this.played[`clon-clip${i + 1}`] = (this.played[`clon-clip${i + 1}`] ?? 0) + 1;
  }
  /** Disparo de un clon compañero, desde su posición (los mismos disparos que el tuyo, algo más bajos). De relleno: si ya suenan muchos, no suena. */
  allyShot(x: number, y: number, z: number) {
    if (!this.started || tooManySounds()) return;
    const ok = this.clonClips.filter((c) => c.ok);
    if (!ok.length) { this.play('blaster', 0.4 * MIX_COMBATE.companeros, rnd(0.95, 1.06), [x, y, z], 7); return; } // respaldo
    const c = ok[Math.floor(Math.random() * ok.length)];
    const sid = this.playAt(c, 0.42 * MIX_COMBATE.companeros, [x, y, z], 7, 'companero');
    if (sid !== undefined) c.howl.rate(rnd(0.95, 1.05), sid);
  }
  overheat() { this.play('overheat', 0.55 * MIX_COMBATE.calor); }
  ready() { this.play('ready', 0.35 * MIX_COMBATE.calor); }
  /** Recoger un kit médico: dos notas suaves ascendentes. */
  pickup() { this.play('ready', 0.55 * MIX_COMBATE.kit, 1.35); }
  grenadeThrow() { this.play('whoosh', 0.5 * MIX_COMBATE.lanzar, rnd(0.95, 1.05)); }
  grenadeBounce(x: number, y: number, z: number) { if (!tooManySounds()) this.play('tink', 0.45 * MIX_COMBATE.rebote, rnd(0.9, 1.15), [x, y, z], 4); }
  explosion(x: number, y: number, z: number) { this.play('explosion', 1.0 * MIX_COMBATE.explosion, rnd(0.94, 1.04), [x, y, z], 12); }

  /** Pone a sonar un sonido grabado en un punto del espacio (con dirección y distancia). */
  private playAt(c: { howl: Howl; ok: boolean } | null, volume: number, pos: [number, number, number], ref: number, key: string) {
    if (!this.started || !c?.ok) return undefined;
    const sid = c.howl.play();
    c.howl.volume(volume, sid);
    c.howl.pannerAttr(pan3D(ref), sid);
    c.howl.pos(pos[0], pos[1], pos[2], sid);
    this.played[key] = (this.played[key] ?? 0) + 1;
    return sid;
  }
  /** Pitido de la granada armada (al lanzarla). Devuelve con qué número seguirla mientras vuela (o nada si no hay sonido). */
  grenadeArmed(x: number, y: number, z: number) {
    const sid = this.playAt(this.detArmed, 1.0 * MIX_COMBATE.granadaPitido, [x, y, z], 5, 'detonador-armado');
    if (sid !== undefined) this.armedIds.add(sid);
    return sid;
  }
  /** Mueve el pitido con la granada. */
  grenadeArmedMove(sid: number, x: number, y: number, z: number) { this.detArmed?.howl.pos(x, y, z, sid); }
  /** Corta el pitido (si la granada estalla o se quita antes de tiempo). */
  grenadeArmedStop(sid: number) { this.detArmed?.howl.stop(sid); this.armedIds.delete(sid); }
  /** Explosión de la granada (la grabada; si no cargó, la generada de siempre). */
  grenadeExplosion(x: number, y: number, z: number) {
    if (this.playAt(this.detBoom, 1.0 * MIX_COMBATE.explosion, [x, y, z], 18, 'detonador-explosion') === undefined) this.explosion(x, y, z);
  }

  /** Disparo de un droide, desde su posición. Se limita cuántos suenan a la vez para cuidar el móvil. */
  enemyShot(kind: Sfx, x: number, y: number, z: number, dist: number) {
    if (tooManySounds()) return; // ya suenan muchos: este, de relleno, no
    const now = performance.now();
    this.recentEnemyShots = this.recentEnemyShots.filter((t) => now - t < 250);
    if (this.recentEnemyShots.length >= 6) return; // demasiados a la vez
    if (dist > 140) return; // demasiado lejos para oírse
    this.recentEnemyShots.push(now);
    // Los B1 y los B2 comparten los mismos disparos (los 4 clips reales); si no cargaron, suena el sintético de cada uno
    if ((kind === 'b1' || kind === 'b2') && this.playB1Clip(x, y, z)) return;
    if (kind === 'droideka' && this.playDekaClip(x, y, z)) return;
    const id: SoundId = kind === 'b2' ? 'b2' : kind === 'droideka' ? 'deka' : 'b1';
    const vol = (kind === 'b2' ? 0.7 : kind === 'droideka' ? 0.45 : 0.5) * (kind === 'droideka' ? MIX_COMBATE.droideka : MIX_COMBATE.droides);
    this.play(id, vol, rnd(0.93, 1.08), [x, y, z], kind === 'b2' ? 9 : 7);
  }

  /** Un droide aparece: suena el «cargar el arma» (con dirección, y se oye desde lejos porque aparecen a 35–90 m). */
  droidAppear(x: number, y: number, z: number) {
    const l = this.loadSound;
    if (!l || !l.ok || !this.started || tooManySounds()) return;
    const now = performance.now();
    if (now - this.lastAppear < 180) return; // si aparecen varios a la vez, no se amontonan
    this.lastAppear = now;
    const sid = l.howl.play();
    l.howl.volume(0.55 * MIX_COMBATE.cargarArma, sid);
    l.howl.rate(rnd(0.96, 1.05), sid);
    l.howl.pannerAttr(pan3D(22, 1), sid);
    l.howl.pos(x, y, z, sid);
    this.played['b1-carga'] = (this.played['b1-carga'] ?? 0) + 1;
  }

  /** Disparo del droideka con uno de los dos clips reales; con solo dos, el tono varía algo más para que las ráfagas no suenen repetidas. */
  private playDekaClip(x: number, y: number, z: number): boolean {
    const ok = this.dekaClips.map((c, i) => (c.ok ? i : -1)).filter((i) => i >= 0);
    if (!ok.length) return false;
    const pool = ok.filter((i) => i !== this.lastDeka);
    const list = pool.length ? pool : ok;
    const i = list[Math.floor(Math.random() * list.length)];
    this.lastDeka = i;
    const h = this.dekaClips[i].howl;
    const sid = h.play();
    h.volume(0.42 * MIX_COMBATE.droideka, sid);
    h.rate(rnd(0.93, 1.1), sid);
    h.pannerAttr(pan3D(7), sid);
    h.pos(x, y, z, sid);
    this.played[`deka-clip${i + 1}`] = (this.played[`deka-clip${i + 1}`] ?? 0) + 1;
    return true;
  }

  /** Disparo del B1 con uno de los cuatro clips reales (nunca el mismo dos veces seguidas). Devuelve false si no hay ninguno cargado. */
  private playB1Clip(x: number, y: number, z: number): boolean {
    const ready = this.b1Clips.map((c, i) => (c.ok ? i : -1)).filter((i) => i >= 0 && i !== this.lastB1);
    const pool = ready.length ? ready : this.b1Clips.map((c, i) => (c.ok ? i : -1)).filter((i) => i >= 0);
    if (!pool.length) return false;
    const i = pool[Math.floor(Math.random() * pool.length)];
    this.lastB1 = i;
    const h = this.b1Clips[i].howl;
    const sid = h.play();
    h.volume(0.5 * MIX_COMBATE.droides, sid);
    h.rate(rnd(0.96, 1.05), sid);
    h.pannerAttr(pan3D(7), sid);
    h.pos(x, y, z, sid);
    this.played[`b1-clip${i + 1}`] = (this.played[`b1-clip${i + 1}`] ?? 0) + 1;
    return true;
  }

  /** Cinemática: un disparo lejano (de droide o de clon, al azar), flojo, más grave y hacia un lado. */
  distantFire() {
    if (!this.started || tooManySounds()) return;
    const pool = [...this.b1Clips, ...this.clonClips].filter((c) => c.ok);
    const id = pool.length ? undefined : (Math.random() < 0.5 ? 'b1' : 'blaster') as SoundId;
    const h = pool.length ? pool[Math.floor(Math.random() * pool.length)].howl : this.pick(id!);
    const sid = h.play();
    h.volume(rnd(0.05, 0.14) * MIX_CINE.disparosLejanos, sid);
    h.rate(rnd(0.8, 0.95), sid);
    h.stereo(rnd(-0.8, 0.8), sid);
    this.played['lejano'] = (this.played['lejano'] ?? 0) + 1;
  }

  /** Cinemática: cañonazo lejano sin dirección (sin el límite de los del cielo). */
  boomNow(volume = 0.5) { this.play('boom', volume * MIX_CINE.canonazos, rnd(0.85, 1.05)); }

  /** Cañonazo de las naves del cielo (como mucho uno cada pocos segundos, para que sea ambiente y no ruido). */
  distantBoom(x: number, y: number, z: number) {
    const now = performance.now();
    if (now - this.lastBoom < 3500 || Math.random() < 0.45 || tooManySounds()) return;
    this.lastBoom = now;
    this.play('boom', rnd(0.3, 0.5) * MIX_CINE.canonazos, rnd(0.85, 1.1), [x, y, z], 60);
  }
}
