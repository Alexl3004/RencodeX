[← Documentation](../README.md)

# Nommage des fichiers de sortie

Deux modes (Nommage → Template) : **tags ordonnés** (défaut) ou **template libre** par type de média (`movie`, `series`, `anime`, détecté par `detectMediaKind` : pistes japonaises, numérotation, nom, durée). Le nom est analysé côté Rust (`clean_filename`) puis assemblé côté front (`naming.ts`).

## Les quatre pages

Toutes prennent pour exemple un fichier de la file (sinon une œuvre fictive), à choisir en haut à droite : liste, précédent, suivant. Le choix est commun aux pages de Nommage et d'Encodage ; il ne change ni les réglages ni la file.

- **Nom de sortie** : le fichier d'origine, le nom obtenu en blocs (ceux que le fichier laisse vides sont à part, « Absents ici »), puis les réglages du bloc choisi et l'origine de sa valeur. Chaque réglage dit s'il vaut pour tous les types ou un seul. « Réinitialiser… » distingue les blocs et les écritures.
- **Langues** : la règle utilisée par le fichier choisi est signalée ; le test porte sur ses vraies pistes ou sur des pistes simulées.
- **Mots exclus** : les mots retirés du fichier choisi sont barrés ; vos ajouts à gauche, la liste intégrée à droite (Groupes, Tags, Plateformes, Sources).
- **Banc d'essai** : essaie des noms sans rien renommer ; « Régler » mène au réglage qui décide de chaque valeur.

## Tags (15)

| Id           | Description                                                                                                | Exemple                     |
| ------------ | ---------------------------------------------------------------------------------------------------------- | --------------------------- |
| `title`      | Titre nettoyé                                                                                              | `Jujutsu Kaisen`            |
| `year`       | Année                                                                                                      | `(2021)`                    |
| `tmdbid`     | Identifiant TMDB (convention Jellyfin / Plex), seulement si l'option « ID TMDB » est active et la correspondance fiable | `{tmdb-129}` |
| `se`         | Saison / épisode                                                                                           | `S03E01`                    |
| `edition`    | Édition spéciale (Extended, Director's Cut, Uncut, Final Cut, Ultimate, Special, Collector, Deluxe, IMAX, Theatrical, Unrated, Uncensored, Remastered, Restored, Redux, Open Matte, Version Longue, Criterion, Anniversary, 3D) | `IMAX`                      |
| `audio`      | Tag de langue (voir ci-dessous)                                                                            | `VOSTFR`                    |
| `resolution` | Résolution                                                                                                 | `1080P`                     |
| `provider`   | Plateforme détectée                                                                                        | `AMZN`, `NF`                |
| `source`     | Source                                                                                                     | `BluRay`, `WEB-DL`, `Remux`, `DCP` |
| `hdr`        | HDR (`DV` toujours en premier)                                                                             | `DV HDR10`                  |
| `codec`      | Codec de sortie (codec source en mode copie)                                                               | `H265`                      |
| `bitdepth`   | `10bit` en mode encodage, vide en mode copie                                                               | `10bit`                     |
| `audioCodec` | Codec(s) audio de sortie                                                                                   | `AAC`                       |
| `team`       | Tag libre, ignoré si vide                                                                                  | `MaTeam`                    |
| `japver`     | `(Japanese ver.)` si l'option est activée                                                                  |                             |

Ordre par défaut : `title · year · tmdbid · se · edition · audio · resolution · provider · source · hdr · codec · bitdepth · audioCodec · team · japver`. Chaque tag est déplaçable et désactivable.

## Template libre

Variables : `{title}` `{year}` `{tmdbid}` `{se}` `{edition}` `{audio}` `{resolution}` `{provider}` `{source}` `{hdr}` `{codec}` `{bitdepth}` `{audioCodec}` `{team}` `{japver}`. `{year}` suit le réglage « Année » ; `({year})` force les parenthèses. Les variables inconnues sont signalées. Modèles par défaut : voir `DEFAULT_TEMPLATES` dans `src/lib/stores/naming.ts`.

## Titre et ID depuis TMDB

Réglable dans l'onglet **Sortie** de l'inspecteur, « Titre utilisé ». Réglages globaux, appliqués à tous les fichiers ; le nom est recalculé dès qu'un verdict TMDB arrive (sauf nom édité à la main).

| Réglage | Effet |
| ------- | ----- |
| Titre · **Fichier** (défaut) | Titre et année tirés du nom source, comme avant |
| Titre · **TMDB exacte** | Titre et année TMDB si la correspondance est *exacte* |
| Titre · **TMDB proche** | Idem, en acceptant aussi les correspondances *proches* |
| **ID TMDB** | Ajoute `{tmdb-ID}` après l'année (mode tags). En template libre, il suffit d'écrire `{tmdbid}` |

Règles de sécurité : une correspondance *ambiguë* ou introuvable, une base injoignable ou l'absence de verdict ne changent **jamais** le nom (le titre du fichier est conservé, l'onglet explique pourquoi). L'identifiant n'est inséré que pour une correspondance exacte (ou proche si « TMDB proche » est choisi). Le titre TMDB (en français) est rendu compatible avec un nom de fichier : `Mission: Impossible` → `Mission - Impossible`, `/` `\` → espace, `< > " | ? *` retirés. Sans clé API ou avec la détection désactivée, rien ne part vers TMDB et le titre du fichier est utilisé.

