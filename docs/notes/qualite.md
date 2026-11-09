# Adaptation à la configuration : notes détaillées

Sorti de CLAUDE.md (2026-11-05) ; à tenir à jour comme lui, à lire avant de travailler sur ce sujet.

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
- **Passe d'optimisation (2026-11-09)**. Deux bancs (scripts jetables, à refaire au besoin) : (1) **temps GPU réel**
  par `EXT_disjoint_timer_query_webgl2` autour de `composer.render`, Edge D3D11, fenêtre 1000×650, densité 1,
  résolution dynamique coupée (léger pour la machine d'Hugo) ; (2) rendu logiciel pour comparer deux versions.
  **Piège** : le rendu logiciel exécute aussi les branches non prises (même sur un uniforme) ; un code inutilisé y
  coûte cher alors qu'une vraie carte l'ignore (trou noir mesuré 1,1 s par image au lieu de 0,26). Juger sur le
  GPU réel ; une petite carte intégrée est 50 à 100 fois moins puissante que la RTX 5080.
  Mesures GPU (ms, basse / moyenne / haute) après la passe : planète 0,15 / 0,19 / 0,52 ; nuages volumétriques
  0,52 / 1,08 / 1,41 ; étoile 0,15 / 0,19 / 0,51 ; trou noir 0,23 / 0,25 / 0,59 ; trou noir perturbé 0,84 / 1,21 /
  1,63 ; galaxie 0,21 / 0,74 / 1,39 (cadrage plus serré qu'en octobre) ; astéroïdes 0,33 / 0,38 / 0,70 ; skybox
  0,08 / 0,12 / 0,45. Gains : code du relief du disque compilé seulement s'il sert (`DISK_RELIEF`), relief
  évalué une fois par pas (fin du pas précédent gardée), variantes allégées en qualité basse pour les deux options
  coûteuses (`blackholeReliefLite` → `RELIEF_LITE`, `cloudVolumeLite` → `VOLUME_LITE`) : disque perturbé
  1,47 → 0,84 ms en basse, 2,19 → 1,63 en haute (image identique au pixel en haute) ; nuages volumétriques
  0,95 → 0,52 en basse. Essayé et retiré : pente du relief par différences d'un seul côté (6 % de gain, modelé
  visiblement changé).
