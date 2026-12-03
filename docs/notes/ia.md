# IA (Ollama, Claude, ChatGPT) : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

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
**Contexte d'Ollama** (`OLLAMA_CONTEXT`, 16 384, `OLLAMA_NUM_CTX` pour changer) : sans `num_ctx`, Ollama prend 4096
jetons et **tronque en silence le début** du prompt (les consignes). Constaté le 2026-12-03 (Hugo : « une planète avec
une atmosphère verte, des océans verts, et des prairies bleues » ne changeait presque rien) : prompt de retouche d'une
planète ≈ 6500 jetons, 2050 lus. Un test vérifie la marge (`tests/server.test.ts`). Même corrigé, cette demande
à plusieurs couleurs reste ratée en local : qwen3:8b 0/5 (8,4 s), qwen3:14b 1/5 (13,3 s) ; le modèle réécrit
les ~100 réglages (≈ 1000 jetons en sortie, d'où la lenteur) et en oublie. Essais sans suite le même jour : réglages
facultatifs (le modèle ne renvoie que ce qui change : 1 à 5 s, mais l'ordre du schéma lui interdit de revenir à
une rubrique précédente, il ne change que l'atmosphère) ; liste libre `{field, value}` (valeurs inventées,
adresses web à la place de nombres).
Banc d'essai des modèles : `npm run bench:llm -- <modèles>` (IA hébergées : `claude/<modèle>`, `openai/<modèle>` ;
`BENCH_ONLY=<morceau du prompt>` pour un seul cas, `BENCH_RUNS=<n>` essais par cas) (`scripts/bench-llm.ts`, 20 cas vérifiables × 2 ; le 2026-12-03, après la correction du contexte, hors demande d'Hugo : qwen3:8b 37/38 en 4,4 s, qwen3:14b 38/38 en 6,9 s ; le 2026-10-29, qwen3:8b et qwen3:14b 38/38 avec les deux demandes d'Hugo sur les vues). Le 2026-11-04 : claude-haiku-5-5 38/38 en 4,3 s, ≈ 0,0012 $ par prompt (≈ 8000 jetons lus, 850 écrits) ; claude-sonnet-5-5 36/38 en 3,8 s, ≈ 0,021 $ : **Haiku retenu pour le service en ligne**. Résultats
du 2026-10-27 sur RTX 5080 : qwen3:8b 34/34 en 4,0 s, qwen3:14b 34/34 en 5,9 s, gemma3:4b 29/34, qwen3:4b 26/34 (3 s ;
échouent sur les retouches nuancées et les vues). **qwen3:8b est le modèle recommandé** (`RECOMMENDED_MODEL`, 5,2 Go) ;
le modèle par défaut reste `OLLAMA_MODEL` s'il est installé, sinon le recommandé, sinon le premier trouvé.
