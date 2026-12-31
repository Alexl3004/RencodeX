// presetHelp.ts — textes des bulles d'aide de l'éditeur de préréglage et des paramètres d'un fichier (SettingRow `help`).
// Affichage seul : ce que fait le réglage, quand l'utiliser, ce qu'il coûte. Paragraphes séparés par une ligne vide.
// Les valeurs citées sont celles de l'app (échelle CQ 18 à 35, vitesses P1 à P7, débits 128 à 320k).

export const PRESET_HELP = {
  videoMode:
    "Encodage : la vidéo est recompressée par la carte NVIDIA (NVENC). C'est ce qui réduit la taille du fichier.\n\n" +
    "Copie : la vidéo est reprise telle quelle, sans perte et en quelques secondes. Utile pour changer de conteneur, " +
    "retirer des pistes ou renommer, mais le fichier ne maigrit pas.",

  codec:
    "H.265 (HEVC) : environ deux fois plus efficace que le H.264 à qualité égale, en 10 bits, avec HDR et Dolby Vision. " +
    "C'est le bon choix pour une médiathèque.\n\n" +
    "H.264 (AVC) : lisible partout, même sur les vieux appareils, mais plus lourd et limité au 8 bits sans HDR.\n\n" +
    "Encodeurs FFmpeg utilisés : hevc_nvenc et h264_nvenc.",

  dolbyVision:
    "Conserve les métadonnées Dolby Vision des sources qui en ont. Sans elles, l'image reste en HDR10 classique.\n\n" +
    "En encodage, certains pilotes ou versions de FFmpeg ne le gèrent pas : si un fichier échoue, désactivez ce réglage. " +
    "Sans effet sur les sources sans Dolby Vision.\n\n" +
    "Options FFmpeg ajoutées : -dolbyvision_profile 8 -strict experimental.",

  audioProcessing:
    "Tout copier : les pistes audio sont gardées telles quelles, sans perte et sans temps de calcul.\n\n" +
    "Intelligent : copie les formats déjà compacts (AAC, AC3) et convertit les formats lourds (DTS, TrueHD, FLAC) en AAC.\n\n" +
    "Tout en AAC : toutes les pistes passent en AAC. Le plus léger et le plus compatible, avec une petite perte.",

  audioBitrate:
    "Débit des pistes audio converties. Il ne s'applique pas aux pistes copiées.\n\n" +
    "128k suffit pour la stéréo d'un épisode ; 192k est un bon défaut ; 256 à 320k pour du 5.1 ou une écoute exigeante.",

  cq:
    "Qualité constante : plus la valeur est basse, plus l'image est fidèle et le fichier lourd. Chaque point en moins " +
    "grossit le fichier d'environ 10 à 15 %.\n\n" +
    "Repères en H.265 : 20 pour archiver, 24 pour une TV, 28 pour un bon équilibre, 30 et plus pour des fichiers compacts.\n\n" +
    "C'est le -cq de NVENC : les valeurs ne se comparent pas au CRF de x265 ou de HandBrake.",

  speed:
    "Temps que la carte passe sur chaque image. P1 est le plus rapide, P7 le plus lent.\n\n" +
    "À qualité constante égale, une vitesse plus lente donne un fichier un peu plus petit et plus propre. P5 est un bon " +
    "compromis ; P7 pour l'archive, quand le temps compte peu.",

  spatialAq:
    "Répartit mieux le débit dans l'image : plus pour les zones unies (ciel, murs, aplats), où l'œil voit vite les défauts, " +
    "moins pour les zones très détaillées (herbe, cheveux), où ils se remarquent peu.\n\n" +
    "Utile pour l'animation et les scènes sombres, où elle limite les bandes et les blocs. Coût : fichier un peu plus gros, " +
    "presque aucun temps en plus.",

  temporalAq:
    "Répartit mieux le débit dans le temps : plus de détail pour ce qui reste à l'écran, moins pour ce qui passe vite.\n\n" +
    "Améliore les plans fixes et les décors, surtout en animation. Coût : encodage un peu plus lent. Peut ne pas être " +
    "disponible sur les cartes anciennes.",

  aqStrength:
    "Intensité de l'AQ, de 1 à 15. Elle joue surtout sur l'AQ spatiale.\n\n" +
    "Une valeur basse reste proche d'un encodage sans AQ ; une valeur haute déplace beaucoup de débit vers les zones " +
    "unies, au risque d'adoucir les textures fines. 8 est un bon défaut ; montez vers 10 à 12 pour une animation qui bande.",

  multipass:
    "Fait analyser chaque image avant de l'encoder, pour mieux répartir le débit.\n\n" +
    "¼ résolution : gain modeste, coût faible. Pleine résolution : meilleur résultat, encodage nettement plus " +
    "lent. Désactivé convient à la plupart des usages ; réservez le multipass à l'archive.",
} as const;
