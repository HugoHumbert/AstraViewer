# Mode démo : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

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
