[← Documentation](../README.md)

# Encodage, audio, sous-titres et miniatures

## Encodage vidéo

### Options

| Option                   | Description                                                                           | Défaut      |
| ------------------------ | ------------------------------------------------------------------------------------- | ----------- |
| CRF                      | Qualité transmise à NVENC via `-cq`                                                   | 28          |
| Preset NVENC             | p1 (rapide) … p7 (lent)                                                               | p5          |
| AQ spatiale / temporelle | `-spatial-aq` / `-temporal-aq`                                                        | désactivées |
| Force AQ                 | `-aq-strength`, appliquée si une AQ est active                                        | 8           |
| Multipass                | `disabled`, `qres`, `fullres`                                                         | disabled    |
| Mode vidéo               | `encode` (hevc_nvenc, main10, p010le) ou `copy` (`-c:v copy`, réglages NVENC ignorés) | encode      |
| HDR                      | Primaires, transfert, espace + `-color_range tv` si HDR                               | auto        |
| Dolby Vision             | `preserve_dv` ajoute `-strict experimental`                                           | désactivé   |
| Conteneur                | MKV (`matroska`) ou MP4                                                               | MKV         |

Commande générée : seul le premier flux vidéo est conservé (`-map 0:v:0`), métadonnées et **chapitres** copiés (`-map_metadata 0 -map_chapters 0`), progression via `-progress pipe:1 -nostats -stats_period 1`, sortie avec `-y`. `preview_ffmpeg_command` affiche la commande exacte sans l'exécuter (inspecteur, **Avancé › Commande FFmpeg**).

### Garde-fous

- **Collisions** : avant le spawn, un job dont la sortie existe déjà ou dont le nom est déjà visé par un job précédent est rejeté (statut `error`, événement `output-collision`).
- **Nettoyage** : échec ou skip → fichier partiel supprimé ; annulation → suppression différée (500 ms) après le kill.
- **Crash** : un marqueur `encoding_in_progress.json` est écrit à chaque fichier. S'il subsiste au démarrage suivant, le fichier partiel est supprimé et l'utilisateur est prévenu.
- **Vérification** : contrôle de chaque sortie (activé par défaut sur une nouvelle installation), score VMAF / SSIM, garde « sortie ≥ source » et rangement de la source : voir [Vérification](verification.md).
- **Veille** : `ES_SYSTEM_REQUIRED` est posé pour toute la durée du lot (l'écran peut s'éteindre).
- **Pause** : `NtSuspendProcess` / `NtResumeProcess` ; en cas d'annulation pendant une pause, FFmpeg est repris puis tué. Demandée entre deux fichiers, la pause est retenue et s'applique dès que le suivant démarre (« Mise en pause… » dans la barre du bas).

### Progression et ETA

Le pourcentage utilise `out_time`, puis le numéro de frame, puis vitesse × temps. L'ETA vient d'une **vitesse marginale** sur fenêtre glissante de 15 s (minimum 2 s, remise à zéro après un arrêt de plus de 10 s), pour exclure le coût de démarrage ; tant que rien n'est mesuré, la vitesse finale du fichier précédent sert de repli, sinon l'UI affiche « — ».

## Estimations & espace disque

Avant un lot, `check_disk_space` compare l'espace estimé à l'espace libre de chaque volume de sortie, avec une **marge de 2 Gio**. Résultat « juste » : avertissement dans le journal et dans les contrôles avant encodage ; « insuffisant » : confirmation « Lancer quand même ? ». Une erreur technique ne bloque jamais l'encodage.

`estimate_batch` alimente l'aperçu durée + taille de la barre de statut (infobulle avec le pire cas, +15 % minimum).

La taille déjà **mesurée sur le fichier lui-même**, par un encodage terminé puis par un essai, passe avant ces estimations. Pour une autre qualité (CQ), elle est ajustée à partir de cette mesure.

| Estimation | Sources, par ordre de priorité                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Taille     | ≥ 3 fichiers déjà encodés aux mêmes réglages (CRF + preset + mode vidéo, 100 derniers) → 30 dernières sessions → ratio global des compteurs |
| Durée      | Vitesse observée sur les fichiers aux mêmes réglages (≥ 3), sinon tous les encodages en mode `encode` ; mode copie non compté               |

## Audio

### Règles par format d'origine

Pour chaque codec détecté (AAC, AC3, E-AC3, DTS, TrueHD, FLAC, MP3, Opus, Vorbis, PCM 16/24, « Tous les autres »), un seul choix : **Copier**, **AAC**, **AC3** ou **OPUS** (OPUS : **MKV uniquement**). Le résultat est écrit à côté (« Reste en E-AC3 », « Devient AAC 192 kb/s »). Débit commun des pistes converties configurable (défaut 192 kb/s). Trois profils intégrés — _Tout copier_, _Intelligent_ (copie AAC/AC3/E-AC3/Opus, convertit le reste en AAC), _Tout en AAC_ — plus des profils personnalisés (stockés dans `encoding_prefs.json`, migrés depuis l'ancien `localStorage`, inclus dans l'export).

