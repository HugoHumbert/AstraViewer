# Interface : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

- **Onglets du panneau** : « Mode manuel » (« Manual mode » ; `panel.manual`) puis « Prompt ». Il s'appelait
  « Réglages » / « Settings », jugé inadapté par Hugo (2026-11-08) : confusion avec le menu Paramètres. **Mode
  manuel en premier et ouvert par défaut** (demande d'Hugo du 2026-11-25, après le lancement de la bêta). Le
  panneau « Dans la scène » des vues suit l'onglet affiché (`placeScenePanel`, `main.ts` : en tête du mode manuel,
  ou sous le prompt avant l'historique), sinon on ne voyait plus « + Ajouter » par défaut ; il est gardé avant
  `replaceChildren` du mode manuel, qui le sortait du document. Tests e2e : `showPrompt` (`e2e/helpers.ts`) avant
  tout usage du prompt.

- **Prompt en attente** (passe du 2026-11-10 ; `Prompt.run`, `src/app/prompt.ts`) : un seul prompt à la fois
  (`running` : « Valider » désactivé, une seconde Entrée affiche « déjà en cours » ; avant, deux appels partaient,
  donc deux prompts décomptés en service). Pendant l'attente on peut changer d'onglet ou d'objet : le résultat
  ne va qu'à l'objet du prompt. Critère : `app.states[type]` est le même objet **et** son tableau `history`
  est le même (il est remplacé à chaque changement d'objet : nouveau, chargement, dé, import, lune ou compagnon
  ouvert ou refermé ; **à garder vrai** pour toute nouvelle façon de changer d'objet). Autre onglet affiché :
  écrit dans l'objet d'origine (`sanitize`, `dirty`), message « prêt dans son onglet », montré au retour
  (`switchEditor`). Objet remplacé : rien n'est appliqué, message. La zone de texte, commune aux onglets, n'est
  vidée que si elle contient encore le prompt envoyé. Avant : résultat perdu alors que l'historique disait
  « réussi », texte tapé pour l'autre onglet effacé, « Nouveau » pendant l'attente écrasé par le résultat.
  Essai : `e2e/ia.spec.ts` (« prompt en attente »).
- **Reprendre un prompt de l'historique** (demande d'Hugo du 2026-12-03 : ne plus le copier-coller) : un clic sur
  son texte (`.history-prompt`, bouton à l'allure de texte, souligné au survol) ou sur le bouton « ↻ Reprendre »
  (`.history-reuse`, à côté de « Revenir avant » : le texte seul ne se voyait pas, signalé par Hugo) le remet dans
  le champ, curseur à la fin ; Entrée le relance, ou on le retouche. Pas d'envoi direct au clic : un clic par mégarde coûterait un
  appel (IA payante). Essai : `e2e/interface.spec.ts` (« annuler / rétablir… »).
- **Annuler / rétablir et avant / après** (demande d'Hugo du 2026-11-10 ; `src/app/undo.ts`, testé dans
  `tests/undo.test.ts` et `e2e/interface.spec.ts`). Ctrl+Z, Ctrl+Maj+Z ou Ctrl+Y (lettres selon la disposition du
  clavier ; dans une zone de texte, le navigateur les garde pour le texte) et boutons ↶ ↷ en haut à gauche de la
  vue (`.stage-top`, avec le fond). Une étape = nom et fiche d'avant un changement, 50 par objet.
  - **Rien à faire pour ceux qui modifient l'objet** : tout passe par `markDirty`, qui appelle `Undo.touched` ;
    l'état est comparé au dernier validé après 500 ms de calme (un glissement de curseur, un nom tapé = une étape),
    tout de suite pour un curseur relâché (`'commit'`) et autour d'un prompt. Un changement qui n'est pas une
    retouche passe par `undo.untracked` : reprise automatique des originaux d'une vue (`Scene.sync`, `Scene.open`),
    nom par défaut changé avec la langue (sinon Ctrl+Z remettait l'autre langue).
  - **La pile suit l'objet** : rangée sous son tableau `history` (comme le prompt en attente, voir plus haut : à
    garder vrai). Nouveau, chargement, import : pile neuve, non annulable. Lune ou compagnon : sa pile, et celle
    du parent revient au retour (l'édition de l'enfant y devient une étape). Seul le **dé** garde la pile
    (`undo.replace`) : Ctrl+Z rend l'objet d'avant le tirage tel quel (identifiant, prompts, enregistré ou non),
    Ctrl+Y le tirage.
  - « Non enregistré » suit l'état enregistré : revenir à celui-ci efface le point.
  - **Prompts** : chaque prompt qui change l'objet est une étape. Annulé, il est barré « (annulé) » et **n'est
    plus envoyé à l'IA comme contexte** (sinon « encore plus » repartait du prompt défait) ; rétabli, il revient.
    Bouton « Revenir avant » sur chaque prompt encore défaisable : défait ce prompt et tout ce qui a suivi, en
    une fois, rétablissable. Un prompt qui n'a rien changé n'a pas d'étape.
  - **Avant / après** : maintenir la touche C ou le bouton (souris, doigt, Espace) montre l'objet d'avant le
    dernier prompt encore appliqué (sinon d'avant la plus ancienne retouche), sans le changer : `editor.update`
    seul, pastille « Avant « prompt » » en bas au centre. Toute retouche, un changement d'onglet ou la perte du
    focus y mettent fin ; pendant la comparaison, `flushBake` et le déplacement d'objets d'une vue sont ignorés.
  - Zone de rendu étroite (requête de conteneur `stage`) : boutons en icônes seules sous 760 px, bandeau d'une
    lune descendu sous la barre sous 520 px (il la recouvrait). Captures faites sur ordinateur, fenêtre étroite,
    téléphone, vue et lune ouverte.
- **Barre du haut** : un onglet de type reste sur une ligne (`nowrap`) ; de 901 à 1320 px les onglets sont plus
  serrés, la barre tient sur une ligne dès 1200 px en français (1100 px en anglais ; avant : « Trous noirs » sur
  deux lignes à 1280 px). L'aide de vol (`.fly-hint`, `.move-hint`) laisse 230 px aux panneaux Lumière et Photo
  (elle recouvrait « Photo » dans une vue à 1280 px) et passe sur deux lignes au besoin.

- **Sans IA** : l'encart `src/ui/aiSetup.ts` remplace le prompt (classe `no-ai` sur l'onglet) et en donne la cause
  d'après `LlmStatus.reason` : `offline` (lien ollama.com/download, Réessayer), `noModel` (bouton « Installer
  <modèle> » : `POST /api/llm/pull`, progression en NDJSON, **seul `RECOMMENDED_MODEL` peut être installé**, réglable
  par `OLLAMA_RECOMMENDED`), serveur injoignable. Toujours : « Passer en mode manuel » (curseurs et dé marchent sans IA).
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
  par groupe pour des palettes harmonieuses). Les réglages qui éclaircissent l'image (luminosités, intensités,
  températures des étoiles et des disques) ont une **plage du dé** plus étroite (`random` dans `shared/spec.ts`) :
  tirés ensemble dans toute leur plage, ils saturaient l'image de blanc (2 étoiles sur 12 avec plus de 10 % de
  pixels blancs avant, aucune après ; revue du 2026-11-09). Curseurs et IA gardent la plage complète.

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
- **Aide « ? »** (2026-11-06, demandé par Hugo) : champ `help` de la spécification (clé de traduction), un « ? »
  rond après le libellé ; texte au survol (`title`), un clic l'affiche sous le contrôle (écrans tactiles). Un
  `<span role="button">`, pas un `<button>` : dans le `<label>` de la ligne, un bouton deviendrait le contrôle
  associé au libellé à la place du curseur. Sert aux tailles réelles (rayon des planètes et des étoiles, masse
  des trous noirs, diamètre des galaxies) : seul à l'écran, l'objet garde la même allure, la différence ne se
  voit qu'à côté d'autres objets dans une vue (la masse sert aussi au centre de gravité d'un système d'étoiles).
- **Le dé n'oublie rien** (passe du 2026-11-07, demande d'Hugo) : `randomize` tire chaque réglage de chaque type ;
  `tests/randomize.test.ts` vérifie sur 300 tirages que chacun varie, sauf ceux laissés exprès (`KEPT` : nuages
  volumétriques, nuages blancs, teintes blanches = couleur physique, fond noir de la skybox) : un réglage ajouté
  et oublié fait échouer le test. Il tire aussi la donnée hors curseurs (`ObjectSpec.extra.random`) : une planète
  sur deux reçoit une à trois lunes d'aspects variés (« <nom> I », « II »…), une étoile sur trois un ou deux
  compagnons (étoiles, parfois un trou noir ; « <nom> B », « C », comme en astronomie). Sur une lune ou un
  compagnon ouvert (`child`), jamais de lunes de lunes ni de compagnons de compagnons.
