import type { DefaultAudioRules } from "./encoding/defaultAudio";
import type { EncodeSettings } from "./encoding/filePreset";
import type { TrackRulesState } from "./encoding/autoTracks";
import type { DefaultSubRulesState } from "./encoding/autoDefaultSub";

// ─── Types & Interfaces ───────────────────────────────────────────────────────

export interface StreamInfo {
  index: number;
  codec_type: string;
  codec_name: string;
  language: string;
  width?: number;
  height?: number;
  title?: string;
  /** Région de la piste ("FR", "CA"…), détectée par le backend. N'affecte jamais `language`. */
  region?: string;
  /** Nombre de canaux (pistes audio) — sert au titre « normalisé » (« Français 5.1 »). */
  channels?: number;
}

/** Détails techniques d'une piste (ffprobe) — affichés dans la modale d'infos. */
export interface StreamExtra {
  index: number;
  /** Profil du codec (ex: "Main", "High", "Main 10", "LC"). */
  profile?: string;
  /** Niveau ffprobe brut (ex: 40 → 4.0 pour H.264). */
  level?: number | null;
  /** Format de pixel (ex: "yuv420p10le"). */
  pix_fmt?: string;
  /** Profondeur de bits (vidéo : 8/10/12). */
  bit_depth?: number | null;
  /** Débit de la piste en bit/s. */
  bit_rate?: number | null;
  /** Plage de couleur ("tv" / "pc"). */
  color_range?: string;
  /** Entrelacement ("progressive", "tt", "bb"…). */
  field_order?: string;
  /** Ratio d'affichage (ex: "16:9"). */
  display_aspect_ratio?: string;
  channels?: number | null;
  channel_layout?: string;
  sample_rate?: number | null;
  /** Drapeau « par défaut » de la piste dans la source (absent : analyse ancienne). */
  default_flag?: boolean;
  /** Drapeau « forcé » de la piste dans la source (absent : analyse ancienne). */
  forced_flag?: boolean;
  /** Drapeau « sourds et malentendants » de la source (absent : analyse ancienne). */
  hearing_impaired_flag?: boolean;
  /** Drapeau « audiodescription » de la source (absent : analyse ancienne). */
  visual_impaired_flag?: boolean;
  /** Drapeau « commentaire » de la source (absent : analyse ancienne). */
  comment_flag?: boolean;
  /** Drapeau « langue originale » de la source (absent : analyse ancienne). */
  original_flag?: boolean;
}

/**
 * Correction manuelle d'UNE piste de sortie (panneau « Pistes » du fichier).
 * Champ absent = « ne rien changer » : les règles automatiques restent maîtres.
 * Miroir de `TrackEdit` côté Rust.
 */
export interface TrackEdit {
  /** `""` efface le titre ; absent = règle automatique (conserver / effacer / normaliser). */
  title?: string;
  /** Drapeau « par défaut » imposé ; absent = règle automatique. */
  default?: boolean;
  /** Drapeau « forcé » imposé ; absent = flag de la source conservé. */
  forced?: boolean;
  /** Drapeau « sourds et malentendants » (SDH) imposé ; absent = flag de la source conservé. */
  hearing_impaired?: boolean;
  /** Drapeau « audiodescription » imposé ; absent = flag de la source conservé. */
  visual_impaired?: boolean;
  /** Drapeau « commentaire » imposé ; absent = flag de la source conservé. */
  commentary?: boolean;
  /** Drapeau « langue originale » imposé ; absent = flag de la source conservé. */
  original?: boolean;
  /** Inclusion imposée (case à cocher) ; absent = règle automatique (langues cochées). */
  included?: boolean;
  /** Piste audio : action imposée ; absent = règle par codec du profil. */
  audio_action?: "copy" | "reencode";
  /** Piste audio : codec cible imposé (si ré-encodée) ; absent = codec de la règle du profil. */
  audio_codec?: AudioCodec;
  /** Piste audio : décalage de synchronisation en ms (positif = plus tard) ; absent = aucun. */
  audio_delay_ms?: number;
  /** Piste de sous-titres interne : décalage de synchronisation en ms (positif = plus tard) ; absent = aucun. */
  sub_delay_ms?: number;
  /** Piste audio : normalisation du volume (EBU R128) ; force le ré-encodage. */
  normalize?: boolean;
  /** Piste vidéo : langue imposée (ISO 639-2, ex. `"jpn"`) ; absent = langue de la source. */
  language?: string;
}

/** Corrections manuelles d'un fichier : par piste (clé = index du flux source) + ordre de sortie. */
export interface FileTrackEdits {
  edits: Record<string, TrackEdit>;
  /** Index de flux source des pistes audio, dans l'ordre de sortie voulu ([] = ordre de la source). */
  audio_order: number[];
  /** Idem pour les sous-titres internes. */
  sub_order: number[];
}

/** Configuration Dolby Vision lue dans les métadonnées ffprobe. */
export interface DolbyVisionInfo {
  /** Profil DV (5, 7, 8, 9…). */
  profile?: number | null;
  /** Niveau DV (1–13). */
  level?: number | null;
  /** `dv_bl_signal_compatibility_id` : 0 aucune, 1 HDR10, 2 SDR, 4 HLG, 6 HDR10 (profil 7). */
  bl_compat_id?: number | null;
  rpu_present?: boolean;
  el_present?: boolean;
  bl_present?: boolean;
}

/** Chapitre du fichier source. */
export interface ChapterInfo {
  start_secs: number;
  end_secs: number;
  title: string;
}

export interface FileAnalysis {
  path: string;
  filename: string;
  size_mb: number;
  duration_secs: number;
  fps: number;
  streams: StreamInfo[];
  audio_langs: string[];
  sub_langs: string[];
  hdr_format: string;
  color_primaries: string;
  color_transfer: string;
  color_space: string;
  /** Conteneur source (ex: "Matroska / WebM"). */
  container?: string;
  /** Débit global du fichier en bit/s. */
  bit_rate?: number | null;
  /** Détails techniques par piste. */
  stream_extras?: StreamExtra[];
  /** Dolby Vision détecté via ffprobe (absent si non DV). */
  dolby_vision?: DolbyVisionInfo | null;
  /** Tags globaux du conteneur (titre, encodeur, date de création…). */
  format_tags?: Record<string, string>;
  /** Chapitres du fichier source. */
  chapters?: ChapterInfo[];
}

export type AudioCodec = "aac" | "ac3" | "opus";
export type AudioMode = "reencode" | "copy";
export type VideoMode = "encode" | "copy";
/** Codec vidéo cible du réencodage NVENC : HEVC (10 bits, HDR/DV possibles) ou H.264 (8 bits, SDR). */
export type VideoCodec = "hevc" | "h264";
/** Un codec inconnu / absent (ancienne sauvegarde, ancien préréglage) retombe sur HEVC. */
export function normalizeVideoCodec(v: unknown): VideoCodec {
  return v === "h264" ? "h264" : "hevc";
}