La page **Encodage › Règles audio** montre, de haut en bas :

- **Dans le fichier choisi** : le profil, le débit, les pistes du fichier pris en exemple et ce qu'elles deviendront. Un fichier dont le préréglage a son propre traitement de l'audio est signalé ;
- **Formats courants** et **Autres formats** : une ligne par format, avec son résultat. Ceux du fichier choisi sont indiqués.

Le fichier pris en exemple se choisit en haut à droite (liste, précédent, suivant). Ce choix est commun aux pages d'Encodage et de Nommage ; il ne change ni les réglages ni la file.

**Sélection des pistes :** seules les pistes dont la langue (après override) est sélectionnée sont conservées. Si aucune ne correspond, **toutes** les pistes audio sont incluses (`encode-warning`, notification et log). Les pistes copiées gardent uniquement la métadonnée de langue.

### Piste audio par défaut

Réglage Encodage → Par défaut → Audio (désactivé par défaut). Liste de règles ordonnées : chaque règle a des **conditions** (toutes facultatives, cumulées) et une **piste visée** (langue + région facultative). La première règle activée dont les conditions correspondent **et** dont la piste existe en sortie gagne.

| Condition             | Valeurs                         |
| --------------------- | ------------------------------- |
| Type de contenu       | animé · série · film            |
| Nombre d'audios       | un · plusieurs                  |
| Audio contenant       | liste de langues (au moins une) |
| Sous-titres contenant | liste de langues (au moins une) |
| Nombre de sous-titres | aucun · un · plusieurs          |

Règles d'usine : animé → jpn, série → eng, film → eng, puis fre › eng › jpn. Si aucune règle ne désigne de piste : `first` (1ʳᵉ piste hors commentaire/audiodescription) ou `keep` (flags de la source conservés). Les anciennes configurations (`preferred` / `fallback`) sont migrées automatiquement. Le flag n'est pas posé dans le repli « toutes les pistes ».

## Sous-titres

| Codec source          | Action par défaut                |
| --------------------- | -------------------------------- |
| SRT, ASS, SSA, WebVTT | Copie en MKV, `mov_text` en MP4  |
| `mov_text`            | Conversion → SRT                 |
| PGS, DVD (VobSub)     | Copie (images, non convertibles) ; la revue prévient en MP4 |

Cibles de conversion : `srt`, `ass` (MKV uniquement), `mov_text` (MP4 uniquement). Sans règle, le défaut est `mov_text` en MP4 et copie en MKV. Sans sous-titre retenu, la sortie utilise `-sn`.

- **Externes** : un `.srt` / `.ass` s'ajoute par fichier (clic droit › **Sous-titres** › **Ajouter un sous-titre…**, ou « Ajouter… » dans l'onglet Pistes), avec langue et titre modifiables.
- **Import** : après le choix du fichier, le Studio l'affiche sur la vidéo pour vérifier son décalage. « Appliquer » demande la langue (devinée depuis le nom, ex. `Film.fr.forced.srt`), le titre et le dossier. Rien n'est ajouté avant.
- **Accents** : un sous-titre externe qui n'est pas en UTF-8 (vieux `.srt` français) est converti dans une copie temporaire ; votre fichier n'est pas modifié. En MP4, les sous-titres externes sont convertis en `mov_text`.
- **Décalage de synchronisation** : chaque sous-titre externe a un champ « décalage » (secondes, positif = plus tard, négatif = plus tôt ; ±10 min), appliqué via `-itsoffset` sur son entrée. Les pistes internes ne sont pas décalables.
- **Piste par défaut** (Encodage → Préréglages → Pistes → Sous-titres par défaut) : vide = flags de la source conservés ; `__none__` = aucune piste par défaut ; une langue = première piste de cette langue (en évitant forcée/SDH si possible).
- **Extraction** : bouton _Extraire_ (`Ctrl+E`), par lot, avec plan des fichiers écrits, pause / skip / annulation : voir [Extraction de sous-titres](extraction.md).

## Miniatures

`generate_thumbnail` extrait une frame JPEG (largeur 480 px, seek rapide avant `-i`, défaut `00:00:30`) dans `%TEMP%\renc_thumb_<hash>.jpg`, lue puis supprimée immédiatement ; l'image est renvoyée en base64. L'onglet **Nommage** (ex-Aperçu) de l'inspecteur (touche `A`) capture **1 à 7 frames** selon la durée (1 si < 2 min, 3 si < 10 min, 5 si < 30 min, 7 au-delà) et, si le fichier encodé existe, affiche un **comparateur source / encodé** au même timestamp.

> Les embeds Discord n'utilisent **pas** ces miniatures : ils affichent une icône statique hébergée sur imgur, choisie selon la couleur de l'embed.
