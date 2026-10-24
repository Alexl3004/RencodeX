// sectionsIndex.ts
// Index de recherche des sections Encodage et Nommage. Une entrée = une ligne visible d'UNE fenêtre de section
// (`window` : un `WindowId`, jamais un groupe de sections). Pur → testable seul.
//
// Lecteurs : la palette « Aller à » (paletteModel.ts, toutes sections) et la recherche locale de chaque fenêtre
// (windowSearch.ts, sa section seulement). Quand une ligne est ajoutée ou renommée, mettre à jour la liste
// correspondante. `anchor` = texte à retrouver dans la fenêtre pour scroller et surligner la ligne
// (défaut : `label`).

import type { WindowId } from "../app/windowsModel";
import type { SearchableEntry } from "./settingsIndex";

export interface SectionEntry extends SearchableEntry {
  /** Fenêtre de section qui porte cette ligne. */
  window:  WindowId;
  anchor?: string;
  /** La ligne vit dans l'éditeur de préréglage (Conteneur, Pistes, Sous-titres) : il est ouvert avant le scroll. */
  editor?: boolean;
}

export type EncodingEntry = SectionEntry;
export type RenamingEntry = SectionEntry;

// `section` = fil d'Ariane DANS la fenêtre (sans le nom de la fenêtre : la palette le préfixe par « Encodage › » / « Nommage › »).
const P  = "Préréglages d'encodage";
const PC = `${P} › Conteneur`;
const PT = `${P} › Pistes`;
const PS = `${P} › Sous-titres`;

