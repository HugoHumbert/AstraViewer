# AstraViewer — mémoire du projet

## Contexte et objectif

Hugo prépare un court métrage ou un jeu vidéo sur le Surfer d'argent. AstraViewer génère les décors
spatiaux : beaux, crédibles, navigables en 3D, dans un style à la fois réaliste et artistique
(références : Star Citizen, Mass Effect).

- Types d'objets : planètes, étoiles, trous noirs, galaxies, astéroïdes, skyboxes (faits). Stations spatiales essayées
  le 2026-10-30 (formes simples assemblées : roue, modulaire, cylindre, flèche, sphère), **pas convaincantes pour
  Hugo : abandonnées**, on reste sur les autres types (commit retiré : c9600dc).
- Systèmes d'étoiles : une étoile peut avoir 1 ou 2 compagnons (étoiles ou trous noirs) en orbite, comme les lunes.
- Lunes : les **lunes proches** font partie de la planète (demandé par Hugo pour donner l'échelle) : ajoutées une à une
  (5 au plus), chacune est une planète complète qu'on ouvre dans l'éditeur. Une lune lointaine peut aussi être une
  planète placée dans une **vue** (pas de type « lune »).
- Chaque objet se crée ou s'édite **par prompt** (mode central) ou par **réglages manuels** (surtout pour retoucher).
- Les objets s'enregistrent et se nomment (bibliothèque).
- **Vues** composées par prompt (« la skybox toto, et à droite la planète tata qui occupe une bonne partie de l'écran ») :
  faites. Si aucun objet nommé n'est donné, l'IA crée les objets puis la vue. Réglages manuels : position et taille de
  chaque élément, caméra et lumière.
- Exports : images (PNG haute résolution) **et** environnements pour naviguer dans Blender ou Unreal (GLB, HDR, cubemaps).
- Cible : navigateur desktop et mobile.
- **À terme, un service en ligne avec des comptes** : chacun retrouve ses créations. À garder en tête dans chaque
  choix d'architecture (voir « Préparer le service multi-utilisateur »).

## Façon de travailler (préférences d'Hugo)

- Échanges en français ; commentaires du code en français.
- **Interface multilingue** (français, anglais ; d'autres langues à venir) : aucun texte d'interface en dur, tout passe
  par `t('clé')` (voir « Langues »). Langue par défaut = celle du système, sinon l'anglais.
- **Tester souvent et ajouter des tests régulièrement** : tests unitaires pour la logique, tests de bout en bout pour
  l'application. Vérifier aussi le rendu visuellement (captures avec Playwright) avant d'annoncer qu'un rendu est bon.
- Dépôt : https://github.com/HugoHumbert/AstraViewer (branche `main`). Avant chaque push : vérifier qu'aucun secret ne
  fuit (clés, tokens, `.env`, chemins ou adresses personnels), que `npm run check` passe.
- Le contenu de `library/` (objets enregistrés) n'est pas versionné.

## Commandes

```
npm run dev        # interface http://localhost:5173 + API http://localhost:5174
npm test           # tests unitaires (Vitest, tests/)
npm run test:e2e   # tests de bout en bout (Playwright, e2e/) dans Edge avec le GPU ; lance le serveur si besoin
npm run check      # TypeScript + unitaires + bout en bout
npm run app        # application de bureau (Electron) pour essayer ; npm run test:app la teste
npm run build:app  # installeur Windows release/AstraViewer-Setup-<version>.exe (voir plus bas)
npm run demo       # démo pour invités : compile, serveur http://localhost:5175, tunnel cloudflared (docs/demo.md)
npm run demo:invite -- "Prénom" [--days 7] [--prompts 60]   # aussi demo:list, demo:link -- <id>, demo:revoke -- <id>
npm run dev:service   # comme dev, en mode service en ligne (comptes et bibliothèque Supabase)
npm run db:migrate    # applique supabase/migrations/ (SUPABASE_DB_URL) ; -- --dry-run pour voir
npm run test:supabase # essai contre le vrai projet Supabase d'essai (jamais dans npm test)
npm run dev:code -- adresse@exemple.fr   # code de connexion sans e-mail (projet d'essai)
```

IA : Ollama local (`OLLAMA_URL`, défaut http://localhost:11434 ; `OLLAMA_MODEL`, défaut `qwen3:14b` ; `qwen3.6` existe
aussi, meilleur mais plus lent). **IA hébergées, payantes** : Claude (`server/claude.ts`, kit `@anthropic-ai/sdk`) et
ChatGPT (`server/openai.ts`, kit `openai`, API Responses), disponibles dès qu'une clé est connue : **saisie dans
l'interface** (onglet Claude ou ChatGPT, `renderKeyForm` dans `src/ui/aiSource.ts` ; `PUT /api/settings/keys/:provider` la
vérifie par la liste des modèles, gratuite, puis la garde dans `.astra/keys.json`, non versionné ; l'interface n'en
reçoit que les 4 derniers caractères) ou `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` dans `.env` (prioritaire, non
modifiable depuis l'interface ; chargé par `server/env.ts`, importé en premier ; modèle `.env.example`).
`server/aiKeys.ts` est le seul à lire les clés ; les tests pointent `ASTRA_KEYS_FILE` vers un dossier temporaire.
Routes des clés refusées en démo. Claude essayé avec une vraie clé le 2026-11-04 (compte Anthropic d'AstraViewer,
clé d'espace de travail `astraviewer-dev` dans `.env`, recharge automatique coupée) ; ChatGPT seulement avec des réponses
simulées (`tests/providers.test.ts`, qui vérifie aussi la forme des requêtes).
Modèles : `ANTHROPIC_MODELS` (défaut `claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5`), `OPENAI_MODELS`
(défaut `gpt-5.5,gpt-5-mini`), le premier par défaut. `llmChat(provider, …)` aiguille (génération et vues).
Sortie structurée : `hostedSchema` retire les bornes (refusées par ces API) en les écrivant dans la description,
et rend chaque objet strict ; `sanitize` borne au retour. Pas de température (refusée par les modèles récents).
Claude : `output_config.effort` = `medium`, repli serveur en cas de refus (`fallbacks: 'default'`, bêta
`server-side-fallback-2026-07-01`). **Schéma trop gros** pour la sortie structurée (la planète, ~100 champs :
« compiled grammar is too large ») : repli par un appel d'outil non strict, retenu pour ce schéma (`tooLarge`) ;
outil au choix du modèle (`auto`) avec une consigne, car Sonnet 5.5 refuse un outil imposé. En retouche, un champ
oublié par le modèle garde sa valeur actuelle (`keepMissing`, `server/llm.ts`). Le kit 1.x envoie la clé en `Authorization: Bearer`. Erreurs traduites :
`noKey`, `providerAuth`, `providerRateLimit`, `providerFailed`, `refused`. Le statut ne fait aucun appel payant et
ne renvoie jamais de clé. **En démo, jamais d'IA payante** (statut filtré, fournisseur forcé à Ollama).
**Une seule source d'IA à la fois** (demande d'Hugo : « un choix clair », pas l'impression d'avoir les deux) : onglets
Local / Claude / ChatGPT en haut du prompt (`#ai-source-tabs`, `Prompt.render` dans `src/app/prompt.ts`), choix mémorisé
(`astra.aiSource`, modèle par source `astra.model.<source>`). Sous l'onglet : seulement les modèles de cette source ;
Local indisponible → encart « L'IA locale n'est pas prête » (cause, Télécharger / Installer, boutons « Utiliser Claude /
ChatGPT » qui changent d'onglet) ; IA hébergée sans clé → champ de la clé à la place du prompt ; avec clé →
état (« Clé enregistrée (…WXYZ) », Changer) et mention « facturé par … ». Premier lancement : Local si Ollama
marche, sinon une IA hébergée déjà configurée. En démo, pas d'onglets.
Banc d'essai des modèles : `npm run bench:llm -- <modèles>` (IA hébergées : `claude/<modèle>`, `openai/<modèle>`) (`scripts/bench-llm.ts`, 19 cas vérifiables × 2 ; le 2026-10-29, qwen3:8b et qwen3:14b 38/38 avec les deux demandes d'Hugo sur les vues). Le 2026-11-04 : claude-haiku-5-5 38/38 en 4,3 s, ≈ 0,0012 $ par prompt (≈ 8000 jetons lus, 850 écrits) ; claude-sonnet-5-5 36/38 en 3,8 s, ≈ 0,021 $ : **Haiku retenu pour le service en ligne**. Résultats
du 2026-10-27 sur RTX 5080 : qwen3:8b 34/34 en 4,0 s, qwen3:14b 34/34 en 5,9 s, gemma3:4b 29/34, qwen3:4b 26/34 (3 s ;
échouent sur les retouches nuancées et les vues). **qwen3:8b est le modèle recommandé** (`RECOMMENDED_MODEL`, 5,2 Go) ;
le modèle par défaut reste `OLLAMA_MODEL` s'il est installé, sinon le recommandé, sinon le premier trouvé.
Machine d'Hugo : Windows 11, RTX 5080 16 Go.

## Architecture

- `shared/` : partagé client/serveur.
  - `spec.ts` : description des paramètres. **Une seule source** pour les curseurs du mode manuel, le JSON Schema imposé
    à l'IA et la validation (`sanitize` borne, complète, rejette). Le champ `doc` (en anglais) est lu par l'IA : y mettre
    des valeurs typiques.
  - `planet.ts`, `star.ts`, `blackhole.ts`, `asteroids.ts`, `skybox.ts`, `view.ts` : spécifications par type (`star.ts` contient aussi `blackbody`).
    Un champ peut porter une `note` (clé de traduction) affichée sous son contrôle.
    **Grandes catégories** du panneau de réglages (demande d'Hugo) : `ObjectSpec.categories` (clé, libellé, `extra`
    = la section hors curseurs y va : lunes, compagnons) et `Group.category` ; affichage seulement (`details.controls-category`
    repliables, dépliées par défaut, rubriques en retrait de 12 px dessous), libellés traduits par `type.category.clé`. Planètes :
    Surface, Atmosphère et météo, Civilisation, Anneaux, lunes et rotation ; étoiles, galaxies, astéroïdes aussi ;
    trous noirs et skyboxes sans (trop peu de rubriques). Un test vérifie que chaque groupe a une catégorie connue. `ObjectSpec.extra` porte une donnée
    structurée hors curseurs (la composition `scene` d'une vue), validée par `sanitize`. `registry.ts` : registre et types d'API.
- `server/` : Express. `app.ts` (`createApp(store, { userOf, demo, queue })`, testable), `store.ts` (`LibraryStore` cloisonné par
  utilisateur, `FileStore` ; l'utilisateur `local` garde `library/<type>/`), `index.ts` (démarrage), `llm.ts`
  (prompts système, conseils de direction artistique par type, appel Ollama avec `format` = schéma, `think: false` ;
  `llmChat` aiguille vers Ollama, `claude.ts` ou `openai.ts`). File d'attente (`AiQueue`) pour Ollama seulement.
- `src/ui/` : composants d'interface hors éditeurs (autocomplétion `@`, panneau « Dans la scène », encart « IA indisponible »).
- `src/main.ts` + `src/app/` : **l'interface autour du rendu**. `main.ts` ne garde que le cœur partagé (éditeurs,
  objet en cours de chaque onglet `states`, `setObject`, `switchEditor`, `confirmDiscard`, `libraryChanged`, qualité,
  langue, démarrage) et l'objet `App` (`src/app/types.ts`) passé aux modules, qui n'appellent que lui :
  `library.ts` (colonne Bibliothèque, recherche, sélection, enregistrer / copie / nouveau), `prompt.ts` (source de
  l'IA, modèles, clés, historique, envoi), `scene.ts` (vues : panneau « Dans la scène », « + Ajouter », reprise des
  originaux, catalogue « @ »), `children.ts` (édition d'une lune ou d'un compagnon), `background.ts` (fond partagé),
  `importer.ts` (fiche JSON, glisser-déposer), `exports.ts` (menu Exporter), `demo.ts` (session invitée). Outils
  d'interface communs : `src/ui/dom.ts` (`$`, `storage`, `toast`, `busy`, `thumbnail`), `src/ui/icons.ts`.
- `src/editors/` : un éditeur par type (`Editor` dans `types.ts`) : rendu, exports, textes d'UI ; prompt d'une vue dans `viewCompose.ts`.
- `src/i18n/` : langues. `fr.ts` est la source des textes (le type `MessageKey` en dérive), `en.ts` doit avoir toutes les
  clés (vérifié par TypeScript). Les libellés des paramètres restent en français dans `shared/*.ts` et sont traduits
  dans `spec.<langue>.ts` par chemin (`planet.terrain.size`). Pour une nouvelle langue : `xx.ts` + `spec.xx.ts`, l'inscrire
  dans `locales` ; `tests/i18n.test.ts` signale tout manque. Dans le HTML : `data-i18n`, `data-i18n-title`,
  `data-i18n-aria`. Les `doc` des paramètres (lus par l'IA) restent en anglais.
- `src/render/quality.ts` : **adaptation à la configuration**. `detectLevel` choisit low/medium/high d'après le nom
  du GPU (`WEBGL_debug_renderer_info`), `maxTextureSize`, `deviceMemory` et mobile ; `DISPLAY_PROFILES` règle densité
  de pixels, MSAA, ombres, tailles de textures, ciel direct ou précalculé, étapes du trou noir. `exportProfile` dépend
  de la **machine**, jamais du niveau forcé à l'écran. `DynamicResolution` baisse l'échelle de rendu (jusqu'à 0,5)
  quand les images dépassent ~25 ms et la remonte après 4 s de marge. Sélecteur « Qualité » dans le menu Paramètres (auto
  mémorisé). Si le navigateur masque le nom de la carte (Firefox, Brave, anti-pistage), `benchmarkGpu` mesure la
  puissance au démarrage (~0,1 s ; RTX 5080 ≈ 0,2 ms, rendu logiciel ≈ 26 ms ; seuils 1,5 et 8 ms). Le PC d'Hugo
  était détecté « moyenne » faute de nom de carte. Ne jamais tester `mobile` dans le code de rendu : passer par `ctx.quality()` / `ctx.exports()`.
  `bloomScale` : halo lumineux affiché à demi-résolution en basse et moyenne qualité (image quasi identique,
  vérifié ; ≈ 10 % d'une image en rendu logiciel), plein en haute et toujours plein dans les captures.
  **Passe d'optimisation (2026-10-29)** : sur la RTX 5080 l'affichage est léger partout (0,2 ms de processeur, la
  carte attend) ; mesurer plutôt en rendu logiciel (`--use-angle=swiftshader`, fenêtre 1000×650, résolution
  dynamique coupée) pour classer les coûts : le ciel (étoiles calculées à chaque pixel) domine (≈ 30 ms sur 48), le
  trou noir est 4× plus cher que le reste. Essayés sans gain mesurable, donc pas gardés : ciel dessiné après les
  objets opaques avec test de profondeur, saut des cellules d'étoiles hors de portée du halo, matrices de rotation
  des couches en uniformes, pas plus longs du trou noir loin de l'horizon (mesures à ±6 %).
  Mesures sur RTX 5080 (écran densité 2) : planète 235 / 1339 / 3709 i/s en haute / moyenne / basse ; en rendu
  logiciel (SwiftShader, pire qu'un petit portable) tout reste utilisable (9 à 46 i/s) et sans erreur.
- `src/render/viewer.ts` : renderer, caméra (`orbit` pour les objets, `inside` pour les skyboxes), post-traitement.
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
  (`gCityCore`) et des grandes taches (`metro`). **Marque de jour à 1** : emprise continue (toute la région) qui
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
  criblé de cratères, taille lunaire, au-delà des anneaux et des autres lunes, côtés alternés. `moonPlacement` :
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
- `src/render/glsl/noise.glsl` : bruit simplex 3D, fBm, crêtes, cratères, `dirFromUv`.
- `src/export/` : GLB planète, encodeur HDR (RGBE), téléchargement.

## Décisions techniques et pièges connus

- **Démarrage et compilation des shaders** (signalé par Hugo : écran noir de plus en plus long au chargement,
  mesuré 7 s de compilation bloquante sous Windows/Direct3D, dont 4,5 s pour la passe 2 des planètes) :
  (1) la passe 2 (`surface.frag`) est compilée **par variante** sortie × type (`OUTPUT`, `KIND` en `defines`,
  `PlanetBaker.surfaceMat`, uniformes partagés) : chaque variante ne garde que son code, 1,1 s au plus ; un
  seul shader exécutait tout le code (sol, villes, gazeuses, nuages) quelle que soit la sortie. (2) Tout se
  compile **en parallèle et sans figer la page** avant la première image (`renderer.compileAsync` :
  `Viewer.warmUp` pour la scène et le précalcul du ciel, `PlanetBaker.warmUp` pour le précalcul des planètes,
  les deux types) ; la boucle d'affichage ne démarre qu'après (`Viewer.start`). `Viewer.compile` compile
  pour la cible du composer : compilés pour l'écran, les programmes différaient (tone mapping) et étaient
  recompilés à la première image. (3) Le trou noir et la galaxie se compilent en arrière-plan après la première image
  (`Editor.warmUp`, objet rendu visible le temps de l'appel ; 1,5 s et 0,3 s de page figée au premier passage
  avant). Pas les astéroïdes (brouillard, lumière et ombres propres à l'onglet : autres programmes, 0,1 s).
  La précompilation démarre pendant la lecture de la session ; au plus 20 s d'attente (pilote défaillant). (4) Sur ordinateur, plus de panorama du
  ciel précalculé au démarrage (`Sky.prime`) : il ne servait qu'au mode mobile. Indicateur `#loading` dans
  le HTML (visible avant le JavaScript), retiré à la première image. Pour mesurer : envelopper
  `getProgramInfoLog` / `getProgramParameter` (premier appel bloquant = vraie compilation). Passe générale du
  2026-11-02 : ni fuite de mémoire graphique (onglets, tirages, lunes, compagnons répétés), ni code mort, ni
  coût processeur par image notable (0,1 à 0,4 ms) ; empêcher le
  déroulage des boucles (sites des villes, volcans, octaves du bruit) ne changeait rien (essayé, retiré). Un nouveau gros shader doit passer
  par un `warmUp`.
- Un objet = une fiche de paramètres ; le rendu est recalculé par des shaders procéduraux. L'IA ne dessine pas : elle
  choisit des valeurs.
- **Contexte des prompts** : chaque prompt est un appel indépendant ; on envoie la fiche actuelle et les
  `HISTORY_LENGTH` (4) derniers prompts réussis de l'objet (`history`, aussi pour les vues), pour « encore plus »,
  « l'inverse ». Formulation testée sur qwen3:8b : l'historique sert seulement à comprendre la nouvelle demande, avec un
  exemple ; une consigne du type « réapplique » faisait refaire la première demande au lieu de la nouvelle.
- Le premier prompt sur un objet vierge tire une graine aléatoire (`randomizeSeed`), sinon toutes les créations
  auraient la même géographie. Les modifications gardent la graine.
- Nom de l'objet (en-tête) : allure d'un vrai champ (bordure, fond) avec un crayon ; avant, transparent jusqu'au survol,
  rien n'indiquait qu'on pouvait le modifier (signalé par Hugo).
- Un seul bouton « Valider » (« Apply » ; autrefois « Modifier », jugé peu adapté par Hugo) : on part toujours d'un objet existant (celui par défaut au besoin). Entrée valide le
  prompt, Maj+Entrée va à la ligne (sauf liste d'autocomplétion ouverte ou saisie composée).
- Les curseurs de taille sont de vraies tailles (fréquence = constante / taille), pas des fréquences.
- **Plan proche selon la distance** (`Viewer.fitNear`, orbite sans déplacement latéral) : 2 % de la distance de la
  caméra, entre 0,01 et 1. Fixé à 0,01, la précision de la profondeur tombait à 1 cm à 40 m (focale de 306 mm,
  caméra reculée), plus que les 6 mm entre sol et nuages : clignotements quand la planète tourne (signalé par Hugo).
- `antialias` du renderer est ignoré avec l'EffectComposer : le MSAA est sur la cible du composer (`samples: 4`).
- Export d'image : textures recalculées en 8K puis rendu suréchantillonné 2×. Les étoiles sont dimensionnées pour
  l'image finale (`updatePixelAngle(hauteur finale)`).
- Gros précalculs (exports 8K) : rendu et relecture **par bandes de 256 lignes** dans une petite cible réutilisée
  (`Sky.renderStrips`, `uUvRect`) : peu de mémoire GPU et pas de délai GPU de Windows, même sur petite machine.
- Convention UV : celle de `SphereGeometry` (voir `dirFromUv`). Relecture WebGL de bas en haut, d'où les retournements.
- GLB : l'atmosphère n'est pas exportable comme géométrie ; ses paramètres vont dans les extras glTF
  (`astraviewer.atmosphere`). Import Blender/Unreal pas encore vérifié par Hugo (surveiller le canal vert des normales).
- Import : bouton « Importer » ou glisser-déposer d'une fiche exportée (`{ type, name, version, params }`) ; l'objet
  arrive non enregistré dans l'onglet de son type, validé par `sanitize`.
- **Sans IA** : l'encart `src/ui/aiSetup.ts` remplace le prompt (classe `no-ai` sur l'onglet) et en donne la cause
  d'après `LlmStatus.reason` : `offline` (lien ollama.com/download, Réessayer), `noModel` (bouton « Installer
  <modèle> » : `POST /api/llm/pull`, progression en NDJSON, **seul `RECOMMENDED_MODEL` peut être installé**, réglable
  par `OLLAMA_RECOMMENDED`), serveur injoignable. Toujours : « Ouvrir les réglages » (curseurs et dé marchent sans IA).
  Le statut est revérifié quand la fenêtre reprend le focus.
- **Enregistrer une copie** (demande d'Hugo : partir d'un objet existant, le retoucher, l'enregistrer sous un autre
  nom) : flèche « ▾ » soudée au bouton Enregistrer (`#save-more`, menu `#save-menu`) ou Ctrl+Maj+S → `Library.saveCopy`
  (`src/app/library.ts`) : nom demandé par `askText` (`src/ui/dialog.ts` ; `window.prompt` n'existe pas dans Electron), « <nom>
  (copie) » proposé, puis id remis à nul et `save()` : nouvel identifiant, la copie devient l'objet affiché, l'original
  n'est jamais réécrit (test e2e). Retouches non enregistrées, lunes et compagnons partent dans la copie ; pendant
  l'édition d'un enfant, c'est le parent qui est copié.
- **Recherche et sélection multiple** dans la bibliothèque (demande d'Hugo) : champ « Rechercher… » (nom contenant
  tous les mots, accents ignorés, `filterByName` dans `src/ui/librarySearch.ts`, logique pure testée ; Échap vide) et
  bouton « Sélectionner » : cases à cocher, Maj+clic = plage (`toggleSelection`), « Tout » / « Aucun » sur les
  objets **affichés** par la recherche, « Supprimer » après confirmation (`Library.remove`, qui passe par
  `libraryChanged` comme une suppression simple). Recherche et sélection repartent de zéro en changeant d'onglet ;
  la liste lue est gardée (`Library.entries`) : taper ne relit pas le serveur.
- Le nom par défaut d'un objet dépend de la langue : le client envoie `nameIsPlaceholder` à l'IA pour qu'elle le
  remplace par un vrai nom.
- Prompt des vues : autocomplétion des noms de la bibliothèque (`src/ui/autocomplete.ts`, logique pure testée) :
  **seulement après « @ »** (choix d'Hugo), filtre par début de nom ou de mot (accents ignorés, noms en
  plusieurs mots) ; insertion entre guillemets. Les tests e2e simulent la bibliothèque (`page.route`).
- Bouton « Aléatoire » (dé, en haut à droite de la vue, sauf Vues) : `shared/randomize.ts`, tirage plausible (écart
  modéré autour des valeurs par défaut, options absentes par défaut présentes 4 fois sur 10, une rotation de teinte
  par groupe pour des palettes harmonieuses).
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
  **Couleur de la lumière** (demande d'Hugo, de préférence à un lien vers une étoile de la bibliothèque, essayé puis
  abandonné) : `LightSettings.color`, mémorisée avec le panneau ; `Viewer.sunColor` / `setSunColor` teinte la lumière
  directionnelle (surface, nuages, anneaux) et l'atmosphère (`uSunColor` dans `atmosphere.glsl`, passée par
  `PlanetObject.tick`). Les vues ont leur propre couleur (`light.color` de la fiche, aussi choisie par le prompt de
  composition, gardée si la demande ne parle pas de lumière) ; l'étoile d'une vue reste décorative pour la couleur.
- Le fond (skybox) des planètes et étoiles est partagé : `EditorContext.background()` ; `usesBackground` par éditeur.
  Il se choisit dans le sélecteur « Fond » en haut à gauche de la vue. C'est une copie lue au choix : enregistrer
  ou supprimer une skybox passe par `libraryChanged` (`main.ts`, puis `Background.libraryChanged`), qui met le fond à jour aussitôt (avant, il
  gardait l'ancienne version, signalé par Hugo). Les vues reprennent leurs copies à l'affichage (`Scene.sync`) sans
  devenir « non enregistrées » (reprise automatique, pas une retouche).
- Étoile en GLB : sphère émissive figée ; couronne et effets de lentille ne s'exportent pas (paramètres dans les extras).
- Shaders : dans des branches ou boucles divergentes, lire les textures avec `textureLod(..., 0.0)` (dérivées implicites
  indéfinies → valeurs aléatoires selon le pilote). `half` est un mot réservé en GLSL. Même règle pour `dFdx` /
  `dFdy` : les prendre hors de toute condition **et** ne pas appeler dans une branche une fonction qui en dépend
  (le compilateur de Direct3D y ramène les dérivées). Liseré sombre en pointillé au bord des terres et de la glace,
  signalé par Hugo : `detailPerturb` appelé sous `if (k > 0.0)` ; il est maintenant appelé sans condition (identité à 0).
- Carte des normales : l'eau est plate jusqu'au rivage (`terrainNormal`). Un texel de mer voisin de la côte prenait la
  pente de la terre et, lisse comme l'eau, renvoyait le soleil en un trait brillant le long des côtes (signalé par
  Hugo ; 15 000 texels d'eau inclinés en 2048 avant, aucun après).
- **Rectangles noirs clignotants** (signalés par Hugo sur le trou noir puis les planètes, jamais reproduits en headless
  où le GPU neutralise lui-même les NaN) : deux défenses. (1) Une passe `SanitizeShader` après le RenderPass, avant le
  bloom, pour **tous** les objets : un pixel NaN/Inf devient noir, plafond 1000. Détection par les bits
  (`floatBitsToUint & 0x7f800000`) car `isnan`/`isinf` peuvent être supprimés par l'optimiseur. (2) `Viewer.capture`
  rend **hors écran** (composer dédié + cible 8 bits relue par bandes) : redimensionner le canvas affiché provoquait
  un flash noir à chaque vignette ou export. Pour tester un NaN : `sqrt(u - 1.0)` avec `u = 0` en uniforme
  (le compilateur simplifie `x / x` en 1).
- **Crash du PC d'Hugo** (2026-10-26, écran bleu 0x119 VIDEO_SCHEDULER_INTERNAL_ERROR, précédé de 103 erreurs
  nvlddmkm en une minute ; 5 erreurs la veille). Point commun : l'onglet trou noir (crash en passant aux astéroïdes).
  Une image du trou noir ne coûte que 2 à 4 ms : cause probable = défaut du pilote déclenché par une transition
  (recompilations, allocations), aggravé par la boucle réinitialisation → nouveau rendu. Défenses : sur
  `webglcontextlost`, rendu suspendu, message, reprise en qualité basse sur clic (jamais de relance automatique) ;
  captures suréchantillonnées sans MSAA (≈ 1 Go de mémoire graphique en moins pour un PNG 4K). **Ne jamais lancer de
  test de charge maximale sur la machine d'Hugo** : mesurer en petite fenêtre et extrapoler.
- Teinte artistique (étoile, disque du trou noir) : une seule couleur ; blanc = couleur physique, une couleur saturée
  la remplace en gardant la luminance (le couple teinte + force était déroutant : changer la couleur ne faisait rien).
- `Color.setStyle(hex, SRGBColorSpace)` donne déjà du linéaire : ne pas reconvertir (rochers presque noirs sinon).
- GLSL : `pow(x, y)` est indéfini pour x < 0 (NaN selon le pilote, et un NaN **précalculé dans une texture** échappe
  au filet de sécurité) : carré par multiplication, ou `max(x, 0.0)` avant `pow`.
- `ObjectSpec.migrate` convertit une fiche ancienne avant validation (planète < v5 : tempêtes gazeuses) ;
  `ObjectSpec.constrain` fait respecter les contraintes entre champs après un tirage aléatoire.
- Le dé crée un **nouvel** objet (id nul, nom par défaut) après confirmation : il ne doit jamais écraser l'objet
  de la bibliothèque d'où l'on vient. Pas de confirmation entre deux tirages (`State.rolled`, remis à faux par
  `markDirty` à toute retouche : curseur, prompt, nom, chargement).
- `-x ** 2` est une erreur de syntaxe JavaScript que TypeScript 7 ne signale pas : écrire `-(x ** 2)`.
- Couleurs : les uniformes passent par `THREE.Color` (linéaire) ; les cibles sRGB encodent à l'écriture.

## Service en ligne (en cours, demande d'Hugo du 2026-11-04)

Produit principal à venir : service hébergé avec comptes, utilisable sur PC et mobile. L'application de bureau
(winget) et l'auto-hébergement restent, avec leur bibliothèque locale séparée (plus tard : connecter le téléphone au
serveur local par QR code, et « Envoyer vers mon compte » depuis l'application de bureau). Ordre : service en ligne
(étape 1 comptes, faite ; étape 2 IA fournie et quotas, faite ; mise en ligne ; bêta sur invitation), puis interface mobile,
puis application installable. Modèle économique envisagé : quelques prompts gratuits, un nombre de créations
stockables, tous les réglages et tous les types gratuits.
- **Compte obligatoire avant tout** (choix d'Hugo : ne jamais faire créer quelque chose pour réclamer un compte
  ensuite, « ça fait malhonnête » ; donner envie par des images). L'écran de connexion renvoie vers l'installeur
  pour qui ne veut pas de compte.
- **Supabase** (organisation AstraViewer, projet `astraviewer-dev`, Irlande `eu-west-1`, offre gratuite ; un
  projet distinct viendra pour la production). Choisi pour comptes + Postgres standard + stockage en un, code ouvert,
  Europe. Le navigateur ne parle **jamais** à la base : table `items` (RLS sans règle, droits retirés à `anon` et
  `authenticated`) et stockage privé `thumbnails` (`<utilisateur>/<type>/<id>.png`), atteints par le serveur avec la
  clé secrète. Scripts dans `supabase/migrations/`, appliqués par `npm run db:migrate` (outil `supabase@3.0.0` figé,
  `SUPABASE_DB_URL` = chaîne « Session pooler », IPv4 ; mot de passe avec `&` : ne pas sourcer `.env` dans bash,
  `process.loadEnvFile`). Le MCP de Supabase n'est pas branché (accès à tout le compte).
- Serveur : `createApp(store, { accounts })` (`server/accounts.ts`, `SupabaseAccounts.verify` : `getClaims`, jeton
  `authenticated` non anonyme) ; `Authorization: Bearer` exigé sur toute l'API sauf `/api/session` (401 `signIn`),
  qui renvoie `accounts` (adresse et clé publique). Hors application locale (`local` = ni démo ni comptes) : clés,
  installation de modèles et dossier interdits (403). `SupabaseStore` (`server/supabaseStore.ts`) : listes sans
  paramètres (`LibrarySummary`), vignettes par **liens signés** d'une heure (`thumbUrl` ; une balise image ne peut
  pas porter le jeton), `count` pour les limites. `index.ts --service`.
- Client : `src/app/account.ts` (bibliothèque de Supabase chargée à part, seulement en mode service, 212 Ko).
  **Connexion par code à 6 chiffres** (choix d'Hugo ; un lien s'ouvre souvent dans un autre navigateur sur
  Android), sans mot de passe ; compte créé à la première connexion. Écran `#sign-in` (classe `gate`, comme la
  démo ; rien d'autre n'est chargé), « Renvoyer » après 60 s. Session gardée (`astra.auth`), jeton joint par
  `useAccount` (`src/api.ts`), 401 `signIn` → rechargement. Rubrique Compte (adresse, Se déconnecter) dans le menu
  Paramètres. Langue de l'interface gardée dans `user_metadata.locale` (à la création, puis à chaque connexion et
  changement de langue) : e-mails en français si `fr`, sinon en anglais.
- **E-mails** : domaine `astraviewer.com` (Cloudflare), envoi par Resend (Irlande, SMTP `smtp.resend.com:465`,
  `noreply@astraviewer.com`), SPF / DKIM / DMARC (`p=none`) vérifiés (`pass` chez Outlook). Modèle des e-mails
  `supabase/templates/code.html`, à recopier dans « Magic link or OTP » et « Confirm signup » (l'aperçu de
  Supabase n'interprète pas les variables ; `eq` sur un champ absent échoue, d'où deux `if`). Longueur du code
  réglée à 6. Le premier e-mail est arrivé en indésirables chez Hotmail : réputation d'un domaine neuf.
  Limite de Supabase : 30 e-mails par heure (Authentication → Rate Limits). Adresse du projet
  `admin@astraviewer.com` (Email Routing de Cloudflare vers la boîte d'Hugo) : comptes Anthropic, Resend, etc.
- **IA fournie et quotas** (étape 2) : `createApp(store, { accounts, service })` (`ServiceOptions` : fournisseur,
  modèle, `usage`, limites). Fournisseur et modèle imposés par le serveur (`forceAi`, comme la démo pour Ollama) :
  Claude `SERVICE_MODEL` (défaut `claude-haiku-5-5`, choisi au banc d'essai : 38/38, ≈ 0,0012 $ par prompt) avec
  la clé `ANTHROPIC_API_KEY` du serveur ; le statut ne montre que lui (ni `reason`, ni installation). Quotas
  réglables : `SERVICE_PROMPTS_PER_DAY` (10) prompts par jour UTC, `SERVICE_MAX_ITEMS` (50) créations
  (réenregistrer et supprimer restent permis). **Prompt de vue = un prompt**, objets créés compris (demande d'Hugo :
  l'utilisateur n'y gagne rien tant qu'ils restent dans la vue), mais **enregistrer dans la bibliothèque un objet
  créé ou retouché par une vue coûte un prompt**, une fois (`saveQuota` s'il n'en reste plus : l'objet reste dans la
  vue). `ViewCredits` (`server/viewCredits.ts`, en mémoire) : la composition renvoie un `ticket` pour ses appels
  suivants (créations, retouches ; 15 min, lié au compte), le client le joint à `/api/llm/generate` ; chaque fiche
  obtenue est retenue par son empreinte (fiche validée, 7 jours), réclamée à l'enregistrement. Une fiche retouchée à
  la main avant l'enregistrement n'est plus reconnue (gratuite) ; un redémarrage du serveur oublie tout (idem). La
  démo, elle, compte toujours chaque appel (charge de la carte graphique de l'hôte). Abus borné : au plus 10 appels
  par prompt de vue (8 éléments + fond + composition), soit ≈ 3,6 $ par mois pour un compte qui ne ferait que ça ;
  plafond d'appels par jour proposé, **laissé de côté par Hugo pour l'instant** (2026-11-04). Au lancement, relever
  la limite d'envoi de Supabase (30 e-mails par heure, il décide d'envoyer) et vérifier l'offre de Resend (il
  achemine ; offre gratuite ≈ 100 par jour, à vérifier) : les deux s'appliquent.
  Compteur dans la table `prompt_usage` (migration `20261104120000`), pris par la fonction `consume_prompt` en une
  instruction (`on conflict … where prompts < limite` : des demandes simultanées ne dépassent pas, vérifié en vrai),
  rendu par `refund_prompt` si l'appel échoue ; fonctions réservées à `service_role` (`server/usage.ts` :
  `SupabaseUsage`, `MemoryUsage` pour les tests). La session d'un compte porte `quota` (prompts et créations) :
  badge « Prompts : N » de l'en-tête (`#demo-badge`, détail au survol), relu après chaque prompt et chaque
  enregistrement ; la session est relue après la connexion (lue avant, elle n'avait pas le jeton). Client :
  `Prompt.managed` (démo ou service) masque onglets de source et clé ; mention « IA fournie par AstraViewer ».
  Coût de l'offre gratuite : 10 prompts par jour ≈ 0,36 $ par mois pour un compte qui les utilise tous.
- Tests : `tests/accounts.test.ts` (comptes simulés), `tests/service.test.ts` (IA fournie, quotas et prompt de vue, Claude
  simulé), `tests/supabase.live.test.ts` (vrai projet, comptes
  jetables supprimés), e2e « service en ligne » (Supabase simulé par `page.route`).

Le stockage passe par `LibraryStore` avec un identifiant d'utilisateur (`userOf(req)` : `local`, un invité de la
démo ou un compte ; le cloisonnement est testé). Ne pas s'en éloigner :
- **Le rendu reste dans le navigateur** (GPU du visiteur) : le serveur ne fait que stocker et appeler l'IA, ce qui
  garde l'hébergement peu coûteux. Éviter tout rendu côté serveur.
- **Un objet = une petite fiche JSON** (+ vignette) : facile à stocker en base. Le serveur valide toujours avec
  `sanitize` (ne jamais faire confiance au client).
- Ne jamais accéder à la bibliothèque hors de `store.ts` / `supabaseStore.ts`.
- L'IA locale (Ollama) ne convient pas à un service public : il faudra un fournisseur hébergé (Claude), avec la clé
  côté serveur uniquement, et des quotas par compte.
- Les gros fichiers d'export sont générés dans le navigateur et téléchargés directement : ne pas les faire transiter
  par le serveur.

## Application de bureau (Electron, installeur Windows)

Demandée par Hugo : « un seul installeur en un clic », sans Node ni terminal, et une vraie fenêtre plutôt que le
navigateur. Remplace l'ancien exécutable Node SEA + icône de notification PowerShell (retirés : avec une fenêtre, la
barre des tâches montre que l'application tourne ; fermer la fenêtre la quitte).
- `desktop/main.ts` (processus principal) : fenêtre `BrowserWindow` sans menu, maximisée, qui charge
  `http://127.0.0.1:<port>/` servi **dans l'application** par `createApp` (même serveur que `npm run dev`). Port
  5180 si libre, sinon jusqu'à 5189 : garder le même port, car les préférences de l'interface (`localStorage`)
  dépendent de l'adresse. `force_high_performance_gpu` (portables à deux cartes). Une seule instance
  (`requestSingleInstanceLock`, la seconde ramène la fenêtre). Liens vers d'autres sites → navigateur
  (`setWindowOpenHandler`, `will-navigate`). Données dans `Documents/AstraViewer` (`ASTRA_HOME` ; fixe
  `ASTRA_LIBRARY`, `ASTRA_KEYS_FILE`, `ASTRA_ENV_FILE`, `ASTRA_DIST` avant d'importer le serveur), journal dans
  `%APPDATA%/AstraViewer/logs/astraviewer.log`. Choix du dossier : `dialog.showOpenDialog` passé à `LibraryFolder`
  (`FolderPicker` ; la boîte PowerShell ne sert plus qu'à `npm run dev`). Mises à jour : `electron-updater` depuis
  les versions GitHub, téléchargées en arrière-plan, installées à la fermeture (notification `app.updateReady`) ;
  `ASTRA_NO_UPDATE` pour les essais ; une erreur 404 (aucune version publiée) compte comme « à jour ». Dans un
  navigateur Electron, le nom de la carte graphique n'est jamais masqué. `ASTRA_USER_DATA` : données d'Electron à part
  (les tests ; sinon le verrou d'instance de l'application installée les arrêtait). Fermer avec des modifications
  non enregistrées : Electron annulait la fermeture **en silence** (`beforeunload`) ; `will-prevent-unload` pose la
  question (langue de l'interface) puis `destroy`.
- Pont page ↔ application : `desktop/preload.ts` (bac à sable, `contextBridge`) expose `window.astraDesktop`
  (`shared/desktop.ts` : version, thème → `nativeTheme.themeSource`, état des mises à jour, rechercher, installer).
- `scripts/build-app.ts` : vite build → esbuild regroupe `desktop/main.ts` et le serveur dans `build/app/main.cjs`
  (`electron` externe) + `dist/` + icône + `package.json` minimal → electron-builder avec `projectDir: build/app`
  (sinon tout `node_modules` du dépôt partait dans l'application : 55 Mo au lieu de 5). Modes : `prepare`, `run`
  (`npm run app`), `dir`, `installer` (`npm run build:app` → `release/AstraViewer-Setup-<version>.exe`, ≈ 105 Mo,
  dont Electron), `publish` (`npm run release`, utilisé par GitHub Actions). Langues de Chromium limitées à fr/en.
- Installeur NSIS assisté, par utilisateur, sans droits administrateur, raccourcis Démarrer + bureau, lancement à la
  fin, désinstallable ; `desktop/installer.nsh` ajoute la page « Installer aussi l'IA locale gratuite (Ollama) »
  (cochée ; sautée si `%LOCALAPPDATA%/Programs/Ollama/ollama.exe` existe ; textes selon `$LANGUAGE`, 1036 = fr) :
  après l'installation, une fenêtre PowerShell télécharge `OllamaSetup.exe` avec `curl.exe` puis lance l'installeur
  d'Ollama (en cas d'échec, la page de téléchargement). Le fichier `.nsh` est lu **avant** MUI2 : fonctions de la page
  dans la macro `customPageAfterChangeDir`. Mise à jour silencieuse : page non montrée, Ollama non réinstallé.
- Dépôt du code **privé** : les versions vont dans le dépôt **public** `HugoHumbert/AstraViewer-releases` (installeurs,
  `latest.yml` lu par les mises à jour ; aucun jeton dans l'application). Secret `RELEASES_TOKEN` du dépôt privé : jeton
  « fine-grained » limité à ce dépôt public, Contents en lecture et écriture.
- Publication : `.github/workflows/release.yml` sur un tag `v*` (machine Windows de GitHub : `npm ci`, tag = version
  de `package.json`, TypeScript, unitaires, `npm run release` avec `RELEASES_TOKEN` ; ce dépôt-ci n'est que lu). La version est
  créée en **brouillon** avant electron-builder et publiée après : ses envois simultanés tentaient chacun de la créer
  (422 « Published releases must have a valid tag », v0.1.0 restée sans installeur ni `latest.yml`). Version : `npm version minor`
  puis `git push --follow-tags`.
- **winget** (`winget install HugoHumbert.AstraViewer`, pour éviter l'avertissement SmartScreen d'un installeur
  téléchargé non signé ; diffusion sur Reddit visée par Hugo) : première fiche dans `packaging/winget/0.1.1/`
  (format 1.12.0, `nullsoft`, `Scope: user`, `ProductCode` = clé de désinstallation
  `e464f30b-c6ca-54b8-8884-e981ce214886`, fixe car dérivée de l'appId), validée par `winget validate` ; installation
  silencieuse `/S` vérifiée (ni lancement ni Ollama). Soumise une fois à la main par Hugo (`wingetcreate submit`) ;
  ensuite l'étape « winget » du workflow propose chaque version (`wingetcreate update --submit`, secret
  `WINGET_TOKEN`, jeton classique `public_repo` ; sautée sans lui). Smart App Control bloque quand même les
  programmes non signés (seule la signature règle ce cas).
- **Piège** : le terminal de VS Code (lui-même Electron) définit `ELECTRON_RUN_AS_NODE=1` ; Electron démarre alors
  comme Node. `build-app.ts run` et le test le retirent.
- Test : `npm run test:app` (Playwright `_electron`, `e2e-app/`, données temporaires, port 5195) : fenêtre, adresse,
  nom de la carte graphique, bibliothèque, liens externes, une seule instance. `ASTRA_APP_EXE` =
  `release/win-unpacked/AstraViewer.exe` pour tester l'application empaquetée.
- Versions retenues (au moins deux semaines d'âge) : Electron 43.7.10 (Node 24.21, Chromium 150), electron-builder
  26.17.0, electron-updater 6.8.10. Non signé : avertissement SmartScreen à l'installation. Pas encore Mac ni Linux.
- Icône : `scripts/make-icon.ts` → `build/icon.ico` (versionné), dessin lu dans `public/icon.svg`, aussi favicon.

## Menu « Paramètres » et thème

Roue dentée de l'en-tête (`#settings-btn`, `src/ui/settings.ts`, demande d'Hugo) : langue et qualité d'affichage
(déplacées de l'en-tête, qui débordait), thème Sombre / Clair / Système (`astra.theme`, sombre par défaut,
`data-theme` sur `<html>`, appliqué avant tout affichage), et dans l'application de bureau la version et les mises à
jour (Rechercher, progression, « Redémarrer et installer »). Sombre par défaut, aussi pour le cadre de la fenêtre au premier lancement (Electron suivait sinon Windows). Thème clair : variables CSS seulement (`:root[data-theme='light']`) ;
la vue 3D reste l'espace, les panneaux posés dessus deviennent du verre clair (`--overlay`). Aucune couleur en dur
hors le cadre des vues (posé sur la scène). Les tests e2e ouvrent le menu avant de choisir langue ou qualité.

## Dossier des créations (demande d'Hugo)

En bas de la colonne Bibliothèque : dossier actuel (raccourci, chemin complet en infobulle), « Changer… »,
« Dossier par défaut » (`src/ui/libraryFolder.ts`). Application locale seulement (`npm run dev` et application de bureau) :
routes `/api/settings/library` refusées en démo ou sans l'option `libraryFolder` de `createApp` (futur service en
ligne). `server/libraryFolder.ts` : choix gardé dans `.astra/settings.json` (`ASTRA_SETTINGS_FILE` ; application de bureau :
`Documents/AstraViewer/.astra/`), lu au démarrage par `libraryRoot` ; `FileStore.root` change à chaud. « Changer… »
ouvre la boîte « Choisir un dossier » de Windows (PowerShell, `FolderBrowserDialog`, fenêtre propriétaire au premier
plan) ; ailleurs, saisie du chemin. S'il y a des créations : les déplacer, les laisser, annuler. Le déplacement ne
touche **que** les fiches et vignettes rangées par type (`<type>/`, `users/<id>/<type>/`) : le dossier choisi peut
être « Documents ». Jamais d'écrasement (une création déjà présente à l'arrivée reste dans l'ancien dossier,
comptée dans `kept`). Nouveau dossier dans l'ancien : refusé (`folderNested`). La démo garde `library/`.

## Mode démo (invités sur le PC d'Hugo)

Demandé par Hugo pour montrer l'application avec son IA, à titre de démo (guide : `docs/demo.md`).
- `server/demo.ts` (`DemoInvites`) : invitations dans `demo/invites.json` (écrit par `scripts/demo.ts`, relu à chaud
  par le serveur d'après date et taille du fichier), compteurs dans `demo/usage.json` (écrit par le serveur seul).
  Seule l'empreinte SHA-256 du jeton est gardée. Invité = utilisateur `g-xxxxxxxx` de `LibraryStore`.
- `createApp(store, { demo })` : `/join/<jeton>` pose le cookie HttpOnly `astra_demo` (SameSite Lax, Secure derrière
  le tunnel grâce à `trust proxy` loopback) puis redirige ; sinon `/?invite=expired|revoked|unknown`. Toute l'API
  sauf `/api/session` répond 401 (`code: 'invite'`) sans invitation valide. Modèle imposé (le défaut du serveur),
  pas d'installation (`/api/llm/pull` 403), quota d'appels à l'IA par jour (429 `quota`, rendu si l'appel échoue),
  200 objets et 2 Mo par requête au plus.
- `server/queue.ts` (`AiQueue`, aussi hors démo) : un appel à l'IA à la fois, 8 en attente au plus (503 `busy`).
  Prompts de 2000 caractères au plus (`MAX_PROMPT`, partout).
- Les erreurs du serveur portent un `code` que `src/api.ts` traduit (`error.<code>`).
- Client : `/api/session` au démarrage ; démo sans invité → écran `#demo-gate` et **rien d'autre n'est chargé** ;
  invité → badge `#demo-badge` (prompts restants, rafraîchi après chaque prompt) ; encart IA sans installation.
- `server/tunnel.ts` lance `cloudflared tunnel --url` (tunnel rapide, adresse dans `demo/url.txt`, utilisée par
  `demo:invite`). `demo/` n'est pas versionné ; bibliothèques des invités dans `library/users/<id>/`.
- Ne pas confondre avec le futur service en ligne : ici, pas de comptes, l'hôte gère les invités en ligne de commande.

## Feuille de route

1. ~~Planètes~~ · ~~Skyboxes~~ (exports HDR, PNG panorama, cubemap zip ; fond au choix) · ~~Étoiles~~ (éruptions, systèmes doubles ou triples) · ~~Trous noirs~~ · ~~Galaxies~~
2. ~~Ceintures d'astéroïdes~~ · ~~adaptation à la configuration~~
3. ~~Vues composées par prompt~~ · ~~réglages manuels des éléments d'une vue~~ (position, taille)
   · ~~mode démo~~ (invitations, file d'attente, quotas, tunnel)
4. ~~Claude et ChatGPT comme fournisseurs d'IA~~ (à essayer avec une vraie clé) ; ~~application de bureau~~ (installeur Windows, publié par GitHub Actions) ; script d'import
   Blender fidèle (matériaux, atmosphère)
5. Comptes utilisateurs et hébergement (service en ligne) : ~~comptes~~ (connexion par code, bibliothèque Supabase) ;
   IA fournie et quotas ; mise en ligne ; bêta sur invitation ; puis interface mobile
6. ~~Vaisseaux / stations spatiales~~ : ébauche de stations abandonnée (2026-10-30), pas au programme
