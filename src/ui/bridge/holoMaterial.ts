import * as THREE from 'three';

// ============================================================================
//  MATERIAL HOLOGRÁFICO
// ============================================================================
// Adaptado de «HolographicMaterial» de Anderson Mancini (2023, licencia MIT):
// https://github.com/ektogamat/threejs-vanilla-holographic-material
// Cambios para que parezca de Star Wars: un solo color (sin los toques de otros colores del original), bordes más brillantes que el
// centro (fresnel), líneas de escaneo suaves que suben, parpadeo leve, relieve con una imagen en blanco y negro (o una rejilla de
// líneas si no hay imagen) e interferencias (cortes y desplazamientos de franjas). Corregido el cálculo de la posición en el mundo.
// Se suma a la imagen (mezcla aditiva) y no se oscurece con nada: no lleva luces ni sombras.
// ============================================================================

export interface HoloMaterialOptions {
  color: THREE.ColorRepresentation;
  brillo: number;
  bordes: number;
  lineas: number;
  relieve: number;
  /** Imagen del relieve (blanco y negro); null = rejilla de líneas. */
  mapa: THREE.Texture | null;
}

export function holoMaterial(o: HoloMaterialOptions) {
  return new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      color: { value: new THREE.Color(o.color) },
      brightness: { value: o.brillo },
      fresnelAmount: { value: o.bordes },
      scanStrength: { value: o.lineas },
      relief: { value: o.relieve },
      map: { value: o.mapa },
      useMap: { value: o.mapa ? 1 : 0 },
      glitch: { value: 0 },
      glitchSeed: { value: 0 },
      opacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float glitch;
      uniform float glitchSeed;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPositionW;
      varying vec4 vPos;
      void main() {
        vUv = uv;
        vec3 p = position;
        // interferencia: algunas franjas horizontales se corren de lado
        float band = floor((p.y + 1.0) * 7.0 + glitchSeed * 13.0);
        float hit = step(0.62, fract(sin(band * 91.7 + glitchSeed * 37.1) * 4375.85));
        p.x += glitch * hit * 0.14 * (fract(band * 0.37 + glitchSeed) - 0.5) * 2.0;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vPositionW = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vPos = projectionMatrix * viewMatrix * wp;
        gl_Position = vPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform vec3 color;
      uniform float brightness;
      uniform float fresnelAmount;
      uniform float scanStrength;
      uniform float relief;
      uniform sampler2D map;
      uniform float useMap;
      uniform float glitch;
      uniform float opacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPositionW;
      varying vec4 vPos;
      void main() {
        vec2 sc = vPos.xy / vPos.w * 0.5 + 0.5;
        // líneas de escaneo finas que suben despacio, y una banda más clara que recorre el holograma
        float lines = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.3 - time * 6.0);
        float sweep = smoothstep(0.05, 0.0, abs(fract(sc.y * 1.2 - time * 0.15) - 0.5));
        // relieve: la imagen del planeta (claro = más brillante) o, sin ella, una rejilla suave de meridianos y paralelos
        float shade;
        if (useMap > 0.5) {
          shade = texture2D(map, vUv).r;
        } else {
          vec2 g = abs(fract(vUv * vec2(24.0, 12.0)) - 0.5);
          shade = 0.35 + 0.65 * smoothstep(0.44, 0.5, max(g.x, g.y));
        }
        float body = mix(1.0, 0.35 + 0.95 * shade, relief);
        // bordes más brillantes que el centro
        vec3 viewDir = normalize(cameraPosition - vPositionW);
        float facing = clamp(dot(viewDir, normalize(vNormalW)), 0.0, 1.0);
        float fresnel = pow(1.0 - facing, 2.2) * fresnelAmount;
        // parpadeo leve continuo y caída breve en las interferencias
        float flick = 0.94 + 0.06 * sin(time * 23.0) * sin(time * 7.3);
        float k = brightness * body * (1.0 - scanStrength * 0.5 + scanStrength * lines) + sweep * 0.12 + fresnel;
        k *= flick * (1.0 - glitch * 0.45);
        gl_FragColor = vec4(color * k * opacity, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
}

/** Puntitos holográficos (anillo de asteroides, motas de polvo): redondos, suaves y del mismo azul. */
export function holoPointsMaterial(color: THREE.ColorRepresentation, size: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(color) },
      size: { value: size },
      pixelRatio: { value: 1 },
      opacity: { value: 1 },
      gain: { value: 1 },
      time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aSeed;
      uniform float size;
      uniform float pixelRatio;
      uniform float time;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = size * aSize * pixelRatio;
        vA = 0.65 + 0.35 * sin(time * (1.5 + aSeed * 2.0) + aSeed * 40.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float opacity;
      uniform float gain;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.0, d);
        gl_FragColor = vec4(color * a * a * vA * opacity * gain, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
}