// ─── Règles sous-titres par codec source ─────────────────────────────────────

/** Codec cible lors de la conversion de sous-titres */
export type SubtitleTargetCodec = "srt" | "ass" | "mov_text";

/** Action appliquée à une piste sous-titre selon son codec source */
export interface SubtitleCodecRule {
  action: "copy" | "convert";
  targetCodec: SubtitleTargetCodec; // ignoré si action === "copy"
}

/**
 * Map codec source (ffprobe codec_name, lowercase) → règle.
 * Ex : { subrip: { action:"copy" }, mov_text: { action:"convert", targetCodec:"srt" } }
 * La clé "__default__" sert de fallback pour tout codec non listé.
 */
export type SubtitleCodecRules = Record<string, SubtitleCodecRule>;

// ─── Règles audio par codec source ───────────────────────────────────────────

/** Action appliquée à une piste audio selon son codec source */
export interface AudioCodecRule {
  action: "copy" | "reencode";
  targetCodec: AudioCodec; // ignoré si action === "copy"
}

/**
 * Map codec source (ffprobe codec_name, lowercase) → règle.
 * Ex : { aac: { action:"copy" }, dts: { action:"reencode", targetCodec:"aac" } }
 * La clé "__default__" sert de fallback pour tout codec non listé.
 */
export type AudioCodecRules = Record<string, AudioCodecRule>;
export type MultipassMode = "disabled" | "qres" | "fullres";
export type ContainerFormat = "mkv" | "mp4";

// ─── Métadonnées du fichier de sortie ────────────────────────────────────────

/**
 * Titre du fichier de sortie (métadonnée globale `title`) :
 *  - `keep`    : le titre de la source est conservé (comportement historique) ;
 *  - `clear`   : titre supprimé (`-metadata title=`) ;
 *  - `cleaned` : le nom nettoyé du fichier devient le titre.
 */
export type TitleMode = "keep" | "clear" | "cleaned";
export const TITLE_MODES: readonly TitleMode[] = ["keep", "clear", "cleaned"];

/**
 * Mention « encodeur » écrite dans la sortie :
 *  - `ffmpeg`   : laissée à FFmpeg (comportement historique) ;
 *  - `rencodex` : pistes encodées marquées « RenCodeX » (tag `encoder` par piste) ;
 *  - `none`     : `-fflags +bitexact`, sans numéro de version.
 */
export type EncoderTagMode = "ffmpeg" | "rencodex" | "none";
export const ENCODER_TAG_MODES: readonly EncoderTagMode[] = ["ffmpeg", "rencodex", "none"];

/**
 * Titres des pistes AUDIO de la sortie (`-metadata:s:a:N title=…`) :
 *  - `keep`      : titres de la source conservés (comportement historique) ;
 *  - `clear`     : titres supprimés ;
 *  - `normalize` : « <Langue> <canaux> », ex. « Français 5.1 ».
 */
export type TrackTitleMode = "keep" | "clear" | "normalize";
export const TRACK_TITLE_MODES: readonly TrackTitleMode[] = ["keep", "clear", "normalize"];

/**
 * Chapitres de la sortie (`-map_chapters`) :
 *  - `keep`   : chapitres de la source conservés (`0`, comportement historique) ;
 *  - `remove` : aucun chapitre (`-1`).
 */
export type ChaptersMode = "keep" | "remove";
export const CHAPTERS_MODES: readonly ChaptersMode[] = ["keep", "remove"];

/**
 * Tags globaux du fichier de sortie (`-map_metadata`) :
 *  - `keep`       : tags de la source reportés (`0`, comportement historique) ;
 *  - `clear`      : aucun tag global (`-map_metadata:g -1`) ;
 *  - `title_only` : aucun tag global sauf le titre de la source (`source_title`).
 * Les tags de piste (langue, titre…) ne sont jamais concernés.
 */
export type MetadataMode = "keep" | "clear" | "title_only";
export const METADATA_MODES: readonly MetadataMode[] = ["keep", "clear", "title_only"];

/**
 * Pièces jointes de la source (polices ASS, jaquette) :
 *  - `remove` : non reprises (comportement historique : aucun `-map` de pièce jointe) ;
 *  - `keep`   : reprises (`-map 0:t?`) — ignoré en MP4, qui ne supporte pas les pièces jointes.
 */
export type AttachmentsMode = "keep" | "remove";
export const ATTACHMENTS_MODES: readonly AttachmentsMode[] = ["keep", "remove"];

// ─── Piste de sous-titres externe ────────────────────────────────────────────

export interface ExternalSubtitleTrack {
  path: string;       // chemin absolu vers le .srt / .ass
  language: string;   // code ISO-639-2 (ex: "fre", "eng")
  title?: string;     // label affiché dans le MKV
  codec: "subrip" | "ass"; // détecté depuis l'extension
  /** Décalage de synchronisation en ms (positif = plus tard). Absent / 0 = aucun (`-itsoffset`). */
  offset_ms?: number;
  /** Étoile et drapeau posés à la main ; absents = règle automatique. Un seul « par défaut » par fichier. */
  default?: boolean;
  forced?: boolean;
}

/** Passage RETIRÉ de la vidéo (Studio › Couper), en ms sur la ligne de temps de la source (fin exclue). */
export interface CutRange {
  start_ms: number;
  end_ms: number;
}

/** Piste audio externe (Studio › Ajouter) intégrée à la sortie après les pistes audio de la source. */
export interface ExternalAudioTrack {
  path: string;
  /** Code ISO-639-2 (« jpn », « fre ») ; « und » si inconnu. */
  language: string;
  title?: string;
  /** Codec lu à l'ajout (« aac », « flac »…) ; vide = inconnu (ré-encodé). */
  codec?: string;
  /** Décalage de synchronisation en ms (positif = plus tard). */
  offset_ms?: number;
}

export type SubExtractFormat = "srt" | "ass";
export type SubExtractNaming = "source" | "cleaned";
export type SubExtractPathMode = "source" | "downloads" | "custom";

/**
 * Que faire quand le fichier de sortie existe déjà :
 * ignorer (défaut, rien n'est écrasé), écraser, ou numéroter (`nom (1).mkv`).
 * Envoyé au backend à côté des jobs (pas dans le job : le contrat reste inchangé).
 */
export type OutputExistsPolicy = "skip" | "overwrite" | "number";

export const OUTPUT_EXISTS_POLICIES: readonly OutputExistsPolicy[] = ["skip", "overwrite", "number"];

