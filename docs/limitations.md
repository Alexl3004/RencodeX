[← Documentation](README.md)

# Limitations connues

- **Windows 10/11 x64 uniquement** ; GPU NVIDIA requis pour l'encodage. L'effet Mica de la fenêtre dépend de Windows 11 ⚠️ (rendu sous Windows 10 non vérifié).
- Si Windows refuse de chiffrer (DPAPI), les clés et jetons ne sont **pas enregistrés** (jamais écrits en clair) : l'app le signale et il faut les saisir à nouveau.
- Une config copiée sur une autre machine ou un autre utilisateur ne permet pas de relire le token (champ vide).
- **AQ temporelle** : certaines cartes ne la gèrent pas, parfois pour un seul codec (GTX 1650 Ti : H.264 oui, H.265 non). L'app l'essaie une fois par session ; si la carte la refuse, « Haute qualité » et « Archive » encodent sans elle et le journal le signale.
- Seul le **premier flux vidéo** est conservé (`-map 0:v:0`).
- Le tag `bitdepth` est fixe : `10bit` en mode encodage, vide en mode copie.
- En repli audio (« toutes les pistes »), le flag « audio par défaut » n'est pas posé.
- Les sous-titres image (PGS, VobSub) sont copiés et ne s'extraient pas en SRT/ASS ; ⚠️ leur copie vers MP4 n'a pas été vérifiée.
- Sous-titres à côté des vidéos : seuls les `.srt`, `.ass` et `.ssa` du même dossier, de `Subs` ou de `Subtitles` sont proposés, jamais ajoutés d'office ; les formats image (`.sup`, `.idx`) ne le sont pas. Un ancien encodage est lu comme du Windows-1252 (Europe de l'Ouest) : un fichier d'une autre famille (cyrillique, japonais…) est à convertir avant.
- Extensions d'entrée limitées à `mp4`, `mkv`, `avi`, `mov`, `flv`, `m4v`, `webm`, `ts`, `m2ts`, `mts`, `wmv`, `mpg`, `mpeg`.
- Vidéo entrelacée (caméscope `.mts`, enregistrement TV `.ts`) : réencodée telle quelle, sans désentrelacement.
- Sans liste blanche activée, le bot n'a aucun contrôle d'accès hormis le salon et le rate limit.
- Le score **VMAF** exige une build FFmpeg avec `libvmaf` ; la vérification, le score de qualité, la garde de taille et l'action sur la source sont **désactivés par défaut**. Une seule extraction de sous-titres à la fois.
- Préréglage par fichier : pas de raccourci clavier dédié (`Ctrl+P` ne change que le préréglage global) ; le préréglage n'est pas un critère de tri ; l'extension affichée dans le tableau reste `.mkv` même si le préréglage d'un fichier force MP4 (le fichier produit a bien la bonne extension).
- `Cargo.toml` n'est pas synchronisé avec la version de l'application (choix assumé).
- Le User-Agent des requêtes Discord reste `RenCodeX/2.0`.
- Les mises à jour exigent que le Worker `update-proxy` et le secret `GH_TOKEN` soient déployés et valides.
- **Détection TMDB** : facultative, clé API personnelle requise. Sans réseau ou sans clé, le type vient de l'heuristique (nom, pistes, durée) et peut se tromper (par exemple « Bluey - 12 » reste classé Animé hors ligne, un drama japonais peut l'être aussi). La qualité du rapprochement titre ↔ œuvre sur des titres traduits ou en romaji n'est mesurée que sur un lot réel ([protocole](dev/mesure-detection.md)). Le logo TMDB doit être ajouté à la main avant diffusion, et la durée de conservation du cache (90 / 7 jours) reste à confirmer avec les conditions d'utilisation de l'API ⚠️.


## Comparaison source / sortie (lecteur)

