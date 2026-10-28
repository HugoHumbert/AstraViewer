# AstraViewer

Générateur de décors spatiaux (planètes, étoiles, trous noirs, astéroïdes, skyboxes) et de vues composées,
piloté par prompt ou par réglages manuels, avec export d'images et de modèles 3D.

## Lancer

```
npm install
npm run dev
```

- Interface : http://localhost:5173 (depuis un téléphone sur le même réseau : http://<ip-du-pc>:5173)
- API : http://localhost:5174 (bibliothèque et appels à l'IA)

## Application de bureau (Windows)

`npm run build:exe` fabrique `release/AstraViewer.exe` (environ 100 Mo, sans rien à installer) :
- un double-clic ouvre l'application dans le navigateur ; une icône dans la zone de notification
  (près de l'horloge) montre qu'elle tourne : clic = ouvrir, clic droit → Quitter ;
- les créations sont rangées dans `Documents\AstraViewer\library` (dossier modifiable en bas de la colonne
  Bibliothèque : « Changer… ») ; clés d'IA et `.env` facultatif dans `Documents\AstraViewer` ;
- relancer l'exécutable rouvre simplement la page ; le serveur n'est joignable que depuis cet ordinateur ;
- journal : `%LOCALAPPDATA%\AstraViewer\astraviewer.log`.

L'exécutable n'est pas signé : au premier lancement, Windows (SmartScreen) affiche « Windows a protégé
votre ordinateur » ; « Informations complémentaires » puis « Exécuter quand même ».
L'IA locale (Ollama) s'installe à part ; Claude et ChatGPT marchent avec une clé.

## Démo pour des invités

`npm run demo` ouvre l'application à des invités depuis ce PC (lien personnel, quota de prompts, tunnel
Cloudflare). Voir [docs/demo.md](docs/demo.md).

## Tests

```
npm test           # unitaires (Vitest)
npm run test:e2e   # bout en bout dans Edge (Playwright)
npm run check      # TypeScript + tout
```

L'IA passe par Ollama (`OLLAMA_URL`, par défaut http://localhost:11434 ; modèle par défaut
`OLLAMA_MODEL=qwen3:14b`), gratuit et local. Claude et ChatGPT sont aussi possibles, payants : choisir leur
onglet en haut du prompt et y coller une clé d'API (vérifiée, puis gardée sur le serveur dans `.astra/keys.json`),
ou la mettre dans `.env` (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` ; modèle `.env.example`). Une seule IA à la fois :
Local, Claude ou ChatGPT.

## Langues

Interface en français et en anglais (langue du système par défaut, sélecteur en haut à droite).
Ajouter une langue : voir [src/i18n/index.ts](src/i18n/index.ts).

## Import

Une fiche JSON exportée se réimporte avec le bouton « Importer » ou en la déposant sur la vue.

## Principe

Un objet est une **fiche de paramètres**. Le schéma de chaque type ([shared/planet.ts](shared/planet.ts))
sert à la fois aux curseurs du mode manuel, au format imposé à l'IA et à la validation des fiches.
Le rendu est calculé à partir de la fiche par des shaders procéduraux, précalculés en textures
équirectangulaires ([src/render/planet/](src/render/planet/)) : ce que montre la visionneuse est ce qui est exporté.

Les objets enregistrés sont dans `library/<type>/<id>.json` (+ vignette `.png`), non versionnés. Un autre dossier
se choisit dans l'interface (« Dossier des créations », en bas de la bibliothèque), avec ou sans déplacement des
créations ; le choix est gardé dans `.astra/settings.json`.

## Exports

| Type | Format | Contenu |
|---|---|---|
| Planète | PNG 1080p / 4K | la vue, textures 8K et suréchantillonnage 2× |
| Planète | GLB 4K / 8K | sphère + textures (couleur, normales, rugosité, émission), nuages, anneaux. 1 unité = 1 rayon planétaire |
| Étoile | PNG 1080p / 4K | la vue (surface, couronne, effets de lentille) |
| Étoile | GLB | sphère émissive, texture 4K |
| Trou noir | PNG 1080p / 4K | la vue, lentille gravitationnelle comprise (non exportable en 3D) |
| Astéroïdes | PNG 1080p / 4K | la vue |
| Astéroïdes | GLB | un bloc du décor (à répéter en tuiles), rochers instanciés (EXT_mesh_gpu_instancing, Blender 3.6+) |
| Vue | PNG 1080p / 4K | l'image cadrée (16:9), textures des planètes en haute résolution |
| Vue | GLB | la scène : planètes, étoiles, astéroïdes, caméra et lumière (fond à exporter en HDR) |
| Skybox | HDR 8K (.hdr) | panorama équirectangulaire HDR : fond de scène Blender (World), HDRI Backdrop Unreal |
| Skybox | PNG 8K | panorama tonemappé |
| Skybox | Cubemap (.zip) | 6 faces PNG 2048 (px, nx, py, ny, pz, nz) |
| Tous | JSON | la fiche de paramètres |

L'atmosphère est un effet de rendu : elle n'est pas dans le GLB, mais ses paramètres sont dans les
extras glTF (`astraviewer.atmosphere`) pour la recréer dans Blender ou Unreal.
