import * as THREE from 'three';
import { BridgeView, bridgeLayout, toImage, toScreen, type Layout } from './BridgeView';
import { FONDO, HOLO, ZONAS, ZOOM_MESA } from './holoConfig';
import { uiOpen, uiSelect } from './uiSound';

// ============================================================================
//  SALA DE MANDO (pantalla principal)
// ============================================================================
// Fondo: el puente de mando de Víctor (`public/menu/portada.webp`), con el holograma de Geonosis sobre la mesa (BridgeView).
// - Tocar la mesa o el holograma: la vista se acerca a la mesa y sale la selección de misión y modo de Geonosis, con su récord.
// - Foso de la izquierda: ARMERÍA (armas, arrojadizos y mejoras). Foso de la derecha: TAQUILLAS (personajes y refuerzos).
// - Arriba a la izquierda, AJUSTES (y desde ahí, los agradecimientos). 5 toques en el título: el modo de pruebas.
// - Con mando (o teclado): ← → ↑ ↓ pasan entre Ajustes, Armería, mesa y Taquillas; A (Intro) abre y B (Esc) vuelve.
// Las zonas y los rótulos se colocan con los % de la imagen de `holoConfig.ts`, teniendo en cuenta el recorte de cada pantalla.
// ============================================================================

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface BridgeActions {
  onPlay: () => void;
  onArmeria: () => void;
  onTaquillas: () => void;
  onSettings: () => void;
}

type Focus = 'ajustes' | 'armeria' | 'mesa' | 'taquillas';
const ORDER: Focus[] = ['ajustes', 'armeria', 'mesa', 'taquillas'];

export class CommandBridge {
  private root = $('bridge');
  private panel = $('missionPanel');
  private view: BridgeView | null = null;
  private layout: Layout | null = null;
  private lastKey = '';
  private k = 0; // acercamiento a la mesa (0–1, con su curva)
  private kLin = 0;
  private zoomTo = 0;
  private focus: Focus | null = null;
  private ready = false;
  private live = false; // el fondo ya se dibuja en el lienzo del juego
  private busy = false; // abriendo un apartado (el foso se ilumina un momento antes)
  private pad = { prev: [] as boolean[], axisAt: 0 };