## Options de format

| Option                      | Valeurs                                      | Défaut      |
| --------------------------- | -------------------------------------------- | ----------- |
| Saison/épisode              | `S01E01`, `S1E01`, `S1 E01`, `1x01`          | `S01E01`    |
| Épisode sans saison         | `EP1180`, `EP 1180`, `EP.1180`, `EP-1180`    | `EP1180`    |
| Casse du titre              | original, majuscules, minuscules, Title Case | original    |
| Casse de la résolution      | majuscules, minuscules                       | majuscules  |
| Format du codec             | `H265`, `H.265`, `HEVC`                      | `H265`      |
| Casse de la source          | original, majuscules, minuscules             | original    |
| Format WEB                  | `WEB-DL`, `WEBDL`, `Web-DL`                  | `WEB-DL`    |
| Format DCP                  | `DCP`, `dcp`, `DCPRip`, `DCP-Rip`            | `DCP`       |
| Année                       | `(2021)` ou `2021`                           | parenthèses |
| Provider                    | original, majuscules, minuscules, masqué     | original    |
| Séparateur                  | espace, `.`, `_`                             | espace      |
| Conserver `(Japanese ver.)` | oui / non                                    | non         |

## Tag de langue (`audio`)

Calculé à partir des pistes audio/sous-titres **sélectionnées** par une liste de règles ordonnées et éditables (Nommage → Langues), partagée entre Rust et TypeScript (`shared/lang_tag_default_mapping.json`). Première règle activée qui correspond ; sinon code de la 1ʳᵉ langue en majuscules ; aucun tag si aucune piste ou seulement `und`. Règles par défaut :

| Condition                                     | Tag                               |
| --------------------------------------------- | --------------------------------- |
| Plusieurs audios                              | `MULTI`                           |
| Un audio + plusieurs sous-titres              | `MULTI-Sub`                       |
| Français région CA / FR / sans région         | `VFQ` / `VFF` / `VF`              |
| Anglais                                       | `VO`                              |
| Japonais + ST français / anglais / autre      | `VOSTFR` / `VOSTA` / `VOSTFR`     |
| Coréen (+ ST français)                        | `VOSTKR` / `VO-KR`                |
| Chinois (+ ST français)                       | `VOSTCH` / `VO-ZH`                |
| Allemand, espagnol, italien, portugais, russe | `GER`, `SPA`, `ITA`, `POR`, `RUS` |

La région d'une piste (`FR`, `CA`…) est lue depuis le tag langue brut (`fr-CA`) ou le titre (VFQ, Québec…) ; elle peut être forcée par fichier.

## Nettoyage du nom source

Détection (avant tout remplacement) de l'année, de la résolution, de la source, du HDR, de l'édition et du provider, puis nettoyage du titre : points/tirets bas, crochets, groupes de release (liste intégrée + personnalisée), tags techniques (liste intégrée, personnalisable et désactivable), saison/épisode (`S01E01`, `1x01`, `Saison 1 Episode 2`, `S3 - 01`, OVA/OAD/ONA, numéro final…). Sources intégrées : Remux, WEB-DL, WEBRip, BluRay, BDRip, BRRip, HDTV, DVDRip, HDRip, WEB, BD ; providers intégrés : 24 sigles (AMZN, NF, DSNP, ATVP, CR, ADN…). Les noms réservés Windows et caractères interdits sont neutralisés ; les noms sont tronqués à 200 caractères.

Certains mots peuvent aussi appartenir à un titre (Uncut, Final Cut, 3D, DVD, Complete, Custom, Paramount, HBO, Netflix…). Ils ne sont lus qu'après l'année du film ou la résolution : « Uncut.Gems.2019 » garde son titre. Chaque source, plateforme ou tag intégré se désactive dans Mots exclus.
