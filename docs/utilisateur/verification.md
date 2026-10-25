[← Documentation](../README.md)

# Vérification post-encodage, garde de taille et action sur la source

Menu **Encodage → Vérification des encodages** (`Ctrl+Maj+V`). La page est organisée en étapes, avec des pastilles de synthèse en tête : *Contrôle* et *Mesures optionnelles* d'un côté, *Garde-fou de taille* et *Source* de l'autre. Tout est **désactivé par défaut** : sans réglage, le comportement est celui des versions précédentes (aucun contrôle, source jamais touchée).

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

## Score de qualité (VMAF ou SSIM)

Mesure optionnelle (`quality_metric` : `none` par défaut, `vmaf` ou `ssim`). Elle compare la sortie à la source dans une **seconde exécution FFmpeg** lancée juste après l'encodage ; VMAF exige une build FFmpeg avec `libvmaf`. Le score s'ajoute au rapport (critère « Score de qualité ») et à l'historique par fichier. Il n'existe donc que si la vérification est activée.

| Réglage | Valeurs | Défaut |
| ------- | ------- | ------ |
| Seuil — mode (`quality_threshold_mode`) | `off` · `warn` · `fail` | `off` |
| Seuil — valeur (`quality_threshold`) | libre | VMAF ≥ 93 · SSIM ≥ 0,98 |

Sous le seuil, le critère passe en avertissement (`warn`) ou en échec (`fail`). Le message suggère un CRF plus bas, sauf si la taille estimée dépasserait celle de la source. Un calcul impossible ne fait jamais échouer l'encodage (score absent + avertissement).

## Garde-fou « sortie plus grosse que la source »

Un réencodage qui produit un fichier aussi gros (ou plus) que la source consomme du disque sans gain. Mode `size_guard_mode` :

| Mode | Effet |
| ---- | ----- |
| `off` (défaut) | Rien |
| `warn` | La sortie est conservée, l'utilisateur est averti |
| `discard` | La sortie est supprimée |

La **source n'est jamais modifiée** par ce garde-fou. Il ne s'applique pas en mode vidéo *copie* (un remux a une taille voisine de la source) ni quand une des deux tailles est inconnue.

## Action sur la source

Une fois la sortie vérifiée, l'original peut être rangé automatiquement (`source_action`).

| Action | Effet |
| ------ | ----- |
| `keep` (défaut) | La source n'est pas touchée |
| `move` | Déplacée vers un dossier (`source_move_dir`, défaut `_originals`, créé à côté de la source) |
| `trash` | Envoyée à la **corbeille Windows** (pas de suppression définitive) |

Règle de sûreté : l'action n'a lieu **que si la vérification est activée et que son rapport est « OK »**. Vérification désactivée, absente, en avertissement ou en échec → la source reste en place. Un score de qualité sous le seuil (mode `warn` ou `fail`) protège donc aussi l'original. Source et sortie identiques, sortie absente ou vide → rien. Un échec de l'action (fichier verrouillé, droits, disque plein…) n'invalide pas l'encodage : la source reste intacte et un message prévient. `apply_source_action` permet aussi de l'appliquer après coup sur un fichier déjà vérifié.

## Contrôles avant encodage

Distincts de la vérification : une pastille **Contrôles avant encodage** (`PreflightPopover`) signale, avant le lancement, l'espace disque insuffisant et les collisions de noms de sortie (`check_disk_space`, `check_output_collisions`). Elle n'est jamais bloquante et reste silencieuse si tout va bien.
