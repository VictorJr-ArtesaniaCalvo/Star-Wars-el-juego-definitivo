import * as THREE from 'three';
import { FONDO, HOLO, PARPADEO, ZOOM_MESA } from './holoConfig';
import { HoloPlanet } from './HoloPlanet';
import { holoPointsMaterial } from './holoMaterial';

// ============================================================================
//  SALA DE MANDO: LO QUE SE DIBUJA (fondo, holograma, cono de luz y motas)
// ============================================================================
// El fondo es la imagen de Víctor dibujada en un solo rectángulo que llena la pantalla, recortada como «cover» (sin deformarse):
// si sobra a lo alto se quita techo y pie de la mesa, y siempre se ven enteras las ventanas y la mesa (FONDO). En ese mismo
// rectángulo, las pantallas azules de la mesa y las luces de las consolas parpadean suave y al azar (PARPADEO).
// El holograma se coloca con una cámara cuyo centro cae justo en el proyector de la imagen (HOLO.proyector), con la inclinación de
// la foto (16°), y su tamaño sale de la escala del recorte: así queda siempre encima del proyector, en cualquier pantalla.
// Todo se dibuja con el mismo dibujador del juego (no gasta memoria aparte) y sin luces ni sombras: es muy barato.
// ============================================================================

const R = 1; // radio del planeta (unidades de la escena)
const D = 14; // distancia de la cámara al proyector
const PITCH = THREE.MathUtils.degToRad(HOLO.camaraInclinacion);

/** Cómo cae la imagen en la pantalla: escala (px de pantalla por px de imagen) y desplazamiento (px). */
export interface Layout { w: number; h: number; s: number; ox: number; oy: number }

/** Recorte de la imagen para una pantalla w × h, con el acercamiento a la mesa `k` (0 = nada, 1 = del todo). */
export function bridgeLayout(w: number, h: number, k: number): Layout {
  const iw = FONDO.ancho, ih = FONDO.alto;
  const s0 = Math.max(w / iw, h / ih);
  // sin acercar: centrado a lo ancho; a lo alto, se quita arriba lo que diga FONDO.quitarArriba, sin cortar lo que se ve siempre
  const visH = h / s0;
  const extra = ih - visH;
  let top = extra * FONDO.quitarArriba;
  top = Math.min(top, (FONDO.verSiempre[0] / 100) * ih);
  top = Math.max(top, (FONDO.verSiempre[1] / 100) * ih - visH);
  top = Math.max(0, Math.min(extra, top));
  const ox0 = (w - iw * s0) / 2, oy0 = -top * s0;
  if (k <= 0) return { w, h, s: s0, ox: ox0, oy: oy0 };
  // acercando: el centro del planeta va hacia ZOOM_MESA.irA y la imagen crece, sin dejar huecos en los bordes
  const s = s0 * (1 + (ZOOM_MESA.cuanto - 1) * k);
  const fx = (HOLO.proyector.x / 100) * iw, fy = (HOLO.planeta.y / 100) * ih;
  const sx = THREE.MathUtils.lerp(fx * s0 + ox0, ZOOM_MESA.irA.x * w, k);
  const sy = THREE.MathUtils.lerp(fy * s0 + oy0, ZOOM_MESA.irA.y * h, k);
  const ox = THREE.MathUtils.clamp(sx - fx * s, w - iw * s, 0);
  const oy = THREE.MathUtils.clamp(sy - fy * s, h - ih * s, 0);
  return { w, h, s, ox, oy };
}

/** Punto de la imagen (en %) → píxel de la pantalla. */
export function toScreen(L: Layout, xPct: number, yPct: number) {
  return { x: L.ox + (xPct / 100) * FONDO.ancho * L.s, y: L.oy + (yPct / 100) * FONDO.alto * L.s };
}

/** Píxel de la pantalla → punto de la imagen (en %). */
export function toImage(L: Layout, x: number, y: number) {
  return { x: ((x - L.ox) / (FONDO.ancho * L.s)) * 100, y: ((y - L.oy) / (FONDO.alto * L.s)) * 100 };
}

