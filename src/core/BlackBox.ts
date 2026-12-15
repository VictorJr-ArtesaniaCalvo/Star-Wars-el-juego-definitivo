// «Caja negra» del juego (pedida por Víctor, 2026-12-15).
// Cada pocos segundos guarda en el aparato cómo está el juego (dónde, ronda, calidad, minutos, contadores de sonido, objetos y
// texturas, FPS y los últimos errores). Si Safari cierra la web de golpe (falta de memoria: «ha generado problemas repetidamente»),
// el juego no se entera, pero al volver a abrir ve que la última vez se quedó «a la vista» sin cerrarse bien: eso es un cierre
// inesperado y se guarda para verlo en el menú de pruebas (y copiarlo para enviarlo).
// Cuándo NO cuenta como cierre: si el juego pasó a segundo plano (cambiar de app, bloquear el iPhone; iOS puede cerrarlo luego sin
// avisar) o si el propio juego se recargó (cambio de calidad, volver al cañón, versión nueva).

/** Una muestra de cómo estaba el juego. */
export interface Sample {
  /** Hora (ms desde 1970). */
  t: number;
  modo: string; zona: string; ronda: number; fase: string; calidad: string; personaje: string;
  fps: number; droides: number; objetos: number; geometrias: number; texturas: number; programas: number;
  sonidos: number; piezasSonido: number; piezasPorMin: number; memoriaMB: number | null;
  /** Compañeros vivos y rayos/explosiones en pantalla. */
  aliados?: number; efectos?: number;
  /** Desde la muestra anterior: la imagen más lenta (ms) y cuántas tardaron más de 50 ms (tirones) y más de 250 ms (parones). */
  peorImagenMs?: number; tirones?: number; parones?: number;
}

/** Algo que ha pasado (empieza una ronda, pausa, segundo plano, memoria del dibujo perdida…), con la hora y dónde estaba. */
export interface BoxEvent { t: number; que: string; donde: string }

interface Record_ {
  version: string;
  sesion: string;
  inicio: number;
  /** 'visible' mientras se ve; 'oculta' en segundo plano; 'cerrada' si se cerró o recargó a propósito. */
  estado: 'visible' | 'oculta' | 'cerrada';
  minutosJugando: number;
  ultima: Sample | null;
  /** Últimas muestras (una cada 5 s: unos 5 minutos) para ver si algo iba creciendo. */
  historial: Sample[];
  errores: Array<{ t: number; msg: string }>;
  /** Lo que ha pasado, en orden (los últimos `EVENTS_MAX`). Se guarda en el acto. */
  eventos?: BoxEvent[];
}

/** Un cierre inesperado guardado (la última foto del juego antes de cerrarse). */
export type Crash = Record_ & { detectado: number };

const KEY = 'geonosis.cajaNegra.v1';
const CRASHES = 'geonosis.cierres.v1';
const EVERY = 5; // s entre guardados
const HISTORY_EVERY = 5; // s entre muestras del historial
const HISTORY_MAX = 60;
const EVENTS_MAX = 40;
const ERRORS_MAX = 8;
const CRASHES_MAX = 5;

