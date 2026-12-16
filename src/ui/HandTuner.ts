import { chosenTrooper, ensureTrooper, FP_SETS, FP_STATE, trooperModelReady, tuneKind, type FpSet, type HandSetup, type TrooperModel, type TunedTrooper } from '../player/commandoModel';
import { loadTrooperClips } from '../anim/mixamo';
import { HIP_SETS } from '../weapons/ViewModel';

/** Controles de la sección «Granada»: [qué cambia, texto, mín, máx, paso]. */
type Nade = FpSet['grenade'];
type NadeField = [get: (G: Nade) => number, set: (G: Nade, v: number) => void, label: string, min: number, max: number, step: number];
const NADE_FIELDS: Array<[string, NadeField[]]> = [
  ['Mano que la sujeta', [
    [(G) => G.mano.pos[0], (G, v) => { G.mano.pos[0] = v; }, 'Mover: lado (derecha +)', -0.4, 0.2, 0.002],
    [(G) => G.mano.pos[1], (G, v) => { G.mano.pos[1] = v; }, 'Mover: altura (arriba +)', -0.5, 0.1, 0.002],
    [(G) => G.mano.pos[2], (G, v) => { G.mano.pos[2] = v; }, 'Mover: profundidad (atrás +)', -0.7, -0.15, 0.002],
    [(G) => G.mano.rot[0], (G, v) => { G.mano.rot[0] = v; }, 'Girar: cabeceo (°)', -180, 180, 1],
    [(G) => G.mano.rot[1], (G, v) => { G.mano.rot[1] = v; }, 'Girar: hacia los lados (°)', -180, 180, 1],
    [(G) => G.mano.rot[2], (G, v) => { G.mano.rot[2] = v; }, 'Girar: sobre sí misma (°)', -180, 180, 1],
    [(G) => G.mano.lado, (G, v) => { G.mano.lado = v; }, 'Antebrazo: desde el lado (°)', -90, 90, 1],
    [(G) => G.mano.abajo, (G, v) => { G.mano.abajo = v; }, 'Antebrazo: desde abajo (°)', 0, 89, 1],
  ]],
  ['Granada dentro de la mano', [
    [(G) => G.granada.pos[0], (G, v) => { G.granada.pos[0] = v; }, 'Mover: hacia el pulgar +', -0.08, 0.08, 0.001],
    [(G) => G.granada.pos[1], (G, v) => { G.granada.pos[1] = v; }, 'Mover: separar de la palma +', 0, 0.12, 0.001],
    [(G) => G.granada.pos[2], (G, v) => { G.granada.pos[2] = v; }, 'Mover: hacia los dedos +', -0.08, 0.08, 0.001],
    [(G) => G.granada.rot[0], (G, v) => { G.granada.rot[0] = v; }, 'Girar: X (°)', -180, 180, 1],
    [(G) => G.granada.rot[1], (G, v) => { G.granada.rot[1] = v; }, 'Girar: Y (°)', -180, 180, 1],
    [(G) => G.granada.rot[2], (G, v) => { G.granada.rot[2] = v; }, 'Girar: Z (°)', -180, 180, 1],
  ]],
  ['Dedos', [
    [(G) => G.dedos, (G, v) => { G.dedos = v; }, 'Cerrar dedos', 0, 1, 0.01],
    [(G) => G.pulgar, (G, v) => { G.pulgar = v; }, 'Cerrar pulgar', 0, 1, 0.01],
  ]],
  ['Rifle mientras la sujetas', [
    [(G) => G.rifle.baja, (G, v) => { G.rifle.baja = v; }, 'Cuánto baja', 0, 0.25, 0.002],
    [(G) => G.rifle.aparta, (G, v) => { G.rifle.aparta = v; }, 'Cuánto se aparta a la derecha', -0.1, 0.2, 0.002],
    [(G) => G.rifle.gira, (G, v) => { G.rifle.gira = v; }, 'Cuánto se inclina (°)', -40, 40, 1],
  ]],
];

// Panel del modo de pruebas para ajustar en directo los brazos en primera persona: posición y giro de cada mano en el arma,
// cuánto se cierran los dedos, de dónde viene el antebrazo y el tamaño de los brazos. «Copiar valores» copia los números
// para pasárselos al desarrollador, que los deja fijos en `FP_SETS` (src/player/commandoModel.ts) y `HIP_SETS` (src/weapons/ViewModel.ts).
// Se ven los brazos del comandante o los del clon de fase I (botones de arriba); los del comandante están fijos y no se pueden retocar.

