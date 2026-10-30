[← Documentation](README.md)

# Limitations connues

- **Windows 10/11 x64 uniquement** ; GPU NVIDIA requis pour l'encodage. L'interface est **sombre uniquement** ; l'effet Mica de la fenêtre dépend de Windows 11 ⚠️ (rendu sous Windows 10 non vérifié).
- Si le chiffrement DPAPI échoue, le token est écrit **en clair** (journalisé).
- Une config copiée sur une autre machine ou un autre utilisateur ne permet pas de relire le token (champ vide).
- Seul le **premier flux vidéo** est conservé (`-map 0:v:0`).
- Le tag `bitdepth` est fixe : `10bit` en mode encodage, vide en mode copie.
- En repli audio (« toutes les pistes »), le flag « audio par défaut » n'est pas posé.
- Les sous-titres image (PGS, VobSub) sont copiés et ne s'extraient pas en SRT/ASS ; ⚠️ leur copie vers MP4 n'a pas été vérifiée.
- Pas de détection automatique de sous-titres externes ; extensions d'entrée limitées à `mp4`, `mkv`, `avi`, `mov`, `flv`.
- Le backoff de reconnexion du bot ne se remet pas à zéro après une connexion réussie (5 s doublées jusqu'à 300 s).
- Sans liste blanche activée, le bot n'a aucun contrôle d'accès hormis le salon et le rate limit.
- Les **172 tests inline** de `src-tauri/src/` ne sont pas exécutés (`test = false` sur `[lib]` et `[[bin]]`), et deux fichiers de `src-tauri/tests/` (`tests_discord_mention.rs`, `tests_session_codec.rs` — 13 tests) ne sont rattachés à aucune cible : voir [Développement](dev/developpement.md#tests).
- La CI (`ci.yml`) n'exécute ni Vitest ni `cargo test` ; ils ne tournent qu'à la release.
- Le score **VMAF** exige une build FFmpeg avec `libvmaf` ; la vérification, le score de qualité, la garde de taille et l'action sur la source sont **désactivés par défaut**. Une seule extraction de sous-titres à la fois.
- Préréglage par fichier : pas de raccourci clavier dédié (`Ctrl+P` ne change que le préréglage global) ; le préréglage n'est pas un critère de tri ; l'extension affichée dans le tableau reste `.mkv` même si le préréglage d'un fichier force MP4 (le fichier produit a bien la bonne extension).
- `Cargo.toml` n'est pas synchronisé avec la version de l'application (choix assumé).
- Le User-Agent des requêtes Discord reste `RenCodeX/2.0`.
- Les mises à jour exigent que le Worker `update-proxy` et le secret `GH_TOKEN` soient déployés et valides.
- **Détection TMDB** : facultative, clé API personnelle requise. Sans réseau ou sans clé, le type vient de l'heuristique (nom, pistes, durée) et peut se tromper (par exemple « Bluey - 12 » reste classé Animé hors ligne, un drama japonais peut l'être aussi). La qualité du rapprochement titre ↔ œuvre sur des titres traduits ou en romaji n'est mesurée que sur un lot réel ([protocole](dev/mesure-detection.md)). Le logo TMDB doit être ajouté à la main avant diffusion, et la durée de conservation du cache (90 / 7 jours) reste à confirmer avec les conditions d'utilisation de l'API ⚠️.
