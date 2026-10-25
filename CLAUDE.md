# AstraViewer — mémoire du projet

## Contexte et objectif

Hugo prépare un court métrage ou un jeu vidéo sur le Surfer d'argent. AstraViewer génère les décors
spatiaux : beaux, crédibles, navigables en 3D, dans un style à la fois réaliste et artistique
(références : Star Citizen, Mass Effect).

- Types d'objets : planètes (fait), skyboxes (fait), étoiles, trous noirs, vaisseaux/stations (à venir).
- Chaque objet se crée ou s'édite **par prompt** (mode central) ou par **réglages manuels** (surtout pour retoucher).
- Les objets s'enregistrent et se nomment (bibliothèque).
- Plus tard : des **vues** composées par prompt (« la skybox toto, et à droite la planète tata qui occupe une bonne partie
  de l'écran »). Si aucun objet nommé n'est donné, l'IA crée les objets puis la vue. Un mode manuel des vues est
  possible plus tard.
- Exports : images (PNG haute résolution) **et** environnements pour naviguer dans Blender ou Unreal (GLB, HDR, cubemaps).
- Cible : navigateur desktop et mobile.

## Façon de travailler (préférences d'Hugo)

- Échanges en français ; interface et commentaires du code en français.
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
```

IA : Ollama local (`OLLAMA_URL`, défaut http://localhost:11434 ; `OLLAMA_MODEL`, défaut `qwen3:14b` ; `qwen3.6` existe
aussi, meilleur mais plus lent). Pas encore de clé API Anthropic ; prévoir Claude comme second fournisseur.
Machine d'Hugo : Windows 11, RTX 5080 16 Go.

## Architecture

- `shared/` : partagé client/serveur.
  - `spec.ts` : description des paramètres. **Une seule source** pour les curseurs du mode manuel, le JSON Schema imposé
    à l'IA et la validation (`sanitize` borne, complète, rejette). Le champ `doc` (en anglais) est lu par l'IA : y mettre
    des valeurs typiques.
  - `planet.ts`, `skybox.ts` : spécifications par type. `registry.ts` : registre et types d'API.
- `server/` : Express. `app.ts` (`createApp(dossierBibliothèque)`, testable), `index.ts` (démarrage), `llm.ts`
  (prompts système, conseils de direction artistique par type, appel Ollama avec `format` = schéma, `think: false`).
- `src/editors/` : un éditeur par type (`Editor` dans `types.ts`) : rendu, exports, textes d'UI. `main.ts` est générique
  (un état par type, onglets, bibliothèque, prompt, exports).
- `src/render/viewer.ts` : renderer, caméra (`orbit` pour les objets, `inside` pour les skyboxes), post-traitement.
- `src/render/planet/` : shaders précalculés en textures équirectangulaires (`bake.ts`), atmosphère par diffusion
  Rayleigh/Mie (lancer de rayons), anneaux et ombre analytique des anneaux (`ringShadow.ts`).
- `src/render/sky/` : ciel. Fond diffus (voie lactée, nébuleuses, galaxies) précalculé en panorama HalfFloat ;
  **étoiles évaluées à la résolution de l'image finale** (nettes à l'écran comme à l'export). Le canal alpha du fond
  diffus porte la transmission de la poussière (elle masque les étoiles).
- `src/render/glsl/noise.glsl` : bruit simplex 3D, fBm, crêtes, cratères, `dirFromUv`.
- `src/export/` : GLB planète, encodeur HDR (RGBE), téléchargement.

## Décisions techniques et pièges connus

- Un objet = une fiche de paramètres ; le rendu est recalculé par des shaders procéduraux. L'IA ne dessine pas : elle
  choisit des valeurs.
- Le premier prompt sur un objet vierge tire une graine aléatoire (`randomizeSeed`), sinon toutes les créations
  auraient la même géographie. Les modifications gardent la graine.
- Un seul bouton « Modifier » : on part toujours d'un objet existant (celui par défaut au besoin).
- Les curseurs de taille sont de vraies tailles (fréquence = constante / taille), pas des fréquences.
- `antialias` du renderer est ignoré avec l'EffectComposer : le MSAA est sur la cible du composer (`samples: 4`).
- Export d'image : textures recalculées en 8K puis rendu suréchantillonné 2×. Les étoiles sont dimensionnées pour
  l'image finale (`updatePixelAngle(hauteur finale)`).
- Gros précalculs (exports 8K) : rendu et relecture **par bandes de 256 lignes** pour éviter le délai GPU de Windows.
- Convention UV : celle de `SphereGeometry` (voir `dirFromUv`). Relecture WebGL de bas en haut, d'où les retournements.
- GLB : l'atmosphère n'est pas exportable comme géométrie ; ses paramètres vont dans les extras glTF
  (`astraviewer.atmosphere`). Import Blender/Unreal pas encore vérifié par Hugo (surveiller le canal vert des normales).
- Couleurs : les uniformes passent par `THREE.Color` (linéaire) ; les cibles sRGB encodent à l'écriture.

## Feuille de route

1. ~~Planètes~~ · ~~Skyboxes~~ (exports HDR, PNG panorama, cubemap zip ; fond des planètes au choix)
2. Étoiles, puis trous noirs (lentille gravitationnelle, disque d'accrétion)
3. Vaisseaux / stations spatiales (à cadrer : génération par modules assemblés, voir discussion du 2026-10-25)
4. Vues composées par prompt (composition à l'écran → placement caméra/objets)
5. Claude comme fournisseur d'IA ; script d'import Blender fidèle (matériaux, atmosphère)
