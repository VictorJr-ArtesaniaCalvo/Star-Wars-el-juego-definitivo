import { EQUIP_POSE, POSE_GROUPS, type PoseKey, type PoseTweak } from './equipPose';

// Panel del modo de pruebas para retocar la postura de los personajes de la pantalla EQUIPO (encima de su animación de reposo,
// que sigue moviéndose): girar cada parte del cuerpo y mover/girar el arma. Un ajuste para el clon comando, otro para el
// Soldado Clon Fase 1, otro para el Guardia de Coruscant y uno para cada clon de la escuadra de refuerzos. «Copiar valores» da los números para dejarlos fijos en `EQUIP_POSE` (src/ui/equipPose.ts).

export interface PoseTunerHooks {
  /** Enseña a este personaje en EQUIPO. */
  setKind: (k: PoseKey) => void;
  /** Vista: girado a un ángulo fijo (rad; 0 = de frente) o girando solo (null). */
  view: (yaw: number | null) => void;
  /** ¿Tiene este personaje esa parte? */
  hasPart: (k: PoseKey, bone: string) => boolean;
  /** Se cierra el panel (se queda en EQUIPO). */
  close: () => void;
}

const ARMA = '__arma';
const NAMES: Record<PoseKey, string> = {
  commando: 'Clon comando', clone: 'Soldado Clon Fase 1', guard: 'Guardia de Coruscant',
  refuerzo1: 'Detrás izquierda', refuerzo2: 'Agachado delante', refuerzo3: 'Derecha',
};
const BONE_FIELDS: Array<[string, number]> = [['Inclinar adelante / atrás (°)', 0], ['Girar (°)', 1], ['Inclinar a los lados (°)', 2]];
const GUN_FIELDS: Array<[string, 'pos' | 'rot', number, number, number]> = [
  ['Mover: a la derecha +', 'pos', 0, 0.3, 0.002], ['Mover: arriba +', 'pos', 1, 0.3, 0.002], ['Mover: hacia atrás +', 'pos', 2, 0.4, 0.002],
  ['Girar: cabeceo (°)', 'rot', 0, 180, 1], ['Girar: a los lados (°)', 'rot', 1, 180, 1], ['Girar: sobre sí misma (°)', 'rot', 2, 180, 1],
];

const round = (v: number, step: number) => +(Math.round(v / step) * step).toFixed(step < 0.01 ? 3 : step < 1 ? 2 : 0);

export class PoseTuner {
  private root: HTMLDivElement;
  private kind: PoseKey = 'commando';
  private part = 'head';
  private select: HTMLSelectElement;
  private fields: HTMLDivElement;

