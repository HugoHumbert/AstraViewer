# Galaxies : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- `src/render/galaxy/` : **galaxie vue de l'extérieur** (demande d'Hugo : « forme, nombre de branches, quantité
  d'étoiles, couleur »). Formes spirale, barrée, elliptique, irrégulière (`shared/galaxy.ts`, groupes affichés selon
  la forme). Deux cartes vues de dessus précalculées (`map.glsl`, `uLayer`) : couche **jeune et mince** (bras bleus,
  nébuleuses roses, poussière en alpha) et disque **épais** des vieilles étoiles (et la barre). Avec une seule couche,
  chaque petit détail était étiré sur toute l'épaisseur du disque : vu incliné, un nœud devenait une traînée. Rendu
  par lancer de rayons dans une boîte (`volume.glsl`, face arrière, couleur prémultipliée : la poussière masque le
  fond) : profil vertical exponentiel **intégré exactement sur chaque pas** (`layer`), 70 % des pas dans la bande du
  disque, carte lue là où le rayon est le plus près du plan ; bulbe, barre et elliptique analytiques (Sérsic). La
  poussière rougit ce qu'elle traverse. Étoiles en points (`sampleGalaxyStars`, pur et testé) tirées d'après la carte
  relue en 256² (elles tombent sur les bras), assombries dans la poussière. Qualité : `galaxyMap`, `galaxySteps`
  (48 / 80 / 128) ; ≈ 7 ms par image en 1400×850 sur RTX 5080. Spirales : bras logarithmiques attachés au bout de la
  barre. Exports PNG seulement (volume non exportable en GLB). Cadrage de départ : disque (rayon 1) sur 90 % de la hauteur (`Viewer.frameDistance`) ; plus loin, ses bords pâles la faisaient paraître petite (avis d'Hugo). Dans les vues : élément `galaxy`, taille = diamètre.
  Pour juger une carte : `renderMap(n, true, couche)` à plat.
