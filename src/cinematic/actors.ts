// «Actores» de la cinemática: solo se ven durante ella y no son parte de la partida (no chocan, no disparan, no piensan).
//  - La cañonera LAAT en vuelo (el mismo modelo que la estrellada, pero entera y limpia).
//  - Las piernas de dos clones junto a la puerta abierta de la cañonera.
//  - El clon comando protagonista (PROVISIONAL, hecho con formas sencillas hasta tener su modelo).
//  - Unos droides B1 que avanzan entre la neblina.
//
// El código está repartido en varios archivos; aquí se reúne todo para que el resto del juego lo siga importando desde «actors»:
//  - actorsShared.ts: material sencillo y «horneado» de las figuras hechas con formas.
//  - actorsLaat.ts: la cañonera en vuelo, las piernas de los clones y los soldados de la puerta.
//  - actorsCommando.ts: el clon comando (provisional y con el modelo de verdad).
//  - actorsDroids.ts: los B1 de la neblina.

export { FLY_SCALE, APERTURA, buildFlyingLaat, buildCloneLegs, SHIP_TROOPERS, buildShipTroopers, type TrooperSetup } from './actorsLaat';
export { Commando, DC17_GRIP, RIFLE_HOLD, PLAYER_CLIPS, trooperReady, playerTrooper, CommandoModel, type HeldWeapon } from './actorsCommando';
export { SILUETA, B1Walkers } from './actorsDroids';