export interface EncodeJob {
  job_id: string;
  input_path: string;
  output_path: string;
  audio_langs: string[];
  sub_langs: string[];
  audio_overrides: Record<string, string>;
  sub_overrides: Record<string, string>;
  streams: StreamInfo[];
  /**
   * Map stream_index (string) → { action, targetCodec }
   * Résolu dans encoding.store avant envoi au backend.
   */
  stream_audio_rules: Record<string, { action: "copy" | "reencode"; targetCodec: AudioCodec }>;
  /**
   * Map stream_index (string) → { action, targetCodec }
   * Résolu dans encoding.store avant envoi au backend.
   */
  stream_subtitle_rules: Record<string, { action: "copy" | "convert"; targetCodec: SubtitleTargetCodec }>;
  duration_secs: number;
  /** Source déjà compacte (HEVC / AV1 à faible débit) : son résultat ne sert d'estimation qu'à ses semblables. */
  source_compact?: boolean;
  fps: number;
  crf: number;
  preset: string;
  video_mode: VideoMode;
  /** Codec cible du réencodage (« hevc » par défaut) ; sans objet en mode copie. */
  video_codec: VideoCodec;
  audio_bitrate: number;
  spatial_aq: boolean;
  temporal_aq: boolean;
  aq_strength: number;
  multipass: MultipassMode;
  container: ContainerFormat;
    /** Métadonnées couleur brutes ffprobe (miroir de `EncodeJob` côté Rust) ; "" si inconnues. */
  color_primaries: string;
  color_transfer: string;
  color_space: string;
  hdr_tag: string;
  /** Préserve les métadonnées Dolby Vision via -dolbyvision_profile / -strict experimental */
  preserve_dv: boolean;
  /** Pistes de sous-titres externes (.srt/.ass) à intégrer dans la sortie FFmpeg */
  external_subs: ExternalSubtitleTrack[];
  /** Passages retirés (Studio › Couper) ; absent = fichier entier. Oblige à ré-encoder vidéo et audio. */
  cuts?: CutRange[];
  /** Pistes audio externes (Studio › Ajouter) ; absent = aucune. */
  external_audios?: ExternalAudioTrack[];
  /**
   * Piste de sous-titres marquée « par défaut » dans la sortie (lue directement par les lecteurs).
   * "" = ne rien changer · "__none__" = aucune · "fre", "eng"… = première piste de cette langue.
   */
  default_sub_lang: string;
  /** Type de contenu détecté pour ce fichier (choix de la langue audio par défaut). */
  media_kind: MediaKind;
  /** Règles de la piste audio « par défaut » de la sortie (voir `defaultAudio.ts`). */
  default_audio: DefaultAudioRules;
  /** Titre du fichier de sortie : conservé / vidé / nom nettoyé (voir `TitleMode`). */
  title_mode: TitleMode;
  /** Nom nettoyé (sans extension), écrit comme titre quand `title_mode === "cleaned"`. */
  cleaned_title: string;
  /** Mention « encodeur » de la sortie (voir `EncoderTagMode`). */
  encoder_tag: EncoderTagMode;
  /** Titres des pistes audio : conservés / effacés / normalisés (voir `TrackTitleMode`). */
  track_title_mode: TrackTitleMode;
  /** Chapitres : conservés / supprimés (voir `ChaptersMode`). */
  chapters_mode: ChaptersMode;
  /**
   * Chapitres édités à la main (renommés, supprimés, générés) : remplacent ceux de la source.
   * `null` = chapitres de la source selon `chapters_mode` ; `[]` = aucun chapitre.
   * Ignoré par le back quand `chapters_mode === "remove"`.
   */
  custom_chapters: ChapterInfo[] | null;
  /** Tags globaux : conservés / effacés / titre seul (voir `MetadataMode`). */
  metadata_mode: MetadataMode;
  /** Titre global de la source (`format_tags.title`), réécrit quand `metadata_mode === "title_only"`. */
  source_title: string;
  /** Pièces jointes : conservées / supprimées (voir `AttachmentsMode`). */
  attachments_mode: AttachmentsMode;
  /** Corrections manuelles par piste (clé = index du flux source) — voir `TrackEdit`. */
  track_edits: Record<string, TrackEdit>;
  /** Ordre de sortie des pistes audio (index de flux source) ; [] = ordre de la source. */
  audio_order: number[];
  /** Ordre de sortie des sous-titres internes ; [] = ordre de la source. */
  sub_order: number[];
  /** Vérification post-encodage du fichier produit. `false` (défaut) = comportement historique. */
  verify_enabled: boolean;
  /** Tolérance d'écart de durée en secondes. La tolérance effective est la plus large des deux. */
  verify_duration_tol_secs: number;
  /** Tolérance d'écart de durée en % de la durée source. */
  verify_duration_tol_pct: number;
  /** Réglage par critère de vérification (id -> off | warning | failed). Absent = comportement d'origine. */
  verify_check_overrides: VerifyCheckOverrides;
  /** Garde-fou « sortie ≥ source ». `"keep"` (défaut) = la vidéo d'origine est gardée. */
  size_guard_mode: SizeGuardMode;
  /** Action sur la SOURCE une fois la sortie vérifiée OK. `"keep"` (défaut) = comportement historique. */
  source_action: SourceAction;
  /** Dossier de déplacement (`source_action === "move"`) : relatif = à côté de la source, absolu = tel quel, vide = `_originals`. */
  source_move_dir: string;
  /** Tri du fichier ENCODÉ dans une bibliothèque. Désactivé par défaut = la sortie reste dans le dossier de sortie. */
  library_sort: LibrarySortJob;
  /** Score de qualité calculé après l'encodage : `"none"` (défaut) | `"vmaf"` | `"ssim"`. */
  quality_metric: QualityMetric;
  /** Seuil du score de qualité (VMAF 0–100, SSIM 0–1). `0` = seuil par défaut de la métrique (VMAF ≥ 93, SSIM ≥ 0,98). */
  quality_threshold: number;
  /** Réaction à un score sous le seuil : `"off"` (défaut) | `"warn"` | `"fail"`. */
  quality_threshold_mode: QualityThresholdMode;
  /** Contrôle du volume de chaque piste audio de sortie (muette, écrêtage). `false` (défaut) = aucun contrôle. */
  audio_check_enabled: boolean;
  /** Style appliqué aux sous-titres SRT (sortie MKV). Absent = pistes laissées telles quelles. */
  subtitle_style?: import("../subtitles/subtitleStyle").SubtitleStyle;
  /** La sortie existante est l'ancienne copie de ce fichier : la remplacer quelle que soit la politique du lot. */
  replace_output?: boolean;
  /** Nom de sortie (sans extension) si la vidéo d'origine est gardée : le codec du nom change. Absent = même nom. */
  copy_output_name?: string;
}

export interface ProgressEvent {
  /** Job en cours (seul repère sûr du fichier : `file_index` est un rang dans le lot). */
  job_id?: string;
  file_index: number;
  file_total: number;
  file_name: string;
  percent: number;
  speed: number;
  remaining_file: number;
  remaining_total: number;
  /** Octets déjà écrits dans la sortie ; absent / null = pas encore annoncés. */
  encoded_bytes?: number | null;
}