export interface TunerHooks {
  /** Alterna entre disparar desde la cadera y apuntar. */
  toggleAim: () => void;
  /** Mira arriba (+1), al frente (0) o abajo (−1). */
  look: (dir: number) => void;
  /** Cierra el panel (vuelve la partida normal). */
  close: () => void;
  /** Deja quieta (o quita) la postura de sujetar la granada. Devuelve si queda congelada. */
  freezeGrenade: (on: boolean) => boolean;
  /** Hace el gesto completo de la granada (sin lanzarla de verdad). */
  previewGrenade: () => void;
  /** Enseña los brazos de un personaje (comando o clon de fase I). */
  setKind: (k: TrooperModel) => void;
}

type Field = { key: string; label: string; min: number; max: number; step: number; get: (h: HandSetup) => number; set: (h: HandSetup, v: number) => void; only?: 'r' };

const FIELDS: Field[] = [
  { key: 'x', label: 'Mover: lado (derecha +)', min: -0.3, max: 0.3, step: 0.002, get: (h) => h.pos[0], set: (h, v) => { h.pos[0] = v; } },
  { key: 'y', label: 'Mover: altura (arriba +)', min: -0.4, max: 0.2, step: 0.002, get: (h) => h.pos[1], set: (h, v) => { h.pos[1] = v; } },
  { key: 'z', label: 'Mover: profundidad (atrás +)', min: -0.5, max: 0.4, step: 0.002, get: (h) => h.pos[2], set: (h, v) => { h.pos[2] = v; } },
  { key: 'rx', label: 'Girar: cabeceo (°)', min: -180, max: 180, step: 1, get: (h) => h.rot[0], set: (h, v) => { h.rot[0] = v; } },
  { key: 'ry', label: 'Girar: hacia los lados (°)', min: -180, max: 180, step: 1, get: (h) => h.rot[1], set: (h, v) => { h.rot[1] = v; } },
  { key: 'rz', label: 'Girar: sobre sí misma (°)', min: -180, max: 180, step: 1, get: (h) => h.rot[2], set: (h, v) => { h.rot[2] = v; } },
  { key: 'dedos', label: 'Cerrar dedos', min: 0, max: 1, step: 0.01, get: (h) => h.dedos, set: (h, v) => { h.dedos = v; } },
  { key: 'pulgar', label: 'Cerrar pulgar', min: 0, max: 1, step: 0.01, get: (h) => h.pulgar, set: (h, v) => { h.pulgar = v; } },
  { key: 'indice', label: 'Cerrar índice (gatillo)', min: 0, max: 1, step: 0.01, get: (h) => h.indice, set: (h, v) => { h.indice = v; }, only: 'r' },
  { key: 'lado', label: 'Antebrazo: desde el lado (°)', min: -90, max: 90, step: 1, get: (h) => h.lado, set: (h, v) => { h.lado = v; } },
  { key: 'abajo', label: 'Antebrazo: desde abajo (°)', min: 0, max: 89, step: 1, get: (h) => h.abajo, set: (h, v) => { h.abajo = v; } },
];

type Hip = (typeof HIP_SETS)['commando'];

const round = (v: number, step: number) => +(Math.round(v / step) * step).toFixed(step < 0.01 ? 3 : step < 1 ? 2 : 0);

export class HandTuner {
  private root: HTMLDivElement;
  private side: 'r' | 'l' = 'l';
  private inputs = new Map<string, { range: HTMLInputElement; num: HTMLSpanElement; field: Field; row: HTMLElement }>();
  private gunInputs: Array<{ range: HTMLInputElement; num: HTMLSpanElement; key: keyof Hip; step: number }> = [];
  /** De quién son los brazos que se ven y se ajustan. Los del comando no se pueden retocar (Víctor): solo se miran. */
  private kind: TunedTrooper = 'clone';
  private hooks: TunerHooks;
  private size!: HTMLInputElement;
  private len!: HTMLInputElement;
  private lenVal!: HTMLSpanElement;
  private sizeVal!: HTMLSpanElement;
  private warn!: HTMLDivElement;
  private timer = 0;
  private nadeInputs: Array<{ range: HTMLInputElement; num: HTMLSpanElement; get: (G: Nade) => number; step: number }> = [];
  private frozen = false;

