# Vues : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- **Vues** (`shared/view.ts`, `server/compose.ts`, `src/editors/view.ts`, `src/render/view/`) : une fiche = caméra
  (fov), lumière (azimut/hauteur), et `scene` = skybox + éléments (type, paramètres **copiés**, x, y dans [-1, 1],
  `size` = part de la hauteur d'image couverte par le diamètre, lien `SourceLink`) + `lightFrom` (étoile qui éclaire, sinon -1).
  Prompt en deux temps : `/api/llm/compose` (l'IA reçoit le catalogue de la bibliothèque et la vue actuelle, choisit
  pour chaque élément `libraryId`, `keep` ou `description`), puis le client crée les objets manquants avec
  `/api/llm/generate` **en création** (pas en modification de l'objet par défaut). Les petits modèles oubliant `keep`,
  le serveur retrouve lui-même les éléments actuels (`matchCurrent`, type + nom), garde la skybox si la demande ne parle
  pas du fond, la caméra si elle ne parle pas de cadrage, **la lumière** si elle ne parle pas de lumière (en création :
  objet principal éclairé depuis le centre du cadre, `defaultLightSide`). L'unique élément d'un type n'est repris
  d'office que si la demande ne parle pas de remplacer (`REPLACE_WORDS`) ; `keep` n'accepte qu'un élément du même
  type ; `lightFrom` est l'index dans la liste brute du modèle, recalé sur les éléments retenus. `ViewStage` met à jour
  ses éléments à chaque fiche (taille → résolution des textures sans reconstruction) et ne refait le fond que s'il
  change (sauf en revenant sur l'onglet). La vue repart toujours de son point de vue ; en la quittant, la lumière du
  panneau et le champ de vision sont rétablis. Mots détectés avec `wordsRegex` (lettres accentuées : `\b`
  ne les connaît pas). **Corrections après les essais d'Hugo** (« une planète rouge derrière un trou noir… ») :
  (1) **nouvel objet** : `asksNew` (article indéfini, « nouveau », « autre » avant le nom du type, fond compris) ;
  un élément de la vue « gardé » mais retouché, rebaptisé ou seul de son type dans la réponse devient un objet à
  créer (`fresh`, que `matchCurrent` ne rattache plus), décrit par le modèle, sinon par la demande ; (2) un objet de la
  **bibliothèque** n'est pris que si la demande le **nomme** (`namesItem`, mots entiers) : sinon le modèle prenait
  une Terre bleue « qui convient » et la retouchait en rouge ; (3) un `libraryId` qui est l'original d'une copie de la
  vue (`sourceId`, envoyé par le client) reprend la **copie** (retouches comprises) : une planète rendue rouge
  redevenait bleue ; (4) **fond** : décrit par la demande, le nouveau fond l'emporte sur un `keep` ; « un fond… »
  donne un nouveau fond même si le modèle proposait une retouche ; (5) **profondeur** : la distance vient de la
  taille (plus petit = plus loin), le modèle la mettait plus grande « derrière » ; champ `behind` (index de
  l'élément devant), le serveur impose taille ≤ 0,6 × et centre à moins de 0,6 rayon (`enforceBehind`) ; (6) taches
  lumineuses, voie lactée, galaxies lointaines = le fond, pas une retouche de planète ; libellés techniques
  (« planet-1 ») remplacés par le nom du type. Générateur de ciel : couleurs demandées d'abord (une nébuleuse rouge
  sans turquoise : l'exemple de palette était recopié), nébuleuse demandée ≥ 0,3, galaxies lointaines à 0 sauf
  demande, « presque sans étoiles » = densité 0,02-0,08. Limite : la nébuleuse peut tomber hors du cadre (sa
  position dépend de la graine du fond). Cas ajoutés au banc d'essai. Cadrage : `placeOnScreen` (distance par l'angle apparent d'une vraie sphère), cadre 16:9 imposé
  (`Viewer.composition` élargit le champ si la fenêtre est plus étroite, export exact). Textures des planètes selon
  leur taille à l'écran (`planetTextureWidth`), recalculées en haute résolution pour les exports PNG. Export GLB de
  scène : planètes, étoiles, bloc d'astéroïdes, caméra, lumière (`KHR_lights_punctual`) ; skybox en HDR à part ;
  trou noir non exportable (il déforme le fond et les objets placés derrière lui, pas ceux de devant).
- **Réglages « Dans l'image »** des vues (demande d'Hugo, `src/ui/sceneControls.ts`, section `extra` comme les
  lunes) : position horizontale, verticale et taille à l'écran de chaque objet (rien pour les astéroïdes, décor
  autour de la caméra) ; note : la taille règle aussi la distance. **Rayon réel répercuté** : quand une copie
  reprend un original dont le rayon a changé (reprise automatique `Scene.sync`, « Rétablir »), elle garde sa
  distance et sa taille à l'écran suit (`rescaledSize`, `physicalRadiusKm` dans `shared/view.ts` : planète, étoile,
  disque du trou noir, galaxie) ; avant, agrandir une planète ne changeait rien dans la vue. Les retouches non
  enregistrées dans l'onglet de l'objet ne passent pas dans la vue (c'est une copie) : « Ouvrir » depuis la vue,
  enregistrer, revenir. Rubrique « Général » des réglages masquée quand le type n'a pas de champ de premier niveau.
- **Déplacement à la souris** (demande d'Hugo) : barre `#view-tools` en haut à droite de la vue, « Déplacer : la
  caméra (par défaut) / les objets », et « ↺ Revenir au cadrage » (`resetFly`), affiché **seulement** quand la caméra
  a quitté le point de vue de la vue (`atFraming`) : les exports partent de la caméra telle qu'elle est. Avant,
  « Caméra » et « Cadrage » côte à côte se confondaient (signalé par Hugo). Icônes au trait (`src/ui/icons.ts`, `data-icon` +
  `applyIcons`, `currentColor`) sur ces boutons et devant les trois curseurs « Dans l'image » : l'œil les trouve sans lire.
  Mode Objets (`src/render/view/MoveTool.ts`) : clic = choisir (`ViewStage.pick`, sphère de rayon `RADIUS`), glisser
  l'objet = le déplacer dans le plan face à la caméra, molette sur l'objet choisi = l'éloigner ou le rapprocher le
  long de la ligne caméra-objet, poignée `TransformControls` (axes du cadrage ; bleu = profondeur), Échap ou clic
  dans le vide = désélectionner ; glisser dans le vide et le clavier font toujours voler la caméra. On déplace dans
  la scène, d'où qu'on regarde, puis `placementOf` (`layout.ts`) reconvertit le centre en x, y, taille du cadre
  (bornés, arrondis au millième ; ignoré s'il passe derrière la caméra du cadrage). Écouteurs en phase de capture
  pour couper les contrôles de la caméra avant eux. La poignée est dans `Viewer.overlay`, dessinée après le
  post-traitement : ni bloom ni présence dans les captures. Elle se dessine avec `setRenderTarget(null)` explicite : après un
  export PNG, la dernière cible utilisée était hors écran et la poignée disparaissait (signalé par Hugo ; test e2e). Fin du geste → `ViewEditor.onEdited` (état, « non
  enregistré », curseurs des réglages).
- **Ajout à la main** (demande d'Hugo : ne pas devoir passer par le prompt pour mettre des objets) : bouton
  « + Ajouter » du panneau « Dans la scène » → menu `AddMenu` (`src/ui/addMenu.ts` : bibliothèque relue, recherche
  `filterByName`, vignette, type ; « Depuis un fichier… »). `Scene.put` (`src/app/scene.ts`) : une skybox remplace le fond ;
  un objet est copié avec son lien (fiche validée par `sanitize` avant `linkTo` : il apparaît « bibliothèque ») et
  prend une place libre (`freePlacement` / `addElement` dans `shared/view.ts`, purs et testés : centre, puis places
  candidates sans recouvrement ; un seul champ d'astéroïdes, le nouveau remplace l'ancien ; 8 objets au plus), puis
  `ViewEditor.selectSoon` passe en mode Objets et le choisit (prêt à glisser). Importer une fiche (bouton, glisser-
  déposer) pendant une vue demande « Ajouter à la vue » ou « Ouvrir dans l'onglet ». « Retirer » par objet
  (`removeElement`, recale `lightFrom`). Icônes au trait aussi dans le menu Paramètres (langue, qualité, thème,
  mises à jour ; `data-icon` sur un conteneur, le texte dans un `span data-i18n` : `textContent` l'effacerait).
- **Panneau « Dans la scène »** des vues (`src/ui/scenePanel.ts`, logique dans `src/app/scene.ts`) : le fond et chaque objet, avec
  son état par rapport à la bibliothèque (`shared/link.ts`). Chaque copie garde `sourceId`, `sourceUpdatedAt` (date de
  l'original copié) et `sourceHash` (empreinte des paramètres copiés). `linkStatus` : `new` (pas d'original),
  `missing` (supprimé), `linked` (identique), `modified` (retouché dans la vue), `outdated` (copie intacte et original
  changé). Les copies `outdated` sont **reprises automatiquement** (`Scene.sync`, à l'affichage de l'onglet Vues, après
  un prompt, au chargement d'une vue) ; une copie retouchée n'est jamais écrasée. Enregistrer / Tout enregistrer
  écrit l'objet dans la bibliothèque (sans vignette), Rétablir remet l'original, Ouvrir passe dans l'onglet du type.
  Retouche par prompt (« ajoute des anneaux à A ») : le modèle de composition reprend l'élément et met une instruction
  dans `edit`, que le client applique avec `/api/llm/generate` **en modification** (graine gardée). `preferCurrent`
  empêche le modèle de remplacer un élément désigné par son nom par un objet de la bibliothèque ; les noms identiques
  comptent même courts (« A »). Les vues enregistrées avant les liens (sans `sourceHash`) voient leurs objets
  changés ailleurs comme « modifiés » (pas de reprise automatique).
