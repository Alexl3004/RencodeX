[← Documentation](../README.md)

# Presets d'encodage

Sept presets intégrés ; en appliquer un règle CRF, preset NVENC, mode vidéo, règles audio, débit audio, AQ et multipass.

| Preset                         | CRF | NVENC | Mode vidéo | Audio                | Débit | AQ (spatiale + temporelle) | Multipass |
| ------------------------------ | --- | ----- | ---------- | -------------------- | ----- | -------------------------- | --------- |
| Rapide                         | 30  | p3    | encode     | Tout copier          | 192   | non                        | disabled  |
| **Équilibré** (défaut d'usine) | 28  | p5    | encode     | Intelligent          | 192   | non                        | disabled  |
| Haute qualité                  | 24  | p7    | encode     | Intelligent          | 320   | oui                        | qres      |
| Archive                        | 20  | p7    | encode     | Tout copier          | 192   | oui                        | fullres   |
| Compatible partout             | 25  | p5    | encode     | Tout en AAC          | 192   | non                        | disabled  |
| Copie / Remux                  | —   | —     | **copy**   | Tout copier          | 192   | non                        | disabled  |
| Vidéo copiée · audio réencodé  | —   | —     | **copy**   | Tout en AAC          | 192   | non                        | disabled  |

**Compatible partout** vise la télé, le téléphone ou l'envoi à un proche : MP4, H.264 en 8 bits et son AAC. Ses fichiers sont plus gros qu'avec Équilibré.

## Préréglage par fichier

Un fichier peut avoir son **propre préréglage**, différent de celui de l'onglet Encodage : clic droit → **Préréglage** → choisir un préréglage (intégré ou personnalisé), ou **Réglages globaux** pour revenir au comportement par défaut. Avec une sélection multiple (Ctrl+clic), le choix s'applique à tous les fichiers sélectionnés.

| Point                        | Comportement                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Indication sur la ligne      | Pastille accentuée avec icône pour un préréglage propre au fichier ; nom du préréglage global en discret sinon ; ⚠ si le préréglage choisi n'existe plus (les réglages globaux s'appliquent)                                                      |
| Réglages surchargés          | CRF, preset NVENC, mode vidéo, règles et débit audio, AQ, multipass, conteneur, piste de sous-titres par défaut, règles d'audio par défaut, règles de pistes par type de contenu (conteneur, pistes par défaut et règles de pistes seulement si le préréglage les embarque) |
| Non surchargés               | Langues conservées (déjà propres à chaque fichier), règles de sous-titres par codec, options de nommage, Dolby Vision                                                                                                                             |
| Nom de sortie                | Tags `codec`, `bitdepth` et `audioCodec` calculés avec le mode vidéo et les règles audio du préréglage du fichier                                                                                                                                 |
| Estimations et aperçu        | Taille / durée du lot, aperçu de la commande FFmpeg et modales d'infos / de renommage utilisent les réglages effectifs du fichier                                                                                                                 |
| Disponibilité                | Désactivé pendant un encodage ; ignoré pour les fichiers déjà en file, en cours ou terminés                                                                                                                                                       |
| Modification d'un préréglage | Les fichiers qui l'utilisent suivent la modification ; la suppression d'un préréglage ramène ses fichiers aux réglages globaux                                                                                                                    |
| Persistance                  | Champ `preset_id` conservé avec la session de fichiers (`rencodex.session.v1`) ; **non inclus** dans l'export de configuration                                                                                                                    |

## Profils par type de contenu (film / série / animé)

La page **Encodage › Attribution automatique** choisit le préréglage d'un fichier à son ajout : **Un seul préréglage** pour tous, ou **Selon des règles**.

- **Règles** : lues de haut en bas, la première qui correspond gagne. Une règle peut porter sur le type de contenu, la résolution, le codec vidéo et le codec audio. Celle qui prend le fichier choisi en exemple est signalée. **Sinon** s'applique quand aucune ne correspond.
- **Tester les règles** : montre la règle gagnante et pourquoi, pour le **fichier choisi** ou pour un fichier **simulé** dont vous réglez les critères.