const ENCODING_RAW: EncodingEntry[] = [
  // ── Profil › Préréglages ───────────────────────────────────────────────
  { window: "encoding-presets", label: "Presets modifiés",       section: P, anchor: "Modifications", keywords: "presets préréglages personnels intégrés modifiés liste tri nom date défaut" },
  { window: "encoding-presets", label: "Comparer deux presets",  section: P, anchor: "Comparaison", keywords: "presets préréglages comparer comparaison différences côte à côte" },
  { window: "encoding-preset-editor", editor: true, label: "Créer un préréglage",    section: P, anchor: "Nouveau préréglage", keywords: "nouveau dupliquer supprimer éditeur nom" },
  { window: "encoding-preset-editor", editor: true, label: "Mode vidéo du préréglage", section: P, anchor: "Mode vidéo", keywords: "encoder copier remux codec vidéo h265 hevc h264 avc nvenc réencodage" },
  { window: "encoding-preset-editor", editor: true, label: "Codec vidéo (H.265 / H.264)", section: P, anchor: "Codec", keywords: "codec vidéo h265 hevc h264 avc hevc_nvenc h264_nvenc 8 bits 10 bits compatibilité" },
  { window: "encoding-preset-editor", editor: true, label: "Préserver Dolby Vision",   section: P, anchor: "Dolby Vision", keywords: "dv hdr hdr10 métadonnées" },
  { window: "encoding-preset-editor", editor: true, label: "Bitrate audio (réencodage)", section: P, keywords: "débit kbps aac" },
  { window: "encoding-preset-editor", editor: true, label: "Qualité vidéo (CRF)",    section: P, anchor: "Qualité vidéo", keywords: "crf cq constant quality" },
  { window: "encoding-preset-editor", editor: true, label: "Vitesse d'encodage",     section: P, keywords: "preset p1 p7 lent rapide nvenc" },
  { window: "encoding-preset-editor", editor: true, label: "Quantification adaptative (AQ)", section: P, keywords: "aq spatiale temporelle force" },
  { window: "encoding-preset-editor", editor: true, label: "Multipass",              section: P, keywords: "deux passes qualité" },
  { window: "encoding-preset-editor", editor: true, label: "Options avancées",       section: P, keywords: "renommage en masse nommage mémoriser" },

  // ── Profil › Attribution automatique (fenêtre dédiée) ──────────────────
  { window: "encoding-auto-assign", label: "Méthode d'attribution automatique", section: "Attribution automatique", anchor: "Méthode d'attribution", keywords: "attribution automatique preset aucune type de contenu source film série animé" },
  { window: "encoding-auto-assign", label: "Profils par type de contenu", section: "Attribution automatique", keywords: "attribution automatique film série animé preset par type" },
  { window: "encoding-auto-assign", label: "Règles selon la source", section: "Attribution automatique", keywords: "attribution automatique résolution codec vidéo audio règles preset" },

  // ── Profil › Audio ─────────────────────────────────────────────────────
  { window: "encoding-audio", label: "Préréglages audio",       section: "Règles audio", anchor: "Préréglages", keywords: "codec aac ac3 eac3 opus copie piste" },
  { window: "encoding-audio", label: "Débit de réencodage",     section: "Règles audio", keywords: "bitrate kbps canaux" },

  // ── Profil › Préréglages › Conteneur (ex-onglet Conteneur) ─────────────
  { window: "encoding-preset-editor", editor: true, label: "Conteneur de sortie", section: PC, anchor: "Format de sortie", keywords: "conteneur onglet conteneur mkv mp4 matroska mpeg-4 format mémoriser" },
  { window: "encoding-preset-editor", editor: true, label: "Titre du fichier", section: PC, anchor: "Titre du fichier", keywords: "conteneur titre title métadonnées metadata nom nettoyé vider conserver supprimer" },
  { window: "encoding-preset-editor", editor: true, label: "Mention de l'encodeur", section: PC, anchor: "Mention de l'encodeur", keywords: "conteneur encodeur encoder lavf lavc ffmpeg rencodex bitexact version tag métadonnées" },
  { window: "encoding-preset-editor", editor: true, label: "Titres des pistes, chapitres, tags et pièces jointes", section: PC, anchor: "Métadonnées de sortie", keywords: "conteneur titres pistes chapitres tags globaux pièces jointes polices jaquette métadonnées" },

  // ── Préréglages › Sous-titres (ex-onglet Sous-titres) — réglages globaux ──────────
  { window: "encoding-preset-editor", editor: true, label: "Règles par codec source (sous-titres)", section: PS, anchor: "Règles par codec source", keywords: "onglet sous-titres srt ass pgs vobsub copie conversion image texte mov_text" },
  { window: "encoding-preset-editor", editor: true, label: "Extraction des sous-titres", section: PS, anchor: "Extraction des sous-titres", keywords: "onglet sous-titres extraire exporter" },
  { window: "encoding-preset-editor", editor: true, label: "Format des sous-titres extraits", section: PS, anchor: "Format des sous-titres extraits", keywords: "onglet sous-titres srt ass vtt extension format de sortie" },
  { window: "encoding-preset-editor", editor: true, label: "Nommage des sous-titres", section: PS, anchor: "Nommage des sous-titres", keywords: "onglet sous-titres nom fichier langue" },
  { window: "encoding-preset-editor", editor: true, label: "Dossier de destination des sous-titres", section: PS, anchor: "Dossier des sous-titres extraits", keywords: "onglet sous-titres chemin parcourir dossier de destination" },

  // ── Contrôle › Vérification ────────────────────────────────────────────
  { window: "encoding-verify", label: "Vérifier chaque fichier après l'encodage", section: "Vérification des encodages", anchor: "Vérifier chaque fichier", keywords: "vérification contrôle ffprobe intégrité badge ok avertissement échec post-encodage codec hevc main10 résolution fps hdr langues pistes défaut titres chapitres débit bitrate" },
  { window: "encoding-verify", label: "Garde-fou taille de la sortie", section: "Vérification des encodages", anchor: "Taille de la sortie", keywords: "taille sortie source plus lourd gros supprimer avertir poids réencodage gain" },
  { window: "encoding-verify", label: "Action sur le fichier source", section: "Vérification des encodages", anchor: "Fichier source", keywords: "source original déplacer dossier _originals corbeille supprimer ranger conserver garder après vérification" },
  { window: "encoding-verify", label: "Tolérance sur la durée", section: "Vérification des encodages", anchor: "Tolérance sur la durée", keywords: "durée écart secondes pourcentage source sortie tronqué" },

  // ── Préréglages › Pistes (ex-onglet Pistes) ───────────────────────────────────
  { window: "encoding-preset-editor", editor: true, label: "Mémoriser les pistes avec le préréglage", section: PT, anchor: "Mémoriser avec ce préréglage", keywords: "onglet pistes langues audio sous-titres par défaut embarquer global" },
  { window: "encoding-preset-editor", editor: true, label: "Langues sélectionnées", section: `${PT} › Langues conservées`, anchor: "Langues conservées", keywords: "onglet pistes langues audio sous-titres priorité ordre conserver fre eng jpn" },
  { window: "encoding-preset-editor", editor: true, label: "Piste audio par défaut", section: `${PT} › Audio par défaut`, anchor: "Audio par défaut", keywords: "onglet pistes lue d'office disposition flag" },
  { window: "encoding-preset-editor", editor: true, label: "Règles de la piste audio par défaut", section: `${PT} › Audio par défaut`, anchor: "Règles de la piste audio par défaut", keywords: "onglet pistes conditions type contenu langue réordonner" },
  { window: "encoding-preset-editor", editor: true, label: "Aperçu en direct (audio par défaut)", section: `${PT} › Audio par défaut`, anchor: "Aperçu en direct", keywords: "onglet pistes simulation pistes" },
  { window: "encoding-preset-editor", editor: true, label: "Si aucune règle ne désigne de piste", section: `${PT} › Audio par défaut`, anchor: "Si aucune règle ne désigne de piste", keywords: "onglet pistes comportement repli source" },
  { window: "encoding-preset-editor", editor: true, label: "Sous-titres par défaut", section: `${PT} › Sous-titres par défaut`, anchor: "Sous-titres par défaut", keywords: "onglet pistes forcés piste affichée d'office aucun" },
];

