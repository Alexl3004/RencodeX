[← Documentation](../README.md)

# Vérification post-encodage, garde de taille et action sur la source

Menu **Encodage → Vérification des encodages** (`Ctrl+Maj+V`). L'en-tête dit ce qui se passera après chaque encodage. L'onglet **Contrôles** règle le niveau, le sort des fichiers et les contrôles plus longs ; l'onglet **Tous les critères** règle chaque critère. Sur une **nouvelle installation**, la vérification est active au niveau *Essentielle* (environ 0,2 s par fichier) ; une configuration existante garde son choix. Le garde-fou de taille garde la vidéo d'origine par défaut. Le score de qualité et l'action sur la source sont **désactivés par défaut** : l'original n'est jamais touché sans votre choix.

## Contrôle du fichier produit

Une fois la sortie écrite, `services::verify` la relit avec ffprobe et la compare à la source et au profil appliqué. Le rapport donne un statut par critère — **OK**, **Avertissement** ou **Échec** — et un statut global.

| Thème | Critères |
| ----- | -------- |
| Lecture | Lecture ffprobe · Durée |
| Pistes | Pistes vidéo · Pistes audio · Sous-titres |
| Vidéo | Codec · Espace pixel · Résolution · Images par seconde · Métadonnées HDR · Dolby Vision · Débit vidéo |
| Langues et défauts | Langues audio · Langues des sous-titres · Audio par défaut · Sous-titres par défaut |
| Métadonnées | Titres des pistes · Titre du fichier · Chapitres |
| Mesures | Synchro audio / vidéo · Volume audio · Score de qualité |

- **Tolérance de durée** : l'écart accepté est le plus **large** de `verify_duration_tol_secs` (2 s par défaut) et de `verify_duration_tol_pct` (1 % de la durée source par défaut).
- **Sévérité par critère** : chaque ligne peut être réglée sur *désactivé*, *avertissement* ou *échec* (`verify_check_overrides`) ; sans réglage, la sévérité d'origine du critère s'applique. Certaines lignes groupent plusieurs critères.
- **Volume audio** (`services::audio_levels`) : une exécution FFmpeg `volumedetect` par piste de la sortie. Toujours un **avertissement**, jamais un échec : piste entièrement muette (volume max ≤ −90 dB) ou écrêtage (échantillons à 0 dB).
- Un échec de la vérification ne fait **jamais** échouer l'encodage : la sortie est conservée et le rapport l'explique.

Le rapport apparaît dans l'onglet **Vérification** de l'inspecteur, par une pastille sur la ligne du fichier et dans le résumé de fin de lot, exportable en **CSV, JSON ou HTML**.

Dans l'inspecteur, l'onglet commence par le verdict (« Tout est conforme », « 2 points à vérifier »), puis ne montre que les points à vérifier, avec la valeur constatée et celle attendue. Les contrôles réussis sont repliés en bas. « Ré-encoder ce fichier » n'apparaît que si la qualité ou la taille est en défaut. « Fichier d'origine » permet de le déplacer ou de le mettre à la corbeille, après confirmation et seulement si tout est conforme. Avec plusieurs fichiers, ceux à vérifier sont en tête ; un clic ouvre le fichier seul.

## Score de qualité (VMAF ou SSIM)

Mesure optionnelle (`quality_metric` : `none` par défaut, `vmaf` ou `ssim`). Elle compare la sortie à la source dans une **seconde exécution FFmpeg** lancée juste après l'encodage ; VMAF exige une build FFmpeg avec `libvmaf`. Si le préréglage change la définition, la sortie est remise à celle de la source avant la comparaison (lue par ffprobe) : le score tient compte de la réduction. Le score s'ajoute au rapport (critère « Score de qualité ») et à l'historique par fichier. Il n'existe donc que si la vérification est activée.

