# Bibliothèque : tri automatique des fichiers encodés

Une fois l'encodage terminé (et vérifié, si la vérification est activée), RencodeX peut **ranger le fichier produit** dans votre bibliothèque selon son **type**, son **titre** et sa **saison** :

```
D:\Médias\Séries\Dark\Saison 02\Dark S02E05.mkv
D:\Médias\Films\Dune (2021)\Dune (2021).mkv
```

**Désactivé par défaut** : sans réglage, la sortie reste dans le dossier de sortie, comme avant. Seul le **dossier** change : le nom du fichier vient toujours du [Nommage](nommage.md). Seul le fichier **encodé** est concerné (pour la source, voir [Vérification](verification.md)).

## Réglages : Paramètres › Bibliothèque

La fenêtre vous **guide pas à pas**, comme la création d'un préréglage : une question par étape, et rien n'est appliqué tant que vous n'avez pas terminé.

### Première configuration : l'assistant

Il s'ouvre tout seul tant que la bibliothèque n'est pas configurée (et après une réinitialisation). Six étapes :

1. **Emplacement** : le dossier qui contient vos films et séries (chemin complet, par exemple `D:\Médias`). « Suivant » reste grisé tant que le chemin n'est pas complet.
2. **Contenus** : les types à ranger (film, série, animé, film d'animation, série d'animation). Au moins un doit être coché ; un type décoché reste dans le dossier de sortie.
3. **Dossiers, type par type** : un onglet par type rangé (Film, Série, Animé…), chacun avec **sa propre organisation**. Pour le type choisi, 3 cartes illustrées : *Par catégorie* (`Séries\\Dark\\Saison 02`), *Sans saisons* (`Séries\\Dark`), *Directement par titre* (`Dark\\Saison 02`). Sous les cartes, « Ajuster ce type » : dossier de catégorie, année dans le dossier du titre, dossier de saison (et son texte), et **racine propre** à ce type (vide = racine de la bibliothèque). « Appliquer ce schéma à tous les types » évite de répéter le même choix partout. Un modèle texte libre est conservé tel quel et signalé « Personnalisée ».
4. **Cas particuliers** : *si la saison est introuvable* (question posée seulement si un type rangé a des saisons), *si le fichier existe déjà*, *source du titre*. Chaque réponse est expliquée ; les choix par défaut conviennent à la plupart des bibliothèques.
5. **Contrôle** : quand valider les déplacements (voir plus bas), réutiliser un dossier de titre déjà présent, ne trier que si la vérification est OK.
6. **Terminer** : vos choix en clair et l'**aperçu réel** (racine › catégorie › titre › saison › fichier) d'un fichier d'exemple, au type de votre choix. C'est le calcul de l'encodage, pas une approximation. **« Activer le tri »** enregistre le tout et active la bibliothèque.

La barre de progression permet de revenir sur une étape déjà vue. Fermer la fenêtre en cours de route n'enregistre rien : seul le brouillon est perdu, vos réglages actuels ne bougent pas.

### Ensuite : le résumé

Une fois configurée, la fenêtre affiche **une ligne par réponse** (racine, types, **une ligne par type pour l'organisation des dossiers**, cas particuliers, contrôle) et l'aperçu. **« Modifier »** ouvre l'assistant directement sur la bonne étape (et sur le bon type) ; **« Enregistrer »** applique sans changer l'état Activé / Désactivé. **« Reprendre pas à pas »** relance l'assistant depuis le début, avec vos réglages actuels. L'interrupteur **Trier automatiquement** se trouve en haut.

Tout le détail technique est replié sous **« Options avancées »** : modèle texte de chaque type (pour les structures que l'assistant ne propose pas), jetons, réinitialisation. Ces réglages s'appliquent immédiatement. La recherche de réglages déplie ces zones automatiquement.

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
| `{kind}` | Type de contenu | `Série` |

Modèles par défaut : `Films/{title} ({year})`, `Séries/{title}/Saison {season}`, `Animés/{title}/Saison {season}`, `Films d'animation/{title} ({year})`, `Séries d'animation/{title}/Saison {season}`.

## Menu Paramètres › Bibliothèque ▸

Le sous-menu ne garde que l'essentiel, sans ouvrir la fenêtre :

- activer ou désactiver le tri (la valeur « Activé / Désactivé » s'affiche à droite du menu) ;
- voir la racine et en **choisir une** (« Choisir la racine… ») ;
- choisir quand **valider les déplacements** (avant le lot, avant de déplacer, désactivée) ;
- pour les fichiers sélectionnés : **Auto** ou **Jamais** (le dossier imposé se règle dans l'onglet Configuration).

Tout le reste (types, modèles, saison introuvable, fichier existant, titre, fusion des dossiers, vérification) se règle dans la fenêtre « Bibliothèque… » (dernière ligne du sous-menu). Les réglages sont grisés tant que le tri est désactivé.

## Par fichier : onglet Configuration › Bibliothèque

- **Auto** : règles globales.
- **Jamais** : ce fichier n'est pas trié.
- **Dossier…** : ce fichier est rangé dans un dossier précis (utilisé tel quel, sans modèle), même si le tri global est désactivé.

La destination prévue s'affiche sous le sélecteur. La surcharge n'est plus modifiable une fois le fichier en file d'attente ou terminé.

## Validation : le tableau « fichier → destination »

Utile surtout en configurant les modèles : voyez où chaque fichier irait avant que quoi que ce soit ne bouge. Réglage : Paramètres › Bibliothèque › **Valider les déplacements** (et sous-menu).

| Mode | Quand | Ce qui se passe |
|---|---|---|
| **Avant le lot** (défaut) | Au clic sur « Encoder », avant l'encodage | Un tableau liste chaque fichier et son dossier de destination. Une case décochée laisse ce fichier dans le dossier de sortie, **pour ce lot seulement** (le réglage du fichier n'est pas modifié). « Annuler le lot » ne lance rien. |
| **Avant de déplacer** | En fin de lot | Tout est encodé d'abord, rien ne bouge. Le tableau s'ouvre ; « Ranger la sélection » déplace les lignes cochées, les autres restent dans le dossier de sortie. |
| **Désactivée** | En fin de lot | Aucune question : les fichiers sont rangés comme prévu et un **récapitulatif** (rangés, laissés en place, en échec) s'ouvre dans la même fenêtre, en lecture seule. |

Précisions :
- Les fichiers que le tri ne concerne pas (tri désactivé, fichier réglé sur « Jamais », type désactivé) n'apparaissent pas.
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
- Seuls les dossiers contenant `{title}` sont fusionnés : `Séries` ou `Saison 02` ne sont pas touchés. Un dossier imposé (onglet Configuration) n'est jamais modifié.
- Aucun dossier existant n'est renommé : on réutilise celui qui est là.
- Réglable dans Paramètres › Bibliothèque › « Dossiers existants » (et dans le sous-menu).

## Garde-fous

- Le dossier produit reste **toujours sous la racine** (un `..` dans un titre ou un modèle est neutralisé).
- Caractères interdits sous Windows (`: ? * " < > |`) et noms réservés (`CON`, `NUL`…) sont assainis.
- Un réglage incomplet (pas de racine, racine relative, titre introuvable, modèle vide) **n'échoue pas** : le fichier reste en place et le journal en donne la raison.
- Un échec de déplacement n'invalide jamais l'encodage : la sortie reste où elle a été écrite.
- Un fichier annulé ou ignoré pendant les contrôles n'est pas trié.
- Entre deux disques, le déplacement est une copie suivie d'une suppression ; en cas d'échec, l'original est conservé.
