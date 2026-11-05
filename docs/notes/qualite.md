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
