// glossary.ts — contenu d'Aide › Lexique (HelpGlossaryWindow). Une phrase simple par mot, sans autre mot technique.

export interface GlossaryGroup { title: string; terms: { term: string; meaning: string }[] }

export const GLOSSARY: readonly GlossaryGroup[] = [
  {
    title: "Le fichier",
    terms: [
      { term: "MP4", meaning: "Type de fichier lu presque partout : télé, téléphone, tablette, navigateur." },
      { term: "MKV", meaning: "Type de fichier qui garde tout : plusieurs langues, tous les sous-titres. Certaines télés et la plupart des téléphones le lisent mal." },
      { term: "Conteneur", meaning: "L'enveloppe du fichier (MP4 ou MKV). Elle réunit l'image, le son et les sous-titres." },
      { term: "Piste", meaning: "Un élément du fichier : l'image, une langue ou des sous-titres." },
    ],
  },
  {
    title: "L'image",
    terms: [
      { term: "H.264 (AVC)", meaning: "Format d'image le plus compatible. Les fichiers sont plus gros qu'en H.265." },
      { term: "H.265 (HEVC)", meaning: "Format d'image plus récent : même qualité dans un fichier plus petit. Les appareils anciens ne le lisent pas toujours." },
      { term: "8 bits et 10 bits", meaning: "Finesse des couleurs. 8 bits se lit partout ; 10 bits évite les bandes dans les dégradés." },
      { term: "HDR", meaning: "Image aux couleurs et à la lumière plus fortes. Il faut un écran compatible." },
    ],
  },
  {
    title: "Le son",
    terms: [
      { term: "AAC", meaning: "Format de son lu presque partout." },
      { term: "AC3, DTS, TrueHD", meaning: "Formats de son du home cinéma. Un téléphone ou un navigateur peut rester muet." },
      { term: "Débit", meaning: "Quantité de données par seconde. Plus il est haut, plus le fichier est gros." },
    ],
  },
  {
    title: "L'encodage",
    terms: [
      { term: "Encoder", meaning: "Fabriquer une nouvelle vidéo, plus légère. L'original n'est pas modifié." },
      { term: "Préréglage", meaning: "Ensemble de réglages prêt à l'emploi." },
      { term: "Qualité (CQ)", meaning: "Plus le nombre est petit, plus l'image est fidèle et le fichier gros." },
      { term: "Copie (remux)", meaning: "Changer l'enveloppe sans toucher à l'image : rapide et sans perte, mais pas plus léger." },
      { term: "VMAF, SSIM", meaning: "Notes qui comparent la nouvelle image à l'originale." },
    ],
  },
];
