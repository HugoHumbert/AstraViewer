# Planètes : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- `src/render/planet/` : shaders précalculés en textures équirectangulaires (`bake.ts`), atmosphère par diffusion
  Rayleigh/Mie (lancer de rayons), anneaux et ombre analytique des anneaux (`ringShadow.ts`).
  **Niveau de détail des textures** (demande d'Hugo, comme dans les jeux) : dans l'onglet Planètes, la largeur
  suit le diamètre de la planète à l'écran en pixels réels (`planetLodWidth` dans `quality.ts`, pure et testée :
  ≈ un texel par pixel au centre du disque, paliers puissances de 2 entre `planetMin` et `planetMax` du niveau
  d'affichage, 2048 / 4096 / 8192, plafonnés par l'export de la machine ; hystérésis : on monte dès qu'il faut,
  on ne redescend que sous 40 %). `PlanetEditor.updateLod` attend 0,4 s de caméra posée avant de recalculer ;
  rien pendant un glissement de curseur. Cadrage de départ en densité 2 : 4096 comme avant ; de près 8192 (net :
  vallées et crêtes fines), de loin 2048 puis 1024 (≈ 200 Mo de textures en 4096, une quinzaine en 1024). Les
  lunes suivent (leur largeur dépend de celle de la planète). Les vues gardent `planetTextureWidth` (taille dans
  le cadre). **Cran au-delà de 8192** (demande d'Hugo) : pas de 16384 (≈ 4 Go de cibles, risqué après le crash
  du pilote), mais un **relief fin calculé au rendu** (`DETAIL_HEADER` / `DETAIL_FRAGMENT` dans `ringShadow.ts`,
  comme les « detail maps » des jeux) : dès qu'un texel couvre plus de 1,2 pixel (`uDetailTexel` = 2π / largeur),
  relief sous la taille du texel (normale et léger grain de couleur), sol rugueux seulement, octaves d'au moins
  10 pixels. **Motif selon la nature du sol** (demande d'Hugo : trop homogène), reconnue à la couleur (linéaire) et à
  la pente de la carte des normales : végétation en touffes (creux sombres, zones sèches), sable en dunes (crêtes
  perpendiculaires à un axe fixe : un axe perpendiculaire à la position rendait `dot` constant, aucune dune), roche en
  arêtes, neige lisse ; force variable par région, moitié moindre sur les pentes raides (l'éclairage rasant y faisait
  des creux noirs). Premier essai 7× plus fort : aspect de moquette. Pour régler : afficher les poids
  (`vec3(rock, sand, veg)`) à la place de la couleur.
  **Précalcul seulement si besoin** : `PlanetObject.update` ne refait les textures que si leurs paramètres ou leur
  largeur changent (`bakeKey` : graine, type, relief, océans, sol, glace, lave, nuages, tempêtes, gaz, villes) ;
  atmosphère, anneaux, orientation et lunes se retouchent sans précalcul (avant : 4096 px à chaque curseur). Un
  précalcul fait ailleurs (export GLB) appelle `forgetBake`. Ombre portée (`castShadow`) seulement avec des anneaux,
  seuls à la recevoir (planète et lunes s'y projettent) : sinon une carte d'ombre 2048² rendue à chaque image.
  Répartition des terres (`terrain.north`, `terrain.equator`) : décalage **du niveau de la mer** par latitude (canal B
  de la cible de hauteur, `gSea` dans `surface.frag`) ; l'altitude reste comptée depuis le plus haut des deux niveaux,
  sinon les terres déplacées deviennent des sommets enneigés. Sans océan (seuil -10), l'altitude se compte depuis
  `LOWEST_SEA` (-0,46, le niveau d'un océan de 1 %) : sinon tout le sol passait en roche et neige (signalé par Hugo). Nuages par latitude (`clouds.equator`, `clouds.bands`),
  cyclones (`storms.*`, planètes telluriques seulement : domaine du bruit enroulé autour de centres, sens selon l'hémisphère, œil dégagé), calottes
  asymétriques (`ice.balance`), déformation du bord (`ice.edge`, demande d'Hugo : bord trop homogène ; grands lobes, découpe moyenne, frange fine qui morcelle le bord en plaques ; tracé unique dans `glsl/caps.glsl`, inclus par `height.frag` et `surface.frag`) ; chaque calotte (de 0 à 2 avec le déséquilibre) est mesurée depuis son pôle sur toute la sphère : au-delà de 1 elle déborde sur l'autre hémisphère (autrefois plafonnée par hémisphère : coupure droite à l'équateur, signalée par Hugo) ; entre 0,8 et 1, chaque calotte déborde de 0,4 de plus (`frozen`) : à 1, monde entièrement gelé (avant, une bande de terre restait à l'équateur, signalée par Hugo). Géantes gazeuses : **ni couche de nuages ni cyclones** (les bandes sont les nuages) ;
  rubrique `gasStorms` (nombre, grande tempête et **sa position** `greatLatitude` / `greatLongitude`, taille, allongement,
  tourbillon, latitude des autres, couleur, intensité ; vérifié sur la carte à plat : haut = nord). Pour juger une répartition : regarder la carte à plat (`baker.toCanvas`), pas la sphère.
  Villes : couche `cities` (RGB couleur, A intensité) calculée sur les terres basses habitables ; allumées **seulement
  la nuit** dans le matériau (`addRingShadow(..., cities)`, coordonnée `vCityUv` propre : `vMapUv` n'existe pas avant
  la première texture) ; dans le GLB, coque séparée `lumieres_nuit`. **Nuages de nuit** (signalé par Hugo : invisibles la nuit) : faible clair de ciel bleuté et lueur des villes situées dessous (`addRingShadow(..., 'clouds')`, carte des villes lue au niveau de détail 4 au point du sol sous le nuage, `uCloudTurn` = rotation de la couche des nuages). De jour, emprise urbaine continue (`urbanArea`,
  mêmes régions et métropoles que les lumières) mêlée à la couleur du sol (`cities.day`, `cities.dayColor`).
  **Croissance des villes** (demande d'Hugo : 0,01 semait déjà une dizaine de villes) : 96 sites tirés sur la sphère
  (`citySites` dans `bake.ts`, uniforme `uCitySites`), dans leur ordre de naissance ; le shader ne garde que ceux sur
  une terre basse hors des calottes (hauteur relue au site) ; la k-ième ville habitable naît à 0,5·(k/30)^1,4
  (deux à 0,005, une dizaine vers 0,1), puis son rayon grandit avec l'urbanisation, jusqu'à couvrir les continents à 1
  (les reliefs deviennent habitables aussi) ; villages épars hors des agglomérations (`rural`, croît comme u²).
  Curseur **Métropoles** (`cities.metro`, demande d'Hugo : centres trop intenses) : taille et éclat des cœurs denses
  (`gCityCore`) et des grandes taches (`metro`). **Marque de jour graduée** (Hugo, 2026-11-12 : elle était tout
  ou rien) : elle suit la densité de nuit (cœurs, métropoles, région en fondu vers son bord, lumières elles-mêmes) ;
  très dense = très marqué, périphérie et villages = un peu. **Marque de jour à 1** : emprise continue (toute la région) qui
  couvre entièrement le sol ; nuances fortes (quartiers, avenues, motif des lumières) même en noir.
  **Villes de près** (demande d'Hugo : floues au zoom) : `CITY_FINE` / `cityFine` (`ringShadow.ts`), au rendu,
  sous les motifs précalculés : quartiers de Voronoï (`CITY_DISTRICT` = 0,008 rad) ayant chacun sa trame de rues
  orientée au hasard, courbée dans les vieux quartiers (`bend`), avenues toutes les quatre rues, îlots de teinte
  propre (parcs), parcelles ; de nuit, la même trame (rues éclairées par tronçons, îlots plus ou moins allumés),
  multiplicateur `gCityNight` de l'émission. Chaque niveau n'apparaît qu'au-delà de 6 à 12 pixels (`cityVis`) et
  garde la moyenne : de loin, rien ne change. Emprise de jour dans l'alpha de la carte de rugosité (`s.urban`,
  +3 ms de précalcul en 4096). Lumières lues en un point décalé d'un bruit d'un texel (`gCityJitter`) : le bord
  des villes faisait des marches d'escalier. Essais refusés en route : bord des quartiers en avenues (pavage de
  cellules), trame droite partout (carrelage).
  **Plan des rues** (`cities.pattern`, demande d'Hugo : « seulement des carrés ») : quadrillage (l'ancien, par
  défaut : planètes enregistrées inchangées), hexagones, concentrique (anneaux autour du centre de chaque quartier,
  rues rayonnantes de plus en plus nombreuses vers l'extérieur, place ronde au centre), organique (îlots de
  Voronoï, distance exacte au bord en deux passes), mélange (un plan tiré par quartier). `cityCell` (`ringShadow.ts`)
  sert aux trois échelles (avenues = même plan à 4 mailles, rues, parcelles au tiers) ; rang dans `CITY_PATTERNS`
  (`shared/planet.ts`) = uniforme `uCityPattern`. Rendu seulement, hors précalcul ; masqué sur une géante gazeuse.
  **Taille du maillage** (`cities.blockSize`, ×1 par défaut, 0,3 à 3 ; `uCityScale` multiplie `CITY_DISTRICT`, donc
  quartiers, rues et parcelles ensemble). Avenues d'au moins ≈ 1 pixel de large (`aveE`) et plus contrastées
  (signalé par Hugo : presque invisibles selon l'écran) : elles apparaissent à 6 pixels d'écartement, où leur
  largeur d'origine ne faisait qu'un tiers de pixel.
  **Villes flottantes** des géantes gazeuses (`floatingCities`) : mêmes sites sans test de terrain (pas près des
  pôles), une soixantaine au plus, chacune une « lanterne » : amas compact de points lumineux nets, contour
  irrégulier (deux quartiers satellites), cœur et halo de lumière diffusée par les nuages ; profondeur propre à
  chaque ville (une ville profonde est floue, terne, à halo large) ; taille et éclat selon `metro`. Essais refusés
  par Hugo : amas reliés par des ponts en pointillés, puis traînées étirées le long des bandes ; sur les lanternes,
  traits entre villes voisines puis passerelles entre les points d'une ville, refusés aussi (pas de traits). Rubrique intitulée « Villes flottantes » sur une géante gazeuse (`altLabel` d'un groupe, traduit par `planet.cities.floating`). **Marque de jour** aussi (demande d'Hugo, comme
  les villes telluriques ; avant, curseur masqué) : **villes en flocons** (demande d'Hugo : réseau d'îlots géométriques, croissance fractale « comme un flocon de neige ») : `glsl/flake.glsl`, partagé par le précalcul et l'affichage. Grille hexagonale fixe par ville (pas `S` tiré du rayon final : elle ne glisse pas quand le curseur bouge) ; chaque îlot hexagonal a un ordre de naissance (`flakeBirth` : cœur, six bras, branches parallèles aux bras voisins, espacées de 2 ou 3, plus longues au milieu) et apparaît puis grossit quand la croissance `L` le dépasse. Précalcul : emprise douce des flocons (`flakeFootprint`, alpha de la carte de rugosité) pour la vue de loin ; affichage (`CITY_DETAIL`, `ringShadow.ts`, sites et croissance recopiés dans `uFlake*`) : îlots nets, plateformes sur une grille fine dans chaque îlot (pont plus sombre entre elles, opaque), texture des villes telluriques par-dessus (quartiers, avenues, bourgs). Irrégularités (demande d'Hugo : évoquer un flocon, pas un flocon parfait) : bras de longueurs inégales (`flakeArm`), branches de longueurs propres ou absentes (`flakeTwig`), quelques îlots absents. **Îlots alignés à espacement constant** (demande d'Hugo : ni distance au hasard, ni désalignement) : au cœur, hexagones jointifs (maillage étanche, grande plate-forme qui s'élargit avec la ville, rayon `coreR`) ; sur les bras, passe constante (taille 0,38 pour un pas de 1). **Ombres portées** des îlots sur les nuages (de près, `uSunLocal` = soleil dans le repère de la surface, recalculé à chaque image) : second appel à `flakeIslands` au point décalé vers le soleil (0,0007 rad / hauteur du soleil, bornée), ombre de 50 % atténuée au crépuscule ; refusées au premier essai (taches floues), acceptées une fois les îlots nets et alignés. Essais refusés : bras courbés, centres décalés, îlots déformés, tailles décroissantes vers les pointes (espacement inégal). **Lumières de nuit** de la même forme (`floatingCities` appelle `flakeCover`) : îlots semés de points lumineux, cœur et halo ; floues pour une ville profonde. Pas de villes de jour dans le GLB. Essais refusés : reflets métalliques, cellules de Voronoï (pavage), îlots libres sur une grille de cube (pas de forme d'ensemble). Pièges : une condition sur l'emprise autour du calcul faisait un pointillé sur le bord (condition uniforme seulement) ; pour juger un éclairage dans un script, déplacer aussi `viewer.sun.position`, pas seulement `sunDir`; le dé n'en met qu'une fois sur quatre environ (`constrain`).
  **Tectonique des plaques** (demande d'Hugo : continents « logiques », qui s'emboîtent) : `terrain.tectonics`
  (0 = continents libres d'avant, 1 = plaques ; planète enregistrée sans le champ → 0 par `migrate`, nouvelle → 1 ;
  lunes à 0) et `terrain.plates` (4 à 20). `tectonicPlates` (`shared/tectonics.ts`, pur et testé) : centres bien
  répartis, rotations au hasard, les premières plaques d'un ordre fixe sont continentales selon la part de terres
  (1,1 × (1 − niveau des océans)) : changer le niveau ajoute ou retire des continents sans redistribuer. Dans
  `height.frag` (`tectonicHeight`) : plaque du centre le plus proche (direction déformée par un bruit à deux échelles),
  distance à la frontière, vitesse de rapprochement ; collision continent-continent = grande chaîne, continent-océan
  = cordillère côtière + fosse, océan-océan = arc d'îles + fosse, écartement de deux continents = rift qui s'ouvre en
  mer étroite aux côtes qui se répondent, sinon dorsale ; croûte modulée par un bruit (mers intérieures, marges
  passives) et bruit des continents pour le détail. Relief de frontière (`boundaryRelief`) fonction de la distance **signée** (même côté choisi par les deux plaques) :
  avant, cordillère d'un côté et fosse de l'autre faisaient une marche nette le long des frontières, avec un
  liseré d'ombre (signalé par Hugo) ; près des jonctions de trois plaques, les deux frontières se mêlent ; le rift
  s'efface quand l'écartement tend vers 0 ; la croûte voisine (continent ou océan) se mêle aussi près des jonctions. Pour chercher une marche : relire la cible de hauteur et marquer les
  sauts de pente d'un pixel (> 0,1). Calculé au précalcul seulement.
  **Érosion** (`terrain.erosion`, défaut 0,3 ; lunes à 0 ; demande d'Hugo : chaînes lisses et courbées, comme
  peignées) : dans `height.frag`, pente générale du relief grossier (`terrainHeight` à 4 octaves en trois points),
  puis ravines (`gullies`, bruit de Gabor-Voronoï 3D : ondes le long de la courbe de niveau) dont chaque octave
  suit la pente déjà creusée (vallées en arbre, éperons) ; profondeur ∝ pente (sinon invisible sur les grandes
  chaînes), nulle en plaine ; presque nulle sous les calottes (`capAmount`, même tracé que `iceAmount`, bord
  élargi ; avis d'Hugo : ravines laides sur la glace), où la carte des normales est aussi aplatie à 10 % (dômes
  de glace lisses, seuls les grands reliefs percent) et les cratères effacés (relief et couleurs) ; octaves limitées par la résolution (`uErosionOctaves`, cellule ≥ 3 texels). Précalcul
  4096 : 18 → 50 ms sur RTX 5080.
  **Lave** (demande d'Hugo, « comme les villes ») : volcans nés un à un sur 48 sites (`sphereSites` dans `bake.ts`,
  uniforme `uVolcanoSites`), seulement ceux qui tombent sur une terre émergée ; le k-ième naît à 0,5·(k/20)^1,3 (un
  dès le début, une vingtaine vers 0,5), sites bien espacés (`volcanoSites` : le meilleur de 20 tirages) pour que deux
  volcans ne se superposent jamais. Même réseau de fissures que la lave des plaines (motif unique, rien qui se
  chevauche) : autour du volcan, champ de fissures dont le rayon grandit avec le curseur ; au cœur, fissures élargies
  en petit lac de lave à plaques de croûte, (`lavaMask`). **Deux tailles de maillage** partout (demande d'Hugo : plus crédible) : un second réseau plus fin
  double les fissures, et s'élargit autour du cœur d'un volcan (coulées resserrées). Curseur **Volcans**
  (`lava.volcanoes`, comme Métropoles) : rythme des naissances (`pace` = 40 × volcans, une vingtaine à 0,5 de lave
  avec 0,5) ; à 0, aucun volcan et les fissures des plaines dès le début du curseur (la lave d'avant), elles
  n'arrivent qu'à partir de 0,35 avec Volcans ≥ 0,5. Essai refusé : caldeira et coulées rayonnantes (motif à part, confus). Les fissures ne gagnent toute la planète
  qu'entre 0,35 et 0,85 ; mers de lave au-delà de 0,75 (inchangé). Avant, un seuil sur un bruit fissurait toutes les
  plaines dès les petites valeurs.
  **Neige des sommets** : limite progressive découpée à deux échelles, et ôtée des pentes raides (`terrainSlope`,
  pente mesurée sur 0,25° quelle que soit la résolution ; `SNOW_SLOPE_*`) : roche à nu sur les versants, neige sur
  les crêtes et replats. Avant, les plateaux des chaînes faisaient de grandes taches blanches au bord franc.
  Cratères : signal dans le canal A de la cible de
  hauteur (`gCrater`), fond assombri et rebord éclairci ; `terrain.craterSize`. Le bourrelet (`craterField`) s'éteint entre 1,45
  et 1,8 rayon : coupé net à 1,4, il laissait un fin cercle sombre autour des cratères (signalé par Hugo sur Ikaari). Anneaux : 1 à 4 ceintures
  (`ringBelts`), un maillage par ceinture, atlas de texture à rangées de 32 px (mipmaps sans mélange), ombre
  analytique bouclant sur les ceintures ; `tiltSpread` = fantaisie (vrais anneaux dans un seul plan). **Orientation** : inclinaison `tilt` (autour de z) puis
  direction de l'inclinaison `azimuth` (demande d'Hugo, 0-360°, autour de la verticale : 90° = pôle nord vers la
  caméra ; défaut 0 = l'ancien axe), groupe `tilt` en Euler XYZ (`(0, azimuth, tilt)`), recopié dans le GLB.
  **Lunes** (`shared/moons.ts`, logique pure testée) : `params.moons` est une **liste** (donnée `extra` de la
  spécification, hors curseurs et hors schéma de l'IA) de `{ name, distance, orbit, spin, params }` ; `params` est
  une fiche de planète validée par la même spécification (une lune n'a pas de lunes). **Taille à l'écran = vrais
  rayons** (`moonRatio` = rayon de la lune / rayon de la planète, au plus 1) : agrandir la planète rapetisse ses
  lunes (demande d'Hugo) ; le curseur « Rayon (km) » d'une lune est le `radiusKm` de sa fiche, hors clé de cache des
  textures. Ancien champ `size` (rapport des diamètres = rapport des rayons) converti. `newMoon` : désert gris-beige
  criblé de cratères, taille lunaire, au-delà des anneaux et des autres lunes, côtés alternés. Au dé, la première
  lune est 1,35 à 1,7 fois plus loin que `newMoon` ne la place (≈ 4 à 5 rayons au lieu de 3 : elle faisait à
  l'étroit, signalé par Hugo le 2026-12-03 ; la caméra recule d'autant, la planète paraît plus petite). `moonPlacement` :
  orbite sur le plan de l'équateur (0° = à droite, 90° = derrière), jamais dans la planète. Ancien format (groupe de
  curseurs, éphémère) converti par `migrateMoonGroup`. Rendu : une `PlanetObject` par lune, enfant du groupe
  d'inclinaison, précalculée selon sa taille et **pas recalculée si sa fiche ne change pas** (`key`) ;
  `pickMoon` (rayon/sphère, une lune cachée par la planète n'est pas prise). Interface : section « Lunes » des
  réglages (`src/ui/moonsPanel.ts`, section `extra` de `ControlsPanel`, curseurs `rangeRow`) ; une section `extra` reçoit la fiche **même** du panneau, pas une copie (une copie restait figée : anneaux cochés puis « Ajouter une lune » les décochait, signalé par Hugo) ; « Modifier » ou clic
  sur la lune dans la vue → `Children.open('moon', i)` : boîte `choose` (enregistrer la planète / continuer / annuler), puis l'onglet
  Planètes affiche la lune (bandeau `#moon-banner`, « ← Retour ») ; la planète attend dans `Children.current` et reprend la
  lune au retour (`Children.close`). Enregistrer pendant l'édition d'une lune = retour puis enregistrement de la planète.
  Quitter autrement (bibliothèque, nouveau, import) passe par `confirmDiscard`, qui compte la planète en attente.
  **Lunes par prompt** (signalé par Hugo : « avec une lune » n'en donnait pas) : l'IA ne voit pas les fiches des
  lunes, seulement un résumé (`Current moons` : nom, aspect `style`, rayon) et répond un champ `moons`
  (`action` keep / set, liste complète nom + aspect parmi `MOON_STYLES` + rayon). `requestedMoons` (`server/llm.ts`)
  n'applique « set » que si la demande parle de lunes (`MOON_WORDS`, les petits modèles répondaient « set » sans
  raison) et vide la liste sur « sans lune », « retire les lunes » (`NO_MOON_WORDS`, gardaient la liste) ;
  `moonsFromRequest` (`shared/moons.ts`) garde entière une lune de même nom dont l'aspect et le rayon ne changent pas
  (retouches manuelles comprises), refait la fiche sinon (même place, même graine), place les nouvelles comme « Ajouter ».
  Consigne « compte exactement » : sans elle, « avec une lune » en donnait deux (qwen3:8b).
  **Noms** (demande d'Hugo) : `NAME_RULE`, nom propre d'un seul mot si possible (inventé, langue étrangère ou
  désignation de catalogue), jamais une description ; pas de nom inventé en exemple : le modèle le recopiait.
  Lunes nommées d'après la planète et un numéro romain (`moonName` : « Veyra I », « Veyra II » ; « Lune I » tant que la
  planète a le nom par défaut), par prompt comme avec « Ajouter », sauf une lune que l'utilisateur nomme.
  Distances rapprochées pour le cadrage ; l'éditeur recule la caméra quand une lune apparaît. GLB : nœuds `lune_N`.
  **Atmosphère et objets devant** : caméra hors de la coque, face avant avec test de profondeur (une lune ou une
  planète placée devant masque l'atmosphère) ; caméra dans la coque, face arrière sans test (`onBeforeRender`).
  Avant, l'atmosphère se dessinait toujours par-dessus.
  **Repère de la carte des normales** (signalé par Hugo : éclairage incohérent aux pôles) : three.js déduit
  l'orientation des dérivées des UV et ramène les deux axes à la longueur du plus long ; sur l'équirectangulaire,
  pente est-ouest divisée par deux à l'équateur, pente nord-sud effacée près des pôles (relief peigné). Remplacé
  par de vrais axes est / nord unitaires calculés par sommet d'après la longitude (`FRAME_VERTEX`, `ringShadow.ts`).
  **Nuages en couches** (demande d'Hugo : volume, réalisme ; référence : Star Citizen) : étape 1 + 2 faite, le
  volumétrique (étape 3) viendra en option à activer, jamais par défaut. Trois sphères (`cloudLayerMaterial`,
  `CLOUD_LAYER` 0 nuages à 1,006, 1 sommets des nuages épais un peu plus haut selon `clouds.thickness`, seuls
  les cœurs denses, 2 voiles d'altitude `cirrus` à 1,013, carte `cirrus` précalculée à demi-largeur, sortie 6
  de `surface.frag`) ; les deux dernières sont enfants de la première (même rotation). Opacité par défaut 0,7 (avis d'Hugo : plus beau que 0,9). Éclairage (`CLOUD_SHADE`) :
  relief tiré de la pente de la densité (sur six texels : plus fin, motif craquelé) et d'un bruit « gonflé »
  calculé au rendu (valeur absolue adoucie : un pli vif faisait des fissures ; octaves d'au moins 16 pixels :
  plus fin, une croûte de neige), pente obtenue par les dérivées d'écran dans le plan tangent ; ombre propre
  (densité rencontrée vers le soleil, longue au soleil rasant) ; ombre des voiles sur les couches basses ;
  contre-jour (Henyey-Greenstein dans les parties fines) ; bord effiloché de près, seulement dans les parties
  fines (au cœur, la mer transparaissait en grain). Ombres des nuages et des voiles sur le sol
  (`GROUND_CLOUD_SHADOW`, `clouds.shadows`). Couchant : lumière directe rougie près de la ligne jour / nuit
  (`sunsetTint`, `uSunset` selon la densité de l'atmosphère), sol et nuages. `gLight` (en-tête commun) porte
  ces facteurs jusqu'à la lumière directionnelle. Planète enregistrée sans `clouds.cirrus` → 0 (`migrate`).
  Coût en rendu logiciel, planète plein écran : 98 → 115 ms. GLB : coque `voiles_altitude` en plus.
  **Nuages volumétriques** (`clouds.volumetric`, **expérimental** : Hugo les juge encore moins beaux que les
  couches, gardés en option marquée « (expérimental) » avec une note ; case décochée par défaut, jamais tirée par le dé ni proposée
  par l'IA sans demande ; première passe) : `CloudVolume` (`src/render/planet/cloudVolume.ts`), sphère englobante
  1,03 enfant de la couche des nuages, lancer de rayons dans la coque 1,003 → 1,008 + 0,012 × épaisseur (20 à 48
  pas, décalage par pixel). Densité : couverture de la carte des nuages (les faibles valeurs ne font pas de voile),
  sommet de colonne selon la couverture et des « tours » (bruit à deux échelles), bourgeons (bruit 3D à trois
  échelles) qui érodent le haut et les bords, jamais le cœur ; octaves effacées sous six pixels (`octave`, de loin
  une croûte). Lumière : 4 pas vers le soleil, diffusion multiple en trois octaves, contre-jour, ciel, ombre de
  la planète et des anneaux, couchant, villes et clair de ciel la nuit ; couleur prémultipliée. Remplace les
  couches basses (matériau de la couche masqué, elle porte toujours les voiles). Caméra dans la coque : face
  arrière sans test de profondeur. Précompilé en arrière-plan (`PlanetEditor.warmUp`, `warmUpVolume` ; `main.ts`
  appelle aussi le `warmUp` de l'onglet affiché). Coût en rendu logiciel, planète plein écran : 126 → 144-192 ms.
  Deuxième réglage après l'avis d'Hugo (« semblent solides », référence Star Citizen ; bord de la planète très
  lumineux) : densité 1100 → 600 (la lumière pénètre), sommet bosselé partout par les bourgeons (choux-fleurs,
  sans percer les nappes), jusqu'à cinq octaves fines de près, deux dans les pas vers le soleil (ombres des
  bourgeons), contre-jour plus modéré, brume (`uAerial` = 4 × densité de l'atmosphère, comptée depuis l'entrée
  dans l'air `uAtmTop` : comptée depuis la caméra, les nuages disparaissaient vus de l'espace). Le bord éblouissant
  venait des rayons rasants qui traversent toute la coque (longues cordes). Pistes : rendu à demi-résolution.
  **Lumière du ciel** sur le sol (`uSkyFill`, couleur de l'atmosphère × 0,14 × densité, côté jour seulement) : sous
  un soleil bas, les pentes à l'ombre étaient noires (lumière ambiante 0,015) ; elles sont bleutées comme sur Terre.
  **Soleil couché** (`sunAbove`, signalé par Hugo : reliefs éclairés sur la face de nuit) : la lumière directe
  s'éteint au-delà de la ligne jour / nuit d'après la normale de la sphère (la carte des normales inclinait les
  pentes vers le soleil même en pleine nuit) ; les sommets tout près de la ligne gardent un peu de lumière.
  **Atmosphère et anneaux** (signalé par Hugo) : l'atmosphère reçoit l'ombre des anneaux et atténue la part d'elle-même
  située derrière un anneau (`ringTransmit` dans `RING_GLSL`, `ringShadow.ts`, partagé avec la surface) ; les anneaux
  sont dessinés **avant** elle (ordre 2, atmosphère 3) : un anneau derrière la planète reste sous le halo. Avant,
  l'ombre des anneaux disparaissait sous une atmosphère dense et l'anneau du fond coupait le halo.
- **Forêts** (demande d'Hugo, 2026-11-12) : couleur `land.forest` (vert sombre `#1e3518` par défaut) et curseur
  `land.forests` (étendue, 0,5 par défaut) dans « Couleurs du sol ». Massifs (bruit à l'échelle 9) dans les plaines
  humides seulement (`wet` du motif d'humidité, nulles dès les plateaux) ; l'étendue abaisse le seuil du motif (0,25 :
  quelques massifs, 0,5 : une Terre, 1 : presque toutes les plaines humides). Planètes enregistrées avant et lunes :
  `forests` = 0 (une planète extraterrestre ne verdit pas toute seule). Pour juger : carte à plat sans nuages.
  Pendant un glissement de curseur (textures réduites, `planetDraft`), le relief fin reste réglé sur la largeur du
  rendu complet (`PlanetObject.update(p, width, detailWidth)`) : réglé sur les textures réduites, il s'allumait
  partout (touffes très visibles sur les forêts) et s'éteignait au relâchement (signalé par Hugo).
- **Pinceau et gomme** (demande d'Hugo, 2026-11-20 ; étape 1 : villes, forêts, glace ; ensuite le relief, puis
  zones arides, lave, cratères, géantes gazeuses ; pas les nuages pour l'instant). **Décisions d'Hugo** : la
  peinture est une couche **par-dessus** le curseur (le pinceau force la présence, la gomme l'absence) ; **le
  curseur de l'objet ne bouge pas** quand on peint (sinon des villes apparaîtraient ailleurs) ; part peinte affichée
  sous le curseur (« Retouches : +X % / −Y % », œil pour masquer sans effacer, × pour effacer) ; **clic droit =
  gomme** ; un doigt ne peint **qu'en mode peinture**, mode très visible ; villes peintes en mer = villes flottantes ;
  plafond élevé, au-delà les plus anciens coups sont regroupés automatiquement (message).
  Données (`shared/paint.ts`, pur et testé) : `params.paint` = `{ strokes, base, hidden }`, donnée **cachée** de la
  spécification (`ObjectSpec.data` : jamais envoyée à l'IA, `visibleParams`, gardée par un prompt, vide après le dé).
  Coup = couche, gomme, rayon (radians), force, points en base64 (deux entiers de 16 bits au centième de degré, 4
  octets par point). Plafonds : 30 000 points, 3 000 coups, 4 000 points par coup (un coup plus long en fait deux).
  `consolidate` : à 90 % du plafond, les plus anciens coups jusqu'à la moitié passent dans l'image de base de leur
  couche (1024 × 512, octets par plages, base64 ; même rendu à la quantification près, testé). Valeur d'une couche :
  -1 (gommé) à 1 (peint) ; un coup mène vers sa cible selon sa couverture (max des touches, pas d'accumulation où
  le tracé se recoupe ; le dernier coup l'emporte). `paintSignature` : empreinte du contenu (carte pas refaite pour
  une copie). Champ `paint` d'un `Field` (`cities.amount`, `land.forests`, `ice.caps`) = icône pinceau du curseur.
  Rendu : `PaintMask` (`src/render/planet/paintMask.ts`) : carte 2048 × 1024 par couche sur le processeur
  (`PaintRaster`, touches sur la sphère, bord adouci sur le dernier tiers du rayon), une texture RGBA (R villes, G
  forêts, B glace, A libre pour le relief), allouée seulement si la planète est retouchée ; le coup en cours se
  peint segment par segment et la planète est recalculée en textures réduites à chaque image (`repaint`), puis en
  entier au relâchement. Dans `surface.frag`, `paintAt` (hors branche, `textureLod`) : carte lue en un point déplacé
  par un bruit (≈ 0,035 rad : baies et caps quelle que soit la taille du pinceau ; sans lui, une forme de pilule)
  puis seuil déplacé par un second bruit ; `gPaint`. Villes : `cityRegions` = max(curseur × (1 − gomme), peint),
  peintes même en mer (plateformes mates), pas sous la glace ni la lave, avec des quartiers denses par endroits
  (`gCityCore`, sinon un semis clairsemé de jour) ; carte des villes allouée dès qu'il y a des villes peintes
  (`PlanetObject.hasCities`). Forêts : gomme sur celles du curseur, forêts peintes partout sur les terres (même en
  altitude, la neige vient dessus). Glace : `paintedIce` (couleur, villes, normales aplaties) ; le relief sous une
  calotte gommée reste lisse (érosion faite avant). Exports (PNG, GLB) : même précalcul (`bakeFor`).
  Interface (`src/app/paint.ts`) : icône pinceau au survol de la ligne (visible sur écran tactile), mode avec bordure
  jaune par-dessus le rendu, barre flottante (couche, Pinceau / Gomme, taille, Terminé, aide ; compacte sur
  téléphone), cercle du pinceau qui suit le relief (rouge pour la gomme) ; rotation arrêtée et nuages masqués (avec
  leurs ombres) le temps du mode ; à côté de la planète, la caméra tourne ; deux doigts : coup abandonné, la caméra
  tourne et zoome ; Ctrl + molette, `[` `]` (taille mémorisée, échelle logarithmique) ; Échap ou Terminé. Écoute en
  capture sur `#viewport` (avant OrbitControls et le clic sur une lune). Chaque coup passe par `setObject` (fiche
  validée, réglages à jour) puis `undo.commit` : une étape d'annulation par coup. Mode arrêté en changeant d'onglet
  ou si la planète devient gazeuse (décidé d'après la fiche : le rendu a une image de retard).
  **Retours d'Hugo (2026-11-20)** : **clic molette = tourner la vue** en mode peinture (`mouseButtons.MIDDLE`,
  rétabli en sortant) ; formes du pinceau (rond, doux, carré) essayées puis **retirées** (Hugo : « ne change pas
  grand-chose » : le bord bruité du shader efface la différence). Clics sur la barre du pinceau : ne peignent
  plus la planète dessous (seuls les clics sur le canvas comptent). Bugs
  corrigés : pendant le tracé il ne restait que l'océan (`repaint` précalculait à la largeur réduite, nouvelles
  cibles, mais les matériaux gardaient les anciennes, libérées : il passe maintenant par `update`) ; bouton du
  pinceau décalé (la classe `icon` lui donnait 16 px, celle de l'icône).
  **Zoom à deux doigts** (signalé par Hugo sur son téléphone) : le premier doigt, gardé par le pinceau, n'arrivait
  pas à la caméra, qui ne voyait que le second (pas de pincement possible). En mode peinture, les doigts vont
  aussi à la caméra, réglée pour ne rien faire à un doigt (`touches.ONE` nul) et zoomer / tourner à deux
  (`DOLLY_ROTATE`) ; le deuxième doigt abandonne le coup en cours. Réglages rétablis en sortant.
- **Transition autour des calottes** (demande d'Hugo, 2026-11-12 : passage aux pôles trop brutal) : curseur
  `ice.transition` (0,5 par défaut ; planètes enregistrées avant : 0, bord franc). Bande centrée sur le bord
  (`capApproach`, largeur `CAP_FADE_WIDTH` × transition, dans `caps.glsl`) : la glace y devient un motif seuillé au
  lieu du bord net d'`iceAt` ; sur terre, sol pâli et terne (toundra) puis névés, sur les hauteurs d'abord ; en
  mer, eau pâlie et banquise en plaques (deux échelles), glace un peu grise loin de la calotte. Premier essai avec
  la bande seulement à l'extérieur : la calotte grandissait avec le curseur ; glaçons trop fins : de la poussière.
  **Dégradé de couleur** (Hugo : « pas seulement des patchs de blanc ») : `capGradient`, plus large que la bande des
  plaques (de -1,8 à +1 largeur) : le sol se désature et pâlit vers la glace, l'eau tend vers la couleur de la glace
  (pas vers son propre gris : l'eau profonde est si sombre qu'elle devenait plus foncée). Les plaques viennent dessus.