// ─── Vérification post-encodage ──────────────────────────────────────────────

/** Résultat d'un critère ou d'un fichier : OK / avertissement / échec. */
export type VerifyStatus = "ok" | "warning" | "failed";
export const VERIFY_STATUSES: readonly VerifyStatus[] = ["ok", "warning", "failed"];

/** Réglage utilisateur d'un critère : ignoré, plafonné à l'avertissement, ou élevé à l'échec. Absent = défaut. */
export type VerifyCheckOverride = "off" | "warning" | "failed";
export type VerifyCheckOverrides = Partial<Record<VerifyCheckId, VerifyCheckOverride>>;

export type VerifyCheckId =
  | "probe"
  | "duration"
  | "video_tracks"
  | "audio_tracks"
  | "subtitle_tracks"
  | "video_codec"
  | "video_pixfmt"
  | "video_resolution"
  | "video_fps"
  | "hdr"
  | "dolby_vision"
  | "video_bitrate"
  | "audio_languages"
  | "sub_languages"
  | "audio_default"
  | "sub_default"
  | "track_titles"
  | "title"
  | "chapters"
  | "av_sync"
  | "audio_levels"
  | "quality";

/** Un critère vérifié (miroir de `VerifyCheck` côté Rust). */
export interface VerifyCheck {
  id: VerifyCheckId;
  status: VerifyStatus;
  /** Valeur attendue, déjà formatée pour l'affichage. */
  expected: string;
  /** Valeur constatée dans le fichier produit. */
  actual: string;
  /** Explication lisible. */
  message: string;
}

/** Rapport d'un fichier : `status` = pire des critères (miroir de `VerifyReport`). */
export interface VerifyReport {
  status: VerifyStatus;
  checks: VerifyCheck[];
}

// ─── Garde-fou taille de sortie ──────────────────────────────────────────────

/** off = rien · warn = garde la sortie et avertit · discard = supprime la sortie (jamais la source). */
export type SizeGuardMode = "keep" | "warn" | "discard" | "off";
export const SIZE_GUARD_MODES: readonly SizeGuardMode[] = ["keep", "warn", "discard", "off"];

/** Le garde-fou s'est déclenché pour un fichier (miroir de `SizeGuardHit` côté Rust). */
export interface SizeGuardHit {
  /** true = sortie supprimée (fichier « ignoré ») ; false = sortie conservée avec avertissement. */
  discarded: boolean;
  /** true = la sortie contient la vidéo d'origine, copiée sans perte à la place de l'encodage. */
  video_kept?: boolean;
  original_mb: number;
  /** Taille de l'encodage, même s'il a été abandonné (`video_kept`). */
  encoded_mb: number;
}

// ─── Action sur la source (après vérification OK) ────────────────────────────

/** keep = rien · move = déplace vers un dossier · trash = corbeille Windows. */
export type SourceAction = "keep" | "move" | "trash";
export const SOURCE_ACTIONS: readonly SourceAction[] = ["keep", "move", "trash"];

/** Métrique de qualité post-encodage (comparaison sortie / source). `"none"` = désactivée. */
export type QualityMetric = "none" | "vmaf" | "ssim";
/** Métrique effectivement rapportée dans un résultat (jamais `"none"` : pas de score = champ absent). */
export type ScoredQualityMetric = Exclude<QualityMetric, "none">;
export const QUALITY_METRICS: readonly QualityMetric[] = ["none", "vmaf", "ssim"];
export const DEFAULT_QUALITY_METRIC: QualityMetric = "none";

/** Réaction à un score sous le seuil : off = score affiché seulement · warn = avertissement · fail = échec. */
export type QualityThresholdMode = "off" | "warn" | "fail";
export const QUALITY_THRESHOLD_MODES: readonly QualityThresholdMode[] = ["off", "warn", "fail"];
export const DEFAULT_QUALITY_THRESHOLD_MODE: QualityThresholdMode = "off";

/** moved / trashed = faite · kept = volontairement non faite (vérification pas OK…) · failed = tentée, impossible. */
export type SourceActionOutcome = "moved" | "trashed" | "kept" | "failed";

/** Ce qu'est devenue la source d'un fichier (miroir de `SourceActionResult` côté Rust). */
export interface SourceActionResult {
  action: "move" | "trash";
  outcome: SourceActionOutcome;
  /** Chemin final après un déplacement ; absent sinon. */
  target?: string;
  /** Phrase lisible (français), prête pour le journal et la notification. */
  message: string;
}

// ─── Tri du fichier encodé en bibliothèque ───────────────────────────────────
// Miroir de `services::library_sort` (Rust) : mêmes clés, mêmes valeurs, mêmes défauts.
// Forme vérifiée par `shared/encode_job_contract.json` des deux côtés.

/**
 * Type de contenu INTÉGRÉ : les 5 `ProfileKey` (film, série, animé, film / série d'animation). Non supprimables, non
 * renommables. Reste volontairement limité à ces 5 valeurs : `Record<LibraryProfile, …>` (étiquettes, modèles,
 * exemples) et la détection (`contentProfiles.ts`) en dépendent. Les types personnalisés s'y ajoutent via
 * `LibraryTypeRef` (voir plus bas), jamais en l'élargissant.
 */
export type LibraryProfile = MediaKind | "animation_movie" | "animation_series";

/**
 * Id STABLE d'un type personnalisé : `ct_` + 8 à 32 caractères `[a-z0-9]`. Généré une fois à la création, jamais
 * dérivé du nom (renommer ne change pas l'id) et jamais réutilisé. Ne peut pas entrer en collision avec un
 * `LibraryProfile` (aucun n'a ce préfixe). Garde de type : `isLibraryCustomTypeId`.
 */
export type LibraryCustomTypeId = `ct_${string}`;

/** Référence à un type de la bibliothèque : un type intégré (sa clé) ou un type personnalisé (son id stable). */
export type LibraryTypeRef = LibraryProfile | LibraryCustomTypeId;

/** Champ du fichier examiné par une règle de rattachement (données toujours disponibles, sans base distante). */
export type LibraryAttachmentField = "title" | "filename" | "path";
export const LIBRARY_ATTACHMENT_FIELDS: readonly LibraryAttachmentField[] = ["title", "filename", "path"];

/** Comparaison d'une règle de rattachement (insensible à la casse). */
export type LibraryAttachmentOp = "contains" | "equals" | "starts_with" | "ends_with";
export const LIBRARY_ATTACHMENT_OPS: readonly LibraryAttachmentOp[] = ["contains", "equals", "starts_with", "ends_with"];

