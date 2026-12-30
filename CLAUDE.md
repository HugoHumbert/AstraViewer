# AstraViewer — mémoire du projet

## Contexte et objectif

Hugo prépare un court métrage ou un jeu vidéo sur le Surfer d'argent. AstraViewer génère les décors
spatiaux : beaux, crédibles, navigables en 3D, dans un style à la fois réaliste et artistique
(références : Star Citizen, Mass Effect).

- Types d'objets : planètes, étoiles, trous noirs, galaxies, astéroïdes, skyboxes (faits). Stations spatiales essayées
  le 2026-10-30 (formes simples assemblées : roue, modulaire, cylindre, flèche, sphère), **pas convaincantes pour
  Hugo : abandonnées** (commit retiré : 9ad6aa4). **Vaisseaux** (prototype des 2026-11-28 et 29 : coque en mètres,
  pièces glissées-déposées, matière procédurale) : **rendu pas convaincant pour Hugo, onglet retiré** le 2026-11-29 ;
  le travail est gardé sur la branche locale `vaisseaux-prototype` (d6f2c2f, note `docs/notes/vaisseaux.md`
  dedans), à reprendre peut-être plus tard.
- Systèmes d'étoiles : une étoile peut avoir 1 ou 2 compagnons (étoiles ou trous noirs) en orbite, comme les lunes.
- Lunes : les **lunes proches** font partie de la planète (demandé par Hugo pour donner l'échelle) : ajoutées une à une
  (5 au plus), chacune est une planète complète qu'on ouvre dans l'éditeur. Une lune lointaine peut aussi être une
  planète placée dans une **vue** (pas de type « lune »).
- Chaque objet se crée ou s'édite **par prompt** ou par **réglages manuels** ; le mode manuel est l'onglet ouvert par
  défaut (demande d'Hugo du 2026-11-25), le prompt est le second onglet.
- Les objets s'enregistrent et se nomment (bibliothèque).
- **Vues** composées par prompt (« la skybox toto, et à droite la planète tata qui occupe une bonne partie de l'écran ») :
  faites. Si aucun objet nommé n'est donné, l'IA crée les objets puis la vue. Réglages manuels : position et taille de
  chaque élément, caméra et lumière.
- Exports : images (PNG haute résolution) **et** environnements pour naviguer dans Blender ou Unreal (GLB, HDR, cubemaps).
- Cible : navigateur desktop et mobile.
- **Site public = version statique sur GitHub Pages** (décision d'Hugo du 2026-12-03, pour ne pas payer un service
  sans utilisateurs) : bibliothèque dans le navigateur, IA avec la clé du visiteur ou son Ollama, dépôt public.
  Détails : [docs/notes/statique.md](docs/notes/statique.md).
- **À terme, peut-être, un service en ligne avec des comptes** (fait puis arrêté le 2026-12-03, code gardé et testé
  pour le redéployer si AstraViewer a du succès) : à garder en tête dans chaque choix d'architecture (voir « Service
  en ligne »).

## Façon de travailler (préférences d'Hugo)

- Échanges en français ; commentaires du code en français.
- **Interface multilingue** (français, anglais ; d'autres langues à venir) : aucun texte d'interface en dur, tout passe
  par `t('clé')` (voir `src/i18n/` dans « Architecture »). Langue par défaut = celle du système, sinon l'anglais.
- **Tester souvent et ajouter des tests régulièrement** : tests unitaires pour la logique, tests de bout en bout pour
  l'application. Vérifier aussi le rendu visuellement (captures avec Playwright) avant d'annoncer qu'un rendu est bon.
- Dépôt : https://github.com/HugoHumbert/AstraViewer (branche `main`). Avant chaque push : vérifier qu'aucun secret ne
  fuit (clés, tokens, `.env`, chemins ou adresses personnels), que `npm run check` passe. Après le push, GitHub
  Actions (`.github/workflows/ci.yml`) refait types et tests unitaires, construit et essaie l'image Docker
  (`scripts/docker-smoke.sh`, plus envoyée à Scaleway sauf variable `PUSH_SERVICE_IMAGE`) et, sur main, publie la
  version statique sur GitHub Pages ; les tests de bout en bout (vrai GPU) restent locaux. **Le dépôt est public** :
  rien de personnel dans les fichiers ni les commits (adresse e-mail de GitHub `noreply`).
- Le contenu de `library/` (objets enregistrés) n'est pas versionné.
- **Notes détaillées par sujet dans [docs/notes/](docs/notes/)** (planètes, vues, ciel, service…) : ce fichier ne garde
  que l'essentiel et un renvoi. Avant de travailler sur un sujet, lire sa note (choix d'Hugo, essais refusés, pièges) ;
  après, la tenir à jour comme ce fichier.

## Commandes

```
npm run dev        # interface http://localhost:5173 + API http://localhost:5174
npm test           # tests unitaires (Vitest, tests/) ; depuis PowerShell (sous Git Bash, « reading 'config' » : lettre du lecteur)
npm run test:e2e   # bout en bout (Playwright, e2e/<thème>.spec.ts, aides dans e2e/helpers.ts) dans Edge avec le GPU
npm run check      # TypeScript (aussi tests et scripts) + unitaires + bout en bout
npm run app        # application de bureau (Electron) pour essayer ; npm run test:app la teste
npm run build:app  # installeur Windows release/AstraViewer-Setup-<version>.exe ; sous Linux, .deb et AppImage
npm run demo       # démo pour invités : compile, serveur http://localhost:5175, tunnel cloudflared (docs/demo.md)
npm run demo:invite -- "Prénom" [--days 7] [--prompts 60]   # aussi demo:list, demo:link -- <id>, demo:revoke -- <id>
npm run dev:service   # comme dev, en mode service en ligne (comptes et bibliothèque Supabase)
npm run db:migrate    # applique supabase/migrations/ (SUPABASE_DB_URL) ; -- --dry-run pour voir, -- --prod pour la production
npm run test:supabase # essai contre le vrai projet Supabase d'essai (jamais dans npm test)
npm run dev:code -- adresse@exemple.fr   # code de connexion sans e-mail (projet d'essai)
npm run beta:invite -- adresse@exemple.fr [--note "…"] [--prod]   # bêta sur invitation (essai, ou production avec --prod) ; aussi beta:list, beta:revoke -- adresse, beta:requests [-- --invite-all] (demandes notées à la connexion), beta:dismiss -- adresse
npm run dev:static    # version statique (sans serveur, GitHub Pages) ; build:static compile dans build/pages/
npm run test:static   # bout en bout de la version statique (e2e-static/, compilée et servie sur :5176)
npm run build:server  # serveur du service en un fichier (build/server/index.mjs) + build/dist/, pour l'image Docker
gh workflow run deploy.yml [-f target=production]   # déploie sur Scaleway (essai par défaut) l'image du dernier commit de main (voir docs/notes/service.md)
```

IA : Ollama local (`OLLAMA_URL`, `OLLAMA_MODEL` ; **qwen3:8b recommandé**, `RECOMMENDED_MODEL`) ou IA hébergées payantes,
Claude (`server/claude.ts`) et ChatGPT (`server/openai.ts`), dès qu'une clé est connue (saisie dans l'interface,
gardée dans `.astra/keys.json`, chiffrée dans l'application de bureau, ou `.env` prioritaire ; `server/aiKeys.ts` est le seul à les lire). `llmChat`
aiguille ; sortie structurée par schéma (`hostedSchema`), `sanitize` borne au retour. **Une seule source d'IA à la
fois** (onglets Local / Claude / ChatGPT). **Jamais d'IA payante en démo.** Banc d'essai : `npm run bench:llm`.
Détails (clés, modèles, effort, repli par outil, onglets, résultats des bancs) : [docs/notes/ia.md](docs/notes/ia.md).
Machine d'Hugo : Windows 11, RTX 5080 16 Go.

## Architecture

- `shared/` : partagé client/serveur.
  - `spec.ts` : description des paramètres. **Une seule source** pour les curseurs du mode manuel, le JSON Schema imposé
    à l'IA et la validation (`sanitize` borne, complète, rejette). Le champ `doc` (en anglais) est lu par l'IA : y mettre
    des valeurs typiques.
  - `planet.ts`, `star.ts`, `blackhole.ts`, `asteroids.ts`, `skybox.ts`, `view.ts` : spécifications par type (`star.ts` contient aussi `blackbody`).
    Un champ peut porter une `note` (clé de traduction) affichée sous son contrôle, ou une `help` derrière un
    « ? » (survol, clic sur mobile ; tailles réelles).
    **Grandes catégories** du panneau de réglages (demande d'Hugo) : `ObjectSpec.categories` (clé, libellé, `extra`
    = la section hors curseurs y va : lunes, compagnons) et `Group.category` ; affichage seulement (`details.controls-category`
    repliables, dépliées par défaut, rubriques en retrait de 12 px dessous), libellés traduits par `type.category.clé`. Planètes :
    Surface, Atmosphère et météo, Civilisation, Anneaux, lunes et rotation ; étoiles, galaxies, astéroïdes aussi ;
    trous noirs et skyboxes sans (trop peu de rubriques). Un test vérifie que chaque groupe a une catégorie connue. `ObjectSpec.extra` porte une donnée
    structurée hors curseurs (la composition `scene` d'une vue), validée par `sanitize` ; `ObjectSpec.data` des données cachées (retouches peintes d'une planète : jamais envoyées à l'IA, gardées par un prompt, vides après le dé). `registry.ts` : registre et types d'API.
- `server/` : Express. `app.ts` (`createApp(store, { userOf, demo, queue, libraryFolder, accounts, service })`, testable), `store.ts` (`LibraryStore` cloisonné par
  utilisateur, `FileStore` ; l'utilisateur `local` garde `library/<type>/`), `index.ts` (démarrage), `llm.ts`
  (prompts système, conseils de direction artistique par type, appel Ollama avec `format` = schéma, `think: false` ;
  `llmChat` aiguille vers Ollama, `claude.ts` ou `openai.ts`). File d'attente (`AiQueue`) pour Ollama seulement.
  **Ce qui change selon le mode** (local, démo, service : IA imposée, état des IA montré, quota de prompts, limite
  de créations) est dans `policy.ts` (`localPolicy`, `demoPolicy`, `servicePolicy`) : les routes n'appellent que
  lui. Erreurs d'API : `fail` / `httpError` (`http.ts`) ; client Supabase côté serveur et erreurs : `supabase.ts`.
  `lifecycle.ts` : `/healthz` et arrêt propre du service hébergé (déploiements sans coupure).
- `src/ui/` : composants d'interface hors éditeurs (autocomplétion `@`, panneau « Dans la scène », encart « IA indisponible »).
- `src/main.ts` + `src/app/` : **l'interface autour du rendu**. `main.ts` ne garde que le cœur partagé (éditeurs,
  objet en cours de chaque onglet `states`, `setObject`, `switchEditor`, `confirmDiscard`, `libraryChanged`, qualité,
  langue, démarrage) et l'objet `App` (`src/app/types.ts`) passé aux modules, qui n'appellent que lui :
  `library.ts` (colonne Bibliothèque, recherche, sélection, enregistrer / copie / nouveau), `prompt.ts` (source de
  l'IA, modèles, clés, historique, envoi), `scene.ts` (vues : panneau « Dans la scène », « + Ajouter », reprise des
  originaux, catalogue « @ »), `children.ts` (édition d'une lune ou d'un compagnon), `background.ts` (fond partagé),
  `importer.ts` (fiche JSON, glisser-déposer), `exports.ts` (menu Exporter), `demo.ts` (session invitée, badge des prompts), `account.ts` (compte du service en ligne). Outils
  d'interface communs : `src/ui/dom.ts` (`$`, `storage`, `toast`, `busy`, `thumbnail`), `src/ui/icons.ts`.
- `src/editors/` : un éditeur par type (`Editor` dans `types.ts`) : rendu, exports, textes d'UI ; prompt d'une vue dans `viewCompose.ts`.
- `src/i18n/` : langues. `fr.ts` est la source des textes (le type `MessageKey` en dérive), `en.ts` doit avoir toutes les
  clés (vérifié par TypeScript). Les libellés des paramètres restent en français dans `shared/*.ts` et sont traduits
  dans `spec.<langue>.ts` par chemin (`planet.terrain.size`). Pour une nouvelle langue : `xx.ts` + `spec.xx.ts`, l'inscrire
  dans `locales` ; `tests/i18n.test.ts` signale tout manque. Dans le HTML : `data-i18n`, `data-i18n-title`,
  `data-i18n-aria`. Les `doc` des paramètres (lus par l'IA) restent en anglais.
- `src/render/quality.ts` : **adaptation à la configuration** (niveaux low / medium / high d'après la carte
  graphique, `DISPLAY_PROFILES`, `exportProfile` selon la machine, `DynamicResolution`, `benchmarkGpu` si le nom de
  la carte est masqué). Ne jamais tester `mobile` dans le code de rendu : passer par `ctx.quality()` /
  `ctx.exports()`. Mesurer les coûts en rendu logiciel (SwiftShader, petite fenêtre). Détails et mesures :
  [docs/notes/qualite.md](docs/notes/qualite.md).
- `src/render/viewer.ts` : renderer, caméra (`orbit` pour les objets, `inside` pour les skyboxes), post-traitement.
- `src/render/planet/` : **planètes** (le plus gros morceau) : textures précalculées (`bake.ts`, passe 2 par
  variante), niveau de détail selon la taille à l'écran et relief fin au rendu, tectonique, érosion, villes (plans
  des rues, villes flottantes en flocons), lave, neige, cratères, calottes, nuages en couches et volumétriques
  (expérimental), atmosphère, anneaux et leurs ombres, lunes (`shared/moons.ts`), orientation, **pinceau et gomme**
  (villes, forêts, glace peintes par-dessus les curseurs : `shared/paint.ts`, `paintMask.ts`, `src/app/paint.ts`). **Lire
  [docs/notes/planetes.md](docs/notes/planetes.md) avant d'y toucher** : choix d'Hugo, essais refusés, pièges.
- `src/render/sky/` : **ciel** (étoiles évaluées à la résolution finale, fond diffus en direct sur ordinateur,
  précalculé sur mobile ; voie lactée refaite d'après le panorama de l'ESO). Détails :
  [docs/notes/ciel.md](docs/notes/ciel.md).
- `src/render/star/` : **étoiles** (photosphère, couronne, éruptions en arcs 3D, systèmes doubles ou triples avec
  `StarSystem` et `shared/companions.ts`, édition d'un enfant dans `src/app/children.ts`). Détails :
  [docs/notes/etoiles.md](docs/notes/etoiles.md).
- `src/render/blackhole/` : **trou noir** (lancer de rayons courbés, sphère qui redessine tout le fond, objets
  placés derrière déformés par `lensTargets`). Détails : [docs/notes/trou-noir.md](docs/notes/trou-noir.md).
- `src/render/galaxy/` : **galaxie vue de l'extérieur** (deux couches de cartes, lancer de rayons dans une boîte,
  étoiles en points). Détails : [docs/notes/galaxies.md](docs/notes/galaxies.md).
- `src/render/asteroids/` : **champ d'astéroïdes dans lequel on se place** (vol libre, bloc répété autour de la
  caméra, dépôts de glace ou de métal). Détails : [docs/notes/asteroides.md](docs/notes/asteroides.md).
- **Vues** (`shared/view.ts`, `server/compose.ts`, `src/editors/view.ts`, `src/render/view/`, `src/app/scene.ts`) :
  composition par prompt en deux temps (compose puis generate), copies liées à la bibliothèque (`shared/link.ts`,
  reprise automatique), réglages « Dans l'image », déplacement à la souris, ajout à la main. Nombreuses corrections
  après les essais d'Hugo : **lire [docs/notes/vues.md](docs/notes/vues.md) avant d'y toucher**.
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
  **Ollama** : contexte demandé à 16 384 jetons (`OLLAMA_CONTEXT` ; à 4096 par défaut, le prompt d'une planète était
  tronqué en silence) et **retouche en deux temps** (`twoSteps` : plan en mots et rubriques touchées, puis seulement
  ces rubriques ; en un temps, le modèle recopiait la fiche et oubliait les dernières rubriques). Détails et mesures :
  [docs/notes/ia.md](docs/notes/ia.md).
- **Prompt en attente** : un seul à la fois ; le résultat ne va qu'à l'objet du prompt, reconnu à son tableau
  `history`, **remplacé à chaque changement d'objet** (à respecter pour toute nouvelle façon de changer d'objet).
  Détails : [docs/notes/interface.md](docs/notes/interface.md).
- **Annuler / rétablir** (Ctrl+Z, Ctrl+Maj+Z / Ctrl+Y, boutons ↶ ↷) et **avant / après** (maintenir C) :
  `src/app/undo.ts`. La pile d'un objet est rangée sous son tableau `history` (même règle) ; tout passe par
  `markDirty` → `Undo.touched`. Un changement qui n'est pas une retouche (reprise automatique) passe par
  `undo.untracked` ; un prompt annulé n'est plus envoyé à l'IA. Détails : [docs/notes/interface.md](docs/notes/interface.md).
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
- Interface (encart sans IA, enregistrer une copie, recherche et sélection, autocomplétion « @ », dé, menu
  Paramètres et thème, dossier des créations) : [docs/notes/interface.md](docs/notes/interface.md).
- **Panneau « Photo »** (focale, profondeur de champ, balance des blancs, vignetage, grain… ; `DofPass`, doublures
  de profondeur) et panneau « Lumière » (couleur de la lumière) : [docs/notes/photo.md](docs/notes/photo.md).
- Le fond (skybox) des planètes et étoiles est partagé : `EditorContext.background()` ; `usesBackground` par éditeur.
  Il se choisit dans le sélecteur « Fond » en haut à gauche de la vue. C'est une copie lue au choix : enregistrer
  ou supprimer une skybox passe par `libraryChanged` (`main.ts`, puis `Background.libraryChanged`), qui met le fond à jour aussitôt (avant, il
  gardait l'ancienne version, signalé par Hugo). Les vues reprennent leurs copies à l'affichage (`Scene.sync`) sans
  devenir « non enregistrées » (reprise automatique, pas une retouche).
- Étoile en GLB : sphère émissive figée ; couronne et halo ne s'exportent pas (paramètres dans les extras).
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
- **Textures en flottants 32 bits (`FloatType`) jamais interpolées** (`LinearFilter`, le défaut des cibles de
  rendu) : il faut `OES_texture_float_linear`, absente de la plupart des téléphones, où la texture se lit en noir.
  Disque du trou noir invisible sur mobile (signalé par Hugo, 2026-11-20) : sa table de couleurs était ainsi. Prendre
  `HalfFloatType` (`DataUtils.toHalfFloat`) ou `NearestFilter`. L'émulation mobile de Playwright ne le montre pas
  (carte graphique du PC).
- `Color.setStyle(hex, SRGBColorSpace)` donne déjà du linéaire : ne pas reconvertir (rochers presque noirs sinon).
- GLSL : `pow(x, y)` est indéfini pour x < 0 (NaN selon le pilote, et un NaN **précalculé dans une texture** échappe
  au filet de sécurité) : carré par multiplication, ou `max(x, 0.0)` avant `pow`.
- `ObjectSpec.migrate` convertit une fiche ancienne avant validation (planète < v5 : tempêtes gazeuses) ;
  `ObjectSpec.constrain` fait respecter les contraintes entre champs après un tirage aléatoire.
- Le dé crée un **nouvel** objet (id nul, nom par défaut) après confirmation : il ne doit jamais écraser l'objet
  de la bibliothèque d'où l'on vient. Pas de confirmation entre deux tirages (`State.rolled`, remis à faux par
  `markDirty` à toute retouche : curseur, prompt, nom, chargement). Il tire **tout**, lunes et compagnons compris
  (`extra.random`) ; un test fait échouer tout réglage oublié (voir [docs/notes/interface.md](docs/notes/interface.md)).
- `-x ** 2` est une erreur de syntaxe JavaScript que TypeScript 7 ne signale pas : écrire `-(x ** 2)`.
- Couleurs : les uniformes passent par `THREE.Color` (linéaire) ; les cibles sRGB encodent à l'écriture.

## Service en ligne (arrêté le 2026-12-03, code gardé ; demande d'Hugo du 2026-11-04)

**Arrêté** pour ne pas payer sans utilisateurs : remplacé par la version statique (voir plus haut). Le code (comptes,
IA fournie, quotas, image Docker, `deploy.yml`) reste et ses tests tournent toujours ; pour le relancer : projet
Supabase, conteneur Scaleway, `PUSH_SERVICE_IMAGE`, mentions légales du service (historique Git). Ce qui suit
décrit le service tel qu'il était.

Produit principal à venir : service hébergé avec comptes, utilisable sur PC et mobile. L'application de bureau
(winget) et l'auto-hébergement restent, avec leur bibliothèque locale séparée (plus tard : connecter le téléphone au
serveur local par QR code, et « Envoyer vers mon compte » depuis l'application de bureau). Ordre : service en ligne
(étape 1 comptes, faite ; étape 2 IA fournie et quotas, faite ; mise en ligne ; bêta sur invitation), puis interface mobile,
puis application installable. Politique économique (décidée le 2026-11-08, détails dans la note) : **bêta gratuite**,
quota de prompts **par jour** et nombre de créations limité, tous les réglages et tous les types gratuits ; plus tard
un **abonnement** (plus de prompts, plus de créations), contenu à décider avec les testeurs de la bêta ; garde-fou
de dépense = **limite mensuelle sur la clé Anthropic** de production. **Compte obligatoire avant tout** (choix d'Hugo : jamais
faire créer quelque chose pour réclamer un compte ensuite). Supabase (projet d'essai `astraviewer-dev`), connexion par
code à 6 chiffres, e-mails par Resend (`noreply@astraviewer.com`), IA fournie Claude Haiku et quotas par compte.
Sécurité : clés et URL de la base seulement dans `.env`, jamais dans la conversation ni affichées ; MCP de Supabase
non branché ; essais réels seulement sur le projet d'essai.
Détails (Supabase, comptes, e-mails, IA fournie, quotas, prompt de vue, tests) :
[docs/notes/service.md](docs/notes/service.md).

Le stockage passe par `LibraryStore` avec un identifiant d'utilisateur (`userOf(req)` : `local`, un invité de la
démo ou un compte ; le cloisonnement est testé). Ne pas s'en éloigner :
- **Le rendu reste dans le navigateur** (GPU du visiteur) : le serveur ne fait que stocker et appeler l'IA, ce qui
  garde l'hébergement peu coûteux. Éviter tout rendu côté serveur.
- **Un objet = une petite fiche JSON** (+ vignette) : facile à stocker en base. Le serveur valide toujours avec
  `sanitize` (ne jamais faire confiance au client), y compris la fiche jointe à un prompt (`trustedRequest`,
  `trustedCurrent`) ; vignette PNG de 1 Mo au plus, corps de 2 Mo hors application locale.
- Ne jamais accéder à la bibliothèque hors de `store.ts` / `supabaseStore.ts`.
- En-têtes de sécurité et CSP stricte (`server/security.ts`, vérifiée sur l'interface compilée : `npm run test:app`),
  limite de débit par adresse en démo et en service (`RATE_LIMIT_PER_MINUTE`, `TRUST_PROXY` à vérifier au premier
  déploiement), enregistrements d'un même compte l'un après l'autre (`Serial`). Détails : [docs/notes/service.md](docs/notes/service.md).
- L'IA locale (Ollama) ne convient pas à un service public : il faudra un fournisseur hébergé (Claude), avec la clé
  côté serveur uniquement, et des quotas par compte.
- Les gros fichiers d'export sont générés dans le navigateur et téléchargés directement : ne pas les faire transiter
  par le serveur.

## Application de bureau (Electron, installeur Windows, paquets Linux)

Electron, installeur Windows en un clic (NSIS, Ollama proposé) et, pour Linux, `.deb` + AppImage (construits et
essayés sans écran par GitHub sur Ubuntu avant envoi), publiés par GitHub Actions dans le dépôt public
`HugoHumbert/AstraViewer-releases` (tag `v*`), mises à jour automatiques, catalogue winget (`HugoHumbert.AstraViewer`,
première fiche soumise, en attente chez Microsoft). **Piège** : le terminal de VS Code définit
`ELECTRON_RUN_AS_NODE=1`. Détails : [docs/notes/bureau.md](docs/notes/bureau.md).

## Mode démo (invités sur le PC d'Hugo)

Invitations (`server/demo.ts`, `npm run demo:invite`), cookie, quota par jour, tunnel cloudflared ; pas de comptes.
Guide : `docs/demo.md` ; notes : [docs/notes/demo.md](docs/notes/demo.md).

## Feuille de route

1. ~~Planètes~~ · ~~Skyboxes~~ (exports HDR, PNG panorama, cubemap zip ; fond au choix) · ~~Étoiles~~ (éruptions, systèmes doubles ou triples) · ~~Trous noirs~~ · ~~Galaxies~~
2. ~~Ceintures d'astéroïdes~~ · ~~adaptation à la configuration~~
3. ~~Vues composées par prompt~~ · ~~réglages manuels des éléments d'une vue~~ (position, taille)
   · ~~mode démo~~ (invitations, file d'attente, quotas, tunnel)
4. ~~Claude et ChatGPT comme fournisseurs d'IA~~ (Claude essayé avec une vraie clé, ChatGPT pas encore) ; ~~application de bureau~~ (installeur Windows, publié par GitHub Actions) ; script d'import
   Blender fidèle (matériaux, atmosphère)
5. Site public en version statique sur GitHub Pages (2026-12-03) ; service en ligne arrêté, code gardé :
   Comptes utilisateurs et hébergement (service en ligne) : ~~comptes~~ (connexion par code, bibliothèque Supabase) ;
   ~~IA fournie et quotas~~ ; mise en ligne ; bêta sur invitation ; puis interface mobile
6. ~~Vaisseaux / stations spatiales~~ : stations abandonnées (2026-10-30) ; vaisseaux mis de côté (2026-11-29, branche locale `vaisseaux-prototype`)
