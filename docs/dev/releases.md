[← Documentation](../README.md)

# Mises à jour & releases

## Mise à jour dans l'application

Au démarrage, RenCodeX vérifie silencieusement les mises à jour. Si une version existe, une ligne du journal l'indique ; rien n'est téléchargé ni installé sans action de votre part, et l'installation est refusée pendant un encodage. On peut aussi vérifier et installer depuis Paramètres → À propos, qui affiche la progression du téléchargement et l'historique des notes de version.

Endpoint : `https://rencodex-updates.rencodex.workers.dev/latest.json`, signé par la clé publique de `tauri.conf.json`.

## Relais `update-proxy` (Cloudflare Worker)

Le dépôt de releases étant privé, un Worker relaie les requêtes sans exposer le token GitHub.

| Route                   | Rôle                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /latest.json`      | `latest.json` de la dernière release, URLs réécrites vers le relais                                                     |
| `GET /asset/<id>/<nom>` | Redirection 302 vers l'URL signée temporaire de l'asset                                                                 |
| `GET /notes`            | Releases publiées (tag `vX.Y.Z`, hors brouillons, corps non vide), de la plus récente à la plus ancienne ; cache 10 min |

Variables : `REPO` dans `wrangler.toml`, secret `GH_TOKEN` (`wrangler secret put GH_TOKEN`, modèle dans `.dev.vars.example`). Commandes : `npm run dev`, `npm run deploy`, `npm run tail` dans `update-proxy/`.

## Pipeline GitHub Actions

| Workflow           | Déclencheur                                                                                               | Rôle                                                                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`           | Toute pull request, ou push `main` sauf si seuls des `**/*.md` changent                                  | Node 22, `npm ci`, style guard, `svelte-check --fail-on-warnings`, `vite build` ; Vitest, Clippy et `cargo test` en parallèle sous Windows |
| `bump-version.yml` | Manuel (`workflow_dispatch`), branche `main`, choix `patch` / `minor` / `major`                           | Met à jour `version` dans `tauri.conf.json` et `package.json` (pas `Cargo.toml`), commit `chore: bump version to X`, tag `vX`, push                                         |
| `release.yml`      | Manuel, ou push sur `main` modifiant `tauri.conf.json` avec un message contenant `chore: bump version to` | Runner Windows, Node 22 + Rust stable, cache Rust, **Vitest puis `cargo test --release` (bloquants)**, puis `tauri-action` en brouillon, **contrôle de démarrage** (`scripts/check-startup.mjs` lance l'app compilée ; en échec, le brouillon reste caché) et enfin release publique. Refuse une version déjà publiée |

Secrets : `RELEASE_PAT` (bump), `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (signature des artefacts). `GITHUB_TOKEN` est fourni par GitHub.

**Procédure :**

1. **Choisir le numéro** : `patch` (2.2.1 → 2.2.2) ou `minor` (2.2.1 → 2.3.0).
2. **Écrire la note de version** sur `dev` : `docs/releases/X.Y.Z.md` (ou `docs/releases/X.Y.md` pour X.Y.0). Elle commence par `# RenCodeX X.Y.Z — Titre`, suivi d'un paragraphe d'introduction, puis des sections.
3. **Pull request `dev` → `main`**, puis fusion.
4. **Lancer _Bump version & tag_** sur `main`. Le workflow :
   - s'arrête sans rien modifier si la note de la nouvelle version manque sur `main` ;
   - ajoute l'entrée en tête de `CHANGELOG.md` (`node scripts/changelog.mjs add X.Y.Z`) et la commite avec le bump.
5. **La release démarre automatiquement** ; son corps est le texte de la note, sans sa ligne de titre (lu par `/notes` et par Aide › À propos). Sans note, le corps reste vide (les notes vides ou « See the assets… » sont ignorées par `/notes`).
6. **Ramener `main` dans `dev`** (`git pull origin main` sur `dev`) pour récupérer le commit de bump et le CHANGELOG.

`node scripts/changelog.mjs path X.Y.Z` affiche le chemin de la note (ou l'erreur), pour vérifier avant la PR.
