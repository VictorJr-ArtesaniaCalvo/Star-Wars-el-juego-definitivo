import * as THREE from 'three';
import { holoMaterial, holoPointsMaterial } from './holoMaterial';

// ============================================================================
//  PLANETA HOLOGRÁFICO (reutilizable)
// ============================================================================
// Una esfera de pocos polígonos con el material holográfico y, si se pide, un anillo de puntitos (como un cinturón de asteroides).
// Todo hecho con código: no se descarga ningún modelo. Para otro planeta (p. ej. Umbara) basta con otras opciones:
//   new HoloPlanet({ ...opciones, anillo: null, relieve: 'menu/holo-umbara.webp' })
// ============================================================================

export interface HoloPlanetOptions {
  /** Radio del planeta (unidades de la escena). */
  radio: number;
  /** Anillo de puntitos (o null, sin anillo): radio exterior (en radios del planeta), inclinación (grados), cuántos y su tamaño. */
  anillo: { radio: number; inclinacion: number; puntos: number; tamano: number; brillo?: number } | null;
  /** Imagen del relieve (blanco y negro, de `public/`), o null para la rejilla de líneas. */
  relieve: string | null;
  color: THREE.ColorRepresentation;
  brillo: number;
  bordes: number;
  lineas: number;
  /** Fuerza del relieve (0–1). */
  fuerzaRelieve: number;
  /** Segundos por vuelta del planeta y del anillo. */
  vueltaPlaneta: number;
  vueltaAnillo: number;
}

export class HoloPlanet {
  readonly group = new THREE.Group();
  private sphere: THREE.Mesh;
  private ring: THREE.Points | null = null;
  private ringSpin = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private ringMat: THREE.ShaderMaterial | null = null;
  private map: THREE.Texture | null = null;

  constructor(private o: HoloPlanetOptions) {
    this.mat = holoMaterial({ color: o.color, brillo: o.brillo, bordes: o.bordes, lineas: o.lineas, relieve: o.fuerzaRelieve, mapa: null });
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(o.radio, 32, 20), this.mat);
    this.group.add(this.sphere);
    if (o.relieve) {
      // si la imagen no carga, se queda la rejilla
      new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}${o.relieve}`, (t) => {
        t.colorSpace = THREE.NoColorSpace;
        this.map = t;
        this.mat.uniforms.map.value = t;
        this.mat.uniforms.useMap.value = 1;
      }, undefined, () => {});
    }
    if (o.anillo) this.buildRing(o.anillo);
  }

  private buildRing(a: NonNullable<HoloPlanetOptions['anillo']>) {
    const n = a.puntos, R = this.o.radio * a.radio;
    const pos = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // más puntos en el centro del cinturón que en sus bordes
      const u = (Math.random() + Math.random() + Math.random()) / 3;
      const r = R * (0.72 + 0.28 * u);
      const ang = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(ang) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * this.o.radio * 0.05;
      pos[i * 3 + 2] = Math.sin(ang) * r;
      size[i] = 0.55 + Math.random() * Math.random() * 1.2;
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.ringMat = holoPointsMaterial(this.o.color, a.tamano);
    this.ringMat.uniforms.gain.value = a.brillo ?? 1;
    this.ring = new THREE.Points(g, this.ringMat);
    this.ringSpin.add(this.ring);
    const tilt = new THREE.Group();
    tilt.rotation.z = THREE.MathUtils.degToRad(a.inclinacion); // inclinado de lado, como el de un planeta
    tilt.rotation.x = THREE.MathUtils.degToRad(4);
    tilt.add(this.ringSpin);
    this.group.add(tilt);
  }

  /** Avanza el giro y el tiempo de los efectos. */
  update(t: number) {
    this.sphere.rotation.y = (t / this.o.vueltaPlaneta) * Math.PI * 2;
    this.ringSpin.rotation.y = (t / this.o.vueltaAnillo) * Math.PI * 2;
    this.mat.uniforms.time.value = t;
    if (this.ringMat) this.ringMat.uniforms.time.value = t;
  }

  /** Interferencia (0 = ninguna, 1 = fuerte) y semilla (cambia las franjas que se corren). */
  setGlitch(g: number, seed: number) {
    this.mat.uniforms.glitch.value = g;
    this.mat.uniforms.glitchSeed.value = seed;
    if (this.ringMat) this.ringMat.uniforms.opacity.value = 1 - g * 0.5;
  }

  setPixelRatio(pr: number) { if (this.ringMat) this.ringMat.uniforms.pixelRatio.value = pr; }

  dispose() {
    this.sphere.geometry.dispose();
    this.mat.dispose();
    this.ring?.geometry.dispose();
    this.ringMat?.dispose();
    this.map?.dispose();
  }
}