| Réglage | Valeurs | Défaut |
| ------- | ------- | ------ |
| Seuil — mode (`quality_threshold_mode`) | `off` · `warn` · `fail` | `off` |
| Seuil — valeur (`quality_threshold`) | libre | VMAF ≥ 93 · SSIM ≥ 0,98 |

Sous le seuil, le critère passe en avertissement (`warn`) ou en échec (`fail`). Le message suggère un CRF plus bas, sauf si la taille estimée dépasserait celle de la source. Un calcul impossible ne fait jamais échouer l'encodage (score absent + avertissement).

## Garde-fou « sortie plus grosse que la source »

Un réencodage qui produit un fichier aussi gros (ou plus) que la source consomme du disque sans gain. Mode `size_guard_mode` :

| Mode | Effet |
| ---- | ----- |
| `keep` (défaut) | La vidéo d'origine est copiée sans perte à la place de l'encodage |
| `off` | Rien |
| `warn` | La sortie est conservée, l'utilisateur est averti |
| `discard` | La sortie est supprimée |

**Garder la vidéo d'origine** (`keep`) : le nom, les pistes, l'audio et les sous-titres suivent les réglages ; seule la vidéo n'est pas réencodée. Le codec annoncé dans le nom est corrigé (« H265 10bit » devient « H264 »), sauf si le nom a été choisi à la main ou si la sortie en remplace une existante. La liste et la synthèse affichent « Déjà optimisée », avec la raison ; « Réduire quand même » relance le fichier avec une qualité plus basse. L'encodage est gardé, avec un avertissement, quand la copie ne convient pas :

- des passages ont été coupés ;
- le préréglage demande du H.264 et l'original est dans un autre format ;
- la sortie est en MP4 et l'original n'est ni en H.264 ni en H.265 ;
- la copie serait encore plus lourde, ou a échoué.

Les réglages enregistrés avant ce mode sur « Ne rien faire » passent une seule fois à « Garder la vidéo d'origine » ; une ligne d'Activité le dit.

La **source n'est jamais modifiée** par ce garde-fou. Il ne s'applique pas en mode vidéo *copie* (un remux a une taille voisine de la source) ni quand une des deux tailles est inconnue.

## Action sur la source

Une fois la sortie vérifiée, l'original peut être rangé automatiquement (`source_action`).

| Action | Effet |
| ------ | ----- |
| `keep` (défaut) | La source n'est pas touchée |
| `move` | Déplacée vers un dossier (`source_move_dir`, défaut `_originals`, créé à côté de la source) |
| `trash` | Envoyée à la **corbeille Windows** (pas de suppression définitive) |

Règle de sûreté : l'action n'a lieu **que si la vérification est activée et que son rapport est « OK »**. Vérification désactivée, absente, en avertissement ou en échec → la source reste en place. Un score de qualité sous le seuil (mode `warn` ou `fail`) protège donc aussi l'original. Source et sortie identiques, sortie absente ou vide → rien. Un échec de l'action (fichier verrouillé, droits, disque plein…) n'invalide pas l'encodage : la source reste intacte et un message prévient. `apply_source_action` permet aussi de l'appliquer après coup sur un fichier déjà vérifié.

### Libérer la place en fin de lot

La synthèse du lot propose **Mettre à la Corbeille…** pour les originaux des fichiers réussis. Rien ne part sans confirmation, et la fenêtre liste les fichiers concernés. Un fichier encodé sans vérification est contrôlé juste avant (même durée que l'original, dernières secondes lisibles). Au moindre doute, l'original reste à sa place et Activité dit pourquoi. Un fichier trop gros pour la Corbeille reste aussi à sa place.

### Choisir le sort de la source fichier par fichier

La **revue avant encodage** (voir plus bas) propose, pour chaque fichier du lot, de **conserver**, **déplacer** ou envoyer à la **corbeille** la source, avec un sélecteur « tous » en tête. Ce choix :

- remplace le réglage global ci-dessus **pour ce lot seulement** : aucun réglage enregistré n'est modifié ;
- reste soumis à la règle de sûreté : la source n'est touchée que si la sortie est vérifiée **OK** (avertissement, échec, annulation → elle reste en place) ;
- **active la vérification du fichier** s'il choisit « déplacer » ou « corbeille » alors que la vérification est désactivée (la ligne l'indique). Sans ce choix, un réglage global « déplacer / corbeille » avec vérification désactivée ne fait toujours rien : la ligne est alors signalée en avertissement.