/**
 * Règle de rattachement d'un type personnalisé : « `field` `op` `value` ». Un fichier est rattaché au type dès
 * qu'UNE de ses règles est satisfaite (OU) ; sans règle, le type n'est attribué qu'à la main. Phase 1 : forme et
 * assainissement seulement — l'évaluation (détection) arrive en phase 2.
 */
export interface LibraryAttachmentRule {
  field: LibraryAttachmentField;
  op: LibraryAttachmentOp;
  /** Texte comparé, jamais vide (les règles à valeur vide sont écartées). 200 caractères max. */
  value: string;
  /**
   * Restreint la règle aux fichiers que la détection range DÉJÀ dans ce type intégré (ex. « série » + `path` contient
   * `Documentaires`). Absent = aucun filtre.
   */
  base?: LibraryProfile;
}

/** Règle d'un type de contenu. */
export interface LibraryRule {
  /** `false` = les fichiers de ce type ne sont pas triés. */
  enabled: boolean;
  /** Racine propre à ce type (absolue). Vide = racine globale. */
  root: string;
  /** Modèle de dossier relatif à la racine. Jetons : `{title}` `{year}` `{season}` `{season_n}` `{kind}`. */
  template: string;
}

/**
 * Type de contenu PERSONNALISÉ (créé par l'utilisateur). Même règle que les types intégrés (`enabled`, `root`,
 * `template`), plus une identité et des règles de rattachement. Dans `template`, le jeton `{kind}` vaut `name`.
 */
export interface LibraryCustomType extends LibraryRule {
  /** Id stable (voir `LibraryCustomTypeId`). */
  id: LibraryCustomTypeId;
  /** Nom affiché, unique (casse ignorée, y compris face aux 5 types intégrés), non vide, 40 caractères max. */
  name: string;
  /** Règles de rattachement optionnelles (liste vide = attribution manuelle uniquement). 20 règles max. */
  rules: LibraryAttachmentRule[];
}

/** Saison introuvable avec `{season}` dans le modèle : omettre le dossier · « Saison 1 » · ne pas trier. */
export type NoSeasonPolicy = "omit" | "season1" | "skip";
export const NO_SEASON_POLICIES: readonly NoSeasonPolicy[] = ["omit", "season1", "skip"];

/**
 * Validation avant de déplacer : « before » = tableau « fichier → destination » au lancement du lot (case décochée =
 * le fichier reste dans le dossier de sortie, pour ce lot) · « after » = tout est encodé, le tableau s'ouvre en fin de
 * lot et rien ne bouge avant validation · « off » = pas de validation, un récapitulatif des déplacements s'ouvre en fin de lot.
 */
export type LibraryReviewMode = "before" | "after" | "off";
export const LIBRARY_REVIEW_MODES: readonly LibraryReviewMode[] = ["before", "after", "off"];

/** Fichier déjà présent à destination : numéroter · ne pas trier (jamais d'écrasement). */
export type LibraryExistsPolicy = "number" | "skip";
export const LIBRARY_EXISTS_POLICIES: readonly LibraryExistsPolicy[] = ["number", "skip"];

/** Réglages globaux du tri (Paramètres › Bibliothèque). Désactivé par défaut. */
export interface LibrarySortConfig {
  enabled: boolean;
  /** Racine de la bibliothèque (chemin absolu). */
  root: string;
  movie: LibraryRule;
  series: LibraryRule;
  anime: LibraryRule;
  animation_movie: LibraryRule;
  animation_series: LibraryRule;
  /**
   * Types personnalisés, dans l'ordre d'affichage (après les 5 intégrés). Absent des configs d'avant cette
   * fonctionnalité (→ `[]` au chargement, voir `migrateLibrarySortConfig`). 50 types max.
   */
  custom_types: LibraryCustomType[];
  no_season: NoSeasonPolicy;
  if_exists: LibraryExistsPolicy;
  /** Vérification activée : ne trier que si son rapport est OK (l'avertissement retient le fichier). */
  only_if_verified: boolean;
  /** Origine du titre / de l'année du dossier (mêmes valeurs que le nommage). */
  title_source: TitleSource;
  /** Réutiliser un dossier de titre déjà présent dont le nom n'en diffère que par casse / accents / ponctuation / année entre parenthèses. */
  merge_variants: boolean;
  /** Moment de la validation des déplacements (voir `LibraryReviewMode`). */
  review: LibraryReviewMode;
}

/** Surcharge par fichier (onglet Sortie) : règles globales · jamais trié · dossier imposé. */
export type LibraryFileMode = "auto" | "off" | "custom";
export const LIBRARY_FILE_MODES: readonly LibraryFileMode[] = ["auto", "off", "custom"];

/** Ce que reçoit Rust pour trier UN fichier. */
export interface LibrarySortJob {
  config: LibrarySortConfig;
  /** Type effectif : un des 5 types intégrés, ou l'id (`ct_…`) d'un type personnalisé de `config.custom_types`. */
  profile: LibraryTypeRef;
  title: string;
  year: string;
  /** `S02E05`, `S01E01-E02`, `E1180`… ; vide = film. */
  season_episode: string;
  file_mode: LibraryFileMode;
  custom_dir: string;
  /** Nom de sortie modifié à la main : Rust en tire le dossier de ce qui a changé. Absent = jamais renommé. */
  renamed_to?: string;
}

/**
 * moved = rangé · kept = volontairement non fait · failed = tenté, impossible (la sortie reste en place) ·
 * pending = en attente de la validation de fin de lot (rien n'a bougé).
 */
export type LibrarySortOutcome = "moved" | "kept" | "failed" | "pending";

export interface LibrarySortResult {
  outcome: LibrarySortOutcome;
  /** Dossier de destination (rangé, déjà en place, ou prévu pour « pending »). */
  dir?: string;
  /** Chemin final après un déplacement ; absent sinon. */
  target?: string;
  message: string;
}

/** Aperçu d'un rangement (commande `preview_library_path`). */
export interface LibraryPreview {
  status: "off" | "ok" | "kept";
  dir?: string;
  path?: string;
  reason?: string;
}

export interface FileResult {
  job_id: string;
  /** Chemin de la SOURCE (`input_path` côté Rust), pas de la sortie. */
  path: string;
  /** Chemin réel du fichier encodé (après renommage « numéroter ») ; absent des anciennes sessions. */
  output_path?: string;
  name: string;
  status: "ok" | "error" | "cancelled" | "skipped";
  original_mb: number;
  encoded_mb: number;
  duration_secs: number;
  /** Durée réelle de l'encodage FFmpeg en secondes horloge. */
  encode_secs: number;
  error_msg?: string;
  /** Vérification post-encodage ; absent = désactivée ou fichier non encodé (pas de badge). */
  verify?: VerifyReport;
  /** Garde-fou taille déclenché ; absent = non déclenché (ou désactivé). */
  size_guard?: SizeGuardHit;
  /** Action sur la source ; absent = aucune action configurée (défaut), vérification désactivée ou fichier non encodé. */
  source_action?: SourceActionResult;
  /** Rangement du fichier encodé en bibliothèque ; absent = tri désactivé ou fichier non encodé. */
  library_sort?: LibrarySortResult;
  /** Métrique du score ci-dessous (`"vmaf"` | `"ssim"`) ; absent = calcul non demandé (défaut). */
  quality_metric?: ScoredQualityMetric;
  /** Score obtenu (VMAF 0–100, SSIM 0–1) ; absent = non demandé, non calculable ou en échec. */
  quality_score?: number;
}

