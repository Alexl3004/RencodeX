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


## Lecture vidéo et proxy de calage (sous-titres)

- **Lecture directe** quand la WebView sait lire conteneur + codecs (`canPlayType`), sinon **proxy** : 3 extraits H.264 + AAC
  de 2 min 30 (début, milieu, fin), lus un à la fois. Le calage n'est donc vérifiable qu'à ces trois endroits ; entre deux
  extraits, le lecteur saute à l'extrait le plus proche.
- **Proxy progressif** : l'analyse de la vidéo démarre dès l'ouverture de la modale (en parallèle du téléchargement du SRT).
  L'extrait de début est encodé en premier et la lecture démarre dès qu'il est prêt ; les deux autres sont encodés en
  parallèle en arrière-plan. Tant qu'un extrait n'est pas prêt, un saut vers ce moment est redirigé vers l'extrait disponible
  le plus proche (message affiché). Si un extrait d'arrière-plan échoue, les autres restent utilisables (avertissement) et le
  cache n'est pas écrit : la prochaine ouverture régénère.
- **Qualité du proxy** : `ultrafast`, 720 p maximum, CRF 26 — suffisant pour caler un sous-titre, pas pour juger l'image.
- **Changer de piste audio** : impossible en lecture directe (WebView2) → l'aperçu converti est régénéré pour la piste choisie.
- **Cache proxy** : `%APPDATA%\RenCodeX\proxy_cache\<clé>\` (≈ 20-60 Mo par vidéo selon la définition). Réutilisé entre
  deux ouvertures ; entrées de plus de 24 h et fichiers `.part` supprimés au démarrage ; commande `clear_proxy_cache` pour tout vider.
- `start_time` du conteneur non nul : il est ajouté à la position des extraits pour obtenir le temps réel.
- Accès aux fichiers : protocole asset, scope statique vide, un fichier à la fois (source de la modale ou extrait du cache).

## Sous-titres OpenSubtitles (enregistrement et limites générales)

- **Quota** : partagé avec le compte OpenSubtitles ; un téléchargement consomme un crédit même s'il échoue ensuite ; remise à zéro quotidienne.
- **Aperçu image** : l'ouverture de la modale télécharge le sous-titre, donc consomme un crédit (sauf s'il est déjà en cache).
- **Codecs** : la lecture directe dépend de WebView2 ; HEVC, AC3, DTS et certains MKV passent par le proxy ffmpeg.
- **Proxy** : 3 extraits seulement (début, milieu, fin), sans lecture continue entre eux. Le cache proxy peut atteindre plusieurs centaines de Mo ; purge manuelle dans Paramètres › OpenSubtitles, et au reset global.
- **Enregistrement** : `.srt` uniquement (pas d'export ASS). Un sous-titre ASS source est converti en SRT : les styles et positions sont perdus.
- **Dossiers d'écriture** : à côté de la vidéo, dossier de sortie **global** configuré (pas le dossier propre à un fichier), ou dossier choisi par le dialogue natif. Tout autre chemin est refusé.
- **Sous-titres image (PGS, VobSub)** : aucun calage possible (pas de texte).
- **Raccourcis de la modale** : actifs uniquement quand la modale est ouverte ; Espace et Ctrl+Entrée gardent leur sens global (pause / lancement de l'encodage) le reste du temps.
