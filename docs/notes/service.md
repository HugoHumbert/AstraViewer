# Service en ligne : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

> **Service arrêté le 2026-12-03** (décision d'Hugo : peu d'utilisateurs, pas question de payer Supabase Pro,
> Scaleway et l'IA fournie pour rien). Le site public est la version statique ([statique.md](statique.md)). Tout
> le code ci-dessous reste et ses tests tournent. Pour relancer : projet Supabase (migrations de
> `supabase/migrations/`), conteneur Scaleway et ses secrets, variable du dépôt `PUSH_SERVICE_IMAGE=true` (envoi de
> l'image par `ci.yml`), `deploy.yml`, DNS de `app.astraviewer.com` vers Scaleway (il pointe maintenant vers GitHub Pages), et les mentions légales du
> service (`public/legal/`, version du 2026-11-08 dans l'historique Git). Le reste de cette note décrit le service
> tel qu'il était.
>
> **Supprimé le 2026-12-03 (tout est à recréer)** : chez Scaleway, l'espace de noms des conteneurs (essai et
> production, avec leurs secrets), le registre `astraviewer` et la clé d'API ; sur GitHub, les secrets `SCW_*` et
> les variables `SCW_CONTAINER_*` / `SERVICE_URL_*` ; la clé Anthropic de production ; le projet Supabase de
> production (comptes de la bêta non repris) ; les clés Resend (`supabase-prod`, `supabase-smtp` : en créer une
pour le SMTP de Supabase au besoin) ; lignes de production de `.env` mises en commentaire. L'organisation Supabase est repassée en offre gratuite ; seul reste
> le projet d'essai `astraviewer-dev` (mis en pause après une semaine sans activité : le réveiller avant
> `npm run test:supabase`).

- **Politique économique** (décisions d'Hugo du 2026-11-08) :
  1. **Bêta gratuite**, sur invitation ; on absorbe les coûts. Pas de paiement tant qu'on ne sait pas comment le
     service est utilisé (encaisser demande statut, TVA, CGV, Stripe).
  2. **Quota de prompts par jour** (`SERVICE_PROMPTS_PER_DAY`, 10) et créations limitées (`SERVICE_MAX_ITEMS`, 50),
     comme aujourd'hui ; tous les types et tous les réglages gratuits.
  3. Plus tard, un **abonnement** : plus de prompts et plus de créations. Hugo demandera aux testeurs de la bêta
     (Reddit) ce qu'ils voudraient comme offre payante avant de la fixer.
  4. Garde-fou de dépense : **limite mensuelle sur la clé Anthropic** de production (console Anthropic), pas de
     plafond global dans le code pour l'instant. Limite atteinte : chaque prompt échoue et **est rendu** au quota
     (`refund` de `servicePolicy`), message `providerRateLimit`.

  Estimations du 2026-11-08 : Haiku ≈ 0,0012 $ par prompt, soit ≈ 0,36 $ par mois pour un compte qui épuise ses 10
  prompts chaque jour (≈ 3,6 $ s'il ne fait que des vues, 10 appels au plus chacune). Coûts fixes : Supabase de
  production en offre payante (l'offre gratuite met en pause un projet inactif une semaine ; ≈ 25 $ par mois, à
  vérifier), Scaleway à l'usage (quelques euros), Resend gratuit au début (≈ 100 e-mails par jour).
- **Mentions légales et confidentialité** (2026-11-08) : `public/legal/fr.html` et `en.html` (pages statiques,
  lisibles sans compte ; la française prévaut), liens « Mentions légales et confidentialité » sur l'écran de
  connexion et dans la rubrique Compte (`a.legal-link`, langue de l'interface). Choix d'Hugo : son vrai nom, **pas
  d'adresse postale**, contact `admin@astraviewer.com`. Hébergeur Scaleway SAS (adresse du siège à revérifier sur
  scaleway.com, leur page refuse la lecture automatique). Prestataires cités : Scaleway, Supabase, Resend,
  Anthropic, Cloudflare ; **à tenir à jour** à tout nouveau prestataire ou nouvelle donnée gardée
  (`tests/legal.test.ts` vérifie les deux langues). Modèle sérieux, pas un avis d'avocat.
- **Suppression du compte** (RGPD, 2026-11-08) : « Supprimer mon compte » (menu Paramètres, confirmation) →
  `DELETE /api/account` : vignettes (le stockage ne suit pas la base ; un échec arrête tout), créations
  (`LibraryStore.removeAll`), adresse retirée de la liste de la bêta, puis le compte (`Accounts.remove`,
  `auth.admin.deleteUser` avec la clé secrète ; quotas et tickets suivent par `on delete cascade`). Permise même à un
  compte retiré de la bêta. Le jeton, vérifié par sa signature, reste lisible jusqu'à son expiration (une heure au
  plus) mais ne permet plus rien (le compte n'existe plus en base : enregistrer ou prendre un prompt échoue) ; le
  navigateur l'oublie aussitôt. Vérifié contre le projet d'essai (`npm run test:supabase`).
- **IA fournie en panne** (clé refusée, limite mensuelle atteinte, erreur d'Anthropic) : en service, code
  `aiUnavailable` (503) et message simple « momentanément indisponible, ce prompt ne vous est pas décompté » ; le
  détail du fournisseur reste dans le journal (avant : « changez la clé dans l'onglet de cette IA », absurde ici).
  Un refus de la demande (`refused`) reste montré tel quel.
- **Compte obligatoire avant tout** (choix d'Hugo : ne jamais faire créer quelque chose pour réclamer un compte
  ensuite, « ça fait malhonnête » ; donner envie par des images). L'écran de connexion renvoie vers l'installeur
  pour qui ne veut pas de compte.
- **Supabase** (organisation AstraViewer, projet `astraviewer-dev`, Irlande `eu-west-1`, offre gratuite ; un
  projet distinct pour la production, voir ci-dessous). Choisi pour comptes + Postgres standard + stockage en un, code ouvert,
  Europe. Le navigateur ne parle **jamais** à la base : table `items` (RLS sans règle, droits retirés à `anon` et
  `authenticated`) et stockage privé `thumbnails` (`<utilisateur>/<type>/<id>.png`), atteints par le serveur avec la
  clé secrète. Scripts dans `supabase/migrations/`, appliqués par `npm run db:migrate` (outil `supabase@3.0.0` figé,
  `SUPABASE_DB_URL` = chaîne « Session pooler », IPv4 ; mot de passe avec `&` : ne pas sourcer `.env` dans bash,
  `process.loadEnvFile`). Le MCP de Supabase n'est pas branché (accès à tout le compte).
- **Projet Supabase de production** (2026-11-18) : `astraviewer`, organisation « AstraViewer Production » en offre
  Pro (l'organisation d'essai reste gratuite), Irlande, calcul Micro. Création : Data API gardée (le serveur passe
  par elle), accès automatique des nouvelles tables **décoché**, RLS automatique coché. Réglé comme l'essai : SMTP
  Resend (clé dédiée « supabase-prod »), modèle `code.html` dans les deux modèles, sujet « Your AstraViewer code »,
  code à 6 chiffres. Clés dans `.env` sous `SUPABASE_PROD_*` (fichier rangé par blocs : essai, production, IA).
  Migrations : `npm run db:migrate -- --prod [--dry-run]` ; l'outil exige `--yes` hors terminal interactif (à ne
  passer qu'avec l'accord d'Hugo). Mot de passe avec `?` : **encodé** dans l'adresse (`%3F`), sinon l'outil ne la
  lit pas. Vérifié après coup : les 5 tables refusent la clé publique (401) et répondent à la clé secrète, stockage
  `thumbnails` privé (PNG, 2 Mo).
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
  `useAccount` (`src/api.ts`), 401 `signIn` → session oubliée sur cet appareil (`signOut({ scope: 'local' })`)
  puis rechargement (sans l'oubli, un jeton refusé faisait recharger la page sans fin). Quota illisible (base
  indisponible) : `/api/session` répond quand même, sans `quota` (sinon l'interface se croyait en application
  locale). Enregistrement de plusieurs objets d'une vue interrompu (quota) : ceux déjà enregistrés restent rattachés. Rubrique Compte (adresse, Se déconnecter, Supprimer mon compte) dans le menu
  Paramètres. Langue de l'interface gardée dans `user_metadata.locale` (à la création, puis à chaque connexion et
  changement de langue) : e-mails en français si `fr`, sinon en anglais.
- **E-mails** : domaine `astraviewer.com` (Cloudflare), envoi par Resend (Irlande, SMTP `smtp.resend.com:465`,
  `noreply@astraviewer.com`), SPF / DKIM / DMARC (`p=none`) vérifiés (`pass` chez Outlook). Modèle des e-mails
  `supabase/templates/code.html`, à recopier dans « Magic link or OTP » et « Confirm signup » (l'aperçu de
  Supabase n'interprète pas les variables ; `eq` sur un champ absent échoue, d'où deux `if`). Longueur du code
  réglée à 6. Le premier e-mail est arrivé en indésirables chez Hotmail : réputation d'un domaine neuf.
  Limite de Supabase : 30 e-mails par heure (Authentication → Rate Limits). Adresse du projet
  `admin@astraviewer.com` (Email Routing de Cloudflare vers la boîte d'Hugo) : comptes Anthropic, Resend, etc.
- **IA fournie et quotas** (étape 2) : `createApp(store, { accounts, service })` (`ServiceOptions` et `servicePolicy` dans `server/policy.ts` : fournisseur,
  modèle, `usage`, limites). Fournisseur et modèle imposés par le serveur (`Policy.force`, comme la démo pour Ollama) :
  Claude `SERVICE_MODEL` (défaut `claude-haiku-5-5`, choisi au banc d'essai : 38/38, ≈ 0,0012 $ par prompt) avec
  la clé `ANTHROPIC_API_KEY` du serveur ; le statut ne montre que lui (ni `reason`, ni installation). Quotas
  réglables : `SERVICE_PROMPTS_PER_DAY` (10) prompts par jour UTC, `SERVICE_MAX_ITEMS` (50) créations
  (réenregistrer et supprimer restent permis). **Prompt de vue = un prompt**, objets créés compris (demande d'Hugo :
  l'utilisateur n'y gagne rien tant qu'ils restent dans la vue), mais **enregistrer dans la bibliothèque un objet
  créé ou retouché par une vue coûte un prompt**, une fois (`saveQuota` s'il n'en reste plus : l'objet reste dans la
  vue). `ViewCredits` (`server/viewCredits.ts` ; en base, tables `view_tickets` et `view_creations`, migration
  `20261105120000`, pour que toutes les machines les voient et qu'un redéploiement ne les efface pas ; en mémoire
  pour les tests et sans `credits`) : la composition renvoie un `ticket` pour ses appels
  suivants (créations, retouches ; 15 min, lié au compte), le client le joint à `/api/llm/generate` ; chaque fiche
  obtenue est retenue par son empreinte (fiche validée, 7 jours), réclamée à l'enregistrement. Une fiche retouchée à
  la main avant l'enregistrement n'est plus reconnue (gratuite) ; fonctions `take_view_ticket` et `claim_view_creation` en une instruction (prises simultanées vérifiées en vrai),
  expirés effacés à chaque nouveau ticket ; si la base ne répond pas, le prompt de vue est rendu, et une fiche non
  retenue s'enregistre gratuitement (plutôt que perdre la réponse). Mêmes vérifications pour les deux versions
  (`tests/viewCredits.contract.ts`). La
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
- **Ne jamais croire le client** (passe du 2026-11-10 ; tests dans `tests/server.test.ts` et `accounts.test.ts`) :
  la fiche envoyée avec un prompt passe par `trustedRequest` (`server/llm.ts` : `sanitize`, nom ramené à 80
  caractères sur une ligne) **avant** d'entrer dans le prompt ; avant, elle y entrait telle quelle (texte
  quelconque, taille quelconque, donc jetons payés par le service). La vue actuelle d'un prompt de vue passe par
  `trustedCurrent` (`server/compose.ts` : 8 éléments au plus, types connus, positions bornées, couleur en `#rrggbb` ;
  avant, une position non numérique donnait une erreur 500). Vignette : PNG seulement (signature vérifiée),
  1 Mo au plus (`thumbnailOf`, `MAX_THUMBNAIL` dans `server/app.ts`), sinon ignorée (la fiche est enregistrée).
  Corps de requête : 2 Mo en démo et en service, 20 Mo dans l'application locale (grosses vues importées).
  Catalogue d'une vue : les six types lus en parallèle, sans vignettes (`store.list(user, type, false)` : pas de
  liens signés Supabase pour rien). Reste à décider : cache de prompt de Claude.
- **En-têtes de sécurité** (2026-11-10, `server/security.ts`, installés en premier dans `createApp` : toutes les
  réponses les portent, erreurs comprises ; tous les modes) : politique de contenu (CSP) « tout vient du serveur »
  (`script-src 'self'`, pas de script ni de style en ligne, `connect-src 'self'` : une faille d'injection ne
  pourrait rien envoyer ailleurs ; `style-src-attr 'unsafe-inline'` pour quelques attributs `style` ; images
  `data:` et `blob:` pour les vignettes ; `frame-ancestors 'none'`), `nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: same-origin`, `Cross-Origin-Opener-Policy`, `Permissions-Policy` (caméra, micro… refusés),
  plus d'`X-Powered-By`. Service : l'origine du projet Supabase est ajoutée à `connect-src` et `img-src` (client
  de connexion, vignettes en liens signés) et `Strict-Transport-Security` (HTTPS imposé, jamais en local).
  **En développement la page vient de Vite** : la CSP ne s'y applique pas. Elle se vérifie sur l'interface
  compilée : `npm run test:app` (Electron ; toute violation fait échouer l'essai) et `scripts/docker-smoke.sh`
  (en-têtes de l'image). Parcours complet fait le 2026-11-10 (7 onglets, réglages, enregistrement, exports PNG /
  HDR, pages légales, écran de connexion du service) : aucune violation. Tout nouveau script, style en ligne ou
  service externe appelé depuis la page doit passer par là.
- **Limite de débit par adresse** (`server/rateLimit.ts`, `RateLimiter` : fenêtre fixe d'une minute en mémoire,
  purge des adresses parties) sur `/api` et `/join`, avant la lecture du corps et la vérification du jeton :
  démo et service seulement, jamais l'application locale. `RATE_LIMIT_PER_MINUTE` (1200 par défaut, 0 = aucune) :
  large, car les vignettes de la démo passent par `/api` et plusieurs invités peuvent partager une adresse ; ce
  n'est qu'un garde-fou contre un script, les quotas restent ceux de `policy.ts`. Au-delà : 429, `Retry-After`,
  code `tooManyRequests` (traduit). L'adresse vient de `req.ip` : `trust proxy` vaut `loopback` en démo (tunnel
  cloudflared local) et `TRUST_PROXY` en service (1 par défaut = un relais devant le conteneur). **À vérifier au
  premier déploiement Scaleway** : le journal écrit une fois « Relais : X-Forwarded-For porte N adresse(s), n
  relais de confiance (TRUST_PROXY) » ; si N dépasse 1 (relais en chaîne), régler `TRUST_PROXY` = N, sinon tous
  les visiteurs partageraient l'adresse du relais (et la limite).
- **Enregistrements simultanés** : « compter puis écrire » (nombre de créations) n'était pas atomique : 10
  enregistrements envoyés ensemble passaient tous une limite de 3 (vérifié par un test). `Serial`
  (`server/rateLimit.ts`) fait passer les enregistrements d'un même utilisateur l'un après l'autre (les autres
  utilisateurs en parallèle). Limite connue : vaut pour un conteneur ; avec plusieurs, il faudra une vérification
  en base (comme `consume_prompt`).
- **Bêta sur invitation** (choix d'Hugo du 2026-11-05 : liste d'adresses plutôt que codes d'invitation, qui
  circulent). Table `beta_invites` (migration `20261105130000`, adresses en minuscules, note facultative), gérée
  par `npm run beta:invite -- adresse [--note "…"]`, `beta:list`, `beta:revoke -- adresse` (`scripts/beta.ts`,
  clé secrète). Deux barrières :
  1. crochet « Before User Created » de Supabase Auth, fonction `hook_beta_invite` (offre gratuite ; **à activer
     à la main** dans Authentication → Hooks, type Postgres, `public.hook_beta_invite`) : une adresse hors liste est
     refusée avant la création du compte, donc **avant tout envoi d'e-mail** ; message `notInvited`, traduit sur
     l'écran de connexion. Vérifié en vrai : connexion par code et `admin.generateLink` refusés,
     **`admin.createUser` passe outre** (création par l'administration). `test:supabase` invite quand même ses
     comptes jetables (le serveur, lui, vérifie la liste) puis les retire.
  2. serveur, si `SERVICE_INVITE_ONLY=1` (`SupabaseBetaInvites`, réponse gardée 60 s) : un compte dont l'adresse
     n'est pas (ou plus) sur la liste reçoit 403 `notInvited` ; `/api/session` répond `notInvited: true` et
     l'interface oublie la session (`Account.refuse`, `signedIn` remis à faux **avant** `signOut`, sinon
     `SIGNED_OUT` rechargeait la page et le motif se perdait) puis montre l'écran de connexion avec le motif.
     Retirer quelqu'un de la liste lui coupe l'accès en une minute au plus. Fin de la bêta : variable retirée et
     crochet désactivé.
- **Demandes d'accès** (2026-11-25, avant le post Reddit d'Hugo) : le crochet note chaque adresse refusée dans
  `beta_requests` (migration `20261125120000` : langue, nombre d'essais ; plafond de 20 000 lignes contre les
  adresses inventées en masse ; écriture dans un bloc `exception` pour qu'un échec ne change jamais la réponse).
  **L'écriture survit au refus** (vérifié en vrai par `test:supabase`). L'écran de connexion dit « Votre demande
  d'accès est enregistrée : réessayez dans quelques jours » (`account.error.requested`). Hugo :
  `npm run beta:requests -- --prod` (liste), `beta:requests -- --invite-all --prod` (tout inviter, note
  « demande »), `beta:dismiss -- adresse --prod` (écarter) ; `beta:invite` retire la demande. Pas encore d'e-mail
  pour prévenir l'invité (piste : `admin.inviteUserByEmail` et le modèle « Invite user » de Supabase).
- **Hébergement, déploiements sans coupure** (préparation du 2026-11-05 ; hébergeur : Scaleway conteneurs
  serverless, voir plus bas ; Hugo préfère payer à l'usage, Cloud Run était le second choix ; Render jugé trop cher
  en prix fixe, Fly.io coupe un court instant au déploiement avec une seule machine). Le serveur ne garde rien en
  mémoire qui compte (tickets de vue en base) : plusieurs machines possibles. `server/lifecycle.ts` :
  - `GET /healthz` (hors `/api`, sans connexion, `no-store`) : 200 si la base répond (requête légère sur `items`,
    résultat gardé 10 s, une vérification à la fois), 503 sinon ou pendant l'arrêt. Toujours 200 hors service.
  - Arrêt propre à SIGTERM / SIGINT : (1) annonce `SHUTDOWN_ANNOUNCE_SECONDS` (5) : `/healthz` en 503, on sert
    encore (requêtes arrivées pendant que l'hébergeur bascule), `Connection: close` ; (2) plus de nouvelles
    connexions, connexions inactives fermées ; (3) les requêtes en cours (appels à Claude) finissent, au plus
    `SHUTDOWN_GRACE_SECONDS` (60), puis coupure. Testé (`tests/lifecycle.test.ts`) : un appel à l'IA commencé
    avant l'arrêt se termine et compte son prompt. Sous Windows, SIGTERM n'existe pas (seul Ctrl+C) : l'essai réel
    du signal se fera dans l'image Docker.
- **Nouvelle version en ligne** : `vite.config.ts` fixe un identifiant de compilation (`ASTRA_BUILD`, sinon
  version + heure), inscrit dans l'interface (`__APP_BUILD__`, lu par `BUILD` de `src/ui/update.ts` : « dev » si le
  serveur de développement n'a pas relu la configuration) et dans `dist/version.json`. L'interface relit ce fichier
  (`no-store`) au retour sur l'onglet et toutes les 10 minutes ; s'il a changé, bandeau « Une nouvelle version
  d'AstraViewer est disponible · Recharger · × » (`#update-banner`, aussi sur l'écran de connexion), **jamais de
  rechargement forcé** (création en cours). Cache : `dist/assets/` (noms à empreinte) gardés un an (`immutable`),
  tout le reste (`index.html`, `version.json`) en `no-cache`. Pendant un déploiement, deux versions servent un temps
  la même base : une migration doit marcher avec l'ancienne et la nouvelle (ajouter d'abord, retirer au
  déploiement suivant), l'API rester compatible le temps que les onglets ouverts se rechargent.
- **Image Docker** (`Dockerfile`, construite par GitHub Actions : Docker n'est pas installé chez Hugo, choix du
  2026-11-05). Deux temps : compilation (`npm ci --ignore-scripts`, rien d'Electron ni de Playwright téléchargé ;
  `npm run build:server` : `vite build` + esbuild de `server/index.ts` en un seul `index.mjs` ESM, bannière
  `createRequire` pour les dépendances qui appellent `require`), puis image finale `node:24-slim` avec seulement
  `/app/server/index.mjs` et `/app/dist` (`ROOT` = `/app`), utilisateur `node`, `PORT=8080`, `CMD` en forme exec
  (Node reçoit SIGTERM). `ASTRA_BUILD` = commit (bandeau « nouvelle version »). `.dockerignore` : `.env*`,
  `.astra/`, `library/`, `demo/`, `node_modules/`… `scripts/docker-smoke.sh` (dans la CI) : base factice →
  `/healthz` 503, API 401, en-têtes de cache, `version.json` = commit, pas de root, `/app` = `dist server`, aucun
  `.env` ni `keys.json`, `docker stop` → « SIGTERM reçu », sortie 0 en moins de 15 s.
- **Scaleway** (choisi le 2026-11-06 ; Supabase garde comptes et données, Cloudflare le domaine : Scaleway n'a
  pas de service de comptes, tout réécrire n'en valait pas la peine). Projet « AstraViewer ». Clé d'API d'une
  application IAM `github-deploy`, politique `github-deploy` : `ContainerRegistryFullAccess` et
  `ContainersFullAccess` sur le projet seulement ; **expire le 2027-11-06** (pas de clé sans expiration) : en
  générer une nouvelle, relancer `gh secret set SCW_ACCESS_KEY` et `SCW_SECRET_KEY`, supprimer l'ancienne.
  Secrets GitHub : `SCW_ACCESS_KEY`, `SCW_SECRET_KEY`, `SCW_DEFAULT_PROJECT_ID`, `SCW_DEFAULT_ORGANIZATION_ID`.
  Registre privé `astraviewer` (Paris) : chaque envoi sur main y pousse l'image essayée,
  `rg.fr-par.scw.cloud/astraviewer/service:<commit sur 12 caractères>` (job `docker` de `ci.yml`).
- **Conteneur d'essai** `astraviewer-essai` (2026-11-06) : espace de conteneurs `astraviewer` (Paris, distinct de
  l'espace du registre du même nom), port 8080, 512 Mo, de 0 à 1 instance (éteint sans visiteur : quelques
  secondes au premier chargement), point d'accès public, vérification d'état HTTP sur `/healthz`. Variables :
  `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SERVICE_INVITE_ONLY=1` ; secrets Scaleway (chiffrés, illisibles
  dans la console) : `SUPABASE_SECRET_KEY`, `ANTHROPIC_API_KEY`. Projet Supabase d'essai.
- **Déploiement** (`.github/workflows/deploy.yml`, lancé à la main : onglet Actions > Déploiement, ou
  `gh workflow run deploy.yml [-f commit=<12 caractères>]`) : rien n'est reconstruit, on prend l'image que la CI a
  essayée pour ce commit (refus clair si elle n'existe pas). `scw container container update <id> image=…`
  (action `scaleway/action-scw@v0`), puis attente que le site serve **vraiment** la nouvelle version
  (`version.json` = commit, `/healthz` 200), `redeploy` si la bascule n'a pas commencé en 2 minutes (la doc ne dit
  pas si changer l'image suffit), échec après 10 minutes. Puis le registre ne garde que les 10 images les plus
  récentes (et celle déployée) : revenir en arrière = relancer avec un ancien commit. Variables du dépôt (pas des
  secrets) : `SCW_CONTAINER_ESSAI`, `SERVICE_URL_ESSAI` ; environnement GitHub `essai` (pour la production, un
  environnement à part, avec validation manuelle possible).
  **Essais du 2026-11-06** : premier déploiement en ligne 20 s après la mise à jour (changer l'image suffit,
  `redeploy` jamais nécessaire) ; puis retour à la version précédente et remise de la dernière **pendant que deux
  comptes de test envoyaient des prompts** (Claude Haiku, toutes les 9 s) et lisaient la bibliothèque chaque
  seconde : 15 prompts et 100 lectures, **aucun échec**, dont un prompt à cheval sur la bascule. Bascule vue
  ~27 s et ~39 s après la demande (démarrage de l'action GitHub compris). Comptes et invitations de test
  supprimés à la fin.
  **Piège (2026-11-12)** : modifier un réglage du conteneur dans la console Scaleway (ici une variable
  d'environnement) a **remis l'ancienne image**, celle que le formulaire de la console avait gardée (le site servait
  de nouveau `8ddaea7`, sans en-têtes de sécurité). Après tout changement dans la console : relancer le
  déploiement (`gh workflow run deploy.yml`, il ne change que l'image et garde les variables), puis vérifier
  (`version.json`, en-tête `content-security-policy`).
- **Adresse des visiteurs** (2026-11-12) : derrière Scaleway, `X-Forwarded-For` porte **3 adresses** (le visiteur
  puis deux relais internes) : `TRUST_PROXY=3` sur le conteneur (avec 1, tous les visiteurs partageaient la limite
  de débit d'un relais interne). Repris sur le conteneur de production.
- **Conteneur de production** `astraviewer-prod` (2026-11-18) : même espace de conteneurs, 512 Mo et 500 mVCPU,
  de 0 à 1 instance (à relever au lancement public), délai 300 s, `/healthz`. Variables : `SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY` (du projet de production : mêmes noms que l'essai, **valeurs** de production),
  `SERVICE_INVITE_ONLY=1`, `TRUST_PROXY=3` ; secrets `SUPABASE_SECRET_KEY` et `ANTHROPIC_API_KEY` (clé
  `astraviewer-prod`, espace de travail Anthropic « Production » limité à 20 $ par mois, expire dans un an : la
  remplacer avant). Variables du dépôt `SCW_CONTAINER_PROD`, `SERVICE_URL_PROD` ; déploiement
  `gh workflow run deploy.yml -f target=production` (environnement GitHub `production`), sans repli possible sur le
  conteneur d'essai. Vérifié à la création : `/api/session` donne l'adresse et la clé publique de la production.
  Crochet de la bêta activé (adresse non invitée refusée : `notInvited`). Invitations : `npm run beta:invite --
  adresse --prod` (aussi `beta:list -- --prod`, `beta:revoke -- adresse --prod` ; sans `--prod` : projet d'essai).
- **Domaine** `app.astraviewer.com` (2026-11-20) : CNAME dans Cloudflare vers l'adresse `…scw.cloud` du conteneur,
  **DNS only** (nuage gris : Scaleway délivre le certificat lui-même, et le proxy de Cloudflare ajouterait un relais,
  faussant `TRUST_PROXY=3`). **Piège** : domaine ajouté dans Scaleway avant le CNAME = certificat refusé, sans
  nouvel essai ; le supprimer et le recréer une fois le CNAME en place.
