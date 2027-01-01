# Application de bureau : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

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
- Les versions vont dans le dépôt **public** à part `HugoHumbert/AstraViewer-releases` (le code est public lui aussi
  depuis le 2026-12-03, mais les applications installées lisent leurs mises à jour là : ne pas le déplacer ; installeurs,
  `latest.yml` lu par les mises à jour ; aucun jeton dans l'application). Secret `RELEASES_TOKEN` du dépôt du code : jeton
  « fine-grained » limité à ce dépôt public, Contents en lecture et écriture, **expire le 2027-10-28** (à renouveler avant).
- Publication : `.github/workflows/release.yml` sur un tag `v*` (machine Windows de GitHub : `npm ci`, tag = version
  de `package.json`, TypeScript, unitaires, `npm run release` avec `RELEASES_TOKEN` ; ce dépôt-ci n'est que lu). La version est
  créée en **brouillon** avant electron-builder et publiée après : ses envois simultanés tentaient chacun de la créer
  (422 « Published releases must have a valid tag », v0.1.0 restée sans installeur ni `latest.yml`). Version : `npm version minor`
  puis `git push --follow-tags`.
- **winget** (`winget install HugoHumbert.AstraViewer`, pour éviter l'avertissement SmartScreen d'un installeur
  téléchargé non signé ; diffusion sur Reddit visée par Hugo) : fiche dans `packaging/winget/0.4.0/` (soumise en 0.1.1, passée en 0.4.0 le 2027-01-01 pour les clés chiffrées)
  (format 1.12.0, `nullsoft`, `Scope: user`, `ProductCode` = clé de désinstallation
  `e464f30b-c6ca-54b8-8884-e981ce214886`, fixe car dérivée de l'appId), validée par `winget validate` ; installation
  silencieuse `/S` vérifiée (ni lancement ni Ollama). Soumise une fois à la main par Hugo (`wingetcreate submit`) ;
  ensuite l'étape « winget » du workflow propose chaque version (`wingetcreate update --submit`, secret
  `WINGET_TOKEN`, jeton classique `public_repo` ; sautée sans lui). Le 2026-12-15, Microsoft a demandé une politique de confidentialité (règle 1.5.1 : stockage local, clés,
  prompts envoyés aux IA, mises à jour et téléchargements) : section « Confidentialité » de `public/legal/` étendue à
  l'application de bureau, `PrivacyUrl` dans les fiches de langue (`…/legal/en.html#privacy`, `fr.html#confidentialite`).
  À tenir à jour si l'application envoie ou garde quelque chose de nouveau. Le 2026-12-30, règle 1.5.4 : clés
  d'API chiffrées sur le disque (`safeStorage`, branché dans `desktop/main.ts` ; voir [ia.md](ia.md)), à livrer dans
  une nouvelle version, et la fiche winget à passer à cette version. Smart App Control bloque quand même les
  programmes non signés (seule la signature règle ce cas).
- **Piège** : le terminal de VS Code (lui-même Electron) définit `ELECTRON_RUN_AS_NODE=1` ; Electron démarre alors
  comme Node. `build-app.ts run` et le test le retirent.
- Test : `npm run test:app` (Playwright `_electron`, `e2e-app/`, données temporaires, port 5195) : fenêtre, adresse,
  nom de la carte graphique, bibliothèque, liens externes, une seule instance. `ASTRA_APP_EXE` =
  `release/win-unpacked/AstraViewer.exe` pour tester l'application empaquetée.
- Versions retenues (au moins deux semaines d'âge) : Electron 43.8.3 (télécharge son binaire au premier lancement, plus à
  l'installation), electron-builder 26.18.0, electron-updater 6.8.11 (2026-11-05). Non signé : avertissement SmartScreen à l'installation. Pas encore Mac.
- **Linux** (2026-11-09, demande d'Hugo : « le plus simplement possible ») : `npm run build:app` sous Linux fait un
  **`.deb`** (`astraviewer_<v>_amd64.deb` : double-clic dans Logiciels / App Center ou `sudo apt install ./…` ;
  installé dans `/opt/AstraViewer`, commande `astraviewer`, entrée du menu ; il installe le **profil AppArmor**
  sans lequel Ubuntu 24.04 refuse le bac à sable de Chromium) et une **AppImage** (`AstraViewer-<v>-x86_64.AppImage`,
  toutes distributions, un fichier à rendre exécutable ; environnement d'exécution statique, sans libfuse2). Les
  deux se mettent à jour d'eux-mêmes (`latest-linux.yml` ; le .deb via `pkexec`, mot de passe demandé). electron-builder ne
  fait pas de .deb depuis Windows : construits par GitHub (machine Ubuntu). Icône `build/icon.png` (512 px,
  `make-icon.ts`, versionnée), aussi celle de la fenêtre hors Windows. Ollama n'est pas proposé à l'installation
  (pas d'installeur assisté) : README, `curl -fsSL https://ollama.com/install.sh | sh`. **Piège possible non
  vérifié** : sur Ubuntu 24.04, une AppImage d'Electron peut refuser de démarrer (bac à sable bloqué par AppArmor,
  pas de profil pour elle) ; c'est pourquoi le .deb est conseillé pour Ubuntu et ses dérivées.
- **Publication** (`release.yml`) : `draft` (vérifie tag = version, crée le brouillon) → `windows` et `linux` en
  parallèle → `publish` (publie, puis winget). Le job `linux` **essaie** les paquets avant l'envoi
  (`scripts/linux-smoke.sh` : sans écran avec xvfb, données temporaires, l'application doit servir l'interface et la
  bibliothèque sur le port 5180 ; .deb installé avec apt puis retiré, AppImage avec `--appimage-extract-and-run`, pas
  de FUSE chez GitHub). Lancé à la main (« Run workflow ») ou sur une branche `essai-linux…` : paquets construits et
  essayés, téléchargeables dans les « artifacts », rien de publié (la publication suit seulement un tag `v*`).
  Premier essai réussi le 2026-11-09 (Ubuntu 24.04 de GitHub, .deb et AppImage).
- Icône : `scripts/make-icon.ts` → `build/icon.ico` (versionné), dessin lu dans `public/icon.svg`, aussi favicon.