  constructor(private hooks: PoseTunerHooks) {
    const d = document.createElement('div');
    d.id = 'poseTuner';
    d.hidden = true;
    d.innerHTML = `
      <div class="ht-head"><b>POSTURA EN EQUIPO</b><button data-a="close">✕</button></div>
      <div class="ht-sub">PERSONAJE</div>
      <div class="ht-seg"><button data-kind="commando">${NAMES.commando}</button><button data-kind="clone">${NAMES.clone}</button><button data-kind="guard">${NAMES.guard} (y Wolffe y 104.ª)</button></div>
      <div class="ht-sub">REFUERZOS</div>
      <div class="ht-seg"><button data-kind="refuerzo1">${NAMES.refuerzo1}</button><button data-kind="refuerzo2">${NAMES.refuerzo2}</button><button data-kind="refuerzo3">${NAMES.refuerzo3}</button></div>
      <div class="ht-sub">VISTA</div>
      <div class="ht-seg"><button data-v="0">Frente</button><button data-v="1.571">Lado</button><button data-v="3.142">Detrás</button><button data-v="-1.571">Otro lado</button><button data-v="spin">Girar</button></div>
      <div class="ht-sub">PARTE</div>
      <select class="pt-part"></select>
      <div class="pt-fields"></div>
      <div class="ht-seg"><button data-a="zero">Poner a cero esta parte</button></div>
      <div class="ht-seg"><button data-a="zeroAll">Poner a cero todo este personaje</button></div>
      <div class="ht-seg"><button data-a="copy" class="ht-copy">Copiar valores</button></div>
      <textarea class="ht-out" readonly hidden></textarea>`;
    document.body.appendChild(d);
    this.root = d;
    this.select = d.querySelector('.pt-part')!;
    this.fields = d.querySelector('.pt-fields')!;
    this.select.addEventListener('change', () => { this.part = this.select.value; this.drawFields(); });
    d.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      // primero se enseña (así la lista sabe qué partes tiene) y luego se elige
      const k = b.dataset.kind as PoseKey;
      hooks.setKind(k);
      this.setKind(k);
    }));
    d.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) => b.addEventListener('click', () => {
      d.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.classList.toggle('on', x === b));
      hooks.view(b.dataset.v === 'spin' ? null : Number(b.dataset.v));
    }));
    d.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.a;
      if (a === 'close') hooks.close();
      else if (a === 'zero') { this.zero(this.part); this.refresh(); }
      else if (a === 'zeroAll') {
        if (!confirm(`¿Poner a cero toda la postura de ${NAMES[this.kind]}?`)) return;
        EQUIP_POSE[this.kind].huesos = {};
        EQUIP_POSE[this.kind].arma = { pos: [0, 0, 0], rot: [0, 0, 0] };
        this.refresh();
      } else if (a === 'copy') this.copy(b);
    }));
    // que tocar el panel no gire el modelo
    for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'click', 'keydown']) d.addEventListener(ev, (e) => e.stopPropagation());
  }

  private get tw(): PoseTweak { return EQUIP_POSE[this.kind]; }

  private zero(part: string) {
    if (part === ARMA) this.tw.arma = { pos: [0, 0, 0], rot: [0, 0, 0] };
    else delete this.tw.huesos[part];
  }

  private touched(part: string) {
    if (part === ARMA) return this.tw.arma.pos.some((v) => v) || this.tw.arma.rot.some((v) => v);
    const r = this.tw.huesos[part];
    return !!r && r.some((v) => v);
  }

  /** Lista de partes (las retocadas, con un punto). */
  private drawSelect() {
    const opt = (v: string, label: string, ok = true) => `<option value="${v}"${ok ? '' : ' disabled'}${v === this.part ? ' selected' : ''}>${this.touched(v) ? '● ' : ''}${label}</option>`;
    this.select.innerHTML = POSE_GROUPS.map(([g, parts]) =>
      `<optgroup label="${g}">${parts.map(([b, l]) => opt(b, l, this.hooks.hasPart(this.kind, b))).join('')}</optgroup>`).join('')
      + `<optgroup label="Arma">${opt(ARMA, 'Arma (respecto a la mano derecha)')}</optgroup>`;
  }

  private slider(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) {
    const row = document.createElement('label');
    row.className = 'ht-row';
    row.innerHTML = `<span>${label} <i></i></span><input type="range" min="${min}" max="${max}" step="${step}">`;
    const range = row.querySelector('input')!, num = row.querySelector('i')!;
    range.value = String(get());
    num.textContent = String(round(get(), step));
    range.addEventListener('input', () => {
      set(Number(range.value));
      num.textContent = String(round(get(), step));
      // el punto de «retocada» en la lista
      const o = this.select.selectedOptions[0];
      if (o) o.textContent = (this.touched(this.part) ? '● ' : '') + o.textContent!.replace(/^● /, '');
    });
    this.fields.appendChild(row);
  }

  private drawFields() {
    this.fields.innerHTML = '';
    if (this.part === ARMA) {
      for (const [label, k, i, lim, step] of GUN_FIELDS) {
        this.slider(label, -lim, lim, step, () => this.tw.arma[k][i], (v) => { this.tw.arma[k][i] = v; });
      }
      return;
    }
    const part = this.part;
    for (const [label, i] of BONE_FIELDS) {
      this.slider(label, -180, 180, 1, () => this.tw.huesos[part]?.[i] ?? 0, (v) => {
        const r = (this.tw.huesos[part] ??= [0, 0, 0]);
        r[i] = v;
        if (!r.some((x) => x)) delete this.tw.huesos[part];
      });
    }
  }

  private refresh() {
    this.root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === this.kind));
    this.drawSelect();
    this.drawFields();
  }

  /** Cambia el personaje que se ajusta (también cuando se pasa de uno a otro con las flechas de EQUIPO). */
  setKind(k: PoseKey) {
    if (this.kind === k && !this.root.hidden) return;
    this.kind = k;
    this.refresh();
  }

  private copy(btn: HTMLButtonElement) {
    const clean = (tw: PoseTweak) => {
      const huesos: Record<string, number[]> = {};
      for (const [b, r] of Object.entries(tw.huesos)) if (r.some((v) => v)) huesos[b] = r.map((v) => round(v, 1));
      return { huesos, arma: { pos: tw.arma.pos.map((v) => round(v, 0.002)), rot: tw.arma.rot.map((v) => round(v, 1)) } };
    };
    const text = 'POSTURA ' + JSON.stringify(Object.fromEntries(Object.entries(EQUIP_POSE).map(([k, tw]) => [k, clean(tw)])));
    const out = this.root.querySelector<HTMLTextAreaElement>('.ht-out')!;
    out.value = text;
    const done = () => { btn.textContent = 'Copiado ✓'; setTimeout(() => (btn.textContent = 'Copiar valores'), 1800); };
    const fallback = () => { out.hidden = false; out.focus(); out.select(); btn.textContent = 'Selecciona y copia el texto'; };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  show(k: PoseKey) {
    this.kind = k;
    this.root.hidden = false;
    this.root.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => x.classList.toggle('on', x.dataset.v === '0'));
    this.refresh();
  }

  hide() { this.root.hidden = true; }

  get open() { return !this.root.hidden; }

  /** A quién se está ajustando. */
  get current(): PoseKey { return this.kind; }
}