## Contrôles avant encodage

Distincts de la vérification : une pastille **Contrôles avant encodage** (`PreflightPopover`) signale, avant le lancement, l'espace disque insuffisant et les collisions de noms de sortie (`check_disk_space`, `check_output_collisions`). Elle n'est jamais bloquante et reste silencieuse si tout va bien.

## Revue avant encodage

« Vérifier et lancer… » ouvre la revue, à la place de la file. Elle réunit tout ce qui précède le lancement ; « Lancer l'encodage » démarre et « Retour à la file » ne lance rien. Un fichier annulé dont les réglages n'ont pas changé, et sans alerte, repart sans revue.

- **en-tête** : nombre de fichiers, taille avant et après, durée et heure de fin estimées, puis un onglet par état ;
- **points à vérifier** (disque, collisions de noms, HDR → H.264…), avec le bouton qui corrige ou montre le fichier ;
- **un panneau par œuvre** : chaque ligne donne le nom de sortie, le dossier, les **pistes conservées**, le **préréglage** et la taille prévue. Le préréglage se règle aussi pour toute l'œuvre, dans le titre du panneau ;
- **panneau de droite**, deux onglets : **Réglages du lot** (dossier de sortie, fichiers d'origine, action de fin, contrôles) et **Inspecteur**. Cliquer sur un fichier ouvre l'inspecteur. Le panneau se masque ; « Afficher le panneau » le rouvre.

Le **lot en cours** et la **synthèse de fin** ont la même présentation ; leur premier onglet de droite s'appelle « Activité » (machine, disques, espace économisé) et « Bilan » (résultat, actions de fin, moyennes de la machine).

Points d'attention signalés en tête :

- fichier **sans aucune piste audio** en sortie alors que la source en a ;
- **pistes retirées ET source traitée** si la vérification est OK (la perte serait définitive) ;
- fichier dont le **préréglage diffère de celui que l'attribution automatique donnerait** (choisi à la main ou absent). L'écart est seulement signalé, jamais corrigé.

La **file** se règle ici : la case de gauche retire un fichier de ce lot (il reste dans la liste, non encodé), « Monter » et « Descendre », dans le menu « … », changent son ordre. Si tout est retiré, le bouton de lancement est désactivé. Un nom que Windows ne peut pas écrire bloque aussi le lancement. La taille et la durée estimées ne comptent que les fichiers qui seront vraiment encodés.

**Ctrl+clic** sur le dossier de sortie ou sur la destination en bibliothèque d'une ligne ouvre ce dossier dans l'Explorateur (le plus proche dossier existant si la destination n'a pas encore été créée).

Le rangement en bibliothèque n'est décochable ici qu'avec la validation « Avant le lot » (voir [bibliothèque](bibliotheque.md)) ; avec les autres modes, la destination est affichée en lecture seule. Les choix faits ici ne valent que pour le lot (`startRecap.ts`, `startRecapFlow.ts`).

- **Réglage** : Encodage › Déroulement du lot › « Revue avant le lot » (activé par défaut). Désactivé, le lot démarre directement ; seul le tableau de tri « avant le lot » reste proposé si ce mode est choisi, et le sort des sources suit les réglages de Vérification.
- **Pas de second récap** : quand le récapitulatif de lancement a eu lieu, le récapitulatif de fin de lot du tri en bibliothèque (mode « Désactivée ») n'est plus ouvert, sauf si un rangement a échoué. La validation « Avant de déplacer » (en fin de lot) n'est pas un récap et reste inchangée.