  private setFrozen(on: boolean) {
    this.frozen = on;
    const b = this.root.querySelector<HTMLButtonElement>('.ht-freeze')!;
    b.classList.toggle('on', on);
    b.textContent = on ? 'Descongelar (vuelve al rifle)' : 'Congelar pose de granada';
  }

  constructor(hooks: TunerHooks) {
    this.hooks = hooks;
    const d = document.createElement('div');
    d.id = 'handTuner';
    d.hidden = true;
    d.innerHTML = `
      <div class="ht-head"><b>AJUSTE DE BRAZOS</b><button data-a="close">✕</button></div>
      <div class="ht-sub">BRAZOS DE</div>
      <div class="ht-seg"><button data-kind="commando">Comandante</button><button data-kind="clone">Soldado Clon Fase 1</button><button data-kind="guard">Guardia de Coruscant (y Wolffe y 104.ª)</button></div>
      <div class="ht-lock" hidden>🔒 Los brazos del comandante no se pueden retocar: solo para comparar.</div>
      <div class="ht-sub">ARMA</div>
      <div class="ht-gun"></div>
      <div class="ht-sub">MANOS</div>
      <div class="ht-seg"><button data-side="r">Mano derecha</button><button data-side="l">Mano izquierda</button></div>
      <div class="ht-fields"></div>
      <label class="ht-row"><span>Tamaño de los brazos <i class="ht-size"></i></span><input type="range" class="ht-sizeR" min="0.6" max="1.4" step="0.01"></label>
      <label class="ht-row"><span>Largo del antebrazo <i class="ht-len"></i></span><input type="range" class="ht-lenR" min="1" max="2.5" step="0.01"></label>
      <div class="ht-warn" hidden>⚠ Se ve el corte del brazo: cambia el ángulo del antebrazo</div>
      <div class="ht-seg"><button data-a="aim">Cadera / Apuntar</button></div>
      <div class="ht-seg"><button data-a="up">Mirar arriba</button><button data-a="mid">Al frente</button><button data-a="down">Mirar abajo</button></div>
      <div class="ht-sub">GRANADA</div>
      <div class="ht-seg"><button data-a="freeze" class="ht-freeze">Congelar pose de granada</button><button data-a="throw">Probar lanzamiento</button></div>
      <div class="ht-nade"></div>
      <div class="ht-seg"><button data-a="copy" class="ht-copy">Copiar valores</button></div>
      <textarea class="ht-out" readonly hidden></textarea>`;
    document.body.appendChild(d);
    this.root = d;
    const fields = d.querySelector('.ht-fields')!;
    for (const f of FIELDS) {
      const row = document.createElement('label');
      row.className = 'ht-row';
      row.innerHTML = `<span>${f.label} <i></i></span><input type="range" min="${f.min}" max="${f.max}" step="${f.step}">`;
      const range = row.querySelector('input')!, num = row.querySelector('i')!;
      range.addEventListener('input', () => {
        const v = Number(range.value);
        if (this.locked) return;
        f.set(this.hand(), v);
        num.textContent = String(round(v, f.step));
        FP_STATE.version++;
      });
      fields.appendChild(row);
      this.inputs.set(f.key, { range, num, field: f, row });
    }
    // Arma: posición en pantalla y tamaño (las manos la siguen solas)
    const gunBox = d.querySelector('.ht-gun')!;
    const GUN: Array<[keyof Hip, string, number, number, number]> = [
      ['x', 'Arma: lado (derecha +)', -0.2, 0.5, 0.002],
      ['y', 'Arma: altura (arriba +)', -0.5, 0.1, 0.002],
      ['z', 'Arma: distancia (más lejos −)', -1.2, -0.2, 0.002],
      ['scale', 'Arma: tamaño', 0.25, 1.2, 0.005],
      ['adsLift', 'Arma: cuánto sube al apuntar', -0.1, 0.25, 0.002],
    ];
    for (const [k, label, min, max, step] of GUN) {
      const row = document.createElement('label');
      row.className = 'ht-row';
      row.innerHTML = `<span>${label} <i></i></span><input type="range" min="${min}" max="${max}" step="${step}">`;
      const range = row.querySelector('input')!, num = row.querySelector('i')!;
      range.addEventListener('input', () => {
        if (this.locked) return;
        const hip = HIP_SETS[this.kind];
        hip[k] = Number(range.value); num.textContent = String(round(hip[k], step)); FP_STATE.version++;
      });
      gunBox.appendChild(row);
      this.gunInputs.push({ range, num, key: k, step });
    }
    // Granada: mano que la sujeta, la granada en la mano, dedos y rifle (los cambios se ven en directo)
    const nadeBox = d.querySelector('.ht-nade')!;
    for (const [title, fields] of NADE_FIELDS) {
      const h = document.createElement('div');
      h.className = 'ht-mini';
      h.textContent = title;
      nadeBox.appendChild(h);
      for (const [get, set, label, min, max, step] of fields) {
        const row = document.createElement('label');
        row.className = 'ht-row';
        row.innerHTML = `<span>${label} <i></i></span><input type="range" min="${min}" max="${max}" step="${step}">`;
        const range = row.querySelector('input')!, num = row.querySelector('i')!;
        range.addEventListener('input', () => {
          if (this.locked) return;
          const G = this.nade();
          set(G, Number(range.value)); num.textContent = String(round(get(G), step)); FP_STATE.version++;
        });
        nadeBox.appendChild(row);
        this.nadeInputs.push({ range, num, get, step });
      }
    }
    this.size = d.querySelector('.ht-sizeR')!;
    this.sizeVal = d.querySelector('.ht-size')!;
    this.size.addEventListener('input', () => {
      if (this.locked) return;
      const H = this.hands(); H.tamano = Number(this.size.value); this.sizeVal.textContent = String(round(H.tamano, 0.01)); FP_STATE.version++;
    });
    this.len = d.querySelector('.ht-lenR')!;
    this.lenVal = d.querySelector('.ht-len')!;
    this.len.addEventListener('input', () => {
      if (this.locked) return;
      const H = this.hands(); H.largo = Number(this.len.value); this.lenVal.textContent = String(round(H.largo, 0.01)); FP_STATE.version++;
    });
    this.warn = d.querySelector('.ht-warn')!;
    d.querySelectorAll<HTMLButtonElement>('[data-side]').forEach((b) => b.addEventListener('click', () => { this.side = b.dataset.side as 'r' | 'l'; this.refresh(); }));
    d.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.addEventListener('click', () => this.setKind(b.dataset.kind as TunedTrooper)));
    d.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.a;
      if (a === 'close') hooks.close();
      else if (a === 'aim') hooks.toggleAim();
      else if (a === 'up') hooks.look(1);
      else if (a === 'mid') hooks.look(0);
      else if (a === 'down') hooks.look(-1);
      else if (a === 'copy') this.copy(b);
      else if (a === 'freeze') this.setFrozen(hooks.freezeGrenade(!this.frozen));
      else if (a === 'throw') { hooks.previewGrenade(); this.setFrozen(false); }
    }));
    // que tocar el panel no mueva la cámara ni dispare
    for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'click']) d.addEventListener(ev, (e) => e.stopPropagation());
  }

  private hands() { return FP_SETS[this.kind].hands; }
  private nade() { return FP_SETS[this.kind].grenade; }
  private hand(): HandSetup { return this.side === 'r' ? this.hands().derecha : this.hands().izquierda; }
  /** Con los brazos del comandante, nada se puede cambiar. */
  private get locked() { return this.kind === 'commando'; }

  /** Cambia de brazos (se ven al momento) y enseña sus valores. Los del guardia valen también para Wolffe y el de la 104.ª: si el
   *  personaje elegido es uno de ellos, se ven sus brazos. */
  private setKind(k: TunedTrooper) {
    const who: TrooperModel = k === 'guard' && tuneKind(chosenTrooper()) === 'guard' ? chosenTrooper() : k;
    if (who !== 'commando' && who !== 'clone' && !trooperModelReady(who)) {
      // se descarga la primera vez que hace falta: se enseña en cuanto llega
      void ensureTrooper(who, import.meta.env.BASE_URL, loadTrooperClips).then((ok) => { if (ok && this.open) this.setKind(k); });
      return;
    }
    if (k === 'clone' && !trooperModelReady('clone')) k = 'commando';
    this.kind = k;
    this.hooks.setKind(k === 'guard' ? who : k);
    this.refresh();
  }

  private refresh() {
    const h = this.hand(), H = this.hands(), G = this.nade(), hip = HIP_SETS[this.kind];
    this.root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === this.kind));
    this.root.querySelector<HTMLElement>('.ht-lock')!.hidden = !this.locked;
    this.root.classList.toggle('locked', this.locked);
    this.root.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => { r.disabled = this.locked; });
    this.root.querySelector<HTMLElement>('.ht-copy')!.hidden = this.locked;
    if (this.locked) this.root.querySelector<HTMLElement>('.ht-out')!.hidden = true;
    this.root.querySelectorAll<HTMLButtonElement>('[data-side]').forEach((b) => b.classList.toggle('on', b.dataset.side === this.side));
    for (const { range, num, field, row } of this.inputs.values()) {
      row.hidden = field.only !== undefined && field.only !== this.side;
      const v = field.get(h);
      range.value = String(v);
      num.textContent = String(round(v, field.step));
    }
    for (const g of this.gunInputs) { g.range.value = String(hip[g.key]); g.num.textContent = String(round(hip[g.key], g.step)); }
    for (const g of this.nadeInputs) { g.range.value = String(g.get(G)); g.num.textContent = String(round(g.get(G), g.step)); }
    this.size.value = String(H.tamano);
    this.sizeVal.textContent = String(round(H.tamano, 0.01));
    this.len.value = String(H.largo);
    this.lenVal.textContent = String(round(H.largo, 0.01));
  }

  private copy(btn: HTMLButtonElement) {
    const r = (h: HandSetup) => ({ pos: h.pos.map((v) => round(v, 0.002)), rot: h.rot.map((v) => round(v, 1)), dedos: round(h.dedos, 0.01), pulgar: round(h.pulgar, 0.01), indice: round(h.indice, 0.01), lado: round(h.lado, 1), abajo: round(h.abajo, 1) });
    const HIP = HIP_SETS[this.kind], FP_HANDS = this.hands();
    const gun = { x: round(HIP.x, 0.002), y: round(HIP.y, 0.002), z: round(HIP.z, 0.002), tamano: round(HIP.scale, 0.005), subeAlApuntar: round(HIP.adsLift, 0.002) };
    const g = this.nade();
    const granada = {
      mano: { pos: g.mano.pos.map((v) => round(v, 0.002)), rot: g.mano.rot.map((v) => round(v, 1)), lado: round(g.mano.lado, 1), abajo: round(g.mano.abajo, 1) },
      granada: { pos: g.granada.pos.map((v) => round(v, 0.001)), rot: g.granada.rot.map((v) => round(v, 1)) },
      dedos: round(g.dedos, 0.01), pulgar: round(g.pulgar, 0.01),
      rifle: { baja: round(g.rifle.baja, 0.002), aparta: round(g.rifle.aparta, 0.002), gira: round(g.rifle.gira, 1) },
    };
    const text = (this.kind === 'clone' ? 'MANOS CLON ' : this.kind === 'guard' ? 'MANOS GUARDIA ' : 'MANOS ') + JSON.stringify({ arma: gun, tamano: round(FP_HANDS.tamano, 0.01), largo: round(FP_HANDS.largo, 0.01), derecha: r(FP_HANDS.derecha), izquierda: r(FP_HANDS.izquierda), granada });
    const out = this.root.querySelector<HTMLTextAreaElement>('.ht-out')!;
    out.value = text;
    const done = () => { btn.textContent = 'Copiado ✓'; setTimeout(() => (btn.textContent = 'Copiar valores'), 1800); };
    const fallback = () => { out.hidden = false; out.focus(); out.select(); btn.textContent = 'Selecciona y copia el texto'; };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  /** Abre el panel con los brazos del clon de fase I (los que se ajustan); si no cargó, los del comandante. */
  show() {
    this.setKind('clone');
    this.root.hidden = false;
    clearInterval(this.timer);
    this.timer = window.setInterval(() => { this.warn.hidden = !FP_STATE.corteVisible; }, 300);
  }

  hide() {
    this.root.hidden = true;
    clearInterval(this.timer);
    this.setFrozen(false);
  }

  get open() { return !this.root.hidden; }
}