- Réservée aux **fichiers terminés** dont la sortie est encore sur le disque ; sinon la pastille indique « Image … indisponible ».
- Les images sont converties en **RVB 8 bits** sans adaptation HDR : une source ou une sortie HDR paraît délavée, des deux côtés de la même façon.
- Avant le lancement de la lecture, la position est arrondie à la **seconde** (l'image d'attente) ; ensuite, à la milliseconde.
- Une image pleine définition se calcule à la demande avec FFmpeg (environ 0,5 s en 1080p, davantage en 4K) ; les 6 dernières sont gardées en mémoire.
- La touche `C` ne compare que lorsque le lecteur a le focus.
- **Mesure de la scène** : 10 s seulement autour de l'image comparée, donc indicative ; le score du fichier entier se calcule à l'encodage (option désactivée par défaut). Une seule mesure à la fois ; non enregistrée. La sortie est remise à la définition de la source avant comparaison. Si la sortie n'est pas alignée sur la source (coupes faites dans le Studio), la mesure compare deux moments différents et n'a pas de sens.
- Quand le préréglage change la définition, la sortie est remise à celle de la source avant le calcul du score (à l'encodage comme pour la mesure de scène) : le score inclut donc la perte due à la réduction. Si ffprobe ne peut pas lire la définition de la source, le score à l'encodage est calculé sans mise à l'échelle et échoue pour une sortie réduite (avertissement).
- Les réglages de la loupe sont locaux (`localStorage`, `rencodex.playerLens`) et ne font pas partie de l'export de configuration.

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

## Calage d'une piste audio (« Caler l'audio… »)

- **Où** : onglet Pistes › clic sur une piste audio › bouton « Caler… », qui ouvre le Studio (voir [interface](utilisateur/interface.md)).
- **Effet** : écrit `audio_delay_ms` dans les corrections du fichier ; à l'encodage, FFmpeg lit la piste depuis une entrée
  supplémentaire précédée de `-itsoffset` (valable en copie comme en ré-encodage). Plage ±10 min. Positif = audio retardé,
  négatif = audio avancé.
- **Aperçu** : le son propre de la vidéo est coupé ; un élément `<audio>` lit la même source, recalé toutes les 200 ms sur
  « position vidéo − décalage » (tolérance 80 ms). La précision est celle de la WebView (quelques dizaines de ms) : à affiner à l'oreille.
- **Piste autre que la 1ʳᵉ** : la lecture directe ne sait pas choisir la piste → aperçu par le proxy ffmpeg (3 extraits, voir plus haut).
- **Raccourcis** : ceux du Studio. `Maj` ou `Ctrl` + `←` `→` décalent la piste dont les outils sont ouverts, sinon le sous-titre.
- Un brouillon fermé par × est conservé le temps de l'application ; « Annuler » ou « Appliquer » le supprime.
- **Vérification après encodage** : le décalage voulu est attendu par le contrôle de synchronisation (départ et durée de la piste) et par la durée du fichier ; seul l'écart restant est signalé.
- **« Appliquer aux fichiers de même structure »** ne copie pas les décalages (audio et sous-titres) : un calage se règle à l'oreille, fichier par fichier. Ceux déjà réglés sur les fichiers cibles sont conservés.
- Hors périmètre : pas de détection automatique du décalage, pas de calage par échelle (dérive de cadence). « Appliquer à la série… » recopie le décalage sur la piste équivalente des autres fichiers.

## Calage d'un sous-titre interne (« Caler le sous-titre… »)

- **Où** : onglet Pistes › clic sur un sous-titre › bouton « Caler… », qui ouvre le Studio.
- **Effet** : écrit `sub_delay_ms` dans les corrections du fichier ; à l'encodage, FFmpeg lit le sous-titre depuis une entrée
  supplémentaire précédée de `-itsoffset` (valable en copie comme en ré-encodage). Plage ±10 min. Positif = sous-titres retardés,
  négatif = sous-titres avancés.
- **Aperçu** : le sous-titre texte est extrait en SRT (`subtitle_cache/embedded/`, réutilisé tant que la vidéo ne change pas) puis
  affiché par-dessus la vidéo, décalé de la valeur en cours.
- **Sous-titres image (PGS, VobSub)** : pas de texte à afficher, donc pas d'aperçu des répliques ; le décalage se règle en valeur
  numérique et reste appliqué à l'encodage.
- **Sous-titre externe** (déjà ajouté au fichier, `.srt` / `.ass`) : bouton « Caler… » sur sa ligne, sous le tableau des pistes. Même
  fenêtre, même aperçu (texte et minutage du fichier lus tels quels) ; le décalage est écrit dans son `offset_ms` (`-itsoffset`).
- **Raccourcis** et brouillon conservé à la fermeture : comme pour le calage audio.
- **Cadence, deux points ou répliques modifiées** : un simple décalage ne suffit pas, « Appliquer » enregistre donc un nouveau sous-titre et
  l'ajoute au fichier. « Appliquer à la série… » ne recopie que le décalage.

## Sous-titres OpenSubtitles (enregistrement et limites générales)

- **Quota** : partagé avec le compte OpenSubtitles ; un téléchargement consomme un crédit même s'il échoue ensuite ; remise à zéro quotidienne.
- **Aperçu image** : l'ouverture de la modale télécharge le sous-titre, donc consomme un crédit (sauf s'il est déjà en cache).
- **Codecs** : la lecture directe dépend de WebView2 ; HEVC, AC3, DTS et certains MKV passent par le proxy ffmpeg.
- **Proxy** : 3 extraits seulement (début, milieu, fin), sans lecture continue entre eux. Le cache proxy peut atteindre plusieurs centaines de Mo ; purge manuelle dans Paramètres › OpenSubtitles, et au reset global.
- **Enregistrement** : `.srt` uniquement (pas d'export ASS). Un sous-titre ASS source est converti en SRT : les styles et positions sont perdus.
- **Dossiers d'écriture** : à côté de la vidéo, dossier de sortie **global** configuré (pas le dossier propre à un fichier), ou dossier choisi par le dialogue natif. Tout autre chemin est refusé.
- **Sous-titres image (PGS, VobSub)** : aucun calage possible (pas de texte).
- **Raccourcis de la modale** : actifs uniquement quand la modale est ouverte ; Espace et Ctrl+Entrée gardent leur sens global (pause / lancement de l'encodage) le reste du temps.
