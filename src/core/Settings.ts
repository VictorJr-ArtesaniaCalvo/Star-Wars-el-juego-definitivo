import type { TrooperModel } from '../player/commandoModel';
// Ajustes del jugador. Se guardan en el propio dispositivo.
export type Quality = 'low' | 'medium' | 'high'; // (Ultra se quitó del todo: pedía demasiada memoria al iPhone; Víctor, 2026-12-14)

export interface SettingsData {
  sensitivity: number;
  quality: Quality;
  volume: number; // 0–1 (general)
  musicVolume: number; // 0–1
  sfxVolume: number; // 0–1 (efectos de sonido y ambiente)
  aimAssist: boolean; // ayuda al apuntar con controles táctiles
  best: number; // mejor ronda alcanzada (solo en partidas normales)
  // Modo de pruebas (menú oculto)
  testRound: number;
  invincible: boolean;
  showFps: boolean;
  /** Modo pruebas: ver el guía invisible de cada pelotón de B1. */
  showSquadGuides: boolean;
  /** Modo pruebas: contadores de estabilidad en pantalla (sonidos, objetos, texturas). */
  showStats: boolean;
  /** Modo pruebas: los clones compañeros no reciben daño. */
  alliesInvincible: boolean;
  /** Modo pruebas: ver a dónde quiere ir cada clon compañero y a qué droide apunta. */
  showAllyTargets: boolean;
  /** Modo pruebas: usar la arena nueva (el modelo de Sketchfab) en vez de la hecha por código. */
  arenaModel: boolean;
  /** Mi personaje (menú EQUIPO › PERSONAJE): el clon comando, el clon normal de fase I, el Guardia de Coruscant, el Comandante Wolffe
   *  o el soldado de la 104.ª. */
  character: TrooperModel;
}

const KEY = 'geonosis.settings.v1';
const DEFAULTS: SettingsData = {
  sensitivity: 1,
  quality: 'medium',
  volume: 0.8,
  musicVolume: 0.5,
  sfxVolume: 1,
  aimAssist: true,
  best: 0,
  testRound: 1,
  invincible: false,
  showFps: false,
  showSquadGuides: false,
  showStats: false,
  alliesInvincible: false,
  showAllyTargets: false,
  arenaModel: false,
  character: 'commando',
};

export class Settings {
  data: SettingsData = { ...DEFAULTS };
  private listeners: Array<(d: SettingsData) => void> = [];
  /** La calidad elegida, mientras se usa otra más baja solo durante esta apertura del juego (ver `lowerQualityForSession`). */
  private keptQuality: SettingsData['quality'] | null = null;

  constructor() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = { ...DEFAULTS, ...JSON.parse(raw) };
      // quien tenía elegida una calidad que ya no existe (Ultra) pasa a Alta
      if (!['low', 'medium', 'high'].includes(this.data.quality)) this.data.quality = 'high';
    } catch {
      /* sin almacenamiento disponible: se usan los valores por defecto */
    }
  }

  set(patch: Partial<SettingsData>) {
    if (patch.quality) this.keptQuality = null; // el jugador elige calidad: manda la suya
    this.data = { ...this.data, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.keptQuality ? { ...this.data, quality: this.keptQuality } : this.data));
    } catch {
      /* ignorar */
    }
    for (const l of this.listeners) l(this.data);
  }

  /**
   * Usa otra calidad solo hasta que se cierre el juego (no se guarda: la próxima vez vuelve la elegida). La usa la recuperación
   * cuando el iPhone se queda sin memoria para dibujar (Alta → Media).
   */
  lowerQualityForSession(q: SettingsData['quality']) {
    if (!this.keptQuality) this.keptQuality = this.data.quality;
    this.data = { ...this.data, quality: q };
    for (const l of this.listeners) l(this.data);
  }

  onChange(l: (d: SettingsData) => void) {
    this.listeners.push(l);
  }
}

// Qué significa cada nivel de calidad.
export const QUALITY = {
  low: { pixelRatio: 1, shadows: false, shadowSize: 1024, viewDistance: 115 },
  medium: { pixelRatio: 1.5, shadows: false, shadowSize: 1024, viewDistance: 150 },
  high: { pixelRatio: 2, shadows: true, shadowSize: 1024, viewDistance: 190 },
} as const;
