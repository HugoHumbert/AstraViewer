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
  sur grand écran. Coût ≈ 10 ms/image à 1700×1460 sur RTX 5080 (la résolution dynamique prend le relais au-delà). Disque : profil de Shakura-Sunyaev, couleur par table du corps noir, Doppler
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
