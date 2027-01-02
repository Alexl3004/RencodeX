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
const PD = `${P} › Pistes par défaut`;

const ENCODING_RAW: EncodingEntry[] = [
  // ── Profil › Préréglages ───────────────────────────────────────────────
  { window: "encoding-presets", label: "Bibliothèque des préréglages", section: P, anchor: "Intégrés", keywords: "presets préréglages personnels intégrés modifiés liste bibliothèque défaut utiliser" },
  { window: "encoding-presets", label: "Préréglage « Compatible partout » (télé, téléphone)", section: P, anchor: "Compatible partout", keywords: "télé télévision tv téléphone mobile tablette iphone android envoyer envoi partager proche clé usb compatible compatibilité lisible mp4 h264" },
  { window: "encoding-presets", label: "Récap du préréglage",        section: P, anchor: "Récap", keywords: "presets préréglages récapitulatif résumé tous les réglages fiche vue d'ensemble" },
  { window: "encoding-presets", label: "Comparer deux préréglages",  section: P, anchor: "Comparer", keywords: "presets préréglages comparer comparaison différences côte à côte" },
  { window: "encoding-preset-editor", editor: true, label: "Créer un préréglage",    section: P, anchor: "Nouveau préréglage", keywords: "nouveau dupliquer supprimer éditeur nom" },
  { window: "encoding-preset-editor", editor: true, label: "Mode vidéo du préréglage", section: P, anchor: "Mode vidéo", keywords: "encoder copier remux codec vidéo h265 hevc h264 avc nvenc réencodage" },
  { window: "encoding-preset-editor", editor: true, label: "Codec vidéo (H.265 / H.264)", section: P, anchor: "Codec", keywords: "codec vidéo h265 hevc h264 avc hevc_nvenc h264_nvenc 8 bits 10 bits compatibilité" },
  { window: "encoding-preset-editor", editor: true, label: "Préserver Dolby Vision",   section: P, anchor: "Dolby Vision", keywords: "dv hdr hdr10 métadonnées" },
  { window: "encoding-preset-editor", editor: true, label: "Bitrate audio (réencodage)", section: P, anchor: "Débit des pistes converties", keywords: "débit kbps aac" },
  { window: "encoding-preset-editor", editor: true, label: "Qualité vidéo (CQ)",    section: P, anchor: "Qualité vidéo", keywords: "crf cq constant quality" },
  { window: "encoding-preset-editor", editor: true, label: "Vitesse d'encodage",     section: P, keywords: "preset p1 p7 lent rapide nvenc" },
  { window: "encoding-preset-editor", editor: true, label: "Quantification adaptative (AQ)", section: P, anchor: "AQ spatiale", keywords: "aq spatiale temporelle force" },
  { window: "encoding-preset-editor", editor: true, label: "Multipass",              section: P, keywords: "deux passes qualité" },
  { window: "encoding-preset-editor", editor: true, label: "Renommage en masse du préréglage", section: P, anchor: "Renommage en masse", keywords: "renommage en masse nommage mémoriser" },

  // ── Profil › Attribution automatique (fenêtre dédiée) ──────────────────
  { window: "encoding-auto-assign", label: "Méthode d'attribution automatique", section: "Attribution automatique", anchor: "Règles", keywords: "attribution automatique preset mode un seul préréglage selon des règles type de contenu source film série animé" },
  { window: "encoding-auto-assign", label: "Préréglage quand aucune règle ne correspond (Sinon)", section: "Attribution automatique", anchor: "Sinon", keywords: "attribution automatique sinon repli défaut aucune règle préréglage global rendre aux règles choisi à la main" },
  { window: "encoding-auto-assign", label: "Règles d'attribution", section: "Attribution automatique", anchor: "Règles", keywords: "attribution automatique règles preset type contenu film série animé animation profils résolution codec vidéo audio source sinon fichiers pris détecté" },

  // ── Profil › Audio ─────────────────────────────────────────────────────
  { window: "encoding-audio", label: "Profils audio",           section: "Règles audio", anchor: "Profil", keywords: "profil préréglages audio intelligent tout copier tout réencoder enregistrer renommer supprimer" },
  { window: "encoding-audio", label: "Règles par format d'origine", section: "Règles audio", anchor: "Formats courants", keywords: "codec source convertir aac ac3 eac3 dts truehd flac opus copie réencoder piste" },
  { window: "encoding-audio", label: "Débit des pistes converties", section: "Règles audio", anchor: "Débit des pistes converties", keywords: "réencodage bitrate kbps canaux" },
  { window: "encoding-audio", label: "Effet sur vos fichiers (pistes audio)", section: "Règles audio", anchor: "Dans le fichier choisi", keywords: "pistes audio fichiers copiée réencodée aperçu langues" },

  // ── Profil › Préréglages › Conteneur (ex-onglet Conteneur) ─────────────
  { window: "encoding-preset-editor", editor: true, label: "Conteneur de sortie", section: PC, anchor: "Conteneur", keywords: "conteneur onglet conteneur mkv mp4 matroska mpeg-4 format mémoriser" },
  { window: "encoding-preset-editor", editor: true, label: "Titre du fichier", section: PC, anchor: "Titre du fichier", keywords: "conteneur titre title métadonnées metadata nom nettoyé vider conserver supprimer" },
  { window: "encoding-preset-editor", editor: true, label: "Mention de l'encodeur", section: PC, anchor: "Mention de l'encodeur", keywords: "conteneur encodeur encoder lavf lavc ffmpeg rencodex bitexact version tag métadonnées" },
  { window: "encoding-preset-editor", editor: true, label: "Titres des pistes, chapitres, tags et pièces jointes", section: PC, anchor: "Informations écrites dedans", keywords: "conteneur titres pistes chapitres tags globaux pièces jointes polices jaquette métadonnées" },

  // ── Préréglages › Sous-titres (ex-onglet Sous-titres) — réglages globaux ──────────
  { window: "encoding-preset-editor", editor: true, label: "Règles par codec source (sous-titres)", section: PS, anchor: "Règles par codec", keywords: "onglet sous-titres srt ass pgs vobsub copie conversion image texte mov_text" },
  { window: "encoding-preset-editor", editor: true, label: "Extraction des sous-titres", section: PS, anchor: "Extraits à part", keywords: "onglet sous-titres extraire exporter" },
  { window: "encoding-preset-editor", editor: true, label: "Format des sous-titres extraits", section: PS, anchor: "Format des sous-titres extraits", keywords: "onglet sous-titres srt ass vtt extension format de sortie" },
  { window: "encoding-preset-editor", editor: true, label: "Nommage des sous-titres", section: PS, anchor: "Nommage des sous-titres", keywords: "onglet sous-titres nom fichier langue" },
  { window: "encoding-preset-editor", editor: true, label: "Dossier de destination des sous-titres", section: PS, anchor: "Dossier des sous-titres extraits", keywords: "onglet sous-titres chemin parcourir dossier de destination" },

  // ── Contrôle › Vérification ────────────────────────────────────────────
  { window: "encoding-verify", label: "Vérifier chaque fichier après l'encodage", section: `${VS} › Niveau`, anchor: "Après chaque encodage", keywords: "niveau aucune essentielle complète personnalisée vérification contrôle ffprobe intégrité badge ok avertissement échec post-encodage" },
  { window: "encoding-verify", label: "Écart de durée accepté", section: `${VS} › Durée`, anchor: "Écart de durée accepté", keywords: "tolérance durée écart secondes pourcentage source sortie tronqué" },
  { window: "encoding-verify", label: "Critères contrôlés et sévérités", section: `${VS} › Critères`, anchor: "Si le critère n'est pas respecté", keywords: "critères sévérité échec avertissement ignoré codec hevc main10 résolution fps hdr dolby vision débit bitrate langues pistes défaut forcée synchro titres chapitres" },
  { window: "encoding-verify", label: "Score de qualité (VMAF, SSIM)", section: `${VS} › Score de qualité`, anchor: "Score de qualité", keywords: "mesures qualité vmaf ssim seuil score minimal libvmaf" },
  { window: "encoding-verify", label: "Contrôler le volume du son", section: `${VS} › Contrôles plus longs`, anchor: "Volume du son", keywords: "mesures volume audio muet écrêté silence saturation" },
  { window: "encoding-verify", label: "Garde-fou taille de la sortie", section: `${VS} › Suites`, anchor: "Si le nouveau fichier est plus lourd", keywords: "taille sortie source plus lourd gros supprimer avertir poids réencodage gain" },
  { window: "encoding-verify", label: "Fichier d'origine après vérification", section: `${VS} › Suites`, anchor: "Fichier d'origine", keywords: "source original déplacer dossier _originals corbeille supprimer ranger conserver garder après vérification" },

  // ── Préréglages › Pistes (ex-onglet Pistes) ───────────────────────────────────
  { window: "encoding-preset-editor", editor: true, label: "Mémoriser les pistes avec le préréglage", section: PT, anchor: "Mémoriser avec ce préréglage", keywords: "onglet pistes langues audio sous-titres par défaut embarquer global" },
  { window: "encoding-preset-editor", editor: true, label: "Langues sélectionnées", section: `${PT} › Langues conservées`, anchor: "Langues conservées", keywords: "onglet pistes langues audio sous-titres priorité ordre conserver fre eng jpn" },
  { window: "encoding-preset-editor", editor: true, label: "Garder les sous-titres si aucun ne correspond", section: `${PT} › Langues conservées`, anchor: "Garder les sous-titres si aucun ne correspond", keywords: "onglet pistes sous-titres perdus retirés strict langue absente repli" },
  { window: "encoding-preset-editor", editor: true, label: "Piste audio par défaut", section: `${PD} › Audio par défaut`, anchor: "Choisir la piste audio par défaut", keywords: "onglet pistes par défaut lue d'office disposition flag règles type contenu langue région réordonner" },
  { window: "encoding-preset-editor", editor: true, label: "Jeux de règles audio prêts à l'emploi", section: `${PD} › Audio par défaut`, anchor: "Jeux prêts à l'emploi", keywords: "démarrage rapide vo vf usine" },
  { window: "encoding-preset-editor", editor: true, label: "Sous-titres par défaut", section: `${PD} › Sous-titres par défaut`, anchor: "Sous-titres par défaut", keywords: "onglet pistes par défaut forcés piste affichée d'office aucun type contenu animé série film exception" },
];

