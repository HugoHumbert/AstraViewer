# Trou noir : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- `src/render/blackhole/` : lancer de rayons courbés (Schwarzschild, Rs = 1, `WORLD_PER_RS` = 0,25 unité de scène).
  Une sphère qui suit la caméra redessine **tout** le fond : rayons intégrés dans une sphère englobante, déviation
  faible analytique au-delà. Pour qu'il n'y ait pas de couture sur la limite de la sphère, un rayon qui y entre reçoit
  d'abord la déviation faible accumulée entre la caméra et le point d'entrée (oubliée au début : cassure de ~2° signalée
  par Hugo sur la nébuleuse). Le ciel est capturé dans une cubemap (`captureSky`) à chaque changement
  de fond (`Editor.backgroundChanged`). La capture ne doit contenir **que le ciel** : sinon les planètes d'une vue y restent figées
  et réapparaissent en disque fantôme qui ne suit pas la caméra (signalé par Hugo ; test e2e).
  En qualité haute (`skyLive`), le trou noir **calcule le ciel** dans la direction de chaque rayon dévié (`useLiveSky`,
  uniformes partagés `Sky.sharedUniforms`, `#include <sky>`) : la cubemap (2048 px pour 90°) pixellisait au zoom
  sur grand écran. Coût ≈ 10 ms/image à 1700×1460 sur RTX 5080 (la résolution dynamique prend le relais au-delà).
  En qualité moyenne et basse, la cubemap ne contient que le **fond diffus** (transmission de la poussière en
  alpha, `Sky.diffuseOnly`) et les **étoiles sont toujours calculées** dans la direction du rayon dévié, à la
  résolution de l'écran (`useSky(uniformes, live)`) : lues dans la capture puis agrandies, elles faisaient de
  grosses taches floues (signalé par Hugo le 2026-11-06 sur le service en ligne, son navigateur en qualité
  moyenne). Même coût que le ciel sans trou noir, qui calcule déjà ses étoiles à chaque pixel. Test e2e : part
  de la lumière concentrée sur un pixel, moyenne / haute > 0,75 (0,47 avant). Disque : profil de Shakura-Sunyaev, couleur par table du corps noir, Doppler
  et décalage gravitationnel réglables. Export 4K sans suréchantillonnage (coût du lancer de rayons).
  **Objets derrière le trou noir** (`lensTargets` : étoiles d'un système, planètes, étoiles et galaxies d'une vue ;
  avant, ils se dessinaient par-dessus, sans déformation, signalé par Hugo) : à chaque `tick`, ceux dont le centre
  est plus loin que le trou noir (vu de la caméra) passent sur le calque 1, hors du rendu normal ; dans
  `onBeforeRender` de la sphère du fond (comme le `Reflector` de three), ils sont rendus seuls, avec la caméra du
  rendu en cours (captures comprises), dans une image demi-flottante avec profondeur (`behindTarget`, 4096 px au
  plus). Le fond prolonge chaque rayon dévié jusqu'au plan de leur centre moyen et y lit l'image (profondeur écrite =
  opaque, cache le ciel ; halos ajoutés) : ombre, disque, images multiples, anneau d'Einstein. Le rayon dévié repart
  de la sortie de la sphère d'intégration, ou, s'il n'y est pas entré, de son point le plus proche du trou noir :
  partir de la caméra exagérait le décalage (image dédoublée et disque sombre à la limite de la sphère). Les
  lumières reçoivent le calque le temps de ce rendu. Décision par objet (un objet à cheval sur le plan est entier
  d'un côté). Les astéroïdes ne passent pas par la lentille.
- **Orientation du disque** : « Inclinaison » (`disk.tilt`) le penche dans l'image (autour de l'axe de visée),
  « Bascule » (`disk.pitch`, 2026-11-06, demandé par Hugo) le bascule vers la caméra autour de l'axe horizontal
  (`frame.rotation` = (bascule, 0, inclinaison), ordre XYZ) : on le voit plus ou moins de dessus **sans bouger la
  caméra**, donc avec le même fond (tourner autour avec la souris change aussi le ciel derrière). Fiches
  anciennes : bascule 0. « Rotation » renommé « Vitesse de rotation » : ce n'est que l'animation du disque sur
  lui-même, Hugo le prenait pour une orientation.
- **Masse** : libellé « Masse » seul (« 10^x soleils » retiré, demande d'Hugo) ; le curseur reste l'exposant, la
  valeur lisible s'affiche sous le libellé (`readout: 'solarMassLog10'`, `powerOfTen` de `src/ui/format.ts`) :
  « 3,2 sol », « 316 sol », puis « 10⁶ sol », « 4 × 10⁶ sol ». Seule, la masse ne change pas l'image (tout est
  proportionnel à Rs) : aide « ? » (voir interface.md).
