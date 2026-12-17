# PENDIENTES.md — Plan de Víctor para el juego de oleadas en Geonosis

Lista guardada el 2026-12-14 para ir desarrollándola **poco a poco, por partes y solo cuando Víctor lo pida**.
- Nada de esto se hace por iniciativa propia: antes de cada parte, proponer el plan sin tecnicismos y esperar su visto bueno.
- Lo marcado **(Sugerencia)** hay que **valorarlo con Víctor antes de hacerlo**.
- Al terminar una parte, marcarla aquí con ✅ (y pasarla a CLAUDE.md si es algo importante).
- Las notas en cursiva *(Nota: …)* son mías: el estado actual del juego que conviene tener en cuenta al llegar a ese punto.

## Reglas generales
- Prioridad: que siga fluido en el iPhone (PWA), con controles táctiles y con mando.
- El modo pruebas (ronda movida a mano, etc.) NO cuenta para récords, puntos ni pantalla de resultados.
- Fidelidad a Star Wars: sin fogonazo en la punta del cañón al disparar; el disparo es solo el rayo.
  - ✅ Quitado el destello de la punta del arma (2026-12-14): ni en primera persona, ni la chispa de la boca del arma del jugador, ni la de los droides, ni en las cinemáticas. Quedan los destellos de impacto.
- Los ajustes de calidad gráfica ya están hechos.

## Escenario y cinemáticas
- Revisar algunas tomas de la cinemática inicial.
- ✅ (2026-12-14) Momento del disparo de la segunda cinemática (toma 2 del paso a la arena) bajado de 4 a 2 s.
- ✅ (2026-12-16) Cinemática inicial: el comando se levanta con «Crouch To Stand With Weapon» y al pasar a primera persona, de espaldas, tiene la postura de EQUIPO. Segunda cinemática (toma 2): el comando dispara con «Gunplay» y a un lado hay un Soldado Clon Fase 1 tras otra caja disparando agachado (la animación de antes).
- **Clon fase 1 revisando un cadáver** (cuando Víctor lo diga): un Soldado Clon Fase 1 de fondo que revisa un cadáver y se levanta con «Crouch To Stand Without Weapon» (Víctor no dijo aún en qué escena). *(Nota: el archivo está guardado en `assets/animaciones/mixamo/Crouch_To_Stand_Without_Weapon.fbx`, sin traducir; para usarlo, añadirlo a `CLIPS` en `tools/anim-preview/preview.ts` y pasar `node tools/bake-animations.cjs clone`.)*
- **Muerte de un clon en la recogida final** (no se desarrolla aún): cuando se haga el final de la partida con la recogida de la cañonera dentro de la arena, un Soldado Clon Fase 1 morirá con «Rifle Death». *(Nota: guardado en `assets/animaciones/mixamo/Rifle_Death.fbx`, sin traducir.)*

## Progresión y personalización
- Sistema de puntos permanente: al acabar la partida, puntos según las rondas aguantadas.
- Menú de mejoras fuera de la partida: mejorar las armas de forma permanente y también las estadísticas de los clones compañeros.
- Skins del clon comando elegibles desde el menú principal (las skins las aportará Víctor), desbloqueables con puntos.
  - ✅ (2026-12-14) Pantalla EQUIPO hecha (personaje, armas, arrojadizos, refuerzos; los que faltan, en silueta con «Próximamente»). Ya se puede elegir entre clon comando y clon de fase I (cinemáticas). 🔧 Fase 2 (2026-12-14): brazos del clon en primera persona montados, con panel de ajuste propio y botón para comparar con los del comandante (bloqueados). ✅ Valores de Víctor ya fijados. Faltan los puntos y el desbloqueo.
- Armas elegibles y desbloqueables con puntos: buscar modelos y efectos de disparo; decidir cómo funciona la mirilla del francotirador.
- Granadas elegibles: electroshock y otros tipos de detonador térmico.

## Enemigos
- ✅ B1 en pelotones (2026-12-14): aparecen juntos en pelotones de 4 a 10 (más grandes en rondas altas), unos 30 % más B1 al principio y un 10 % en rondas altas, salida escalonada, paso sincronizado, formación suelta tras un guía invisible, rutas por el centro o más abiertas, frenan y disparan al verte, cierran huecos y los restos se unen al pelotón más cercano. B2 y droidekas sin cambios. Números en `PELOTON` (`src/enemies/squadConfig.ts`). ⏳ Pendiente que Víctor lo pruebe en el iPhone (FPS, diversión).
- B2: de vez en cuando, en vez de disparar, lanzan un cohete de muñeca en parábola, con aviso sonoro e indicador en el suelo de dónde va a caer.
- Nuevo enemigo: geonosianos voladores que atacan desde arriba.
- Pasadas ocasionales de droides buitre en vuelo rasante disparando, que obliguen a cubrirse.
- Jefe cada cinco rondas, por ejemplo un droide araña enano, con mucha vida y un punto débil.
- ✅ Voces de los B1: ya están hechas (`src/audio/DroidVoices.ts`), confirmado por Víctor.

