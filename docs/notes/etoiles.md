# Étoiles et systèmes : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- `src/render/star/` : photosphère animée en direct (Worley pour la granulation, taches, assombrissement centre-bord),
  couronne et effets de lentille sur des panneaux face caméra (`halo.glsl`). Couleur = corps noir de la température.
  Les intensités sont calibrées pour que le disque ne sature pas à la luminosité 1 (au-delà de 1,5, il devient blanc).
  Granulation par défaut 0,2 (0,6 marbrait trop la surface pour Hugo). **Éruptions** (`eruptions.*`, demande d'Hugo) :
  vrais arcs 3D (`src/render/star/eruptions.ts`), enfants de la photosphère (ils tournent avec elle, cachés derrière
  le disque par le test de profondeur) ; placement pur et testé `eruptionLoops` (latitudes actives 10° à 40°, pieds
  plutôt est-ouest). Chaque arc = 7 brins torsadés et ondulés + une gaine diffuse (`aGlow`), plasma qui s'écoule par
  paquets, plus chaud aux pieds ; géométrie refaite seulement si `eruptionKey` change. Flashs : pieds envoyés à la
  photosphère (`uFeet`, 24 au plus), rubans brillants qui palpitent, aussi dans la texture exportée. GLB : maillage
  émissif `eruptions`. Premiers essais trop fins (fil de fer d'un pixel) : juger sur une capture à distance normale.
  **Flashs** (signalés par Hugo) : avec le MSAA, un pixel du bord d'un triangle très fin est calculé hors du
  triangle et les valeurs interpolées sont extrapolées ; `s` hors de [0, 1] faisait exploser `exp(-min(s, 1-s))`
  (jusqu'à 1e21), plafonné à 1000 par le filet puis étalé par le bloom. Toute valeur interpolée qui entre dans une
  exponentielle ou une division se borne (`clamp`). Pour chercher ce genre de pic : rendu flottant **avec MSAA**
  (`samples: 4`) relu image par image (test e2e « aucune valeur aberrante ») ; sans MSAA, rien ne se voit.
  **Systèmes doubles ou triples** (demande d'Hugo, « à la manière des lunes ») : `params.companions` (donnée `extra`,
  hors curseurs et hors schéma de l'IA, gardée par les retouches par prompt), au plus 2 compagnons, étoiles ou trous
  noirs complets (`shared/companions.ts`, logique pure testée). Étoile compagne : vrais rayons (au plus celui de la
  principale) ; trou noir : `size` = rayon de son disque en rayons de l'étoile (son horizon réel serait invisible).
  Orbites autour du **centre de masse** (masse d'une étoile ≈ (T/5800)² corrigée pour les géantes, trou noir
  10^massLog10 : un trou noir stellaire domine, les étoiles tournent autour de lui), vitesse de Kepler sur la distance
  (40 s à 4 rayons, réglable, 0 = immobile), plan incliné. Rendu `StarSystem` (`src/render/star/`) : étoile
  principale + compagnons ; les trous noirs vont dans `overlay`, ajouté à la racine de la scène (leur sphère suit la
  caméra : repère non transformé exigé), seul leur `frame` suit le système. Avec un trou noir, la skybox directe est
  masquée (il redessine le fond) ; les étoiles du système qui passent derrière lui sont cachées et déformées
  (`lensTargets`, voir le trou noir). Dans les vues, orbites figées
  (`frozen`, position de départ) ; GLB : nœuds `compagnon_N` (trous noirs non exportés). Édition : section
  « Système » (`src/ui/companionsPanel.ts`) ; « Modifier » ou clic → `Children.open('companion', i)`. **Édition d'un
  enfant généralisée** (`src/app/children.ts`, lunes et compagnons) : un trou noir compagnon s'ouvre dans
  l'onglet Trous noirs, dont l'objet affiché attend dans `displaced` ; changer d'onglet (`switchEditor`, quel qu'il soit)
  rend l'enfant à son parent : un compagnon resté en attente dans l'onglet Étoiles bloquait en silence « Modifier »
  d'une lune (`Children.open` refuse une seconde édition ; signalé par Hugo).
- **Rubrique « Effets de lentille » retirée** (2026-11-07, Hugo : aigrettes et traînée anamorphique « pas très
  jolies », le halo ne servait pas à grand-chose) : le halo reste dessiné, fixé à son ancienne valeur par défaut
  (`STAR_GLOW` = 0,6, `StarObject.ts`) ; le flou d'objectif (bokeh) se règle dans le panneau Photo. Les fiches
  anciennes perdent `flare` sans erreur (`sanitize` ignore les champs inconnus). Catégories : « Étoile » (couleur,
  surface) et « Couronne et éruptions ».