export interface EncodeSummary {
  files: FileResult[];
  total_original_mb: number;
  total_encoded_mb: number;
  total_secs: number;
  /** Métrique de la session et score MOYEN des fichiers notés ; absents si aucun score. */
  quality_metric?: ScoredQualityMetric;
  quality_score?: number;
  /** Machine pendant le lot ; absent des bilans enregistrés avant son ajout. */
  machine?: MachineSummary;
}

/** Machine pendant un lot, pauses exclues (miroir de `MachineSummary`, models.rs). `null` = valeur illisible. */
export interface MachineSummary {
  cpu_temp_avg_c: number | null;
  cpu_temp_max_c: number | null;
  cpu_load_avg_pct: number | null;
  gpu_temp_avg_c: number | null;
  gpu_temp_max_c: number | null;
  gpu_load_avg_pct: number | null;
  encoder_load_avg_pct: number | null;
}

export interface CleanedName {
  title: string;
  year: string;
  season_episode: string;
  edition: string;
  resolution: string;
  source: string;
  hdr: string;
  provider: string;
  audio_tags: string;
  suggested: string;
}

export interface AppFile {
  path: string;
  filename: string;
  size_mb: number;
  duration_secs: number;
  fps: number;
  audio_langs: string[];
  sub_langs: string[];
  streams: StreamInfo[];
  status:
    | "pending"
    | "analysing"
    | "ready"
    | "queued"
    | "encoding"
    | "done"
    | "skipped"
    | "error"
    | "cancelled";
  output_name: string;
  output_ext: string;
  result?: FileResult;
  /**
   * Sortie stderr FFmpeg brute (dernières lignes) quand l'encodage a échoué.
   * Défini (même vide) = échec d'encodage rejouable ; absent pour une erreur d'analyse.
   */
  error_msg?: string;
  /** Fichier illisible à l'ajout : message brut de l'analyse (ffprobe). Aucun encodage n'a été tenté, donc pas d'`error_msg`. */
  analysis_error?: string;
  /** Raison d'un fichier ignoré sans erreur (ex. sortie déjà existante). */
  skip_reason?: string;
  /** Encodé en copie vidéo (remux) : un gain proche de 0 % est normal, pas un bug. */
  video_copy?: boolean;
  cleaned?: CleanedName;
  sub_extract_status: "none" | "extracting" | "paused" | "done" | "error";
  sub_extract_error?: string;
  hdr_format?: string;
  color_primaries?: string;
  color_transfer?: string;
  color_space?: string;
  container?: string;
  bit_rate?: number | null;
  stream_extras?: StreamExtra[];
  dolby_vision?: DolbyVisionInfo | null;
  format_tags?: Record<string, string>;
  chapters?: ChapterInfo[];
  /**
   * Chapitres édités à la main (voir `chapterEdits.ts`) : remplacent `chapters` à l'encodage.
   * Absent = chapitres de la source ; `[]` = tous supprimés. Persisté avec la session.
   */
  custom_chapters?: ChapterInfo[] | null;
  /** Pistes de sous-titres externes associées à ce fichier avant encodage */
  external_subs: ExternalSubtitleTrack[];
  /** Passages retirés de la vidéo (Studio › Couper). Absent / vide = fichier entier. Persisté avec la session. */
  cuts?: CutRange[];
  /** Pistes audio externes ajoutées depuis le Studio. Persisté avec la session. */
  external_audios?: ExternalAudioTrack[];
  /**
   * Préréglage d'encodage propre à ce fichier (id d'un `EncodePreset`).
   * Absent / null = réglages globaux. Persisté avec la session.
   */
  preset_id?: string | null;
  /**
   * Dossier de sortie propre à ce fichier (onglet Sortie). Absent = dossier de sortie global.
   * Ne change que le dossier : le nom et l'extension de sortie restent ceux du fichier. Persisté avec la session.
   */
  output_dir?: string | null;
  /**
   * Tri en bibliothèque propre à ce fichier (onglet Sortie). Absent / « auto » = règles globales
   * (Paramètres › Bibliothèque) ; « off » = jamais trié ; « custom » = rangé dans `library_dir`. Persisté avec la session.
   */
  library_mode?: LibraryFileMode | null;
  /** Dossier imposé quand `library_mode === "custom"` (chemin absolu). */
  library_dir?: string | null;
  /**
   * Type de bibliothèque affecté À LA MAIN à ce fichier (onglet Sortie) : l'id d'un type personnalisé.
   * Absent = détection normale (règles des types personnalisés, puis détection intégrée). Un id qui ne désigne plus un type
   * existant et activé est ignoré sans erreur (voir `resolveLibraryType`). Persisté avec la session.
   */
  library_type?: LibraryCustomTypeId | null;
  /**
   * Vrai quand `preset_id` a été attribué par les règles automatiques (et non choisi à la main) :
   * il est alors recalculé si le type de contenu du fichier est corrigé. Absent = choix manuel.
   */
  preset_auto?: boolean;
  /**
   * CQ propre à ce fichier, posé par « Ré-encoder » dans le rapport de vérification : prime sur le
   * CQ du préréglage / des réglages globaux, uniquement pour ce fichier. Absent = aucun.
   */
  crf_override?: number;
  /**
   * Ancienne copie à remplacer (chemin), posée par un ré-encodage et gardée s'il est annulé ou échoue : « Relancer »
   * reprend le même choix. Sans effet si le fichier sort désormais ailleurs. Effacée une fois le fichier encodé.
   */
  replaces_output?: string;
  /**
   * Paramètres d'encodage propres à ce fichier (fenêtre « Paramètres d'encodage ») : copie COMPLÈTE, qui remplace celle du
   * préréglage partout (« Personnalisé »). `preset_id` reste l'origine : règles de pistes, « Revenir au préréglage ».
   * Choisir un préréglage les efface. Absent = préréglage ou réglages globaux. Persisté avec la session.
   */
  encode_settings?: EncodeSettings | null;
  /**
   * Type de contenu forcé par l'utilisateur (clic droit › Type de contenu) quand la détection
   * automatique se trompe. Absent / null = détection automatique. Persisté avec la session.
   */
  content_kind_override?: MediaKind | null;
  /**
   * Animation (hors animé japonais) forcée par l'utilisateur : true = animation, false = prise de vue
   * réelle. Absent / null = détection automatique. Ne sert qu'au choix du profil de préréglage.
   * Persisté avec la session.
   */
  animation_override?: boolean | null;
  /**
   * « Vidéo personnelle » choisie (true) ou écartée (false) par l'utilisateur. Absent / null = reconnue au nom du fichier
   * (voir personalVideo.ts). Une vidéo personnelle garde son nom d'origine. Persisté avec la session.
   */
  personal?: boolean | null;
  /**
   * Verdict de la base de métadonnées (phase 2), posé quand la recherche aboutit. Absent = pas
   * (encore) de verdict : l'heuristique décide. Stocké ici, jamais recalculé : les détecteurs
   * synchrones le lisent via `KindInput.remote`.
   */
  remote_kind?: RemoteKindResult;
  /**
   * Issue de la recherche distante quand elle n'a PAS produit de verdict exploitable : `"unreachable"`
   * (base injoignable, clé refusée, délai dépassé) → l'heuristique décide et on ne relance pas avant une
   * nouvelle analyse. `"resolved"` accompagne `remote_kind`. Jamais `pending` / `disabled` ici (états
   * transitoires, tenus en mémoire par le store). Persisté avec la session.
   */
  remote_state?: LookupState;
  /**
   * Vrai quand l'utilisateur a validé un nom de sortie à la main (renommage en ligne ou fenêtre « Renommer »).
   * Un verdict distant tardif ne le recalcule alors jamais. Retiré quand le nom est recalculé par les réglages.
   * Absent = nom calculé. Persisté avec la session.
   */
  output_name_edited?: boolean;
}