const read = <T>(k: string): T | null => { try { const r = localStorage.getItem(k); return r ? (JSON.parse(r) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin sitio: se ignora */ } };

export class BlackBox {
  private rec: Record_;
  private lastHistory = 0;
  private playingSince = 0;
  /** El cierre inesperado de la sesión anterior (si lo hubo). */
  readonly lastCrash: Crash | null = null;

  constructor(version: string, private snapshot: () => Sample, private where: () => string) {
    // ¿La sesión anterior se quedó a la vista sin cerrarse bien? Entonces fue un cierre inesperado.
    const prev = read<Record_>(KEY);
    if (prev && prev.estado === 'visible' && prev.ultima) {
      const crash: Crash = { ...prev, detectado: Date.now() };
      const list = [crash, ...(read<Crash[]>(CRASHES) ?? [])].slice(0, CRASHES_MAX);
      write(CRASHES, list);
      this.lastCrash = crash;
    } else this.lastCrash = (read<Crash[]>(CRASHES) ?? [])[0] ?? null;
    this.rec = { version, sesion: Math.random().toString(36).slice(2, 8), inicio: Date.now(), estado: document.hidden ? 'oculta' : 'visible', minutosJugando: 0, ultima: null, historial: [], errores: [], eventos: [] };
    this.event('Juego abierto');

    // errores del juego (los que no se esperaban)
    window.addEventListener('error', (e) => this.error(e.message || String(e.error)));
    window.addEventListener('unhandledrejection', (e) => this.error('Promesa: ' + String((e.reason as Error)?.message ?? e.reason)));
    const cErr = console.error.bind(console);
    console.error = (...a: unknown[]) => { this.error(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')); cErr(...a); };

    document.addEventListener('visibilitychange', () => {
      this.rec.estado = document.hidden ? 'oculta' : 'visible';
      this.event(document.hidden ? 'A segundo plano (otra app o pantalla bloqueada)' : 'Vuelve a la vista');
    });
    window.addEventListener('pagehide', () => { this.rec.estado = 'cerrada'; this.save(false); });
    window.setInterval(() => this.save(), EVERY * 1000);
  }

  /** Lista de cierres inesperados guardados (el más reciente primero). */
  crashes(): Crash[] { return read<Crash[]>(CRASHES) ?? []; }

  /** Borra los cierres guardados. */
  clearCrashes() { write(CRASHES, []); }

  /** El juego se va a recargar a propósito: no es un cierre inesperado. */
  markReload() { this.rec.estado = 'cerrada'; this.save(); }

  /** Se está jugando (para contar los minutos de partida). */
  setPlaying(on: boolean) {
    const now = Date.now();
    if (on && !this.playingSince) this.playingSince = now;
    if (!on && this.playingSince) { this.rec.minutosJugando += (now - this.playingSince) / 60000; this.playingSince = 0; }
  }

  /** Apunta algo que acaba de pasar y lo guarda en el acto (por si el juego se cierra justo después). */
  event(que: string) {
    let donde = '';
    try { donde = this.where(); } catch { /* el juego aún no está listo */ }
    this.rec.eventos = [...(this.rec.eventos ?? []), { t: Date.now(), que, donde }].slice(-EVENTS_MAX);
    this.save(false);
  }

  error(msg: string) {
    this.rec.errores = [{ t: Date.now(), msg: msg.slice(0, 300) }, ...this.rec.errores].slice(0, ERRORS_MAX);
    this.save();
  }

  /** Guarda en el aparato. `withSample`: también toma una muestra nueva (los guardados de cada 5 s; los de un suceso, no). */
  private save(withSample = true) {
    if (withSample && this.rec.estado !== 'cerrada' && !document.hidden) {
      try {
        const s = this.snapshot();
        this.rec.ultima = s;
        if (s.t - this.lastHistory >= HISTORY_EVERY * 1000 - 500) { // (medio segundo de margen: el reloj de cada 5 s no es exacto)
          this.lastHistory = s.t;
          this.rec.historial = [...this.rec.historial, s].slice(-HISTORY_MAX);
        }
      } catch { /* el juego aún no está listo */ }
    }
    const playing = this.playingSince ? (Date.now() - this.playingSince) / 60000 : 0;
    write(KEY, { ...this.rec, minutosJugando: Math.round((this.rec.minutosJugando + playing) * 10) / 10 });
  }
}

/** Resumen en una línea de un cierre (para el menú). */
export function crashSummary(c: Crash): string {
  const u = c.ultima!;
  const when = new Date(u.t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const where = u.modo === 'playing' ? `ronda ${u.ronda} (${u.zona === 'arena' ? 'arena' : 'cañón'})` : u.modo === 'cinematic' ? 'en una cinemática' : 'en el menú';
  const calidad = ({ low: 'Baja', medium: 'Media', high: 'Alta' } as Record<string, string>)[u.calidad] ?? u.calidad;
  return `${when} · ${where} · ${String(c.minutosJugando).replace(".", ",")} min jugando · calidad ${calidad}`;
}