## Clones compañeros
- ✅ (2026-12-15) Primera parte hecha: empiezas con 2 Soldados Clon Fase 1 con el E-5; cada 4 rondas (5, 9, 13…) llega uno gratis hasta 3; mitad de vida y daño; te siguen detrás sin taparte el tiro, se cubren y disparan; los droides les disparan; barra de vida y marca en la brújula. ⏳ Falta: reponer con puntos, botón de órdenes y que Víctor lo pruebe en el iPhone.
- Aparecen dos al principio; si mueren, se reponen entre oleadas con puntos.
- Tienen la mitad de vida y hacen la mitad de daño que el jugador.
- Siguen al jugador con independencia parcial dentro de un rango (como los B1 en pelotón).
- Pequeña barra de vida encima de cada uno.
- Botón para alternar órdenes: «seguidme» / «mantened posición».

## Jugabilidad
- Enfriado activo del bláster: al sobrecalentarse, pulsar en el momento justo lo enfría antes; si se falla, tarda más.
- Golpe cuerpo a cuerpo (culatazo).
- (Sugerencia) Coberturas que se desgastan con los disparos.
- (Sugerencia) Niveles de dificultad (fácil, normal, difícil) que cambien la cantidad de droides o el daño.

## Modos y retos
- Reto diario: una partida con una condición especial (solo granadas, el doble de B2…) y su propio récord.
- (Sugerencia) Logros tipo «aguanta diez rondas sin granadas» que den puntos extra.

## Sensación de juego y efectos (todo Sugerencia)
- Vibración de pantalla corta y suave, más fuerte con explosiones cercanas.
- Ligero retroceso de cámara al disparar.
- Marcador de acierto y otro de destrucción, cada uno con su sonido.
- Al recibir daño: bordes de pantalla en rojo y sonido apagado un instante.
- Pocas chispas al impactar, que desaparezcan rápido.
- Bláster que brilla en rojo y sisea al sobrecalentarse.
- Música que sube de intensidad durante la oleada y se calma al acabar.
- Eco de las explosiones en el cañón.
- Cámara lenta de medio segundo al destruir el último droide de la ronda.
- Vibración **del mando** al recibir daño o con explosiones cercanas (solo mando: Safari no deja que una web haga vibrar el iPhone; decidido con Víctor).

## Menús e interfaz (todo Sugerencia)
- Menús con transiciones suaves, sonido al pulsar y tipografía estilo Star Wars coherente en todo el juego.
- Menú de pausa con sensibilidad, volumen de música y de efectos, e invertir controles.
- Pantalla de resultados al acabar: rondas, droides destruidos, precisión, granadas usadas y mejor récord.
- Primera oleada como tutorial con mensajes por radio, sin carteles grandes.
- Rótulo «Oleada X» con una frase por radio, e indicador en el borde de la pantalla de por dónde vienen los enemigos.
- Marcas de quemado en las coberturas, restos de droides que se quedan un rato y polvo rojizo en las explosiones.

## Normas para modelos 3D y texturas (Víctor, 2026-12-16)
Ya están en CLAUDE.md y se aplican desde ya a todo lo nuevo: GLB (o glTF; FBX/OBJ se convierten antes), texturas de 1K–2K como máximo, personajes < ~10.000 triángulos y decorado < ~3.000 (avisar si alguno se pasa mucho), reutilizar el mismo modelo con distinto tamaño y giro para llenar escenarios, y créditos de los CC-BY en CRÉDITOS.md.

## Nuevo menú principal: sala de mando con hologramas (Víctor, 2026-12-16)
Inspiración: el menú de *Galaxy of Heroes* (cada apartado es una mesa dentro de una sala), pero **sin copiarlo**: una sala propia con mesas y hologramas.
- **Ambientación** (propuesta): el hangar de un destructor de la República, con la cañonera de las cinemáticas aparcada al fondo. Luz tenue, sala casi quieta y pocas cosas moviéndose, para que vaya fluido en el iPhone.
- **Mesas y apartados**:
  - Mesa táctica central (la principal): el mapa galáctico en holograma para elegir misión y modo (ver abajo).
  - Armería: un bláster girando en holograma → armas, granadas y mejoras.
  - Taquillas: un clon en holograma → skins y mejoras de los clones compañeros.
  - Terminal de comunicaciones: el reto diario; el holograma parpadea cuando hay uno nuevo.
  - Registros: récords, logros y medallas.
  - Ajustes: un icono discreto en una esquina, no una mesa.
