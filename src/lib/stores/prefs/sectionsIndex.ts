// sectionsIndex.ts
// Index de recherche des pages Encodage et Renommage (même mécanique que
// settingsIndex.ts, qui fournit `searchEntries`). Pur → testable seul.
//
// Quand un réglage est ajouté ou renommé dans un onglet, penser à mettre à jour
// la liste correspondante. `anchor` = texte à retrouver dans la page pour
// scroller et surligner la ligne après navigation (défaut : `label`).

import type { WindowId } from "../app/windowsModel";
import { searchEntries, type SearchableEntry } from "./settingsIndex";

export type EncodingSectionId = "presets" | "audio" | "verify";

export type RenamingSectionId = "langtags" | "template" | "format" | "groups" | "preview";

export interface SectionEntry<T extends string> extends SearchableEntry {
  /** Onglet interne de la page existante (lu par EncodingSettings / RenamingSettings) : disparaît au prompt 2/2. */
  tab:     T;
  /** Fenêtre (une section = une fenêtre) qui porte cette ligne : cible de la palette « Aller à ». */
  window:  WindowId;
  anchor?: string;
}

/** Une entrée telle qu'écrite dans l'index : `window` est dérivé de `tab` (une seule table, pas de recopie ligne à ligne). */
type Raw<E extends SectionEntry<string>> = Omit<E, "window">;

/**
 * `editor` : la ligne vit dans l'éditeur de préréglage (Conteneur, Pistes, Sous-titres) → il est ouvert avant le scroll.
 */
export type EncodingEntry = SectionEntry<EncodingSectionId> & { editor?: boolean };
export type RenamingEntry = SectionEntry<RenamingSectionId>;

export const ENCODING_WINDOW: Readonly<Record<EncodingSectionId, WindowId>> = {
  presets: "encoding-presets", audio: "encoding-audio", verify: "encoding-verify",
};

export const RENAMING_WINDOW: Readonly<Record<RenamingSectionId, WindowId>> = {
  template: "renaming-template", langtags: "renaming-langtags", format: "renaming-format-team",
  groups: "renaming-exclusions", preview: "renaming-preview",
};

const P  = "Profil";
const PC = `${P} › Préréglages › Conteneur`;
const PT = `${P} › Préréglages › Pistes`;
const PS = `${P} › Préréglages › Sous-titres`;

