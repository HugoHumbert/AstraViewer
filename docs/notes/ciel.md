# Ciel (skybox) : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- `src/render/sky/` : ciel (densité d'étoiles par défaut 0,3 : 0,15 paraissait vide à Hugo ; voie lactée
  0,55 par défaut, 0,8 était trop visible pour lui ; **rendu refait le 2026-11-04** d'après une photo d'Hugo et le
  panorama du ciel entier de l'ESO (eso0932a, même projection que notre panorama : la meilleure référence) : repère
  galactique (latitude, longitude depuis le cœur) ; disque plus lumineux, épais et chaud vers le cœur ; **bulbe** en
  ovale lisse deux fois plus long que haut ; nuages d'étoiles en rivière continue marbrée à trois échelles (éteinte
  entre les nuages, elle faisait des touffes isolées) et grain fin ; **poussière en épaisseur optique** qui rougit
  (extinction plus forte en bleu : brun rouille, noire seulement là où elle est épaisse), volutes serrées dans le plan
  et traînées qui débordent, bords rongés à petite échelle (bruit peu déformé : déformé, il faisait des flammes) ;
  petits nœuds roses (régions HII) ; curseur **Motif des poussières** (`milkyWay.dustPattern`, 0 à 99, demande d'Hugo :
  décalage `uMwDustSeed` du bruit de la poussière seulement, 0 = le motif d'origine) ; couleurs par défaut `#c8cde4` (disque gris bleuté) et `#f4d8b2` (bulbe crème) ;
  plus d'étoiles dans la bande ; rien calculé au-delà de 5 largeurs. Juger à l'écran (onglet Planètes, planète
  cachée, regard vers le cœur) **et** sur le panorama exporté comparé à celui de l'ESO : l'exposition diffère ; halo des étoiles
  brillantes : profil d'éblouissement dont rayon et intensité croissent avec `stars.glow`, éteint avant une cellule
  de la couche brillante pour ne jamais être coupé ; avant, 0 et 1 se distinguaient à peine). Fond diffus (voie lactée, nébuleuses, galaxies) précalculé en panorama HalfFloat ;
  **étoiles évaluées à la résolution de l'image finale** (nettes à l'écran comme à l'export). Le canal alpha du fond
  diffus porte la transmission de la poussière (elle masque les étoiles). Sur ordinateur, le fond diffus est
  calculé **en direct** à la résolution de l'écran (`setLiveDiffuse`) ; le panorama précalculé (lu en bicubique)
  ne sert que sur mobile.
- **Revue visuelle (2026-11-09)** : l'onglet Skyboxes s'ouvrait sur une région vide du ciel (voie lactée en haut
  de l'image, nébuleuse à peine visible) : il paraissait terne alors que le ciel ne l'est pas. Les intensités par
  défaut (choisies par Hugo, aussi fond des planètes) ne changent pas : c'est le **cadrage** qui change. À l'ouverture
  de l'onglet et pour un autre ciel (graine changée : dé, bibliothèque), la caméra regarde à 20° du cœur le long de
  la bande (`SkyboxEditor.aim`, `Viewer.lookToward`) ; droit sur le cœur, l'image n'était souvent qu'un mur de
  poussière. Pas pour une retouche (le curseur de rotation doit déplacer le cœur dans l'image). Plage du dé
  (`random`) : luminosité des étoiles [0,7, 1,5], intensité de la voie lactée [0,3, 1,2] (tirée jusqu'à 2,3 :
  mur beige), largeur [0,08, 0,3], luminosité des nébuleuses [0,4, 1,4].