  constructor(private actions: BridgeActions) {
    this.fitCssBackground();
    addEventListener('resize', () => this.fitCssBackground());
    $('bridgeSettings').addEventListener('click', () => { if (this.canAct()) { uiOpen(); actions.onSettings(); } });
    $('missionPlay').addEventListener('click', () => { if (this.ready && !this.panel.hidden) { uiOpen(); actions.onPlay(); } });
    $('missionBack').addEventListener('click', () => this.closeMission());
    // toques en la sala: mesa / holograma, Armería, Taquillas (o, con la misión abierta, fuera del panel = volver)
    this.root.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el.closest('button, #missionPanel, #bridgeTitle')) return;
      if (!this.canAct() || !this.layout) return;
      const p = toImage(this.layout, e.clientX, e.clientY);
      if (!this.panel.hidden) { this.closeMission(); return; }
      const hit = this.hitTest(p.x, p.y);
      if (hit && hit !== 'ajustes') this.activate(hit);
    });
    addEventListener('keydown', (e) => {
      if (!this.listening()) return;
      const k = e.key;
      if (k === 'ArrowLeft') this.move(-1, 0);
      else if (k === 'ArrowRight') this.move(1, 0);
      else if (k === 'ArrowUp') this.move(0, -1);
      else if (k === 'ArrowDown') this.move(0, 1);
      else if (k === 'Enter' || k === ' ') this.press();
      else if (k === 'Escape') this.back();
      else return;
      e.preventDefault();
    });
  }

  get visible() { return !this.root.hidden; }

  show() {
    this.root.hidden = false;
    this.closeMission(true);
    this.busy = false;
    this.setFocus(null, true);
    this.fitCssBackground();
  }

  hide() {
    this.root.hidden = true;
    // mientras no se ve, nada suyo en la memoria gráfica (vuelve a cargarse al volver: está guardada en el aparato)
    this.view?.dispose();
    this.view = null;
    this.live = false;
    this.fitCssBackground();
  }

  /** El juego ya ha cargado: ya se puede jugar. */
  setReady() {
    this.ready = true;
    $('loading').hidden = true;
  }

  /** Nada encima (ajustes, equipo, créditos, pruebas, la pantalla de «toca para empezar», la cortinilla). */
  private canAct() {
    if (!this.visible || this.busy) return false;
    for (const id of ['menu', 'equipScreen', 'creditsScreen', 'testScreen']) { const el = document.getElementById(id); if (el && !el.hidden) return false; }
    const tap = document.getElementById('tapStart');
    if (tap && !tap.classList.contains('out')) return false;
    const wipe = document.getElementById('wipe');
    return !(wipe && !wipe.hidden);
  }
  private listening() { return this.canAct(); }

  private hitTest(x: number, y: number): Focus | null {
    const m = ZONAS.mesa;
    const inTable = ((x - m.x) / m.rx) ** 2 + ((y - m.y) / m.ry) ** 2 <= 1;
    // holograma: el círculo del planeta (en % de la imagen; el diámetro va en % del ancho)
    const r = HOLO.planeta.diametro / 2, dy = ((y - HOLO.planeta.y) * FONDO.alto) / FONDO.ancho;
    const inHolo = (x - HOLO.proyector.x) ** 2 + dy ** 2 <= (r * 1.25) ** 2;
    if (inTable || inHolo) return 'mesa';
    for (const z of ['armeria', 'taquillas'] as const) {
      const a = ZONAS[z];
      if (x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1) return z;
    }
    return null;
  }

  /** Abre lo elegido (el foso se ilumina un momento antes). */
  private activate(f: Focus) {
    if (!this.ready && f === 'mesa') return;
    uiOpen();
    if (f === 'ajustes') { this.actions.onSettings(); return; }
    if (f === 'mesa') { this.openMission(); return; }
    this.busy = true;
    const zone = $(f === 'armeria' ? 'zoneArmeria' : 'zoneTaquillas');
    const tag = $(f === 'armeria' ? 'tagArmeria' : 'tagTaquillas');
    zone.classList.add('active');
    tag.classList.add('on');
    window.setTimeout(() => {
      zone.classList.remove('active');
      if (this.focus !== f) tag.classList.remove('on');
      this.busy = false;
      if (!this.visible) return;
      if (f === 'armeria') this.actions.onArmeria(); else this.actions.onTaquillas();
    }, 280);
  }

  private openMission() {
    this.zoomTo = 1;
    this.panel.hidden = false;
    this.root.classList.add('zoomed');
    this.setFocus(null, true);
    if (this.padActive()) $('missionPlay').classList.add('focus');
  }

  private closeMission(instant = false) {
    const was = !this.panel.hidden;
    this.panel.hidden = true;
    $('missionPlay').classList.remove('focus');
    this.root.classList.remove('zoomed');
    this.zoomTo = 0;
    if (instant) { this.k = this.kLin = 0; return; }
    if (was) uiSelect();
  }

  // --------------------------------------------------------------------------- mando y teclado
  private setFocus(f: Focus | null, quiet = false) {
    if (f === this.focus) return;
    this.focus = f;
    for (const [id, key] of [['bridgeSettings', 'ajustes'], ['zoneArmeria', 'armeria'], ['zoneMesa', 'mesa'], ['zoneTaquillas', 'taquillas']] as const) {
      $(id).classList.toggle('focus', f === key);
    }
    $('tagArmeria').classList.toggle('on', f === 'armeria');
    $('tagTaquillas').classList.toggle('on', f === 'taquillas');
    $('tagPlanet').classList.toggle('on', f === 'mesa');
    if (f && !quiet) uiSelect();
  }

  private move(dx: number, dy: number) {
    if (!this.panel.hidden) return; // en la selección de misión: A = jugar, B = volver
    if (!this.focus) { this.setFocus('mesa'); return; }
    if (dy < 0) { this.setFocus('ajustes'); return; }
    if (dy > 0) { if (this.focus === 'ajustes') this.setFocus('mesa'); return; }
    const i = ORDER.indexOf(this.focus);
    this.setFocus(ORDER[Math.max(1, Math.min(ORDER.length - 1, i + dx))] ?? 'mesa');
  }

  private press() {
    if (!this.panel.hidden) { $('missionPlay').click(); return; }
    if (!this.focus) { this.setFocus('mesa'); return; }
    this.activate(this.focus);
  }

  private back() {
    if (!this.panel.hidden) this.closeMission();
    else this.setFocus(null, true);
  }

  private padActive() { return document.body.classList.contains('gamepad'); }

  private pollPad() {
    const pad = Array.from(navigator.getGamepads?.() ?? []).find((p) => p && p.connected);
    if (!pad) return;
    const b = pad.buttons.map((x) => x.pressed);
    const hit = (i: number) => !!b[i] && !this.pad.prev[i];
    if (this.listening()) {
      if (hit(14)) this.move(-1, 0);
      if (hit(15)) this.move(1, 0);
      if (hit(12)) this.move(0, -1);
      if (hit(13)) this.move(0, 1);
      if (hit(0)) this.press();
      if (hit(1)) this.back();
      // palanca izquierda, con repetición lenta
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0, now = performance.now();
      if ((Math.abs(ax) > 0.6 || Math.abs(ay) > 0.6) && now > this.pad.axisAt) {
        if (Math.abs(ax) > Math.abs(ay)) this.move(Math.sign(ax), 0); else this.move(0, Math.sign(ay));
        this.pad.axisAt = now + 380;
      } else if (Math.abs(ax) < 0.3 && Math.abs(ay) < 0.3) this.pad.axisAt = 0;
    }
    this.pad.prev = b;
  }

  // --------------------------------------------------------------------------- dibujo y colocación
  /** Antes de que el juego cargue, la imagen va de fondo de la capa (con el mismo recorte que luego en el lienzo). */
  private fitCssBackground() {
    const L = bridgeLayout(innerWidth, innerHeight, this.k);
    const st = this.root.style;
    if (this.live) return this.place(L);
    st.backgroundColor = '#05070a';
    st.backgroundImage = `url(${import.meta.env.BASE_URL}menu/portada.webp)`;
    st.backgroundSize = `${FONDO.ancho * L.s}px ${FONDO.alto * L.s}px`;
    st.backgroundPosition = `${L.ox}px ${L.oy}px`;
    this.place(L);
  }

  /** Coloca las zonas y los rótulos sobre la imagen. */
  private place(L: Layout) {
    const key = `${L.w}|${L.h}|${L.s.toFixed(4)}|${L.ox.toFixed(1)}|${L.oy.toFixed(1)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.layout = L;
    const box = (id: string, x0: number, y0: number, x1: number, y1: number) => {
      const a = toScreen(L, x0, y0), b = toScreen(L, x1, y1), st = $(id).style;
      st.left = `${a.x}px`; st.top = `${a.y}px`; st.width = `${b.x - a.x}px`; st.height = `${b.y - a.y}px`;
    };
    const at = (id: string, x: number, y: number) => { const p = toScreen(L, x, y), st = $(id).style; st.left = `${p.x}px`; st.top = `${p.y}px`; };
    const m = ZONAS.mesa;
    box('zoneMesa', m.x - m.rx, m.y - m.ry, m.x + m.rx, m.y + m.ry);
    for (const z of ['armeria', 'taquillas'] as const) {
      const a = ZONAS[z];
      box(z === 'armeria' ? 'zoneArmeria' : 'zoneTaquillas', a.x0, a.y0, a.x1, a.y1);
      at(z === 'armeria' ? 'tagArmeria' : 'tagTaquillas', a.rotulo.x, a.rotulo.y);
    }
    at('tagPlanet', ZONAS.planetaRotulo.x, ZONAS.planetaRotulo.y);
  }

  /** Cada imagen, mientras se ve la sala (lo llama el juego con su dibujador). */
  render(renderer: THREE.WebGLRenderer, dt: number) {
    this.pollPad();
    // acercamiento a la mesa, suave
    const step = dt / ZOOM_MESA.segundos;
    this.kLin = this.zoomTo > this.kLin ? Math.min(this.zoomTo, this.kLin + step) : Math.max(this.zoomTo, this.kLin - step);
    this.k = this.kLin * this.kLin * (3 - 2 * this.kLin);
    const canvas = renderer.domElement;
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    const L = bridgeLayout(w, h, this.k);
    this.place(L);
    const v = (this.view ??= new BridgeView());
    if (!v.loaded) return;
    v.render(renderer, L, dt);
    if (!this.live) { this.live = true; this.root.style.background = 'none'; } // ya se ve en el lienzo (con el holograma)
  }
}
