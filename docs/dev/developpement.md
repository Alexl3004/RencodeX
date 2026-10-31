[← Documentation](../README.md)

# Développement, tests et build

```powershell
npm run tauri dev          # développement (hot-reload, port 5173)

npm test                   # Vitest (svelte-kit sync && vitest run)
npm run test:watch         # Vitest en mode watch
npm run test:back          # cargo test --manifest-path src-tauri/Cargo.toml --no-fail-fast
npm run check:types        # svelte-kit sync + svelte-check --fail-on-warnings
npm run test:all           # TOUT : garde de style, svelte-check, Vitest, puis cargo test
npm run check:style        # garde de style (voir ci-dessous)
npm run measure:score -- <rapport.md>   # score d'un rapport de mesure rempli (docs/dev/mesure-detection.md)

npm run tauri build        # production : .msi + NSIS dans src-tauri/target/release/bundle/
```

- `tauri::generate_context!` exige que `frontendDist` (`../build`) existe, même pour `cargo test` : si le frontend n'est pas construit, créer un dossier `build/` vide.
- Profils dev/test : `debug = "line-tables-only"` et dépendances optimisées (`opt-level = 1`) pour accélérer l'édition de liens et les tests DB.

| Script npm    | Commande                                  |
| ------------- | ----------------------------------------- |
| `dev`         | `vite dev`                                |
| `build`       | `vite build` (adapter-static)             |
| `preview`     | `vite preview`                            |
| `test`        | `svelte-kit sync && vitest run`           |
| `test:watch`  | `vitest`                                  |
| `test:back`   | `cargo test --manifest-path src-tauri/Cargo.toml --no-fail-fast` |
| `check:types` | `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --fail-on-warnings` |
| `test:all`    | `npm run check:style && npm run check:types && npm run test && npm run test:back` |
| `check:style` | `node scripts/check-style.mjs`            |
| `measure:score` | `node --experimental-strip-types --no-warnings scripts/score-detection.mjs` (Node ≥ 22.6) |
| `tauri`       | `tauri` (CLI)                             |

## Garde de style

`scripts/check-style.mjs` compare, fichier `.svelte` par fichier, des compteurs de « dette visuelle » à `scripts/style-baseline.json` et **échoue si l'un d'eux augmente** : couleurs hexadécimales en dur (utiliser un token `var(--color-*)`), `style=""` statique de couleur, valeurs arbitraires Tailwind (`w-[14px]`), `<button>` brut (utiliser `<Button>`), `svelte-ignore`, `cursor: pointer`, `<select>` natif, `color-mix()` dans les badges. La dette existante est figée, pas supprimée.

## Intégration continue (`ci.yml`)

Sur **toute pull request** et sur push `main` (sauf si seuls `src-tauri/**` ou `**/*.md` changent) : Node 22, `npm ci`, **style guard**, `svelte-kit sync` + `svelte-check --fail-on-warnings`, `vite build`. ⚠️ Cette CI n'exécute **ni Vitest ni `cargo test`** : les deux suites ne tournent qu'au moment de la release (voir [Mises à jour et releases](releases.md)) ou à la main (`npm run test:all`).

## Tests

La suite couvre les parties où une régression coûte cher (résultat de l'encodage, perte de fichiers, secrets, données persistées, vérification post-encodage) ainsi que la logique pure de l'interface. Décompte statique (`#[test]` / `it()`), à titre indicatif :

| Suite                     | Volume                                      | Contenu |
| ------------------------- | ------------------------------------------- | ------- |
| Rust — `src-tauri/tests/` | 264 tests, 23 fichiers, 8 cibles (**251 réellement exécutés**, voir ci-dessous) | arguments FFmpeg, nommage et regex, audio/sous-titres par défaut, espace disque, file d'attente et contrôle du process, garde-fous de sortie (collisions, suppression de partiels), action sur la source, qualité VMAF/SSIM, crypto du token, config, fusion à l'import, crash recovery, contrat `EncodeJob` |
| Frontend — Vitest         | ≈ 1 030 tests, 66 fichiers                  | nommage de sortie, tags de langue, stores fichiers/encodage, règles audio par défaut, préréglages (auto, par fichier, par type), espace disque, vérification, garde de taille, action sur la source, modèles de menus et de fenêtres, inspecteur (pistes, chapitres, configuration, commande), tri / filtre / fenêtrage du tableau, explication d'erreurs, import/export de config, contrat `EncodeJob` |

- `autotests = false` : chaque cible est déclarée dans `Cargo.toml`. La cible `isolated` regroupe 13 suites sans état global (un seul link) ; les suites qui modifient des globals (`tests`, `tests_extended`, `tests_sources`, `p1_merge`, `tests_default_audio`, `tests_state`, `tests_naming_codecs`) ont chacune leur processus.
- ⚠️ **Deux fichiers ne sont rattachés à aucune cible** et ne sont donc **jamais exécutés** : `tests_discord_mention.rs` (8 tests) et `tests_session_codec.rs` (5 tests). Pour les activer : les ajouter comme `mod` dans `tests/isolated.rs` (ils n'utilisent pas d'état global ⚠️ à confirmer) ou déclarer une cible `[[test]]`.
- `[lib]` et `[[bin]]` ont `test = false` : les **172 tests inline** (`#[test]` dans 11 fichiers de `src/`, dont 71 dans `services/verify.rs`, 16 dans `media/metadata_args.rs`, 15 dans `probe.rs`, 14 dans `commands/backups.rs`) ne sont **pas exécutés**. Pour les lancer, remettre `test = true` sur la cible concernée (voir le commentaire de `Cargo.toml`).
- Les corpus de `shared/` garantissent la cohérence Rust ↔ TypeScript (noms, tags de langue, contrat `EncodeJob`).
- **Non couverts** : composants Svelte (rendu), thèmes, animations, tour guidé, aperçu Discord, ETA, blocage de veille. Si l'un d'eux devient sensible, ajouter un test ciblé plutôt que de restaurer une batterie complète.