export interface SubExtractProgress {
  file_index: number;
  file_total: number;
  file_name: string;
  percent: number;
}

// ─── Format Saison/Épisode ───────────────────────────────────────────────────

export type SeasonEpisodeFormat = "S01E01" | "S1E01" | "S1 E01" | "1x01";

/**
 * Format appliqué quand AUCUNE saison n'est détectée dans le nom source
 * (ex : "One Piece EP1180 …" → épisode absolu, sans saison). Indépendant
 * du format S/E classique ci-dessus : ne concerne que les fichiers où
 * l'extraction n'a produit qu'un numéro d'épisode ("E1180"), jamais les
 * fichiers avec une saison détectée.
 */
export type EpisodeOnlyFormat = "EP1180" | "EP 1180" | "EP.1180" | "EP-1180";

// ─── Tag IDs & Options de nommage ────────────────────────────────────────────

export type TagId =
  | "title"
  | "year"
  | "tmdbid"
  | "se"
  | "edition"
  | "audio"
  | "resolution"
  | "provider"
  | "source"
  | "hdr"
  | "codec"
  | "bitdepth"
  | "audioCodec"
  | "team"
  | "japver";

// ─── Template de nommage libre ───────────────────────────────────────────────

export type MediaKind = "movie" | "series" | "anime";

// ─── Détection du type de contenu par base distante (phase 2) ────────────────
// Miroir de `models.rs` ; forme vérifiée par `shared/remote_kind_contract.json` des deux côtés.
// `MediaKind` n'est volontairement PAS étendu : `ProfileKey` porte déjà la nuance « animation ».

/** D'où vient le type de contenu retenu pour un fichier. */
export type DetectionSource = "override" | "remote" | "heuristic";

/** État de la recherche distante pour un fichier. */
export type LookupState = "disabled" | "pending" | "resolved" | "unreachable";

/** Fiabilité de la correspondance fichier ↔ œuvre (calculée côté Rust). */
export type RemoteConfidence = "exact" | "close" | "ambiguous" | "none";

/** Type d'œuvre côté base de métadonnées. */
export type RemoteMediaType = "movie" | "tv";

/**
 * Verdict de la base pour un fichier. Rust calcule le matching et la confiance ; la décision
 * (priorité, ±4, veto) est prise côté TS. `ambiguous` : champs = meilleur candidat, à ignorer
 * pour décider. `none` : champs vides.
 */
export interface RemoteKindResult {
  /** Base interrogée (`tmdb` en v1). */
  provider: string;
  provider_id: number | null;
  media_type: RemoteMediaType | null;
  /** Titre de l'œuvre reconnue (vide si aucune). */
  title: string;
  year: number | null;
  /** Genre « Animation » présent chez le fournisseur. */
  is_animation: boolean;
  /** ISO 639-1 (`ja`, `en`…). */
  original_language: string | null;
  /** ISO 3166-1 (`JP`, `US`…) ; vide si inconnu. */
  origin_country: string[];
  confidence: RemoteConfidence;
  /** Servi par le cache SQLite, sans requête réseau. */
  from_cache: boolean;
  /** ISO-8601 UTC de la requête d'origine ; null si jamais interrogé. */
  fetched_at: string | null;
  /** Entrée de cache expirée, servie faute de réseau. */
  stale: boolean;
}

/** État + verdict éventuel (null pour `disabled`, `pending`, `unreachable`). */
export interface KindLookup {
  state: LookupState;
  remote: RemoteKindResult | null;
}

/** Un template textuel par type de média. Ex : "{title} {year} {resolution} {codec} {team}" */
export type NamingTemplate = Record<MediaKind, string>;

export type ResolutionCase  = "upper" | "lower";
/** `title_small` : comme `title`, mais les petits mots (de, la, et, of, the…) restent en minuscules hors début. */
export type TitleCaseMode   = "original" | "upper" | "lower" | "title" | "title_small";
/** D'où viennent le titre et l'année du nom de sortie : du nom source ou du verdict TMDB. */
export type TitleSource     = "file" | "tmdb_exact" | "tmdb_close";

/** Ce que le verdict TMDB apporte au nom (voir `tmdbNaming.ts`). `title: null` = garder le titre du fichier. */
export interface TmdbNaming {
  title: string | null;
  year: number | null;
  id: number | null;
  mediaType: "movie" | "tv" | null;
}
export type CodecFormat     = "H265" | "H.265" | "HEVC";
/** Tag codec réellement inséré dans le nom : variante HEVC choisie, ou son équivalent H.264. */
export type CodecTag        = CodecFormat | "H264" | "H.264" | "AVC";
export type SourceCase      = "original" | "upper" | "lower";
export type WebSourceFormat = "WEB-DL" | "WEBDL" | "Web-DL";
export type DcpSourceFormat = "DCP" | "dcp" | "DCPRip" | "DCP-Rip";
export type TagSeparator    = " " | "." | "_" | "-";
export type ProviderCase = "original" | "upper" | "lower" | "hidden";
export type YearFormat      = "parentheses" | "plain" | "brackets";
/** Écriture du tag de profondeur : « 10bit », « 10-bit » ou « 10Bit ». */
export type BitDepthFormat  = "10bit" | "10-bit" | "10Bit";
/** Codecs audio Dolby : noms de codec (AC3, EAC3) ou noms commerciaux courts (DD, DDP). */
export type AudioCodecStyle = "codec" | "dolby";