- **Comportamiento**: al tocar una mesa, la cámara se desliza suave hacia ella y el holograma se abre en su menú; un botón vuelve a la vista de la sala. Hologramas sencillos en azul semitransparente con leve parpadeo y líneas de escaneo, baratos de dibujar. Táctil y mando (con el mando se salta de mesa en mesa). Lo que aún no exista, apagado o con «Próximamente».
- ✅ (2026-12-17, primera versión; sustituye a lo anterior del menú, según el encargo de Víctor) **Sala de mando hecha**: fondo de Víctor (puente de mando con Geonosis en las ventanas y la mesa holográfica en primer plano), holograma de Geonosis sobre el proyector de la mesa (planeta con anillo de puntitos, cono de luz con motas, flota, gira e interferencias), pantallas y luces que parpadean suave, **mesa** = selección de misión y modo con el récord (acercándose a la mesa), **foso izquierdo = Armería** (armas, arrojadizos; mejoras «Próximamente»), **foso derecho = Taquillas** (personajes y refuerzos), **Ajustes** arriba a la izquierda (desde ahí, agradecimientos), mando y teclado, sonidos al seleccionar y abrir. La pantalla EQUIPO (sala de clonación) se queda como interior de la Armería y las Taquillas. ⏳ Falta: la imagen `geonosis.webp` para el relieve del planeta (hoy, rejilla de líneas), que Víctor lo pruebe en el iPhone, hologramas propios de la Armería (bláster) y las Taquillas (clon), terminal de comunicaciones (reto diario) y registros (récords, logros).

## Mapa galáctico para elegir nivel (Víctor, 2026-12-16)
- En vez de carteles tipo portada, un **mapa galáctico flotante en holograma** sobre la mesa táctica central.
- Cada planeta en el mapa (de momento solo Geonosis), unidos por una ruta que crece al añadir mapas. Los planetas aún no desarrollados **no aparecen**.
- Al tocar un planeta: sus modos de juego disponibles y su mejor récord.
- ✅ (2026-12-17) En parte: el holograma de la mesa es Geonosis (solo, de momento) y al tocarlo salen su misión, su modo (Oleadas) y su mejor ronda. El planeta holográfico es reutilizable (`HoloPlanet`): otro planeta (Umbara…) se crea con unas pocas opciones. ⏳ Falta: varios planetas unidos por una ruta cuando haya más mapas.

## Nuevo mapa y modo: Umbara (Víctor, 2026-12-16)
**Al preguntar por lo pendiente, decir solo «Pendiente: nuevo mapa de Umbara con su modo de juego», sin desglosar, hasta que Víctor diga de empezarlo.**
- **Ambientación**: época de la República. Selva oscura, casi de noche (la penumbra disimula la falta de detalle). Con 3–4 modelos basta: un par de árboles enormes y retorcidos, plantas que brillan y rocas oscuras, más una textura de suelo negro y húmedo. Luz muy baja azulada o morada y niebla espesa (también evita dibujar lo lejano: bueno para el iPhone). Las plantas brillantes iluminan un poco a su alrededor (el toque de Umbara). Destellos de vez en cuando en el cielo que iluminan la escena un instante. Cielo en penumbra con tonos morados y verdosos, quizá con naves pasando; un cielo HDR nocturno o de nubes oscuras de Poly Haven (1K–2K), teñido de morado en el juego.
- **Modo ataque**: al revés que en Geonosis, aquí se avanza: cruzar la jungla hasta una base enemiga y sabotearla. En vez de oleadas de frente, **emboscadas**: droides que salen de la niebla o por los lados cuando menos se espera.
- **Estructura**: lineal pero sin parecer un pasillo: tramos estrechos de selva que unen 3–4 claros amplios. En cada claro, una emboscada o un combate; los tramos estrechos sirven para respirar y avanzar. La niebla oculta los límites. En algún claro, un pequeño desvío opcional con recompensa, sin que uno se pierda. Un punto de guardado en cada claro. Final: exterior de la base con una defensa fuerte y luego una sala de mando pequeña donde acaba la misión.
- **Skins** (dentro de los desbloqueables): Legión 501 (marcas azules) como skin estrella del mapa; desbloqueables Capitán Rex o Fives, soldados ARF y clones de camuflaje verde del 41.
- **Recursos candidatos** (los revisa y descarga Víctor; comprobar licencia, triángulos y texturas con las normas de arriba):
  - Clon fase 1 gratis y ligero, para pintarle las marcas de la 501: https://www.cgtrader.com/free-3d-models/character/man/clone-trooper-low-poly-phase-1
  - Capitán Rex ligero (de pago): https://www.cgtrader.com/3d-models/character/sci-fi-character/captain-rex-c9bf89a1-948c-46e9-86c7-878a23dde387
  - Árbol retorcido: https://sketchfab.com/3d-models/low-poly-evil-tree-eddfb415b1a043ca97d7d6a7dfe45856
  - Árbol alienígena: https://sketchfab.com/3d-models/alien-tree-0d48b501eea948d3aa9ea5673ee2225d
  - Plantas brillantes (Bio Lumina): https://fab.com/s/1ba66ea85082
  - Setas luminiscentes: https://www.cgtrader.com/free-3d-models/plant/other/luminescent-mushrooms

## Descartado (no proponer)
- Sustituir la Lucrehulk por una Acclimator estrellada y quitar el castillo del fondo (Víctor: ignorar; la Lucrehulk y el castillo ya no están).
- Fogonazo en el cañón al disparar.
- B1 que se arrastran sin piernas, medidor de racha con apoyo especial, eventos aleatorios (tormenta de arena, oleadas por flancos).
- Estado de derribado con reanimación, torreta fija en la lanzadera, curación con bacta.
- Visor del casco con daños, francotirador droide, droides comando que flanquean, atardecer progresivo, radio con interferencias, récords compartidos.
