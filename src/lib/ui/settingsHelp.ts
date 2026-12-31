// settingsHelp.ts — textes des bulles d'aide des écrans de réglages hors éditeur de préréglage (SettingRow `help`).
// Affichage seul : ce que fait le réglage, quand l'utiliser, avec un exemple. Paragraphes séparés par une ligne vide.
// Les choix cités reprennent les libellés des listes de l'app (librarySort.ts, libraryWizardModel.ts…).

export const LIBRARY_HELP = {
  root:
    "Dossier de base de votre médiathèque, par exemple D:\\Médias. Les fichiers encodés y sont rangés selon leur type " +
    "(film, série, animé…).\n\n" +
    "Un type peut avoir sa propre racine (Encodage › Rangement, réglages du type) : elle remplace alors celle-ci pour lui.",

  noSeason:
    "Certains épisodes n'ont pas de numéro de saison, comme les numérotations absolues des animés (EP1180).\n\n" +
    "Omettre le dossier : l'épisode va directement dans le dossier de la série. Saison 1 : il est rangé en saison 1. " +
    "Ne pas trier : il reste dans le dossier de sortie, à ranger à la main.",

  ifExists:
    "Ce qui se passe quand la bibliothèque contient déjà un fichier du même nom à la destination.\n\n" +
    "Numéroter : le nouveau devient « Nom (1).mkv », l'existant n'est jamais écrasé. Ne pas trier : le nouveau reste " +
    "dans le dossier de sortie et l'existant est intact.",

  titleSource:
    "Le nom du dossier du film ou de la série.\n\n" +
    "Nom du fichier : titre et année tirés du nom source. Titre officiel TMDB : le titre de la fiche TMDB quand la " +
    "correspondance est exacte, plus propre et constant d'un épisode à l'autre. « Même approché » l'accepte aussi " +
    "quand la correspondance est seulement proche, au risque d'une erreur.",

  review:
    "Quand vérifier où chaque fichier va être rangé.\n\n" +
    "Avant le lot : un tableau « fichier → destination » s'ouvre au lancement. Avant de déplacer : tout est encodé, " +
    "puis le tableau s'ouvre et rien ne bouge avant votre validation. Désactivée : tout est rangé sans question, avec " +
    "un récapitulatif en fin de lot.",

  mergeVariants:
    "Évite les doublons de dossiers pour une même œuvre écrite de plusieurs façons.\n\n" +
    "Activé, « dark », « Dark » et « Dark (2017) » vont tous dans le dossier déjà présent au lieu d'en créer un nouveau.",

  onlyIfVerified:
    "La vérification compare chaque fichier encodé à sa source (durée, pistes, qualité).\n\n" +
    "Un échec bloque toujours le rangement. Coché, un simple avertissement le bloque aussi : le fichier reste dans le " +
    "dossier de sortie pour que vous le contrôliez avant qu'il rejoigne la bibliothèque.",

  category:
    "Un dossier ajouté devant celui du titre, pour séparer les types dans une même racine.\n\n" +
    "Exemple avec « Séries » : D:\\Médias\\Séries\\Dark\\Saison 01. Laissez vide pour ranger le titre directement " +
    "à la racine.",

  seasonFolder:
    "Range les épisodes dans un sous-dossier par saison, à l'intérieur du dossier de la série.\n\n" +
    "Saison 02 : numéro sur deux chiffres, bien trié dans l'Explorateur. Saison 2 : numéro simple. Aucun : tous les " +
    "épisodes dans le dossier de la série.",

  seasonFormat:
    "Écriture du dossier de saison : « Saison 02 » (lisible) ou « S02 » (court, comme dans les noms de release).\n\n" +
    "Les deux champs en dessous permettent un format libre.",

  template:
    "Chemin du rangement écrit à la main, relatif à la racine, avec des dossiers séparés par « / ».\n\n" +
    "Exemple : {kind}/{title}/Saison {season}. Utile pour une structure que les réglages ci-dessus ne savent pas " +
    "produire ; sinon, préférez les réglages.",
} as const;

export const OUTPUT_HELP = {
  container:
    "Le « boîtier » du fichier : il contient la vidéo, l'audio, les sous-titres et les chapitres.\n\n" +
    "MKV garde tout : plusieurs pistes audio et sous-titres, ASS avec leurs styles, polices jointes. MP4 est lu " +
    "partout (TV, téléphones, navigateurs) mais n'accepte que des sous-titres simples, sans style, et pas ceux en image des " +
    "Blu-ray (PGS).\n\n" +
    "Pour une TV ou un téléphone, prenez MP4. Pour une médiathèque sur PC, prenez MKV.",

  subFormat:
    "Format des fichiers de sous-titres écrits à côté de la vidéo lors d'une extraction.\n\n" +
    "SRT : texte simple, lu par tous les lecteurs. ASS : garde les styles, couleurs et positions (karaoké, panneaux " +
    "traduits). Les sous-titres image (PGS, VobSub) ne peuvent pas être convertis en texte.",

  subNaming:
    "Nom des fichiers de sous-titres extraits.\n\n" +
    "Source : reprend le nom du fichier d'origine. Nettoyé : reprend le nom de sortie de la vidéo, pour que le lecteur " +
    "associe automatiquement les sous-titres au fichier encodé.",
} as const;

export const ALERT_HELP = {
  hevc:
    "Signale les sources déjà en HEVC (H.265). Les réencoder en H.265 gagne souvent peu de place et coûte un peu de " +
    "qualité.\n\n" +
    "Pour ces fichiers, la copie (remux) est souvent le meilleur choix : rien n'est perdu et c'est presque instantané.",

  av1:
    "Signale les sources en AV1, un codec encore plus efficace que le HEVC. Les réencoder en H.265 donne en général " +
    "un fichier plus gros ou moins net.\n\n" +
    "Mieux vaut les copier telles quelles, sauf si un appareil ne lit pas l'AV1.",

  when:
    "Toutes : chaque source HEVC ou AV1 que le préréglage va réencoder est signalée.\n\n" +
    "Faible débit : seulement les sources déjà bien compressées, pour lesquelles la copie est vraiment conseillée. " +
    "Un réencodage vers H.264 est toujours signalé.",

  threshold:
    "Mesure de compression : la quantité de données par pixel et par image. Une source sous ce seuil est déjà très " +
    "compressée ; la réencoder n'apporterait presque rien.\n\n" +
    "Un seuil plus large signale plus de fichiers ; un seuil plus strict ne garde que les cas évidents.",
} as const;

export const FFMPEG_HELP = {
  testEncoder:
    "Encode une seconde de vidéo avec l'encodeur NVIDIA (hevc_nvenc ou h264_nvenc) pour vérifier que tout est prêt.\n\n" +
    "Un échec vient presque toujours d'un pilote NVIDIA trop ancien ou absent, ou d'une carte qui ne gère pas ce codec : " +
    "mettez le pilote à jour, puis relancez le test.",
} as const;
