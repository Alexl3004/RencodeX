// Types du modèle ASS (styles, événements) : séparés de `assModel.ts` pour que `subtitleModel.ts` puisse les
// utiliser sans dépendance circulaire. Aucun code ici.

/** Style ASS (section `[V4+ Styles]`). Couleurs au format ASS `&HAABBGGRR` (AA = 00 opaque, FF transparent). */
export interface AssStyle {
  name: string;
  fontname: string;
  fontsize: number;
  primaryColour: string;
  secondaryColour: string;
  /** Contour ; avec `borderStyle` 3, couleur du fond opaque. */
  outlineColour: string;
  /** Ombre. */
  backColour: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeOut: boolean;
  scaleX: number;
  scaleY: number;
  spacing: number;
  angle: number;
  /** 1 = contour + ombre, 3 = fond opaque. */
  borderStyle: number;
  /** Épaisseur du contour (ou marge du fond opaque), en pixels du script. */
  outline: number;
  shadow: number;
  /** Position « pavé numérique » : 1 bas gauche, 2 bas centre… 9 haut droite. */
  alignment: number;
  marginL: number;
  marginR: number;
  marginV: number;
  encoding: number;
}

/** Données ASS d'une réplique : colonnes de `Dialogue:` et texte brut (balises incluses). */
export interface CueAss {
  layer: number;
  style: string;
  name: string;
  marginL: number;
  marginR: number;
  marginV: number;
  effect: string;
  /** Texte tel que lu (balises `{\…}`, `\N`). Réécrit tel quel tant que `text === clean`. */
  raw: string;
  /** Texte nettoyé au chargement : `cue.text` différent = réplique modifiée, réécrite depuis `cue.text`. */
  clean: string;
}

/** Événement conservé sans être une réplique éditable (`Comment:`, dessin, texte vide). */
export interface AssEvent extends Omit<CueAss, "clean"> {
  kind: "Dialogue" | "Comment";
  startMs: number;
  endMs: number;
}

/** Document ASS hors répliques : de quoi réécrire le fichier sans rien perdre. */
export interface AssDoc {
  /** Lignes de `[Script Info]` (sans l'en-tête de section). */
  info: string[];
  styles: AssStyle[];
  /** Événements non éditables, réécrits tels quels. */
  passthrough: AssEvent[];
  /** Autres sections (`[Fonts]`, `[Aegisub Project Garbage]`…), en-têtes compris, réécrites telles quelles. */
  extra: string[];
}
