// Diagnóstico del juego (pedido por Víctor, 2026-12-15): une la «caja negra» (BlackBox.ts) y los contadores de estabilidad del
// modo pruebas. Lee de la partida lo que hace falta (escena, dibujador, droides, ronda…) sin tocar nada.
import type * as THREE from 'three';
import { audioStats } from '../audio/audioStats';
import { BlackBox, crashSummary, type Sample } from './BlackBox';
import type { Hud } from '../ui/Hud';

export interface DiagSource {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  hud: () => Hud | undefined;
  mode: () => string;
  zone: () => string;
  round: () => number;
  phase: () => string;
  quality: () => string;
  character: () => string;
  droidsAlive: () => number;
}

const $ = (id: string) => document.getElementById(id);

export class Diagnostics {
  readonly box: BlackBox;
  /** Piezas de sonido creadas en los últimos 60 s (se mide con muestras de cada segundo). */
  private created: Array<{ t: number; n: number }> = [];
  private statsT = 0;
  private objects = 0;
  private objectsT = -9;

  constructor(private src: DiagSource, version: string) {
    this.box = new BlackBox(version, () => this.sample());
    this.bindMenu();
  }

  /** El juego se va a recargar a propósito (no es un cierre). */
  markReload() { this.box.markReload(); }

  /** Cuántos objetos hay en la escena (se cuentan como mucho cada 2 s: recorrerla entera cuesta algo). */
  private countObjects(now: number) {
    if (now - this.objectsT >= 2000) {
      let n = 0;
      this.src.scene.traverse(() => { n++; });
      this.objects = n;
      this.objectsT = now;
    }
    return this.objects;
  }

  private perMinute(now: number) {
    this.created.push({ t: now, n: audioStats.created });
    while (this.created.length > 2 && now - this.created[0].t > 60000) this.created.shift();
    const a = this.created[0], dt = Math.max(1, now - a.t) / 60000;
    return Math.round((audioStats.created - a.n) / dt);
  }

  sample(): Sample {
    const now = Date.now(), s = this.src, info = s.renderer.info;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return {
      t: now, modo: s.mode(), zona: s.zone(), ronda: s.round(), fase: s.phase(), calidad: s.quality(), personaje: s.character(),
      fps: s.hud()?.fpsNow ?? 0, droides: s.droidsAlive(), objetos: this.countObjects(now),
      geometrias: info.memory.geometries, texturas: info.memory.textures, programas: info.programs?.length ?? 0,
      sonidos: audioStats.playing, piezasSonido: audioStats.created, piezasPorMin: this.perMinute(now),
      memoriaMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null,
    };
  }

  /** Cada fotograma: los minutos de partida y, si están activados, los contadores en pantalla (se actualizan cada segundo). */
  update(dt: number, playing: boolean, showStats: boolean) {
    this.box.setPlaying(playing);
    const hud = this.src.hud();
    if (!hud) return;
    if (hud.statsVisible !== showStats) hud.setStatsVisible(showStats);
    if (!showStats) return;
    this.statsT -= dt;
    if (this.statsT > 0) return;
    this.statsT = 1;
    const x = this.sample();
    hud.setStats(
      `sonidos ${x.sonidos} · piezas/min ${x.piezasPorMin}\n` +
      `objetos ${x.objetos} · droides ${x.droides}\n` +
      `texturas ${x.texturas} · formas ${x.geometrias} · sombreados ${x.programas}` +
      (x.memoriaMB !== null ? `\nmemoria ${x.memoriaMB} MB` : ''),
    );
  }

  /** Menú de pruebas: el último cierre inesperado, copiarlo y borrarlo; y el aviso en la pantalla principal. */
  private bindMenu() {
    const info = $('blackboxInfo'), note = $('crashNote');
    const refresh = () => {
      const list = this.box.crashes();
      if (info) info.textContent = list.length ? `Último: ${crashSummary(list[0])}` + (list.length > 1 ? ` (y ${list.length - 1} más guardados)` : '') : 'Sin cierres inesperados.';
    };
    refresh();
    const crash = this.box.lastCrash;
    // en la pantalla principal, solo si el cierre fue justo en la sesión anterior
    if (note && crash && Date.now() - crash.detectado < 60000) {
      note.textContent = `⚠ La última vez el juego se cerró solo (${crashSummary(crash)}). Los datos están en el menú de pruebas › Caja negra.`;
      note.hidden = false;
    }
    $('btnBlackboxCopy')?.addEventListener('click', () => {
      const text = 'CAJA NEGRA ' + JSON.stringify(this.box.crashes());
      const done = () => { if (info) info.textContent = 'Copiado. Pégamelo en el chat.'; window.setTimeout(refresh, 2500); };
      navigator.clipboard?.writeText(text).then(done, () => window.prompt('Copia este texto:', text));
    });
    $('btnBlackboxClear')?.addEventListener('click', () => { this.box.clearCrashes(); if (note) note.hidden = true; refresh(); });
  }
}