export const ENCODING_INDEX: readonly EncodingEntry[] = ENCODING_RAW;


const RENAMING_RAW: RenamingEntry[] = [
  // ── Règles › Modèle › Ordre des tags (ex-onglet Tags) ────────────────
  { window: "renaming-template", label: "Ordre des tags", section: "Modèle du nom › Ordre des tags", anchor: "Ordre des tags", keywords: "onglet tags glisser activer désactiver résolution source codec audio provider année" },

  // ── Règles › Étiquettes ───────────────────────────────────────────────────
  { window: "renaming-langtags", label: "Tag produit des langues", section: "Tags de langue", anchor: "Tag produit", keywords: "vf vfq vostfr vo multi alias règles" },
  { window: "renaming-langtags", label: "Aperçu en direct (langues)", section: "Tags de langue", anchor: "Aperçu en direct", keywords: "simulation pistes" },

  // ── Règles › Modèle ──────────────────────────────────────────────────
  { window: "renaming-template", label: "Utiliser le template", section: "Modèle du nom", anchor: "Utiliser le template", keywords: "mode tags template activer désactiver remplace ordre des tags" },
  { window: "renaming-template", label: "Template de nommage", section: "Modèle du nom", anchor: "Modèle", keywords: "nom libre variables blocs séparateur team" },
  { window: "renaming-template", label: "Éditer le template en texte brut", section: "Modèle du nom", keywords: "avancé variables" },

  // ── Règles › Format ────────────────────────────────────────────────────
  { window: "renaming-format-team", label: "Format des noms", section: "Format, qualité et team", anchor: "Format", keywords: "casse séparateurs options" },
  { window: "renaming-format-team", label: "Résolution", section: "Format, qualité et team", keywords: "1080p 720p casse majuscules minuscules" },
  { window: "renaming-format-team", label: "Titre", section: "Format, qualité et team", keywords: "casse majuscules minuscules" },
  { window: "renaming-format-team", label: "Format saison / épisode", section: "Format, qualité et team", anchor: "S/E format", keywords: "s01e01 1x01 numérotation" },
  { window: "renaming-format-team", label: "Codec vidéo", section: "Format, qualité et team", keywords: "codec x265 x264 h265 hevc h264 avc" },
  { window: "renaming-format-team", label: "Séparateur de tags", section: "Format, qualité et team", anchor: "Séparateur", keywords: "point espace tiret underscore" },
  { window: "renaming-format-team", label: "Provider", section: "Format, qualité et team", keywords: "amzn nf netflix plateforme source web" },
  { window: "renaming-format-team", label: "Version japonaise", section: "Format, qualité et team", anchor: "(Japanese ver.)", keywords: "japanese ver jap" },
  { window: "renaming-format-team", label: "Année (films)", section: "Format, qualité et team", keywords: "parenthèses crochets" },

  // ── Règles › Format › Team (ex-onglet Groupe) ──────────────────────────
  { window: "renaming-format-team", label: "Nom de la team", section: "Format, qualité et team › Team", anchor: "Nom de la team", keywords: "onglet groupe team groupe tag inséré subsplease erai-raws release" },

  // ── Règles › Exclusions ────────────────────────────────────────────────
  { window: "renaming-exclusions", label: "Exclusions", section: "Mots exclus du nom", keywords: "groupes tags providers ignorer ajouts personnalisés liste noire" },

  // ── Résultat › Aperçu ──────────────────────────────────────────────────
  { window: "renaming-preview", label: "Aperçu du nom", section: "Aperçu des noms générés", keywords: "nom généré série film" },
  { window: "renaming-preview", label: "Tester un nom de fichier brut", section: "Aperçu des noms générés", keywords: "coller nom suggéré backend" },
];

export const RENAMING_INDEX: readonly RenamingEntry[] = RENAMING_RAW;