export const ENCODING_INDEX: readonly EncodingEntry[] = ENCODING_RAW;


const RENAMING_RAW: RenamingEntry[] = [
  // ── Nommage › Nom de sortie (structure + mise en forme) ────────────────────────────────────────
  { window: "renaming-template", label: "Garder le nom d'origine", section: "Nom de sortie", anchor: "Le nom", keywords: "nom propre complet plex jellyfin ne pas renommer original simple" },
  { window: "renaming-template", label: "Blocs du nom", section: "Nom de sortie", anchor: "Deviendra", keywords: "template nom libre variables blocs glisser réordonner tags ordre des tags structure du nom séparateur team film série anime" },
  { window: "renaming-template", label: "Éditer le template en texte brut", section: "Nom de sortie › Modèle texte", anchor: "Modèle en texte", keywords: "avancé variables" },
  { window: "renaming-template", label: "Tous les blocs et leurs écritures", section: "Nom de sortie", anchor: "Tous les blocs et leurs écritures", keywords: "mise en forme format des noms casse options" },
  { window: "renaming-template", label: "Casse du titre", section: "Nom de sortie › Blocs", anchor: "Titre", keywords: "casse majuscules minuscules source du titre tmdb" },
  { window: "renaming-template", label: "Format saison / épisode", section: "Nom de sortie › Blocs", anchor: "Saison/Épisode", keywords: "s01e01 1x01 numérotation s/e format ep1180" },
  { window: "renaming-template", label: "Version japonaise", section: "Nom de sortie › Blocs", anchor: "(Japanese ver.)", keywords: "japanese ver jap" },
  { window: "renaming-template", label: "Année", section: "Nom de sortie › Blocs", anchor: "Année", keywords: "parenthèses crochets année tmdb si absente films" },
  { window: "renaming-template", label: "Résolution", section: "Nom de sortie › Blocs", anchor: "Résolution", keywords: "1080p 720p casse majuscules minuscules" },
  { window: "renaming-template", label: "Codec vidéo", section: "Nom de sortie › Blocs", anchor: "Codec vidéo", keywords: "codec x265 x264 h265 hevc h264 avc" },
  { window: "renaming-template", label: "Plateforme", section: "Nom de sortie › Blocs", anchor: "Plateforme", keywords: "provider amzn nf netflix plateforme source web" },
  { window: "renaming-template", label: "Séparateur de tags", section: "Nom de sortie › Partout", anchor: "Entre les blocs", keywords: "point espace tiret underscore accents" },
  { window: "renaming-template", label: "Nom de la team", section: "Nom de sortie › Blocs", anchor: "Team", keywords: "onglet groupe team groupe tag inséré subsplease erai-raws release" },

  // ── Nommage › Langues ─────────────────────────────────────────────────
  { window: "renaming-langtags", label: "Règles de tag de langue", section: "Langues › Règles", anchor: "Règles", keywords: "tag produit vf vfq vostfr vo multi règles" },
  { window: "renaming-langtags", label: "Tester les règles de langue", section: "Langues › Règles", anchor: "Tester les règles", keywords: "aperçu en direct simulation pistes" },
  { window: "renaming-langtags", label: "Alias de région", section: "Langues › Alias de région", keywords: "alias québec canada fr-ca vfq région" },

  // ── Nommage › Mots exclus ─────────────────────────────────────────────
  { window: "renaming-exclusions", label: "Groupes exclus", section: "Mots exclus › Groupes", anchor: "Groupes intégrés", keywords: "exclusions groupes team release ignorer ajouts personnalisés liste noire" },
  { window: "renaming-exclusions", label: "Tags exclus", section: "Mots exclus › Tags", anchor: "Tags intégrés", keywords: "exclusions tags techniques ignorer ajouts personnalisés liste noire" },
  { window: "renaming-exclusions", label: "Plateformes exclues", section: "Mots exclus › Plateformes", anchor: "Plateformes intégrées", keywords: "exclusions providers plateformes ignorer ajouts personnalisés liste noire" },
  { window: "renaming-exclusions", label: "Sources reconnues", section: "Mots exclus › Sources", anchor: "Sources intégrées", keywords: "exclusions sources alias web bluray dcp ajouts personnalisés" },

  // ── Nommage › Banc d'essai ────────────────────────────────────────────
  { window: "renaming-preview", label: "Essayer un nom de fichier", section: "Banc d'essai", anchor: "Noms à essayer", keywords: "tester aperçu du nom coller plusieurs noms mot de trop groupe généré série film" },
];

export const RENAMING_INDEX: readonly RenamingEntry[] = RENAMING_RAW;