Le type est détecté par `mediaKind.ts` (pistes japonaises, numérotation d'épisode, groupe de fansub, durée…). En cas d'erreur : clic droit sur le fichier → **Type de contenu** → Film / Série / Animé, ou **Détection automatique** pour annuler la correction. Avec une sélection multiple, la correction s'applique à tous les fichiers sélectionnés.

| Point                     | Comportement                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Réévaluation              | Après une correction, le préréglage est recalculé si il vient de l'attribution automatique (champ `preset_auto`) ou si le fichier n'en a pas                   |
| Choix manuel              | Un préréglage choisi à la main (clic droit → Préréglage) n'est jamais remplacé                                                                                |
| Autres effets             | La correction (`content_kind_override`) pilote aussi `job.media_kind` (piste audio par défaut) et le gabarit de nommage par type                              |
| Disponibilité             | Fichier analysé, ni en file, ni en cours, ni terminé ; désactivé pendant un encodage                                                                          |
| Persistance               | Session : `content_kind_override`, `preset_auto`. Préférences : `content_profiles`, `content_profiles_enabled`, `content_profiles_first` (nouveaux champs de `EncodingPrefs`) |
| Migration                 | Les règles « type » de la première version sont converties en profils (règles à une seule condition) ; celles combinées avec un autre critère sont supprimées   |

### Film d'animation / série d'animation

Deux profils supplémentaires : **Film d'animation** et **Série d'animation**. Un **film** d'animation japonais (Ghibli, One Piece Red…) reçoit le profil « Film d'animation » ; seuls les **épisodes** d'animés japonais gardent le profil « Animé ». Ce choix ne concerne que le préréglage et le libellé : la piste audio par défaut (jpn → fre) et le nommage suivent toujours le type « animé » / film. Pour garder le profil « Animé » sur un film précis : clic droit → **Type de contenu** → Animé. Sans profil d'animation, le profil du film (resp. de la série) s'applique : une configuration existante se comporte donc comme avant.

- **Film ou série** : marqueur d'épisode (`S01E03`, `E12`, `1x03`) → série, sinon film. Pour un fichier d'animation sans marqueur, repli sur la durée (15 à 50 min) et l'absence d'année dans le nom → série (jamais si le type a été corrigé à la main).
- **Animation** : score d'indices (`scoreAnimation`, seuil 3) — dossier parent contenant « animation », « animé(e)s », « dessins animés » ou « cartoons » (+4) ; tag `genre` / `keywords` du conteneur mentionnant l'animation (+4, +2 pour `description`) ; mot-clé `animation` / `animated` / `animée` / `cartoon` / `dessin animé` dans le nom (+3) ; titre ou dossier présent dans la liste de titres connus `animationTitles.ts` (+3 ; une entrée « Soul (2020) » exige l'année) ; studio connu dans le nom (+2, insuffisant seul).
- **Correction** : clic droit → Type de contenu → **Animation (hors animé)** → Détection automatique / Animation / Prise de vue réelle (champ `animation_override`, persisté avec la session). L'infobulle du badge de type détaille le score et le profil retenu.

## Fiche d'un préréglage

Cinq onglets : **Récap**, **Vidéo**, **Audio et pistes**, **Sous-titres** et **Fichier**. Dans « Audio et pistes » et « Sous-titres », une étiquette dit si un réglage vaut pour **ce préréglage** ou pour **tous les préréglages**. Rien n'est gardé avant **Enregistrer**. **Comparer…** met deux préréglages côte à côte ; **Rétablir l'origine…** rend à un préréglage intégré ses réglages de départ.

## Pistes selon le type de contenu

L'éditeur de préréglage règle les pistes gardées et les pistes par défaut avec des **exceptions par type de contenu** (film, série, animé), complétées au besoin par d'autres critères (« Plus de critères » : résolution, codecs, et pour l'audio par défaut des critères sur les pistes présentes). Le vocabulaire est celui de l'attribution automatique des préréglages. Pour chaque fichier, la **première exception activée qui correspond** s'applique ; sinon, la ligne « Tous les autres ».

- **Langues conservées** (onglet **Audio et pistes**, « Régler… ») : un seul tableau pour l'audio et les sous-titres. Une exception peut ne toucher qu'à l'audio ou qu'aux sous-titres. Exemples proposés : animés en VO japonaise sous-titrée en français, séries en VO + VF sous-titrées.
- **Pistes par défaut** (même onglet, « Audio lu d'office » et « Sous-titres affichés d'office ») : un tableau pour la piste audio par défaut, un autre pour la piste de sous-titres par défaut (inchangée, aucune, ou une langue).
- **Priorité** : sélection choisie à la main pour le fichier > exception > valeur commune. Rien n'est recopié dans le fichier : modifier une règle s'applique tout de suite aux fichiers chargés, et effacer un choix manuel rend le fichier aux règles.
- **Préréglages** : quand un préréglage embarque ses langues, il enregistre aussi ces exceptions, qui s'appliquent aux fichiers qui l'utilisent. Sinon, ce sont les règles globales.
- Les exceptions sont **désactivées par défaut** (interrupteur « Exceptions selon le type de contenu ») : une configuration existante se comporte comme avant.

## Alertes sur les sources déjà en HEVC / AV1

Réencoder une source déjà en HEVC ou AV1 ajoute une seconde compression avec perte. L'application le signale à deux endroits : un **badge** sur la ligne du tableau (« Mode copie » si la copie est conseillée, « HEVC / AV1 hors copie » sinon, avec teinte et liseré de la ligne) et un **bandeau** dans la fenêtre d'infos du fichier avec un bouton « Passer en copie ». Ni l'un ni l'autre n'apparaît quand le profil du fichier est déjà en copie.

Tout se règle dans **Paramètres › Notifications et Windows › Alertes de codec** (valeurs par défaut = comportement historique) :

| Réglage | Valeurs | Effet |
| --- | --- | --- |
| Alerter pour HEVC / pour AV1 | oui / non (chacun) | Désactive les alertes d'un codec ; les deux coupés = plus aucune alerte. |
| Quand alerter | Toutes les sources · Faible débit seulement | « Faible débit seulement » ne signale que les fichiers pour lesquels la copie est réellement conseillée. |
| Seuil de faible débit | Strict 0,06 · Standard 0,10 · Large 0,15 bit/px | Sous ce débit (bits par pixel et par image), la source est jugée déjà bien compressée. 0,10 ≈ 5 Mb/s en 1080p24. |
| Dans le tableau | Teinte + badge · Badge seul · Aucune | Aspect de l'alerte sur la ligne du fichier. |
| Bandeau dans l'inspecteur | oui / non | La pastille du codec dans la barre de titre reste affichée. |

Ces réglages sont stockés avec l'apparence (`appearance.codecAlert`, modèle pur `codecAlertPrefsModel.ts`) : ils suivent l'export / import « Thème & apparence » et sa remise à zéro. Le filtrage est dans `computeCopyAlert` (`src/lib/stores/files/copyHint.ts`) et `getCopyWarning` (`src/lib/fileTable/statusView.ts`).

## Appliquer les corrections à une saison entière

Quand un fichier a été corrigé à la main (pistes audio / sous-titres cochées, langue assignée à une piste « und », ordre / titres / drapeaux / réglages des pistes, type de contenu, animation ou chapitres édités), son menu contextuel affiche **Appliquer ces corrections aux fichiers de même structure**, avec le nombre de fichiers concernés. L'entrée n'apparaît qu'en présence d'une correction, et pas en sélection multiple (les pistes y sont déjà appliquées à toute la sélection).

- **Même structure** : mêmes pistes audio et sous-titres, aux mêmes index, avec les mêmes codecs et les mêmes langues (`streamSignature` dans `src/lib/stores/files/sameStructure.ts`). La vidéo, les titres de pistes et les pièces jointes ne comptent pas. Les corrections de pistes étant indexées par flux source, un fichier à la disposition différente n'est jamais touché.
- **Chapitres** : si le fichier a des chapitres édités, la fenêtre d'aperçu propose **Copier les chapitres** (cochée par défaut) et le mode de placement, car les épisodes n'ont pas la même durée (`transferChapters` dans `src/lib/stores/encoding/chapterEdits.ts`) : *Proportionnel à la durée* (défaut, début × durée cible ÷ durée source), *Mêmes timecodes*, ou *Ancré au début / à la fin* (1ʳᵉ moitié depuis le début, 2ᵈᵉ moitié depuis la fin : intro / générique). Les titres sont conservés, les fins recalculées, et un chapitre qui sortirait du fichier cible est écarté (consigné dans le journal). Décochée, la case laisse les chapitres des cibles intacts.
- **Fichiers visés** : tous les autres fichiers de la liste, analysés, ni en file ni encodés. Indisponible pendant un encodage.
- **Ce qui est copié** : uniquement les catégories corrigées sur la source ; une catégorie recopiée **remplace** celle de la cible, une catégorie intacte sur la source laisse celle de la cible telle quelle. Les sous-titres externes et le préréglage choisi à la main ne sont pas copiés ; si le type de contenu change, les règles automatiques de préréglage sont rejouées comme pour une correction manuelle.
- Le résultat est inscrit au journal (fichiers touchés, catégories copiées).
- **Portée** : la détection d'animation ne sert qu'au choix du préréglage (`detectProfileKey`) ; le nommage et la piste audio par défaut gardent `MediaKind`. Les préférences `content_profiles` acceptent les clés `animation_movie` et `animation_series`.

Presets **personnalisés** : enregistrer l'état courant, écraser, renommer, dupliquer, supprimer, définir un preset par défaut, masquer ou surcharger un preset intégré, tout restaurer. Une modification manuelle repasse en mode « personnalisé ». `Ctrl+P` passe au preset suivant. Les presets sont stockés dans le `localStorage` du webview (voir [Stockage](configuration.md#stockage--configuration)) et inclus dans l'export de config.