const ENCODING_RAW: Raw<EncodingEntry>[] = [
  // ── Profil › Préréglages ───────────────────────────────────────────────
  { tab: "presets", label: "Préréglages intégrés",   section: `${P} › Préréglages`, keywords: "profils qualité vitesse presets" },
  { tab: "presets", label: "Créer un préréglage",    section: `${P} › Préréglages`, anchor: "Préréglages", keywords: "nouveau dupliquer supprimer éditeur nom" },
  { tab: "presets", label: "Mode vidéo du préréglage", section: `${P} › Préréglages`, anchor: "Mode vidéo", keywords: "encoder copier remux codec vidéo h265 hevc h264 avc nvenc réencodage" },
  { tab: "presets", label: "Codec vidéo (H.265 / H.264)", section: `${P} › Préréglages`, anchor: "Codec", keywords: "codec vidéo h265 hevc h264 avc hevc_nvenc h264_nvenc 8 bits 10 bits compatibilité" },
  { tab: "presets", label: "Préserver Dolby Vision",   section: `${P} › Préréglages`, anchor: "Dolby Vision", keywords: "dv hdr hdr10 métadonnées" },
  { tab: "presets", label: "Bitrate audio (réencodage)", section: `${P} › Préréglages`, keywords: "débit kbps aac" },
  { tab: "presets", label: "Qualité vidéo (CRF)",    section: `${P} › Préréglages`, anchor: "Qualité vidéo", keywords: "crf cq constant quality" },
  { tab: "presets", label: "Vitesse d'encodage",     section: `${P} › Préréglages`, keywords: "preset p1 p7 lent rapide nvenc" },
  { tab: "presets", label: "Quantification adaptative (AQ)", section: `${P} › Préréglages`, keywords: "aq spatiale temporelle force" },
  { tab: "presets", label: "Multipass",              section: `${P} › Préréglages`, keywords: "deux passes qualité" },
  { tab: "presets", label: "Options avancées",       section: `${P} › Préréglages`, keywords: "renommage en masse nommage mémoriser" },

  // ── Profil › Audio ─────────────────────────────────────────────────────
  { tab: "audio", label: "Préréglages audio",       section: `${P} › Audio`, anchor: "Préréglages", keywords: "codec aac ac3 eac3 opus copie piste" },
  { tab: "audio", label: "Débit de réencodage",     section: `${P} › Audio`, keywords: "bitrate kbps canaux" },

  // ── Profil › Préréglages › Conteneur (ex-onglet Conteneur) ─────────────
  { tab: "presets", editor: true, label: "Conteneur de sortie", section: `${PC}`, anchor: "Format de sortie", keywords: "conteneur onglet conteneur mkv mp4 matroska mpeg-4 format mémoriser" },
  { tab: "presets", editor: true, label: "Titre du fichier", section: `${PC}`, anchor: "Titre du fichier", keywords: "conteneur titre title métadonnées metadata nom nettoyé vider conserver supprimer" },
  { tab: "presets", editor: true, label: "Mention de l'encodeur", section: `${PC}`, anchor: "Mention de l'encodeur", keywords: "conteneur encodeur encoder lavf lavc ffmpeg rencodex bitexact version tag métadonnées" },
  { tab: "presets", editor: true, label: "Titres des pistes, chapitres, tags et pièces jointes", section: `${PC}`, anchor: "Métadonnées de sortie", keywords: "conteneur titres pistes chapitres tags globaux pièces jointes polices jaquette métadonnées" },

  // ── Préréglages › Sous-titres (ex-onglet Sous-titres) — réglages globaux ──────────
  { tab: "presets", editor: true, label: "Règles par codec source (sous-titres)", section: PS, anchor: "Règles par codec source", keywords: "onglet sous-titres srt ass pgs vobsub copie conversion image texte mov_text" },
  { tab: "presets", editor: true, label: "Extraction des sous-titres", section: PS, anchor: "Extraction des sous-titres", keywords: "onglet sous-titres extraire exporter" },
  { tab: "presets", editor: true, label: "Format des sous-titres extraits", section: PS, anchor: "Format des sous-titres extraits", keywords: "onglet sous-titres srt ass vtt extension format de sortie" },
  { tab: "presets", editor: true, label: "Nommage des sous-titres", section: PS, anchor: "Nommage des sous-titres", keywords: "onglet sous-titres nom fichier langue" },
  { tab: "presets", editor: true, label: "Dossier de destination des sous-titres", section: PS, anchor: "Dossier des sous-titres extraits", keywords: "onglet sous-titres chemin parcourir dossier de destination" },

  // ── Contrôle › Vérification ────────────────────────────────────────────
  { tab: "verify", label: "Vérifier chaque fichier après l'encodage", section: "Contrôle › Vérification", anchor: "Vérifier chaque fichier", keywords: "vérification contrôle ffprobe intégrité badge ok avertissement échec post-encodage codec hevc main10 résolution fps hdr langues pistes défaut titres chapitres débit bitrate" },
  { tab: "verify", label: "Garde-fou taille de la sortie", section: "Contrôle › Vérification", anchor: "Taille de la sortie", keywords: "taille sortie source plus lourd gros supprimer avertir poids réencodage gain" },
  { tab: "verify", label: "Action sur le fichier source", section: "Contrôle › Vérification", anchor: "Fichier source", keywords: "source original déplacer dossier _originals corbeille supprimer ranger conserver garder après vérification" },
  { tab: "verify", label: "Tolérance sur la durée", section: "Contrôle › Vérification", anchor: "Tolérance sur la durée", keywords: "durée écart secondes pourcentage source sortie tronqué" },

  // ── Préréglages › Pistes (ex-onglet Pistes) ───────────────────────────────────
  { tab: "presets", editor: true, label: "Mémoriser les pistes avec le préréglage", section: PT, anchor: "Mémoriser avec ce préréglage", keywords: "onglet pistes langues audio sous-titres par défaut embarquer global" },
  { tab: "presets", editor: true, label: "Langues sélectionnées", section: `${PT} › Langues conservées`, anchor: "Langues conservées", keywords: "onglet pistes langues audio sous-titres priorité ordre conserver fre eng jpn" },
  { tab: "presets", editor: true, label: "Piste audio par défaut", section: `${PT} › Audio par défaut`, anchor: "Audio par défaut", keywords: "onglet pistes lue d'office disposition flag" },
  { tab: "presets", editor: true, label: "Règles de la piste audio par défaut", section: `${PT} › Audio par défaut`, anchor: "Règles de la piste audio par défaut", keywords: "onglet pistes conditions type contenu langue réordonner" },
  { tab: "presets", editor: true, label: "Aperçu en direct (audio par défaut)", section: `${PT} › Audio par défaut`, anchor: "Aperçu en direct", keywords: "onglet pistes simulation pistes" },
  { tab: "presets", editor: true, label: "Si aucune règle ne désigne de piste", section: `${PT} › Audio par défaut`, anchor: "Si aucune règle ne désigne de piste", keywords: "onglet pistes comportement repli source" },
  { tab: "presets", editor: true, label: "Sous-titres par défaut", section: `${PT} › Sous-titres par défaut`, anchor: "Sous-titres par défaut", keywords: "onglet pistes forcés piste affichée d'office aucun" },
];

