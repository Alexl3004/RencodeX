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
| `ci.yml`           | Toute pull request, ou push `main` sauf si seuls `src-tauri/**` / `**/*.md` changent                      | Node 22, `npm ci`, style guard, `svelte-check --fail-on-warnings`, `vite build` (aucun test Vitest ni Rust) |
| `bump-version.yml` | Manuel (`workflow_dispatch`), branche `main`, choix `patch` / `minor` / `major`                           | Met à jour `version` dans `tauri.conf.json` et `package.json` (pas `Cargo.toml`), commit `chore: bump version to X`, tag `vX`, push                                         |
| `release.yml`      | Manuel, ou push sur `main` modifiant `tauri.conf.json` avec un message contenant `chore: bump version to` | Runner Windows, Node 22 + Rust stable, cache Rust, **Vitest puis `cargo test --release` (bloquants)**, puis `tauri-action` : release publiée (ni brouillon, ni pré-release) |

Secrets : `RELEASE_PAT` (bump), `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (signature des artefacts). `GITHUB_TOKEN` est fourni par GitHub.

**Procédure :** lancer _Bump version & tag_ → la release démarre automatiquement → rédiger le corps de la release (les notes vides ou « See the assets… » sont ignorées par `/notes`).
