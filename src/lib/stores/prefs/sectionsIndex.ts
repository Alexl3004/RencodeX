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
const VS = "Vérification des encodages";
const P  = "Préréglages d'encodage";
const PC = `${P} › Conteneur`;
const PT = `${P} › Pistes`;
const PS = `${P} › Sous-titres`;

const ENCODING_RAW: EncodingEntry[] = [
  // ── Profil › Préréglages ───────────────────────────────────────────────
  { window: "encoding-presets", label: "Bibliothèque des presets", section: P, keywords: "presets préréglages personnels intégrés modifiés liste bibliothèque défaut utiliser" },
  { window: "encoding-presets", label: "Récap du preset",        section: P, anchor: "Récap", keywords: "presets préréglages récapitulatif résumé tous les réglages fiche vue d'ensemble" },
  { window: "encoding-presets", label: "Comparer deux presets",  section: P, anchor: "Comparer avec", keywords: "presets préréglages comparer comparaison différences côte à côte" },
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
  { window: "encoding-auto-assign", label: "Méthode d'attribution automatique", section: "Attribution automatique", anchor: "Préréglage des nouveaux fichiers", keywords: "attribution automatique preset mode un seul préréglage selon des règles type de contenu source film série animé" },
  { window: "encoding-auto-assign", label: "Préréglage quand aucune règle ne correspond (Sinon)", section: "Attribution automatique", anchor: "Sinon", keywords: "attribution automatique sinon repli défaut aucune règle préréglage global rendre aux règles choisi à la main" },
  { window: "encoding-auto-assign", label: "Règles d'attribution", section: "Attribution automatique", anchor: "Règles · par priorité", keywords: "attribution automatique règles preset type contenu film série animé animation profils résolution codec vidéo audio source sinon fichiers pris détecté" },

  // ── Profil › Audio ─────────────────────────────────────────────────────
  { window: "encoding-audio", label: "Profils audio",           section: "Règles audio", anchor: "Règles par codec source", keywords: "profil préréglages audio intelligent tout copier tout réencoder enregistrer renommer supprimer" },
  { window: "encoding-audio", label: "Règles par codec source",  section: "Règles audio", anchor: "Codec source", keywords: "codec aac ac3 eac3 dts truehd flac opus copie réencoder piste" },
  { window: "encoding-audio", label: "Débit de réencodage",     section: "Règles audio", anchor: "Débit de réencodage", keywords: "bitrate kbps canaux" },
  { window: "encoding-audio", label: "Effet sur vos fichiers (pistes audio)", section: "Règles audio", anchor: "Effet sur vos fichiers", keywords: "pistes audio fichiers copiée réencodée aperçu langues" },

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
  { window: "encoding-verify", label: "Vérifier chaque fichier après l'encodage", section: `${VS} › Contrôle du fichier`, anchor: "Contrôle du fichier", keywords: "vérification contrôle ffprobe intégrité badge ok avertissement échec post-encodage" },
  { window: "encoding-verify", label: "Tolérance sur la durée", section: `${VS} › Contrôle du fichier`, anchor: "Contrôle du fichier", keywords: "durée écart secondes pourcentage source sortie tronqué" },
  { window: "encoding-verify", label: "Critères contrôlés et sévérités", section: `${VS} › Critères`, anchor: "Tout remettre par défaut", keywords: "critères sévérité échec avertissement ignoré codec hevc main10 résolution fps hdr dolby vision débit bitrate langues pistes défaut forcée synchro titres chapitres" },
  { window: "encoding-verify", label: "Score de qualité (VMAF, SSIM)", section: `${VS} › Score de qualité`, anchor: "Score de qualité", keywords: "mesures qualité vmaf ssim seuil score minimal libvmaf" },
  { window: "encoding-verify", label: "Contrôler le volume audio", section: `${VS} › Volume audio`, anchor: "Volume audio", keywords: "mesures volume audio muet écrêté silence saturation" },
  { window: "encoding-verify", label: "Garde-fou taille de la sortie", section: `${VS} › Taille`, anchor: "Si la sortie est plus lourde", keywords: "taille sortie source plus lourd gros supprimer avertir poids réencodage gain" },
  { window: "encoding-verify", label: "Action sur le fichier source", section: `${VS} › Source`, anchor: "Si la vérification est OK", keywords: "source original déplacer dossier _originals corbeille supprimer ranger conserver garder après vérification" },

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
  // ── Nommage › Structure du nom ────────────────────────────────────────
  { window: "renaming-template", label: "Mode de composition", section: "Structure du nom", anchor: "Composer le nom avec", keywords: "mode tags template utiliser le template activer remplace ordre des tags modèle libre" },
  { window: "renaming-template", label: "Ordre des tags", section: "Structure du nom › Ordre des tags", anchor: "Ordre des tags", keywords: "onglet tags glisser activer désactiver résolution source codec audio provider année" },
  { window: "renaming-template", label: "Modèle libre", section: "Structure du nom › Modèle", anchor: "Modèle", keywords: "template nom libre variables blocs séparateur team" },
  { window: "renaming-template", label: "Éditer le template en texte brut", section: "Structure du nom › Édition avancée", keywords: "avancé variables" },

  // ── Nommage › Mise en forme ───────────────────────────────────────────
  { window: "renaming-format-team", label: "Titre et numérotation", section: "Mise en forme", keywords: "format des noms casse séparateurs options" },
  { window: "renaming-format-team", label: "Titre", section: "Mise en forme › Titre et numérotation", keywords: "casse majuscules minuscules" },
  { window: "renaming-format-team", label: "Format saison / épisode", section: "Mise en forme › Titre et numérotation", anchor: "Saison / épisode", keywords: "s01e01 1x01 numérotation s/e format" },
  { window: "renaming-format-team", label: "Version japonaise", section: "Mise en forme › Titre et numérotation", anchor: "(Japanese ver.)", keywords: "japanese ver jap" },
  { window: "renaming-format-team", label: "Année (films)", section: "Mise en forme › Titre et numérotation", keywords: "parenthèses crochets" },
  { window: "renaming-format-team", label: "Résolution", section: "Mise en forme › Qualité", keywords: "1080p 720p casse majuscules minuscules" },
  { window: "renaming-format-team", label: "Codec vidéo", section: "Mise en forme › Qualité", keywords: "codec x265 x264 h265 hevc h264 avc" },
  { window: "renaming-format-team", label: "Provider", section: "Mise en forme › Source et provider", keywords: "amzn nf netflix plateforme source web" },
  { window: "renaming-format-team", label: "Séparateur de tags", section: "Mise en forme › Assemblage", anchor: "Séparateur", keywords: "point espace tiret underscore" },
  { window: "renaming-format-team", label: "Nom de la team", section: "Mise en forme › Assemblage", anchor: "Nom de la team", keywords: "onglet groupe team groupe tag inséré subsplease erai-raws release" },

  // ── Nommage › Langues ─────────────────────────────────────────────────
  { window: "renaming-langtags", label: "Règles de tag de langue", section: "Langues › Règles", anchor: "Règles", keywords: "tag produit vf vfq vostfr vo multi règles" },
  { window: "renaming-langtags", label: "Tester les règles de langue", section: "Langues › Règles", anchor: "Tester les règles", keywords: "aperçu en direct simulation pistes" },
  { window: "renaming-langtags", label: "Alias de région", section: "Langues › Alias de région", keywords: "alias québec canada fr-ca vfq région" },

  // ── Nommage › Mots exclus ─────────────────────────────────────────────
  { window: "renaming-exclusions", label: "Exclusions", section: "Mots exclus", anchor: "Groupes", keywords: "groupes tags providers sources ignorer ajouts personnalisés liste noire" },

  // ── Nommage › Banc d'essai ────────────────────────────────────────────
  { window: "renaming-preview", label: "Tester un nom de fichier brut", section: "Banc d'essai", keywords: "aperçu du nom coller nom suggéré backend nom généré série film" },
];

export const RENAMING_INDEX: readonly RenamingEntry[] = RENAMING_RAW;