export class BridgeView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private bgMat: THREE.ShaderMaterial;
  private bgTex: THREE.Texture;
  private holo = new THREE.Group(); // planeta + anillo (flota y tiembla con las interferencias)
  readonly planet: HoloPlanet;
  private cone: THREE.Mesh;
  private coneMat: THREE.ShaderMaterial;
  private dust: THREE.Points;
  private dustMat: THREE.ShaderMaterial;
  private dustSpeed: Float32Array;
  private planetY = 3; // altura del centro del planeta sobre el proyector (se calcula con la imagen)
  private t = 0;
  /** La imagen de fondo ya está (hasta entonces se ve la de la capa de encima). */
  loaded = false;
  private glitch = { next: 3, left: 0, len: 0.15, seed: 0, dx: 0 };

  constructor() {
    // fondo
    this.bgTex = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}menu/portada.webp`, () => { this.loaded = true; });
    this.bgTex.colorSpace = THREE.NoColorSpace; // se pinta tal cual (sin conversiones de color: igual que la imagen)
    this.bgTex.minFilter = THREE.LinearFilter;
    this.bgTex.generateMipmaps = false;
    this.bgMat = new THREE.ShaderMaterial({
      uniforms: {
        tex: { value: this.bgTex },
        uScale: { value: new THREE.Vector2(1, 1) },
        uOff: { value: new THREE.Vector2(0, 0) },
        time: { value: 0 },
        fuerza: { value: PARPADEO.fuerza },
        vel: { value: PARPADEO.velocidad },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tex;
        uniform vec2 uScale;
        uniform vec2 uOff;
        uniform float time;
        uniform float fuerza;
        uniform float vel;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          // punto de la imagen (0–1, de arriba abajo) que cae en este píxel
          vec2 im = vec2(vUv.x * uScale.x + uOff.x, (1.0 - vUv.y) * uScale.y + uOff.y);
          vec3 c = texture2D(tex, vec2(im.x, 1.0 - im.y)).rgb;
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          // pantallas azules de la mesa (encima y en el costado)
          float blue = smoothstep(0.06, 0.22, c.b - max(c.r, c.g) * 0.85) * smoothstep(0.3, 0.55, c.b);
          float inTable = step(0.24, im.x) * step(im.x, 0.76) * step(0.57, im.y);
          // luces de las consolas (blancas, azules o amarillas) en la franja de los fosos
          float lights = smoothstep(0.55, 0.8, lum) * step(0.40, im.y) * step(im.y, 0.67);
          float mask = max(blue * inTable, lights);
          // cada pantalla (casilla) a su ritmo: solo algunas, con bajadas suaves de vez en cuando y un leve temblor
          vec2 cell = floor(im * vec2(90.0, 60.0));
          float h1 = hash(cell), h2 = hash(cell + 17.3);
          float on = step(0.5, h2);
          float dip = smoothstep(0.82, 1.0, sin(time * vel * (0.35 + h1 * 0.9) + h1 * 60.0));
          float shimmer = sin(time * vel * (2.0 + h1 * 4.0) + h2 * 30.0);
          float k = 1.0 - mask * on * (fuerza * dip - 0.06 * shimmer);
          gl_FragColor = vec4(c * k, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bgMat);
    bg.frustumCulled = false;
    bg.renderOrder = -10;
    this.scene.add(bg);

    // planeta (con el anillo); el tamaño sale de la imagen: radio 1 y el anillo en proporción
    this.planet = new HoloPlanet({
      radio: R,
      anillo: { radio: HOLO.anillo.diametro / HOLO.planeta.diametro, inclinacion: HOLO.anillo.inclinacion, puntos: HOLO.anillo.puntos, tamano: HOLO.anillo.tamano, brillo: HOLO.anillo.brillo },
      relieve: 'menu/holo-geonosis.webp',
      color: HOLO.color,
      brillo: HOLO.brillo,
      bordes: HOLO.bordes,
      lineas: HOLO.lineas,
      fuerzaRelieve: HOLO.relieve,
      vueltaPlaneta: HOLO.vueltaPlaneta,
      vueltaAnillo: HOLO.vueltaAnillo,
    });
    this.holo.add(this.planet.group);
    this.scene.add(this.holo);

    // cono de luz del proyector al planeta (abierto; se ven las dos caras, que al sumarse dan más luz en el centro)
    const cg = new THREE.CylinderGeometry(1, 0.12, 1, 40, 8, true);
    cg.translate(0, 0.5, 0);
    this.coneMat = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(HOLO.color) }, intensity: { value: HOLO.cono.intensidad }, time: { value: 0 } },
      vertexShader: /* glsl */ `
        varying float vH;
        varying float vAng;
        varying vec3 vN;
        varying vec3 vP;
        void main() {
          vH = position.y;
          vAng = atan(position.z, position.x);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vP = wp.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float intensity;
        uniform float time;
        varying float vH;
        varying float vAng;
        varying vec3 vN;
        varying vec3 vP;
        void main() {
          vec3 v = normalize(cameraPosition - vP);
          float facing = abs(dot(v, normalize(vN)));
          float fade = pow(1.0 - vH, 0.8) * smoothstep(0.0, 0.06, vH) + 0.25 * smoothstep(0.75, 1.0, vH);
          float streak = 0.75 + 0.25 * sin(vAng * 9.0 + time * 0.7) * sin(vAng * 4.0 - time * 0.4);
          float a = intensity * fade * streak * (0.35 + 0.65 * facing);
          gl_FragColor = vec4(color * a, 1.0);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.cone = new THREE.Mesh(cg, this.coneMat);
    this.scene.add(this.cone);

    // motas de polvo dentro del cono, subiendo despacio
    const n = HOLO.cono.motas;
    const pos = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    this.dustSpeed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3 + 1] = Math.random();
      this.placeMote(pos, i);
      size[i] = 0.5 + Math.random() * 0.8;
      seed[i] = Math.random();
      this.dustSpeed[i] = 0.04 + Math.random() * 0.08;
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dg.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    dg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.dustMat = holoPointsMaterial(HOLO.color, 2.4);
    this.dustMat.uniforms.opacity.value = 0.55;
    this.dust = new THREE.Points(dg, this.dustMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  /** Coloca la mota i dentro del cono a su altura (0–1 del cono), en coordenadas del cono (radio 1 arriba, 0,12 abajo). */
  private placeMote(pos: Float32Array, i: number) {
    const u = pos[i * 3 + 1];
    const r = (0.12 + 0.88 * u) * 0.8 * Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }

  /** Dibuja la sala con el recorte L. */
  render(renderer: THREE.WebGLRenderer, L: Layout, dt: number) {
    this.t += dt;
    const t = this.t;
    const iw = FONDO.ancho, ih = FONDO.alto;
    // fondo: de la pantalla a la imagen
    this.bgMat.uniforms.uScale.value.set(L.w / (iw * L.s), L.h / (ih * L.s));
    this.bgMat.uniforms.uOff.value.set(-L.ox / (iw * L.s), -L.oy / (ih * L.s));
    this.bgMat.uniforms.time.value = t;

    // cámara: mira al proyector con la inclinación de la foto; su centro se lleva al píxel del proyector y la distancia focal
    // se elige para que el planeta mida HOLO.planeta.diametro (% del ancho de la imagen)
    const dpx = (HOLO.planeta.diametro / 100) * iw * L.s; // diámetro del planeta en píxeles
    const ypx = ((HOLO.proyector.y - HOLO.planeta.y) / 100) * ih * L.s; // del proyector al centro del planeta, en píxeles
    const sin = Math.sin(PITCH), cos = Math.cos(PITCH);
    let f = (dpx * D) / (2 * R), hc = 0;
    for (let k = 0; k < 3; k++) { hc = (ypx * D) / (f * cos + ypx * sin); f = (dpx * (D - hc * sin)) / (2 * R); }
    this.planetY = hc;
    const cam = this.camera;
    cam.position.set(0, D * sin, D * cos);
    cam.lookAt(0, 0, 0);
    cam.aspect = L.w / L.h;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(L.h / 2 / f));
    cam.updateProjectionMatrix();
    const p = toScreen(L, HOLO.proyector.x, HOLO.proyector.y);
    const m = cam.projectionMatrix.elements;
    m[8] = -((2 * p.x) / L.w - 1);
    m[9] = -(1 - (2 * p.y) / L.h);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    // interferencias: cada pocos segundos, al azar, un corte breve (desplazamiento y parpadeo)
    const G = this.glitch, I = HOLO.interferencia;
    let g = 0;
    if (G.left > 0) {
      G.left -= dt;
      g = I.fuerza * Math.sin(Math.PI * Math.max(0, G.left) / G.len);
      if (G.left <= 0) G.next = THREE.MathUtils.randFloat(I.cada[0], I.cada[1]);
    } else if ((G.next -= dt) <= 0) {
      G.len = G.left = THREE.MathUtils.randFloat(I.dura[0], I.dura[1]);
      G.seed = Math.random();
      G.dx = (Math.random() - 0.5) * 2;
    }
    // planeta: flota, gira y tiembla en las interferencias
    const bob = Math.sin((t / HOLO.flotar.periodo) * Math.PI * 2) * HOLO.flotar.alto * R;
    this.holo.position.set(G.dx * 0.08 * R * g, hc + bob, 0);
    this.planet.update(t);
    this.planet.setGlitch(g, G.seed);
    this.planet.setPixelRatio(renderer.getPixelRatio() * Math.min(1.6, Math.max(0.7, L.s / 0.34)));

    // cono: del proyector a la parte baja del planeta
    const top = hc + bob - R * 0.82;
    this.cone.scale.set(R * 0.62, Math.max(0.1, top), R * 0.62);
    this.coneMat.uniforms.time.value = t;
    this.coneMat.uniforms.intensity.value = HOLO.cono.intensidad * (1 - g * 0.6);
    this.dust.scale.copy(this.cone.scale);
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < this.dustSpeed.length; i++) {
      arr[i * 3 + 1] += this.dustSpeed[i] * dt;
      if (arr[i * 3 + 1] > 1) { arr[i * 3 + 1] = 0; this.placeMote(arr, i); }
    }
    pos.needsUpdate = true;
    this.dustMat.uniforms.time.value = t;
    this.dustMat.uniforms.pixelRatio.value = renderer.getPixelRatio();

    renderer.setRenderTarget(null);
    renderer.render(this.scene, cam);
  }

  /** Altura del centro del planeta sobre el proyector (unidades de la escena; para las pruebas). */
  get planetHeight() { return this.planetY; }

  /** Lo borra todo de la memoria gráfica (al empezar a jugar o abrir otra pantalla: la imagen ocupa unos 17 MB). */
  dispose() {
    this.bgTex.dispose();
    this.bgMat.dispose();
    this.planet.dispose();
    this.coneMat.dispose();
    this.dustMat.dispose();
    this.scene.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
  }
}