export interface NamingOptions {
  disabledTags?:    Set<TagId>;
  resolutionCase?:  ResolutionCase;
  titleCase?:       TitleCaseMode;
  /** Apport TMDB (titre / année / identifiant) pour CE fichier ; `null` = rien. */
  tmdb?:            TmdbNaming | null;
  /** Mode « tags » : insère `{tmdb-ID}` dans le nom. Le template libre l'insère dès que `{tmdbid}` y figure. */
  tmdbIdInName?:    boolean;
  /** Nom source sans année : celle de la fiche TMDB (exacte ou proche) la complète. Absent = activé. */
  tmdbYearFallback?: boolean;
  codecFormat?:     CodecTag;
  sourceCase?:      SourceCase;
  yearFormat?:      YearFormat;
  webSourceFormat?: WebSourceFormat;
  dcpSourceFormat?: DcpSourceFormat;
  tagSeparator?:    TagSeparator;
  providerCase?:    ProviderCase;
  keepJapaneseVer?: boolean;
  /** Retire les accents du nom final (Pokémon → Pokemon, œ → oe). */
  stripAccents?:    boolean;
  bitDepthFormat?:  BitDepthFormat;
  audioCodecStyle?: AudioCodecStyle;
  /** "copy" → pas de tag bitdepth (la profondeur réelle du flux source est inconnue). */
  videoMode?:       VideoMode;
  /** Codec du réencodage : en H.264, le tag codec devient « H264 » et le tag « 10bit » disparaît (8 bits). */
  videoCodec?:      VideoCodec;
  /** Mapping des tags de langue (VF/VFQ/VOSTFR…). Défaut : mapping intégré. */
  langTagMapping?:  LangTagMapping;
  /** Format des épisodes sans saison détectée (ex: "EP1180"). Voir `EpisodeOnlyFormat`. */
  episodeFormat?:   EpisodeOnlyFormat;
}

// ─── Préréglage d'encodage ────────────────────────────────────────────────────

export interface EncodePreset {
  id:              string;
  label:           string;
  crf:             number;
  preset:          string;
  videoMode:       VideoMode;
  /** Codec vidéo (HEVC / H.264). Optionnel pour compat. ascendante : absent = HEVC. */
  videoCodec?:     VideoCodec;
  /** Règles audio par codec source embarquées dans le préréglage. */
  audioCodecRules: AudioCodecRules;
  audioBitrate:    number;
  spatialAq:       boolean;
  temporalAq:      boolean;
  aqStrength:      number;
  multipass:       MultipassMode;
  /**
   * Préserver la couche Dolby Vision au réencodage NVENC. Optionnel pour compat. ascendante
   * (absent = le réglage global en cours n'est pas touché).
   */
  preserveDv?:     boolean;
  /** Conteneur de sortie. Optionnel pour compat. ascendante (défaut : conservé tel quel). */
  container?:      ContainerFormat;
  /**
   * Métadonnées de sortie embarquées dans le préréglage (les deux vont ensemble).
   * Absents = les réglages globaux s'appliquent (Encodage › Préréglages d'encodage › Conteneur).
   */
  titleMode?:      TitleMode;
  encoderTag?:     EncoderTagMode;
  /** Titres des pistes audio et chapitres : mémorisés avec les deux ci-dessus (« Métadonnées de sortie »). */
  trackTitleMode?: TrackTitleMode;
  chaptersMode?:   ChaptersMode;
  /** Tags globaux et pièces jointes : mémorisés avec les réglages ci-dessus. */
  metadataMode?:    MetadataMode;
  attachmentsMode?: AttachmentsMode;
  /**
   * Langues audio/sous-titres à conserver par défaut quand ce préréglage est
   * appliqué — permet un préréglage du type "copie mais on retire telle piste".
   * Absent = ne touche pas à la sélection de langues en cours.
   */
  defaultAudioLangs?: string[];
  defaultSubLangs?:   string[];
  /** Piste de sous-titres « par défaut » de la sortie ("" = inchangé, "__none__" = aucune, ou un code langue). */
  defaultSubLang?:    string;
  /** Règles de la piste audio « par défaut » par type de contenu. */
  defaultAudioRules?: DefaultAudioRules;
  /**
   * Règles de sélection des pistes par type de contenu (langues audio / sous-titres gardées), mémorisées avec les
   * langues. Absent = le fichier suit les règles globales.
   */
  trackRules?: TrackRulesState;
  /** Exceptions de la piste de sous-titres « par défaut » selon le type de contenu. Absent = exceptions communes. */
  defaultSubRules?: DefaultSubRulesState;
  /**
   * Options de renommage en masse embarquées dans le préréglage (template actif,
   * texte des templates par type de média). Absent = ne touche pas au nommage.
   */
  useTemplate?:      boolean;
  namingTemplates?:  NamingTemplate;
  /** Courte description libre affichée dans le sélecteur rapide. */
  description?:    string;
  /** Clé d'icône (voir presetIcons.ts) affichée dans la colonne « Préréglage ». Absent = aucune. */
  icon?:           string;
  /** Dernière modification (ms epoch). Absent = jamais daté (ancien préréglage) : l'affichage retombe sur la date de création de l'id. */
  modifiedAt?:     number;
}

// ─── Préréglage audio custom (persisté en localStorage) ──────────────────────

export interface AudioPreset {
  id:    string;
  label: string;
  /** true = preset intégré (non supprimable), false/absent = custom */
  builtin?: boolean;
  rules: AudioCodecRules;
}

// ─── Tags de langue personnalisables ─────────────────────────────────────────

/** Une langue (ISO-639-2) avec une région optionnelle (ISO-3166 alpha-2). */
export interface LangEntry {
  lang: string;
  region?: string;
}

export interface LangTagWhen {
  /** "one" = une seule langue audio sélectionnée, "many" = plusieurs. */
  audioCount?: "one" | "many";
  /** Langue de la piste principale ("fre", "jpn"…). */
  audioLang?: string;
  /** Région de la piste principale ("FR", "CA"). */
  audioRegion?: string;
  /** Au moins un de ces sous-titres est présent. */
  subsInclude?: string[];
  subsCount?: "none" | "one" | "many";
}

export interface LangTagRule {
  id: string;
  enabled: boolean;
  when: LangTagWhen;
  /** Texte du tag ("VFQ", "MULTi-VFF"…). Vide = aucun tag. */
  tag: string;
}

export interface LangAlias {
  lang: string;
  region?: string;
}

export interface LangTagMapping {
  version: 1;
  /** clé normalisée ("fr-ca", "vfq", "québec") → langue + région. */
  aliases: Record<string, LangAlias>;
  /** Ordonnées : la première règle activée qui correspond gagne. */
  rules: LangTagRule[];
}