export const ENCODING_INDEX: EncodingEntry[] = ENCODING_RAW.map((e) => ({ ...e, window: ENCODING_WINDOW[e.tab] }));

const R  = "Règles";

const RENAMING_RAW: Raw<RenamingEntry>[] = [
  // ── Règles › Modèle › Ordre des tags (ex-onglet Tags) ────────────────
  { tab: "template", label: "Ordre des tags", section: `${R} › Modèle › Ordre des tags`, anchor: "Ordre des tags", keywords: "onglet tags glisser activer désactiver résolution source codec audio provider année" },

  // ── Règles › Étiquettes ───────────────────────────────────────────────────
  { tab: "langtags", label: "Tag produit des langues", section: `${R} › Étiquettes`, anchor: "Tag produit", keywords: "vf vfq vostfr vo multi alias règles" },
  { tab: "langtags", label: "Aperçu en direct (langues)", section: `${R} › Étiquettes`, anchor: "Aperçu en direct", keywords: "simulation pistes" },

  // ── Règles › Modèle ──────────────────────────────────────────────────
  { tab: "template", label: "Utiliser le template", section: `${R} › Modèle`, anchor: "Utiliser le template", keywords: "mode tags template activer désactiver remplace ordre des tags" },
  { tab: "template", label: "Template de nommage", section: `${R} › Modèle`, anchor: "Modèle", keywords: "nom libre variables blocs séparateur team" },
  { tab: "template", label: "Éditer le template en texte brut", section: `${R} › Modèle`, keywords: "avancé variables" },

  // ── Règles › Format ────────────────────────────────────────────────────
  { tab: "format", label: "Format des noms", section: `${R} › Format`, anchor: "Format", keywords: "casse séparateurs options" },
  { tab: "format", label: "Résolution", section: `${R} › Format`, keywords: "1080p 720p casse majuscules minuscules" },
  { tab: "format", label: "Titre", section: `${R} › Format`, keywords: "casse majuscules minuscules" },
  { tab: "format", label: "Format saison / épisode", section: `${R} › Format`, anchor: "S/E format", keywords: "s01e01 1x01 numérotation" },
  { tab: "format", label: "Codec vidéo", section: `${R} › Format`, keywords: "codec x265 x264 h265 hevc h264 avc" },
  { tab: "format", label: "Séparateur de tags", section: `${R} › Format`, anchor: "Séparateur", keywords: "point espace tiret underscore" },
  { tab: "format", label: "Provider", section: `${R} › Format`, keywords: "amzn nf netflix plateforme source web" },
  { tab: "format", label: "Version japonaise", section: `${R} › Format`, anchor: "(Japanese ver.)", keywords: "japanese ver jap" },
  { tab: "format", label: "Année (films)", section: `${R} › Format`, keywords: "parenthèses crochets" },

  // ── Règles › Format › Team (ex-onglet Groupe) ──────────────────────────
  { tab: "format", label: "Nom de la team", section: `${R} › Format › Team`, anchor: "Nom de la team", keywords: "onglet groupe team groupe tag inséré subsplease erai-raws release" },

  // ── Règles › Exclusions ────────────────────────────────────────────────
  { tab: "groups", label: "Exclusions", section: `${R} › Exclusions`, keywords: "groupes tags providers ignorer ajouts personnalisés liste noire" },

  // ── Résultat › Aperçu ──────────────────────────────────────────────────
  { tab: "preview", label: "Aperçu du nom", section: "Résultat › Aperçu", keywords: "nom généré série film" },
  { tab: "preview", label: "Tester un nom de fichier brut", section: "Résultat › Aperçu", keywords: "coller nom suggéré backend" },
];

export const RENAMING_INDEX: RenamingEntry[] = RENAMING_RAW.map((e) => ({ ...e, window: RENAMING_WINDOW[e.tab] }));

export function searchEncoding(query: string, limit = 8): EncodingEntry[] {
  return searchEntries(query, ENCODING_INDEX, limit);
}

export function searchRenaming(query: string, limit = 8): RenamingEntry[] {
  return searchEntries(query, RENAMING_INDEX, limit);
}