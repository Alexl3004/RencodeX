# Bibliothèque : tri automatique des fichiers encodés

Une fois l'encodage terminé (et vérifié, si la vérification est activée), RencodeX peut **ranger le fichier produit** dans votre bibliothèque selon son **type**, son **titre** et sa **saison** :

```
D:\Médias\Séries\Dark\Saison 02\Dark S02E05.mkv
D:\Médias\Films\Dune (2021)\Dune (2021).mkv
```

**Désactivé par défaut** : sans réglage, la sortie reste dans le dossier de sortie, comme avant. Seul le **dossier** change : le nom du fichier vient toujours du [Nommage](nommage.md). Seul le fichier **encodé** est concerné (pour la source, voir [Vérification](verification.md)).

## Réglages : Encodage › Rangement

L'en-tête dit si le rangement est activé, avec quel profil, et signale un dossier introuvable (disque débranché). Dessous, trois onglets. Tout s'applique immédiatement.

- **Vue d'ensemble** : l'interrupteur **Rangement automatique**, la **racine commune** (utilisée par les types qui n'ont pas leur propre dossier), la liste « Où vont vos fichiers » et les **profils** (changer, créer, renommer, importer, exporter, supprimer).
- **Types de contenu** : une ligne par type (film, série, animé, film d'animation, série d'animation, **et vos types personnalisés**), avec son interrupteur *Rangé*, son schéma, son dossier effectif (« propre » quand il lui est spécifique, « Aucun dossier » en cas de manque) et son nombre de règles de rattachement. **Chaque type est indépendant des autres.** **Double-clic**, Entrée ou **Régler** ouvre **sa configuration** : **Enregistrer** n'applique que ce type, **Annuler** ne change rien.
- **Cas particuliers** : saison introuvable, fichier déjà présent, source du titre, contrôle avant déplacement, réinitialisation.

### Configuration d'un type (double-clic)

| Section | Contenu |
|---|---|
| **Général** | Ranger ce type (oui / non) ; pour un type personnalisé, son **nom**. |
| **Dossier de rangement** | **Dossier racine propre** à ce type (vide = racine commune). |
| **Schéma** | 3 cartes illustrées : *Par catégorie* (`Séries\Dark\Saison 02`), *Sans saisons* (`Séries\Dark`), *Directement par titre* (`Dark\Saison 02`). |
| **Ajuster le modèle** | Dossier de catégorie, année dans le dossier du titre, dossier de saison (et son texte), et **modèle texte** libre (jetons ci-dessous). |
| **Règles de rattachement** | Types personnalisés seulement (voir plus bas). |
| **Aperçu** | Chemin d'un fichier d'exemple de ce type : c'est le calcul réel de l'encodage. |

### Exporter / importer un type

- **Exporter** : clic droit sur un type › *Exporter…* → un fichier `rencodex-type-….json` (nom, activation, dossier, modèle et règles de rattachement).
- **Importer** : **« Importer… »** au-dessus de la liste. Un type **personnalisé** est **ajouté** (« Nom (2) » si le nom existe déjà, 50 types au plus). Un type **intégré** (film, série…) **remplace** le réglage actuel de ce type, après confirmation.
- Le dossier racine est celui de l'ordinateur d'origine : vérifiez-le après un import sur une autre machine. Le résultat est écrit au journal.

Le clic droit sur un type offre aussi *Ne plus ranger / Ranger*, et, pour un type personnalisé, *Priorité plus haute / plus basse* et *Supprimer…*.

| Réglage | Rôle |
|---|---|
| **Trier automatiquement** | Interrupteur général. |
| **Racine** | Dossier principal de la bibliothèque (chemin absolu). |
| **Règle par type** | Pour chacun des 5 types (film, série, animé, film d'animation, série d'animation) : activée ou non, racine propre (vide = racine globale), **modèle de dossier**. |
| **Si la saison est introuvable** | Omettre le dossier de saison (défaut) · le ranger en « Saison 1 » · ne pas trier. Utile pour les épisodes absolus (`EP1180`). |
| **Si le fichier existe déjà** | Numéroter (défaut, `Nom (1).mkv`) · ne pas trier. **Jamais d'écrasement.** |
| **Trier seulement si la vérification est OK** | Avec la vérification activée : un échec bloque toujours le tri, l'avertissement aussi tant que l'option est cochée. |
| **Source du titre** | Nom du fichier nettoyé (défaut) ou titre officiel TMDB (voir [Détection](detection.md)). |

Chaque règle affiche un **aperçu** du chemin obtenu pour un fichier d'exemple ; c'est le calcul réel de l'encodage, pas une approximation.

### Modèles de dossier

Séparez les dossiers par `/`. Jetons disponibles :

| Jeton | Valeur | Exemple |
|---|---|---|
| `{title}` | Titre | `Dark` |
| `{year}` | Année (retirée avec ses parenthèses si vide) | `2017` |
| `{season}` | Saison sur 2 chiffres | `02` |
| `{season_n}` | Saison sans zéro | `2` |
| `{kind}` | Nom du type de contenu | `Série`, ou le nom d'un type personnalisé (`Documentaire`) |

Modèles par défaut : `Films/{title} ({year})`, `Séries/{title}/Saison {season}`, `Animés/{title}/Saison {season}`, `Films d'animation/{title} ({year})`, `Séries d'animation/{title}/Saison {season}`.

## Types de contenu personnalisés

Les cinq types intégrés (film, série, animé, film d'animation, série d'animation) ne suffisent pas toujours : documentaires, concerts, cours, spectacles… Vous pouvez créer vos **propres types**, chacun avec son nom, son activation, sa racine, son modèle de dossier et ses règles de rattachement. Les types intégrés ne se renomment ni ne se suppriment.

### Créer un type

Sous la liste : **« Créer un type… »**. Donnez-lui un nom (40 caractères au plus) et choisissez un **schéma de départ** : *Par catégorie* (`Documentaire\Titre\Saison 02`), *Sans saisons* (`Documentaire\Titre`) ou *Directement par titre* (`Titre\Saison 02`). Le type est créé **coché** et sa configuration s'ouvre aussitôt ; vous pouvez ensuite ajuster son modèle (jetons : voir plus haut, `{kind}` vaut le nom du type) et lui donner une **racine propre**, par exemple `E:\Docs` avec le modèle `{title} ({year})` pour obtenir `E:\Docs\Planète Terre (2006)\Planète Terre S01E03.mkv`.

Le **nom doit être unique** : la casse et les espaces autour sont ignorés, et les noms des cinq types intégrés sont réservés (`Film`, `Série`…). Un nom vide ou en doublon est refusé avec un message.

### Renommer, activer, supprimer

- **Renommer** : champ *Nom* dans la configuration du type. Les fichiers qui lui sont affectés le restent (l'identité du type ne dépend pas de son nom).
- **Activer / désactiver** : l'interrupteur *Rangé* de la liste. Un type désactivé ne reçoit plus aucun fichier ; il reste dans la liste pour être réactivé ou supprimé.
- **Supprimer** : clic droit › *Supprimer…*, puis **confirmation explicite** (le message rappelle le nombre de règles perdues).

**Ce que deviennent les fichiers d'un type supprimé ou désactivé** : rien n'est déplacé ni supprimé sur le disque, et les fichiers déjà rangés restent où ils sont. Pour les prochains rangements, une affectation manuelle ou des règles qui pointent vers ce type sont **simplement ignorées** et le fichier **revient à la détection normale** (film, série, animé…), sans erreur. Si vous réactivez le type ou créez un type de même nom, une affectation manuelle d'un type *supprimé* n'est pas retrouvée (un nouveau type a une nouvelle identité) ; celle d'un type *désactivé* l'est.

### Rattachement : à quel type appartient un fichier ?

Dans l'ordre, la **première** de ces étapes qui s'applique décide :

1. **Affectation manuelle** : onglet **Sortie › Destination** d'un fichier, sélecteur **Type** (« Automatique » ou un type personnalisé activé). Elle passe avant tout le reste, y compris un type forcé dans Détection.
2. **Règles des types personnalisés** : les types sont examinés **dans leur ordre** (le premier type activé dont une règle correspond gagne) et, dans un type, les règles dans leur ordre (la première qui correspond gagne).
3. **Détection normale** : film, série, animé, film d'animation ou série d'animation, comme avant.

Un type **sans règle** n'est attribué qu'à la main. Chaque règle est de l'un de ces deux gabarits (comparaison « contient », casse ignorée, `\` et `/` équivalents) :

| Règle | Examine | Exemple |
|---|---|---|
| **Mot-clé dans le nom** | le nom du fichier | `documentaire` |
| **Motif du dossier source** | le chemin complet, dossiers compris | `\Documentaires\` |

Une valeur vide ne correspond jamais (et est écartée à l'enregistrement). Dans la configuration du type, section **Règles de rattachement** : ajout, modification, suppression, boutons **monter / descendre** pour l'ordre des règles, et, par clic droit sur le type dans la liste, **priorité plus haute / plus basse** pour l'ordre des types. 20 règles au plus par type, 50 types personnalisés au plus.

### Aperçu

Le récapitulatif calcule l'aperçu réel de chaque type, personnalisé compris, avec un **exemple générique** (« Planète Terre S01E03 »). C'est le même calcul que le rangement.

## Menu Paramètres › Bibliothèque ▸

Le sous-menu ne garde que l'essentiel, sans ouvrir la fenêtre :

- activer ou désactiver le tri (la valeur « Activé / Désactivé » s'affiche à droite du menu) ;
- voir la racine et en **choisir une** (« Choisir la racine… ») ;
- choisir quand **valider les déplacements** (avant le lot, avant de déplacer, désactivée) ;
- pour les fichiers sélectionnés : **Auto** ou **Jamais** (le dossier imposé se règle dans l'onglet Sortie).

Tout le reste (types, modèles, saison introuvable, fichier existant, titre, fusion des dossiers, vérification) se règle dans la fenêtre « Bibliothèque… » (dernière ligne du sous-menu). Les réglages sont grisés tant que le tri est désactivé.

## Par fichier : onglet Sortie › Destination

- **Automatique** : règles globales.
- **Ne pas ranger** : ce fichier reste dans le dossier de sortie.
- **Dossier choisi** : ce fichier est rangé dans un dossier précis (utilisé tel quel, sans modèle), même si le tri global est désactivé.
- **Type** (affiché dès qu'un type personnalisé existe) : *Automatique* (règles puis détection normale, avec le type retenu entre parenthèses) ou **affectation manuelle** à un type personnalisé activé. Si le type affecté a été supprimé ou désactivé depuis, un avertissement le signale et la détection normale s'applique.

La destination prévue s'affiche sous le sélecteur. La surcharge (mode, dossier et type) n'est plus modifiable une fois le fichier en file d'attente ou terminé.

## Validation : le tableau « fichier → destination »

Utile surtout en configurant les modèles : voyez où chaque fichier irait avant que quoi que ce soit ne bouge. Réglage : Paramètres › Bibliothèque › **Valider les déplacements** (et sous-menu).

| Mode | Quand | Ce qui se passe |
|---|---|---|
| **Avant le lot** (défaut) | Au clic sur « Vérifier et lancer… », avant l'encodage | Le tableau liste chaque fichier et son dossier de destination ; il fait partie de la **revue avant encodage** (voir [vérification](verification.md#revue-avant-encodage)), qui réunit aussi les contrôles, l'estimation du lot et le sort des sources. Une case décochée laisse ce fichier dans le dossier de sortie, **pour ce lot seulement** (le réglage du fichier n'est pas modifié). « Retour à la file » ne lance rien. |
| **Avant de déplacer** | En fin de lot | Tout est encodé d'abord, rien ne bouge. Le tableau s'ouvre ; « Ranger la sélection » déplace les lignes cochées, les autres restent dans le dossier de sortie. |
| **Désactivée** | En fin de lot | Aucune question : les fichiers sont rangés comme prévu et un **récapitulatif** (rangés, laissés en place, en échec) s'ouvre dans la même fenêtre, en lecture seule. |

Précisions :
- Les fichiers que le tri ne concerne pas (tri désactivé, fichier réglé sur « Jamais », type désactivé, y compris personnalisé) n'apparaissent pas.
- Une ligne **grisée « Non trié »** signale un réglage incomplet (racine absente, titre introuvable…) : elle n'est pas cochable.
- En mode « avant de déplacer », la destination est **recalculée au moment du déplacement** : elle tient compte des dossiers créés entre-temps par les fichiers précédents du lot.
- Si l'aperçu est impossible, le lot démarre quand même (avertissement dans le journal).

## Dossiers existants : fusion des variantes de titre

Quand un dossier de titre existe déjà dans la bibliothèque, RencodeX le **réutilise** au lieu d'en créer un second. Sont ignorés pour la comparaison : la casse, les accents, la ponctuation (`Spider-Man` = `Spider Man`, `Grey's` = `Greys`) et une année finale entre parenthèses ou crochets.

| Titre du fichier | Dossier déjà présent | Résultat |
|---|---|---|
| `dark` | `Séries\Dark` | `Séries\Dark\Saison 02` |
| `Dark` | `Séries\Dark (2017)` | `Séries\Dark (2017)\Saison 02` |
| `amelie` | `Séries\Amélie` | `Séries\Amélie\Saison 02` |
| `Dune` (2021) | `Films\Dune (1984)` | nouveau dossier `Dune (2021)` : **jamais de fusion entre deux années** quand le modèle contient `{year}` |

Précisions :
- Un dossier de nom **identique** est toujours préféré. S'il y en a plusieurs équivalents, celui qui contient l'année du fichier gagne, sinon l'ordre alphabétique (résultat stable).
- Seuls les dossiers contenant `{title}` sont fusionnés : `Séries` ou `Saison 02` ne sont pas touchés. Un dossier imposé (onglet Sortie) n'est jamais modifié.
- Aucun dossier existant n'est renommé : on réutilise celui qui est là.
- Réglable dans Paramètres › Bibliothèque › « Dossiers existants » (et dans le sous-menu).

## Garde-fous

- Le dossier produit reste **toujours sous la racine** (un `..` dans un titre ou un modèle est neutralisé).
- Caractères interdits sous Windows (`: ? * " < > |`) et noms réservés (`CON`, `NUL`…) sont assainis.
- Un réglage incomplet (pas de racine, racine relative, titre introuvable, modèle vide) **n'échoue pas** : le fichier reste en place et le journal en donne la raison.
- Un échec de déplacement n'invalide jamais l'encodage : la sortie reste où elle a été écrite.
- Un fichier annulé ou ignoré pendant les contrôles n'est pas trié.
- Entre deux disques, le déplacement est une copie suivie d'une suppression ; en cas d'échec, l'original est conservé.

> **Ctrl+clic** sur le dossier de bibliothèque d'un fichier (Inspecteur › Sortie, champ du dossier et ligne « Rangé dans ») ouvre ce dossier dans l'Explorateur.
