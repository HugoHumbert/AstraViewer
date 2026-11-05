# Panneaux Photo et Lumière : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- **Panneau « Photo »** (demande d'Hugo : réglages de photographie classique ; à côté de « Lumière », dans
  `.stage-panels`, au-dessus de l'assombrissement du cadre des vues, `src/ui/photoPanel.ts`, réglages
  `astra.photo` communs à tous les onglets, validés par `photoSettings`, logique pure et testée dans
  `shared/photo.ts`). **Dans une vue, au choix** (case « Propres à cette vue », demande d'Hugo) : réglages
  enregistrés avec la vue dans `scene.photo` (validés par le serveur avec la fiche ; absents = réglages
  communs ; gardés par les prompts, `viewCompose.ts`) ; les curseurs et l'outil de déplacement renvoient leur
  copie de la fiche, `keepViewPhoto` (`main.ts`) y remet ceux de la vue ; `PhotoPanel.syncView` à chaque
  fiche de vue chargée. Repère du point de netteté **déplaçable à la souris** (demande d'Hugo), en plus de
  « Choisir ». Réglages : focale (plein format, capteur de
  24 mm de haut ; « Auto » = champ de vision de l'onglet, `Viewer.applyLens`, `baseFov` par mode de caméra ; pas
  dans les vues, qui ont leur champ de vision), profondeur de champ (ouverture f/1 à f/22 par tiers, mise au point
  automatique sur un point choisi d'un clic, `focusPoint`, ou manuelle en mètres ; lamelles : flou rond ou
  polygonal), balance des blancs (K, sens d'un appareil : bas = plus froid), vignetage (cos⁴), aberration
  chromatique, grain, halo (force du bloom). **Échelle** : 1 unité = 1 m (`SCENE_UNIT_MM`), une planète est une
  maquette de 2 m ; à l'échelle réelle aucun flou ne serait visible. Flou borné à 3 % de la hauteur (`MAX_COC`).
  Rendu : `DofPass` (`src/render/photo/DofPass.ts`) juste après le `RenderPass`, dont elle lit la profondeur (cibles
  du composer avec `depthTexture` flottante, `sceneTarget` ; avec le MSAA, three la résout) : cercle de flou d'après
  l'optique mince (même formule que `cocPixels`), réduction à demi-résolution (au plus 1440 lignes : exports 4K
  supportables), rassemblement en anneaux (« scatter as gather » : le fond ne s'étale pas sur un pixel plus net, le
  premier plan s'étale sur tout ; un point brillant devient un disque, énergie conservée), filtre en tente,
  recomposition (nette sous un pixel de travail). Filet NaN repris dans ses shaders (avant le `SanitizeShader`).
  Mise au point automatique sur le GPU (`FocusTracker`, cible 1×1 : objet le plus proche dans 5×5 points autour du
  point visé, inverse de la distance lissé, pas de relecture) ; les captures lisent celle de l'affichage (même
  netteté). Anneaux du noyau selon la qualité (4 / 6 / 8). `LensShader` après le bloom, avant le tone mapping ;
  passe coupée quand neutre. Vignettes de la bibliothèque sans effets (`capture(…, photo = false)`). Coût en rendu
  logiciel (1000×650) : +6 ms pour le flou, +4 ms pour l'objectif, sur 52. **Doublures de profondeur**
  (`src/render/depthProxy.ts`) : ce qui est transparent n'écrit pas de profondeur et serait flou comme le fond ;
  maillages qui n'écrivent que la profondeur, dessinés après tout (ordre 50) : atmosphère (sphère à 35 % de son
  épaisseur), anneaux (même texture, `alphaTest`), disque d'une galaxie, ombre (sphère de 4 Rs) et disque d'un trou
  noir (une doublure couvrant tout le disque laissait nettes les étoiles du fond autour). Hors de l'image des objets
  derrière un trou noir (calque 31 dans `setLayer` : une atmosphère y deviendrait opaque). Choix du point : écouteur
  `pointerdown` sur la fenêtre en phase de capture (ni caméra, ni ouverture d'une lune, ni outil de déplacement).
  Rangées à boutons en `div` (un clic sur le texte d'un `<label>` activerait son premier bouton).
- Le panneau en bas à gauche de la vue s'appelle « Lumière » pour les planètes et les astéroïdes (direction, hauteur,
  couleur, exposition) et « Exposition » ailleurs (il ne contient alors que l'exposition).
  Bouton « Réinitialiser » (demande d'Hugo, comme celui du panneau Photo) : `DEFAULT_LIGHT` de `main.ts`.
  **Couleur de la lumière** (demande d'Hugo, de préférence à un lien vers une étoile de la bibliothèque, essayé puis
  abandonné) : `LightSettings.color`, mémorisée avec le panneau ; `Viewer.sunColor` / `setSunColor` teinte la lumière
  directionnelle (surface, nuages, anneaux) et l'atmosphère (`uSunColor` dans `atmosphere.glsl`, passée par
  `PlanetObject.tick`). Les vues ont leur propre couleur (`light.color` de la fiche, aussi choisie par le prompt de
  composition, gardée si la demande ne parle pas de lumière) ; l'étoile d'une vue reste décorative pour la couleur.