- **Cercle net au bord de la sphère d'intégration** (signalé par Hugo le 2026-11-06 : « cercle extérieur de
  déformation net ») : rayons intégrés dedans, déviation analytique dehors, et les deux ne se rejoignaient pas
  (saut de 0,6 à 1° pile au bord, vu en simulation). Trois causes, trois corrections dans `blackhole.glsl` :
  (1) la déviation analytique était répartie le long du rayon comme (1/b)(1 + s/√(s²+b²)), pas comme la force
  intégrée (1,5 h² r / r⁵) : même total 2/b, autre répartition, donc l'entrée dans la sphère décalait ; c'est
  maintenant `bendTo(s, b)` = s(2s²+3b²) / (2b(s²+b²)^1,5), primitive exacte de cette force. (2) Le calcul
  analytique s'arrêtait au premier ordre : `secondOrder(b)` ajoute 15π/(16 b²) (~0,2° au bord), réparti comme
  le premier. (3) Fondu entre 75 % et 100 % du rayon de la sphère (paramètre d'impact du rayon d'origine) entre
  le résultat intégré et l'analytique pris depuis la caméra : raccord continu par construction. Test e2e :
  déplacer le bord (rayon 30 → 45) ne change presque rien (0,0021 contre 0,0098 avant). Le cercle intérieur que
  l'on croit voir en poussant la luminosité d'une capture n'est que le halo du bloom (paliers d'une image 8 bits,
  liserés colorés) : doux à l'écran, rien à corriger (essai d'un flou de bloom plus long : aucune différence).
- **Perturbations du disque** (2026-11-07, demande d'Hugo d'après une image de Gargantua vue de près) : un premier
  essai d'ondes circulaires (« comme à la surface de l'eau ») n'allait pas (l'angle ne servait à rien avec la
  source au centre, tout le disque était touché, et ça ne ressemblait pas à la référence). Maintenant :
  `disk.perturbation` (0 = lisse, inchangé), `perturbationSize` (grumeaux fins à grandes boursouflures),
  `perturbationExtent` (1 = tout le disque, sinon une région) et, seulement pour une région (`visibleIf` :
  curseurs masqués sinon ; le panneau se reconstruit quand un champ conditionnel change, `ControlsPanel.visibility`),
  `perturbationAngle` et `perturbationDistance` (0 = bord intérieur, 1 = bord extérieur). La région n'a pas de
  bord : cloche `bell` (pente nulle au centre et au bout) jusqu'à 1,6 fois sa largeur ; une rampe sur 40 % de la
  largeur laissait une frontière trop nette (signalé par Hugo). Vrai relief :
  `diskHeight(xz)`, bruit étiré le long de l'orbite qui tourne avec le gaz et s'épaissit vers l'extérieur ; chaque pas
  cherche la traversée de cette surface. Près du disque en relief : pas plafonnés à 0,25 Rs et contact affiné par
  dichotomie (sinon escaliers et traînées verticales en rasant le relief). `waveShading` : épaisseur apparente
  selon la pente, éclairage par le gaz intérieur (crêtes claires, creux sombres) et grain qui module densité et
  éclat (aspect granuleux, poussiéreux, pas une nappe lisse). Coût sur RTX 5080 (1000×650) : 2,3 ms par image
  contre 0,6 ms disque lisse ; à 0, tout le calcul est sauté. Depuis la passe du 2026-11-09 (voir
  [qualite.md](qualite.md)) : code du relief compilé seulement s'il sert (`DISK_RELIEF`), relief évalué une fois
  par pas, variante allégée en qualité basse (`RELIEF_LITE` : moins d'octaves, pas de 0,4 près du disque).
- **Ombre « laiteuse » vue de dessus** (revue visuelle du 2026-11-09) : venait des tirages du dé surexposés
  (luminosité, température et taille du disque au maximum ensemble : le bloom voilait l'ombre). Réglé par la plage du
  dé (`random`, voir [interface.md](interface.md)) ; avec le tirage le plus clair possible (luminosité 1,35,
  10 000 K, bascule 30 à 60°), le centre de l'ombre reste à 0 (sur 255).
- **Dé et disque éteint** (2026-11-09, choix d'Hugo) : sans disque, l'image n'est qu'une ombre sur les étoiles. Le
  dé l'éteignait une fois sur quatre (tirage commun des cases à cocher) ; `blackholeSpec.constrain` le rallume deux
  fois sur trois : environ une fois sur douze (test dans `tests/randomize.test.ts`).
- **Disque invisible sur mobile** (signalé par Hugo, 2026-11-20) : la table de couleurs du corps noir
  (`blackbodyLut`) était en flottants 32 bits interpolés ; sans `OES_texture_float_linear` (la plupart des
  téléphones), elle se lisait en noir. Passée en demi-flottants. Même règle pour la mise au point du panneau Photo
  (cible d'un texel, maintenant lue sans interpolation). Pas reproductible en émulation (carte graphique du PC) :
  à vérifier sur un vrai téléphone.
