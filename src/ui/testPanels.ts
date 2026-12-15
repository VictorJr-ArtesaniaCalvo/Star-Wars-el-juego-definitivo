// Paneles del menú de pruebas (brazos, filtro de radio, voces de droides, naves y mezcla de sonido).
// Se cargan solo la primera vez que se abre uno (2026-12-15): quien no entra en el modo de pruebas no los descarga ni ocupan memoria.
import type * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import type { ShipSounds } from '../audio/ShipSounds';
import { SHIP_SOUND } from '../audio/ShipSounds';
import { MIX_CINE, MIX_COMBATE, MIX_MUSICA, MIX_VIENTO } from '../audio/mix';
import { HandTuner, type TunerHooks } from './HandTuner';
import { ValuesTuner } from './ValuesTuner';
import { DroidVoiceTuner, type DroidVoiceTunerHooks } from './DroidVoiceTuner';
import { VoiceTuner, type VoiceTunerHooks } from './VoiceTuner';

export interface PanelDeps {
  voice: VoiceTunerHooks;
  hand: TunerHooks;
  droidVoice: DroidVoiceTunerHooks;
  audio: AudioEngine;
  shipSounds: ShipSounds;
  camera: THREE.Camera;
}

export type TestPanels = ReturnType<typeof createTestPanels>;

export function createTestPanels(d: PanelDeps) {
  const audio = d.audio;
  return {
    voiceTuner: new VoiceTuner(d.voice),
    tuner: new HandTuner(d.hand),
    droidVoiceTuner: new DroidVoiceTuner(d.droidVoice),
    // Mezcla de sonido: un panel por grupo; cada deslizador multiplica el volumen de un sonido (1 = como ahora)
    mixTuners: {
      viento: new ValuesTuner({
        id: 'mixViento', titulo: 'MEZCLA: VIENTO', valores: MIX_VIENTO, copia: 'MEZCLA VIENTO', cambio: () => audio.mixChanged(),
        campos: [['fondoCanon', 'Fondo del cañón', 0, 3, 0.05], ['fondoTunel', 'Fondo del túnel', 0, 3, 0.05], ['fondoArena', 'Fondo de la arena', 0, 3, 0.05],
          ['rafagas', 'Ráfagas grabadas', 0, 3, 0.05], ['subida', 'Subida del fondo con cada ráfaga', 0, 3, 0.05],
          ['antesFondo', 'Viento generado (si faltan los audios)', 0, 3, 0.05], ['antesRafaga', 'Golpe de ráfaga generado (arena)', 0, 3, 0.05]],
      }),
      combate: new ValuesTuner({
        id: 'mixCombate', titulo: 'MEZCLA: COMBATE', valores: MIX_COMBATE, copia: 'MEZCLA COMBATE', cambio: () => audio.mixChanged(),
        campos: [['blaster', 'Tu bláster', 0, 3, 0.05], ['calor', 'Sobrecalentamiento del bláster', 0, 3, 0.05], ['droides', 'Disparos de B1 y B2', 0, 3, 0.05],
          ['droideka', 'Disparos de droidekas', 0, 3, 0.05], ['cargarArma', '«Cargar el arma» de los B1', 0, 3, 0.05], ['granadaPitido', 'Pitido del detonador', 0, 3, 0.05],
          ['explosion', 'Explosión de la granada', 0, 3, 0.05], ['lanzar', 'Lanzar la granada', 0, 3, 0.05], ['rebote', 'Rebote de la granada', 0, 3, 0.05],
          ['kit', 'Coger un kit médico', 0, 3, 0.05], ['companeros', 'Disparos de los clones compañeros', 0, 3, 0.05]],
        pruebas: [['Bláster', () => { audio.resume(); audio.start(); audio.playerShot(); }], ['Explosión', () => { audio.resume(); audio.start(); const c = d.camera.position; audio.grenadeExplosion(c.x, c.y, c.z - 8); }]],
      }),
      cine: new ValuesTuner({
        id: 'mixCine', titulo: 'MEZCLA: CINEMÁTICAS', valores: MIX_CINE, copia: 'MEZCLA CINEMATICAS', cambio: () => audio.mixChanged(),
        campos: [['interior', 'Interior de la cañonera en vuelo', 0, 3, 0.05], ['pasada', 'Pasada rasante de la cañonera', 0, 3, 0.05], ['motor', 'Motor generado (respaldo)', 0, 3, 0.05],
          ['golpe', 'Golpe en el casco', 0, 3, 0.05], ['fuego', 'Fuego', 0, 3, 0.05], ['escudos', 'Escudos de los droidekas', 0, 3, 0.05],
          ['pasos', 'Pasos en el túnel', 0, 3, 0.05], ['disparosLejanos', 'Disparos lejanos', 0, 3, 0.05], ['canonazos', 'Cañonazos lejanos', 0, 3, 0.05]],
      }),
      musica: new ValuesTuner({
        id: 'mixMusica', titulo: 'MEZCLA: MÚSICA', valores: MIX_MUSICA, copia: 'MEZCLA MUSICA', cambio: () => audio.mixChanged(),
        campos: [['canon', 'Música del cañón', 0, 2, 0.05], ['arena', 'Música de la arena', 0, 2, 0.05], ['menu', 'Música del menú', 0, 2, 0.05]],
      }),
    },
    shipTuner: new ValuesTuner({
      id: 'shipTuner', titulo: 'SONIDO DE LAS NAVES', valores: SHIP_SOUND, copia: 'NAVES',
      campos: [['motores', 'Volumen de los motores (Venator)', 0, 2, 0.05], ['disparos', 'Volumen de los disparos', 0, 1.5, 0.05], ['arena', 'En la arena (proporción)', 0, 1, 0.05]],
      pruebas: [
        ['Disparo Venator', () => { audio.resume(); d.shipSounds.test('venator', { x: 25, y: 265, z: 300 }); }],
        ['Disparo fragata', () => { audio.resume(); d.shipSounds.test('fragata', { x: -35, y: 240, z: -310 }); }],
      ],
    }),
  };
}
