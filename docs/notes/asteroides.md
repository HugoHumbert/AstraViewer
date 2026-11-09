# Champ d'astéroïdes : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- `src/render/asteroids/` : **décor dans lequel on se place** (demande d'Hugo : « pas un objet vu de l'extérieur »).
  Caméra en vol libre (`setCameraMode('fly')` : glisser pour regarder, ZQSD/WASD par `e.code`, A/E, Maj, molette).
  Les rochers remplissent un bloc qui **se répète autour de la caméra dans le shader** (`wrapPoint`, uniformes
  `uWrap*`) : champ répété en x/y/z, ceinture en x/z (couche d'épaisseur donnée), amas fini. Réglage principal :
  l'**espacement** (distance moyenne entre voisins) ; la qualité réduit la profondeur visible, jamais la densité
  (`blockOf`). Le regroupement est une somme de sinusoïdes périodiques (pas de couture). Brume (`FogExp2`) et
  rétrécissement près du bord du bloc cachent la répétition. 12 formes (`VARIANTS`) en 3 niveaux de détail ; nature de
  chaque forme par `variantKinds` (ordre mélangé selon la graine : glace depuis le début, métal depuis la fin, l'une ne
  prend jamais les rochers de l'autre ; avant, augmenter la glace changeait les rochers métalliques, signalé par Hugo),
  **dépôts partiels** (demande d'Hugo : pas des rochers tout glace ou tout métal) : chaque forme glacée ou métallique
  est une roche couverte sur une part `cover` (`coverOf`, répartie autour du curseur `material.coverage` « Recouvrement »,
  du rocher à peine touché à l'entièrement recouvert), par plaques (`coverMask` : seuil au quantile d'un bruit, givre
  dans les creux, métal sur les reliefs) ; attribut de sommet `cover` lu à l'affichage pour la rugosité et la
  métallicité (`patchCoatFragment`), moyenne dans le matériau exporté,
  instanciées, en cache. Relief fin au rendu (`patchRockMaterial`) : chaque octave du bruit apporte autant de pente que
  la précédente, on ne garde donc que celles d'au moins 6 pixels (`rockFbm`/`rockRidged`, `lod` selon la taille du pixel
  sur le rocher) et la rugosité monte là où la normale varie trop vite (anticrénelage du reflet) : avant, le métal
  scintillait en points blancs isolés. Ombres portées coupées (inutiles à cette
  échelle). Export GLB = un bloc, tous ses rochers (`EXT_mesh_gpu_instancing`), taille de tuile dans les extras.
- **Revue visuelle (2026-11-09)** : (1) Damier de reflets sur les dépôts de métal : la pente du relief fin est prise
  par carré de 2×2 pixels (`dFdx`) ; les octaves gardées (au moins 3 pixels) faisaient varier la normale d'un carré à
  l'autre. Sur le métal (`vCover` × métallicité du dépôt), le seuil est doublé (`rockDetail.ts`) ; doublé partout,
  la roche nue perdait son grain (mesuré : grain de la roche inchangé, damier du métal parti). (2) Tirages du dé
  presque vides (espacement tiré jusqu'à 44 avec des rochers de 1) : plage du dé `spacing` [3, 16] et `sizeMax`
  [1,5, 7] ; 8 tirages sur 8 remplis, toujours variés.
