# Version statique (GitHub Pages) : notes détaillées

À tenir à jour comme CLAUDE.md, à lire avant de travailler sur ce sujet.

## Pourquoi (décision d'Hugo du 2026-12-03)

Peu d'utilisateurs : pas question de payer un service que personne n'utilise (Supabase Pro ≈ 25 $ par mois,
Scaleway, IA fournie). Le site public devient une **page statique sur GitHub Pages**, gratuite, **dépôt rendu
public** (choix d'Hugo, plutôt que Cloudflare Pages qui gardait le dépôt privé et la CSP en en-tête). Le code du
service en ligne (comptes, IA fournie, quotas, Docker, Scaleway) **reste dans le dépôt**, testé, pour le
redéployer si AstraViewer a du succès (voir [service.md](service.md)). Choix d'Hugo : **arrêt direct** du service,
sans transition pour les comptes de la bêta.

## Ce que fait la version statique

- `--mode static` (`npm run dev:static`, `npm run build:static` → `build/pages/`) : `__STATIC__` vrai,
  adresses relatives (`base: './'`, le site marche à la racine d'un domaine comme dans un sous-dossier).
- `src/api.ts` garde la même interface (`Api`) ; en statique, chaque appel va à `src/static/backend.ts`, chargé au
  premier appel, qui fait dans le navigateur ce que fait `server/app.ts` pour l'application locale (mêmes
  vérifications : `sanitize`, identifiants, `MAX_PROMPT`, vignette PNG). Les erreurs portent un `code` traduit
  comme une réponse du serveur.
- **Bibliothèque** : IndexedDB (`src/static/library.ts`, base `astraviewer`, clé `type/id`, vignette en adresse
  `data:`). Propre au navigateur et à l'appareil : pas de synchronisation, exporter la fiche pour la déplacer.
- **IA** : le code d'IA du serveur est repris tel quel (`server/llm.ts`, `compose.ts`, `claude.ts`, `openai.ts`) ;
  seul `server/aiKeys.ts` (fichiers du disque) est remplacé à la compilation par `src/static/keys.ts` (stockage de
  la page, plugin `astra-static-keys` de `vite.config.ts`). `globalThis.process?.env` pour les réglages,
  `dangerouslyAllowBrowser` pour les bibliothèques d'Anthropic et d'OpenAI (sans effet côté serveur).
  - Claude et ChatGPT avec **la clé du visiteur**, gardée dans son navigateur et envoyée seulement au fournisseur.
    Les deux API acceptent les appels d'une page web (préliminaire CORS vérifié le 2026-12-03). La bibliothèque
    d'Anthropic envoie la clé en `authorization`.
  - **Ollama** sur l'ordinateur du visiteur, appelé directement (`http://localhost:11434`, permis depuis une page
    HTTPS par Chrome, Edge et Firefox ; pas Safari). Ollama doit autoriser l'adresse du site :
    `OLLAMA_ORIGINS=<origine>`, que l'encart « IA locale pas prête » donne (`ai.offlineStatic`). Le navigateur
    peut aussi demander l'accès au réseau local.
  - **Pas d'IA fournie** : une clé dans une page statique serait publique.
- Pas de compte, pas de dossier de bibliothèque, pas de démo (`forbidden`). Mentions légales dans le menu
  Paramètres (`#legal-setting`) ; `public/legal/` décrit maintenant le site statique (hébergeur GitHub, aucune
  donnée gardée). Celles du service sont dans l'historique Git (avant le 2026-12-03).
- **Sécurité** : CSP en balise `<meta>` (GitHub Pages ne permet pas de choisir les en-têtes ; `frame-ancestors`
  y est ignoré, donc la page peut être mise dans un cadre). `connect-src` limité au site, Anthropic, OpenAI et
  Ollama local.

## Publication

- `.github/workflows/ci.yml`, tâche `pages` : après les tests, sur main, `vite build --mode static` puis
  `actions/deploy-pages`. Pages réglé sur « GitHub Actions » dans le dépôt.
- Domaine : **<https://app.astraviewer.com>** (2026-12-03 ; `hugohumbert.github.io/AstraViewer` y redirige).
  DNS chez Cloudflare : CNAME `app` → `hugohumbert.github.io`, **sans proxy** (nuage gris : GitHub délivre
  le certificat), et TXT `_github-pages-challenge-HugoHumbert` (domaine vérifié chez GitHub, personne d'autre
  ne peut prendre ses sous-domaines). Domaine réglé dans l'API Pages (`cname`), pas de fichier `CNAME` (inutile
  avec une publication par Actions). Origine à autoriser dans Ollama : `OLLAMA_ORIGINS=https://app.astraviewer.com`.
- L'image Docker du service est toujours construite et essayée, mais plus envoyée à Scaleway (variable du dépôt
  `PUSH_SERVICE_IMAGE` à `true` pour reprendre).

## Tests

`npm run test:static` (`playwright.static.config.ts`, `e2e-static/`) : compile, sert `build/pages/` avec
`vite preview` (port 5176) et vérifie qu'aucune requête ne part vers `/api/`, la bibliothèque après
rechargement, les mentions légales, Ollama injoignable puis simulé, Claude simulé (clé refusée, clé gardée,
appel direct). Fait partie de `npm run check`. **Piège Playwright** : `request.headers()` ne donne pas tous les
en-têtes d'une requête vers une autre origine ; prendre `allHeaders()`.

## À surveiller

- Le module d'IA (bibliothèques d'Anthropic et d'OpenAI, ≈ 170 Ko compressés) est chargé au démarrage, car l'état
  des IA et la bibliothèque passent par le même module. À découper si le démarrage en souffre.
- Les comptes de la bêta et leurs créations en ligne ne sont pas repris (choix d'Hugo).
