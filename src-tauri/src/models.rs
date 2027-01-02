use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use crate::naming::lang_tags::LangTagMapping;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct StreamAudioRule {
    pub action:       String,  // "copy" | "reencode"
    #[serde(rename = "targetCodec")]
    pub target_codec: String,  // "aac" | "ac3" | "opus"
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct StreamSubtitleRule {
    pub action:       String,  // "copy" | "convert"
    #[serde(rename = "targetCodec")]
    pub target_codec: String,  // "srt" | "ass" | "mov_text"
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct StreamInfo {
    pub index: u32,
    pub codec_type: String,
    pub codec_name: String,
    pub language: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// Titre de la piste tel que stocké dans les métadonnées (ex: "Français", "Commentary", …)
    #[serde(default)]
    pub title: String,
    /// Région de la piste ("FR", "CA"…), détectée depuis le tag langue brut ou le titre.
    /// Sert uniquement au nom de fichier : `language` reste un code ISO à 3 lettres.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    /// Nombre de canaux (pistes audio uniquement) : sert à « Normaliser » le titre
    /// (« Français 5.1 »). Absent (ancienne analyse, piste non audio) → titre sans suffixe.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channels: Option<u32>,
}

/// Détails techniques d'une piste (ffprobe), affichés dans la modale d'infos.
/// Séparés de `StreamInfo` pour ne pas toucher au contrat d'encodage.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct StreamExtra {
    pub index: u32,
    /// Profil du codec (ex: "Main", "High", "Main 10", "LC").
    #[serde(default)]
    pub profile: String,
    /// Niveau du codec brut ffprobe (ex: "40" pour H.264 4.0).
    #[serde(default)]
    pub level: Option<i64>,
    /// Format de pixel (ex: "yuv420p10le").
    #[serde(default)]
    pub pix_fmt: String,
    /// Profondeur de bits (vidéo : 8/10/12, audio : bits par échantillon si connu).
    #[serde(default)]
    pub bit_depth: Option<u32>,
    /// Débit de la piste en bit/s (si fourni par le conteneur).
    #[serde(default)]
    pub bit_rate: Option<u64>,
    /// Plage de couleur ("tv" / "pc").
    #[serde(default)]
    pub color_range: String,
    /// Entrelacement ("progressive", "tt", "bb"…).
    #[serde(default)]
    pub field_order: String,
    /// Ratio d'affichage (ex: "16:9").
    #[serde(default)]
    pub display_aspect_ratio: String,
    /// Nombre de canaux audio.
    #[serde(default)]
    pub channels: Option<u32>,
    /// Disposition des canaux audio (ex: "5.1(side)").
    #[serde(default)]
    pub channel_layout: String,
    /// Fréquence d'échantillonnage audio en Hz.
    #[serde(default)]
    pub sample_rate: Option<u32>,
    /// Drapeau « par défaut » de la piste dans la source (ffprobe `disposition.default`).
    #[serde(default)]
    pub default_flag: bool,
    /// Drapeau « forcé » de la piste dans la source (ffprobe `disposition.forced`).
    #[serde(default)]
    pub forced_flag: bool,
    /// Drapeau « sourds et malentendants » dans la source (ffprobe `disposition.hearing_impaired`).
    #[serde(default)]
    pub hearing_impaired_flag: bool,
    /// Drapeau « audiodescription » dans la source (ffprobe `disposition.visual_impaired`).
    #[serde(default)]
    pub visual_impaired_flag: bool,
    /// Drapeau « commentaire » dans la source (ffprobe `disposition.comment`).
    #[serde(default)]
    pub comment_flag: bool,
    /// Drapeau « langue originale » dans la source (ffprobe `disposition.original`).
    #[serde(default)]
    pub original_flag: bool,
}

/// Configuration Dolby Vision lue dans le `side_data_list` du flux vidéo
/// (`DOVI configuration record`). Absente si le fichier n'est pas Dolby Vision.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct DolbyVisionInfo {
    /// Profil DV (5, 7, 8, 9…).
    #[serde(default)]
    pub profile: Option<u32>,
    /// Niveau DV (1–13).
    #[serde(default)]
    pub level: Option<u32>,
    /// `dv_bl_signal_compatibility_id` : 0 = aucune, 1 = HDR10, 2 = SDR, 4 = HLG, 6 = HDR10 (profil 7).
    #[serde(default)]
    pub bl_compat_id: Option<u32>,
    #[serde(default)]
    pub rpu_present: bool,
    /// Couche d'amélioration présente (profil 7 « FEL/MEL »).
    #[serde(default)]
    pub el_present: bool,
    #[serde(default)]
    pub bl_present: bool,
}

/// Chapitre du fichier source (ffprobe `-show_chapters`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ChapterInfo {
    pub start_secs: f64,
    pub end_secs: f64,
    #[serde(default)]
    pub title: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileAnalysis {
    pub path: String,
    pub filename: String,
    pub size_mb: f64,
    pub duration_secs: f64,
    pub fps: f64,
    pub streams: Vec<StreamInfo>,
    pub audio_langs: Vec<String>,
    pub sub_langs: Vec<String>,
    /// Format HDR détecté depuis ffprobe : "HDR10", "HLG", "DV", ou "" si SDR
    #[serde(default)]
    pub hdr_format: String,
    /// color_primaries brut ffprobe (ex: "bt2020")
    #[serde(default)]
    pub color_primaries: String,
    /// color_transfer brut ffprobe (ex: "smpte2084" ou "arib-std-b67")
    #[serde(default)]
    pub color_transfer: String,
    /// colorspace brut ffprobe (ex: "bt2020nc")
    #[serde(default)]
    pub color_space: String,
    /// Conteneur source (ffprobe `format_long_name`/`format_name`, ex: "Matroska / WebM").
    #[serde(default)]
    pub container: String,
    /// Débit global du fichier en bit/s.
    #[serde(default)]
    pub bit_rate: Option<u64>,
    /// Détails techniques par piste (profil, pix_fmt, débit, canaux…).
    #[serde(default)]
    pub stream_extras: Vec<StreamExtra>,
    /// Dolby Vision détecté via les métadonnées ffprobe (indépendamment du nom de fichier).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dolby_vision: Option<DolbyVisionInfo>,
    /// Tags globaux du conteneur (titre, encodeur, date de création…), bruit technique filtré.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub format_tags: std::collections::BTreeMap<String, String>,
    /// Chapitres du fichier source.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub chapters: Vec<ChapterInfo>,
}

/// Passage RETIRÉ de la vidéo (Studio › Couper), en millisecondes sur la ligne de temps de la SOURCE.
/// Fin exclue. Les passages sont normalisés (triés, fusionnés) par `services::media::cuts`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CutRange {
    pub start_ms: i64,
    pub end_ms: i64,
}

/// Piste audio externe (Studio › Ajouter) intégrée à la sortie, APRÈS les pistes audio de la source.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ExternalAudioTrack {
    pub path: String,
    pub language: String,
    #[serde(default)]
    pub title: String,
    /// Codec lu à l'ajout (`aac`, `ac3`, `flac`…) ; vide = inconnu (la piste est alors ré-encodée).
    #[serde(default)]
    pub codec: String,
    /// Décalage de synchronisation en ms (positif = plus tard). 0 = aucun (pas de `-itsoffset`).
    #[serde(default)]
    pub offset_ms: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ExternalSubtitleTrack {
    pub path: String,
    pub language: String,
    #[serde(default)]
    pub title: String,
    pub codec: String,  // "subrip" | "ass"
    /// Décalage de synchronisation en millisecondes (positif = sous-titres plus tard,
    /// négatif = plus tôt). 0 = aucun décalage (pas de `-itsoffset`).
    #[serde(default)]
    pub offset_ms: i64,
    /// Drapeaux choisis à la main (étoile, drapeau de l'onglet Pistes). Absent = règle automatique, comme une piste interne.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forced: Option<bool>,
}

/// Style appliqué aux sous-titres SRT à l'encodage (Paramètres › Sous-titres) : chaque piste SRT incluse (interne
/// copiée, ou externe) est convertie en ASS avec ce style (`services::subtitles::ass_style`). Tailles en pixels d'une
/// image 1080p (`PlayResY: 1080`). Couleurs au format ASS `&HAABBGGRR`. Sans effet en MP4 (mov_text, sans style).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct SubtitleStyle {
    pub enabled: bool,
    pub font: String,
    pub size: f64,
    pub bold: bool,
    pub italic: bool,
    pub primary_colour: String,
    pub outline_colour: String,
    pub outline: f64,
    pub shadow: f64,
    /// Fond opaque (`BorderStyle: 3`, couleur = `outline_colour`).
    pub opaque_box: bool,
    /// Pavé numérique : 2 = bas centre, 8 = haut centre…
    pub alignment: u8,
    pub margin_v: f64,
}

impl Default for SubtitleStyle {
    fn default() -> Self {
        Self {
            enabled: false,
            font: "Arial".into(),
            size: 72.0,
            bold: false,
            italic: false,
            primary_colour: "&H00FFFFFF".into(),
            outline_colour: "&H00000000".into(),
            outline: 3.0,
            shadow: 1.0,
            opaque_box: false,
            alignment: 2,
            margin_v: 50.0,
        }
    }
}

/// Conditions d'une règle « audio par défaut ». Tous les critères renseignés doivent être
/// vrais (ET) ; un critère absent est ignoré. Même principe que `LangTagWhen` (onglet
/// « Langues » du nommage).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DefaultAudioWhen {
    /// Type de contenu : `"anime"` | `"series"` | `"movie"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    /// Nombre de pistes audio en sortie : `"one"` | `"many"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_count: Option<String>,
    /// Au moins une de ces langues est présente parmi les pistes audio de sortie.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_include: Option<Vec<String>>,
    /// Au moins une de ces langues est présente parmi les sous-titres de sortie.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subs_include: Option<Vec<String>>,
    /// Nombre de sous-titres en sortie : `"none"` | `"one"` | `"many"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subs_count: Option<String>,
}

/// Piste visée par une règle : langue (+ région facultative : `FR`, `CA`…).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DefaultAudioPick {
    #[serde(default)]
    pub lang: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
}

fn rule_enabled_default() -> bool { true }

/// Une règle : « si `when` correspond, marquer la piste `pick` ». Si cette piste n'existe pas
/// dans le fichier, on passe à la règle suivante.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DefaultAudioRule {
    #[serde(default)]
    pub id: String,
    #[serde(default = "rule_enabled_default")]
    pub enabled: bool,
    #[serde(default)]
    pub when: DefaultAudioWhen,
    #[serde(default)]
    pub pick: DefaultAudioPick,
}

fn rule(id: &str, kind: Option<&str>, lang: &str) -> DefaultAudioRule {
    DefaultAudioRule {
        id: id.to_string(),
        enabled: true,
        when: DefaultAudioWhen { kind: kind.map(str::to_string), ..Default::default() },
        pick: DefaultAudioPick { lang: lang.to_string(), region: None },
    }
}

/// Règles de la piste audio « par défaut » (voir `services::default_audio`).
///
/// `rules` est une liste ordonnée : la première règle activée dont les conditions correspondent
/// ET dont la piste visée existe gagne. `if_none` décide quoi faire si aucune règle ne désigne
/// de piste : `"first"` (1re piste, hors commentaire) ou `"keep"` (flags de la source conservés).
///
/// `preferred` / `fallback` sont l'ancien format (langue préférée par type + ordre de repli) :
/// lus uniquement pour migrer une config existante (voir `effective_rules`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DefaultAudioRules {
    /// `false` → ne touche à rien (les flags `default` de la source sont conservés).
    #[serde(default)]
    pub enabled: bool,
    /// `None` (champ absent) = ancienne config → migration via `effective_rules`.
    /// ⚠ Pas de `#[serde(default)]` au niveau de la struct : un `rules` absent doit rester `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rules: Option<Vec<DefaultAudioRule>>,
    #[serde(default = "if_none_default", rename = "ifNone")]
    pub if_none: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred: Option<std::collections::BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback: Option<Vec<String>>,
}

fn if_none_default() -> String { "first".to_string() }

impl DefaultAudioRules {
    /// Règles d'usine : animé → jpn, série/film → eng, puis repli fre › eng › jpn.
    pub fn factory_rules() -> Vec<DefaultAudioRule> {
        vec![
            rule("anime-jpn", Some("anime"), "jpn"),
            rule("series-eng", Some("series"), "eng"),
            rule("movie-eng", Some("movie"), "eng"),
            rule("any-fre", None, "fre"),
            rule("any-eng", None, "eng"),
            rule("any-jpn", None, "jpn"),
        ]
    }

    /// Règles réellement appliquées : `rules` si présent, sinon migration de l'ancien format.
    pub fn effective_rules(&self) -> Vec<DefaultAudioRule> {
        if let Some(r) = &self.rules {
            return r.clone();
        }
        if self.preferred.is_none() && self.fallback.is_none() {
            return Self::factory_rules();
        }
        let mut out = Vec::new();
        if let Some(pref) = &self.preferred {
            for kind in ["anime", "series", "movie"] {
                if let Some(l) = pref.get(kind).filter(|l| !l.trim().is_empty()) {
                    out.push(rule(&format!("{kind}-{}", l.trim().to_lowercase()), Some(kind), l.trim()));
                }
            }
        }
        for l in self.fallback.as_deref().unwrap_or(&[]) {
            if !l.trim().is_empty() {
                out.push(rule(&format!("any-{}", l.trim().to_lowercase()), None, l.trim()));
            }
        }
        out
    }
}

impl Default for DefaultAudioRules {
    fn default() -> Self {
        Self {
            enabled: false,
            rules: Some(Self::factory_rules()),
            if_none: "first".to_string(),
            preferred: None,
            fallback: None,
        }
    }
}

/// Correction manuelle d'UNE piste de sortie (panneau « Pistes » du fichier).
/// Chaque champ absent = « ne rien changer » : les règles automatiques restent maîtres.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct TrackEdit {
    /// Titre de la piste : `Some("")` l'efface, `Some(t)` l'impose, `None` = règle automatique.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Drapeau « par défaut » imposé (`None` = règle automatique).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<bool>,
    /// Drapeau « forcé » imposé (`None` = flag de la source conservé).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forced: Option<bool>,
    /// Drapeau « sourds et malentendants » imposé (`None` = flag de la source conservé).
    /// Écrit via `-disposition … hearing_impaired` (MKV : `FlagHearingImpaired`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hearing_impaired: Option<bool>,
    /// Drapeau « audiodescription » imposé (`None` = flag de la source conservé).
    /// Écrit via `-disposition … visual_impaired` (MKV : `FlagVisualImpaired`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visual_impaired: Option<bool>,
    /// Drapeau « commentaire » imposé (`None` = flag de la source conservé).
    /// Écrit via `-disposition … comment` (MKV : `FlagCommentary`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commentary: Option<bool>,
    /// Drapeau « langue originale » imposé (`None` = flag de la source conservé).
    /// Écrit via `-disposition … original` (MKV : `FlagOriginal`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original: Option<bool>,
    /// Inclusion de la piste dans la sortie, imposée à la main (case à cocher du panneau).
    /// `None` = règle automatique (langues cochées) ; `Some(b)` l'emporte sur la langue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub included: Option<bool>,
    /// Piste AUDIO : action imposée (`"copy"` | `"reencode"`). `None` = règle par codec du profil.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_action: Option<String>,
    /// Piste AUDIO : codec cible imposé quand elle est ré-encodée (`"aac"` | `"ac3"` | `"opus"`).
    /// `None` = codec de la règle du profil.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_codec: Option<String>,
    /// Piste AUDIO : décalage de synchronisation en ms (positif = plus tard). `None` / 0 = aucun.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_delay_ms: Option<i64>,
    /// Piste de SOUS-TITRES interne : décalage de synchronisation en ms (positif = plus tard).
    /// `None` / 0 = aucun. Même mécanisme que `audio_delay_ms` (entrée supplémentaire `-itsoffset`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sub_delay_ms: Option<i64>,
    /// Piste AUDIO : normalisation du volume (EBU R128, `loudnorm`). Oblige à ré-encoder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub normalize: Option<bool>,
    /// Piste VIDÉO : langue imposée (code ISO 639-2, ex. `"jpn"`, `"und"`). `None` = langue de la
    /// source conservée. Audio et sous-titres passent par `audio_overrides` / `sub_overrides`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct EncodeJob {
    pub job_id: String,
    pub input_path: String,
    pub output_path: String,
    pub audio_langs: Vec<String>,
    pub sub_langs: Vec<String>,
    pub audio_overrides: HashMap<String, String>,
    pub sub_overrides: HashMap<String, String>,
    pub streams: Vec<StreamInfo>,
    pub duration_secs: f64,
    /// Source déjà compacte (HEVC / AV1 à faible débit), décidé par le frontend ; `None` = ancien front.
    #[serde(default)]
    pub source_compact: Option<bool>,
    pub fps: f64,
    pub crf:             u32,
    pub preset:          String,
    pub video_mode:      String,   // "encode" | "copy"
    /// Codec vidéo cible : "hevc" (`hevc_nvenc`) | "h264" (`h264_nvenc`).
    /// Absent d'un ancien job / d'une file persistée → "hevc" (comportement historique).
    #[serde(default = "default_video_codec")]
    pub video_codec:     String,
    /// Map stream_index → { action: "copy"|"reencode", target_codec: "aac"|"ac3"|"opus" }
    pub stream_audio_rules: HashMap<String, StreamAudioRule>,
    pub stream_subtitle_rules: HashMap<String, StreamSubtitleRule>,
    pub audio_bitrate:   u32,
    pub spatial_aq:      bool,
    pub temporal_aq:     bool,
    pub aq_strength:     u8,
    pub multipass:       String,
    pub container:       String,
    #[serde(default)]
    pub color_primaries: String,
    #[serde(default)]
    pub color_transfer: String,
    #[serde(default)]
    pub color_space: String,
    #[serde(default)]
    pub hdr_tag: String,
    /// Préserver les métadonnées Dolby Vision lors du ré-encodage
    #[serde(default)]
    pub preserve_dv: bool,
    /// Pistes de sous-titres externes (.srt/.ass) à intégrer dans le fichier de sortie
    #[serde(default)]
    pub external_subs: Vec<ExternalSubtitleTrack>,
    /// Piste de sous-titres marquée « par défaut » dans le fichier de sortie
    /// (lue directement par les lecteurs, sans sélection manuelle).
    ///   ""          → ne touche à rien (les flags de la source sont conservés)
    ///   "__none__"  → aucune piste par défaut (flag retiré de toutes)
    ///   "fre", …    → première piste de cette langue (hors forcée/SDH si possible)
    #[serde(default)]
    pub default_sub_lang: String,
    /// Type de contenu détecté côté front : `"movie"`, `"series"` ou `"anime"` (vide = inconnu).
    #[serde(default)]
    pub media_kind: String,
    /// Règles de la piste audio « par défaut » de la sortie.
    #[serde(default)]
    pub default_audio: DefaultAudioRules,
    /// Titre du fichier de sortie (métadonnée globale `title`) :
    ///   "keep"    → titre de la source conservé (comportement historique, défaut)
    ///   "clear"   → titre supprimé (`-metadata title=`)
    ///   "cleaned" → `cleaned_title` écrit comme titre
    /// Toute autre valeur est traitée comme "keep" (jamais d'écriture surprise).
    #[serde(default = "default_title_mode")]
    pub title_mode: String,
    /// Nom nettoyé du fichier (sans extension), utilisé quand `title_mode == "cleaned"`.
    /// Envoyé par le front plutôt que déduit de `output_path`, qui peut porter un suffixe
    /// « (1) » quand la politique « sortie existante » numérote.
    #[serde(default)]
    pub cleaned_title: String,
    /// Mention « encodeur » écrite dans le fichier de sortie :
    ///   "ffmpeg"   → laisse FFmpeg (défaut, comportement historique)
    ///   "rencodex" → pistes encodées marquées « RenCodeX » (tag `encoder` par piste)
    ///   "none"     → `-fflags +bitexact` : plus aucun numéro de version FFmpeg
    /// Toute autre valeur est traitée comme "ffmpeg".
    #[serde(default = "default_encoder_tag")]
    pub encoder_tag: String,
    /// Titres des pistes AUDIO du fichier de sortie :
    ///   "keep"      → titres de la source conservés (comportement historique, défaut)
    ///   "clear"     → titres supprimés (`-metadata:s:a:N title=`)
    ///   "normalize" → « <Langue> <canaux> » (ex. « Français 5.1 »)
    /// Toute autre valeur est traitée comme "keep" (jamais d'écriture surprise).
    #[serde(default = "default_track_title_mode")]
    pub track_title_mode: String,
    /// Chapitres du fichier de sortie : "keep" (défaut, `-map_chapters 0`) | "remove"
    /// (`-map_chapters -1`). Toute autre valeur est traitée comme "keep".
    #[serde(default = "default_chapters_mode")]
    pub chapters_mode: String,
    /// Chapitres édités à la main (renommés / supprimés / générés) : remplacent ceux de la source.
    /// `None` = chapitres de la source, selon `chapters_mode`. `Some(vide)` = aucun chapitre.
    /// Ignoré quand `chapters_mode == "remove"` (la suppression demandée l'emporte).
    #[serde(default)]
    pub custom_chapters: Option<Vec<ChapterInfo>>,
    /// Tags globaux du fichier de sortie :
    ///   "keep"       → tags de la source reportés (`-map_metadata 0`, défaut historique)
    ///   "clear"      → aucun tag global (`-map_metadata:g -1`)
    ///   "title_only" → aucun tag global sauf le titre de la source (`source_title`)
    /// Les tags de PISTE (langue, titre…) ne sont pas concernés. Toute autre valeur = "keep".
    #[serde(default = "default_metadata_mode")]
    pub metadata_mode: String,
    /// Titre global de la SOURCE, lu à l'analyse (`format.tags.title`). Utilisé uniquement par
    /// `metadata_mode == "title_only"` ; vide = la source n'a pas de titre.
    #[serde(default)]
    pub source_title: String,
    /// Pièces jointes (polices ASS, jaquette…) : "keep" (défaut, `-map 0:t?`, ignoré en MP4 qui ne les
    /// supporte pas) | "remove" (aucune pièce jointe mappée, ancien défaut).
    #[serde(default = "default_attachments_mode")]
    pub attachments_mode: String,
    /// Corrections manuelles par piste, clé = index du flux SOURCE (chaîne). Elles passent
    /// APRÈS les règles automatiques (titres, piste par défaut) et les remplacent piste par piste.
    #[serde(default)]
    pub track_edits: HashMap<String, TrackEdit>,
    /// Ordre de sortie des pistes AUDIO (index de flux source). Les pistes absentes de la liste
    /// suivent, dans l'ordre de la source. Vide = ordre de la source.
    #[serde(default)]
    pub audio_order: Vec<u32>,
    /// Idem pour les sous-titres internes. Les sous-titres externes restent toujours à la suite.
    #[serde(default)]
    pub sub_order: Vec<u32>,
    /// Vérification post-encodage du fichier produit (durée, nombre de pistes, lecture ffprobe).
    /// `false` (défaut) = comportement historique : aucune vérification.
    #[serde(default)]
    pub verify_enabled: bool,
    /// Tolérance d'écart de durée source/sortie, en secondes. La tolérance effective est la plus
    /// LARGE de `verify_duration_tol_secs` et de `verify_duration_tol_pct` % de la durée source.
    #[serde(default = "default_verify_tol_secs")]
    pub verify_duration_tol_secs: f64,
    /// Tolérance d'écart de durée, en % de la durée source (voir ci-dessus).
    #[serde(default = "default_verify_tol_pct")]
    pub verify_duration_tol_pct: f64,
    /// Réglage par critère de vérification : id du critère -> `"off"` (ignoré, absent du rapport) |
    /// `"warning"` (une anomalie ne dépasse jamais l'avertissement) | `"failed"` (une anomalie
    /// compte comme un échec). Critère absent = comportement d'origine. Voir `services::verify::apply_overrides`.
    #[serde(default)]
    pub verify_check_overrides: HashMap<String, String>,
    /// Garde-fou « sortie ≥ source » : `"off"` (défaut = comportement historique) | `"warn"`
    /// (garde la sortie, avertit) | `"discard"` (supprime la sortie, la source n'est jamais touchée)
    /// | `"keep"` (copie sans perte de la vidéo d'origine à la place de l'encodage).
    /// Ne s'applique qu'au réencodage vidéo (voir `services::size_guard`).
    #[serde(default = "default_size_guard_mode")]
    pub size_guard_mode: String,
    /// Action sur le fichier SOURCE une fois la sortie vérifiée OK : `"keep"` (défaut =
    /// comportement historique, la source n'est pas touchée) | `"move"` (déplacée vers
    /// `source_move_dir`) | `"trash"` (corbeille Windows, pas de suppression définitive).
    /// N'agit que si `verify_enabled` ET que le rapport est `Ok` (voir `services::source_action`).
    #[serde(default = "default_source_action")]
    pub source_action: String,
    /// Dossier de destination de `source_action == "move"`. Relatif = à l'intérieur du dossier de
    /// la source ; absolu = tel quel ; vide = `_originals`.
    #[serde(default = "default_source_move_dir")]
    pub source_move_dir: String,
    /// Tri automatique du fichier ENCODÉ dans une bibliothèque (voir `services::library_sort`).
    /// Absent / défaut = désactivé : la sortie reste dans le dossier de sortie.
    #[serde(default)]
    pub library_sort: crate::services::library_sort::LibrarySortJob,
    /// Score de qualité calculé après l'encodage (sortie comparée à la source) :
    /// `None` / `"none"` (défaut = comportement historique, aucun calcul) | `"vmaf"` | `"ssim"`.
    /// Toute autre valeur est traitée comme `"none"`. N'agit que sur un ré-encodage vidéo
    /// (voir `services::quality`). Le SCORE obtenu n'est pas un champ du job : il est rendu
    /// dans `FileResult::quality_score` et persisté (`encoded_files.quality_score`).
    #[serde(default)]
    pub quality_metric: Option<String>,
    /// Seuil du score de qualité (VMAF 0–100, SSIM 0–1). `None` = seuil par défaut de la métrique
    /// (VMAF ≥ 93, SSIM ≥ 0,98). Une valeur hors plage est ignorée (voir `quality::effective_threshold`).
    /// N'a d'effet que si `quality_threshold_mode` n'est pas `"off"`.
    #[serde(default)]
    pub quality_threshold: Option<f64>,
    /// Réaction à un score sous le seuil : `"off"` (défaut = le score n'est qu'affiché) | `"warn"`
    /// (critère `quality` en avertissement) | `"fail"` (en échec). Toute autre valeur = `"off"`.
    /// Le critère entre dans le rapport de vérification : il n'existe donc que si `verify_enabled`.
    #[serde(default = "default_quality_threshold_mode")]
    pub quality_threshold_mode: String,
    /// Contrôle du volume de chaque piste audio de sortie (muette, écrêtage ; voir
    /// `services::audio_levels`). `false` (défaut) = aucun décodage supplémentaire.
    #[serde(default)]
    pub audio_check_enabled: bool,
    /// Style des sous-titres SRT (réglage global). `None` ou désactivé = pistes laissées telles quelles.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle_style: Option<SubtitleStyle>,
    /// Rempli par le backend juste avant l'encodage (jamais par le front) : index de flux source → fichier ASS stylé
    /// qui remplace la piste SRT interne (entrée FFmpeg supplémentaire).
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub styled_subs: HashMap<String, String>,
    /// Passages retirés de la vidéo (Studio › Couper). Vide = fichier entier. Une coupe oblige à ré-encoder la vidéo
    /// et l'audio (filtres `select` / `aselect`) ; les sous-titres texte sont recalés par le backend.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cuts: Vec<CutRange>,
    /// Durée d'une image donnée à l'encodeur pour une vidéo coupée (« 1001/24000 »). Posée par `cuts::prepare`, jamais
    /// par l'interface.
    #[serde(skip)]
    pub cut_tick: Option<String>,
    /// Pistes audio externes ajoutées depuis le Studio, écrites après les pistes audio de la source.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub external_audios: Vec<ExternalAudioTrack>,
    /// Rempli par le backend juste avant l'encodage (jamais par le front) : index de flux source → sous-titre texte
    /// extrait puis recalé sur les coupes, qui remplace la piste interne (entrée FFmpeg supplémentaire).
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub cut_subs: HashMap<String, String>,
    /// Ré-encodage : la sortie existante est l'ancienne copie de ce fichier, à remplacer quelle que soit la politique
    /// du lot. La source et les doublons du lot restent protégés.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub replace_output: bool,
    /// Nom de sortie (sans extension) si la vidéo d'origine est gardée : le codec annoncé n'est plus celui de
    /// l'encodage. `None` = même nom.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copy_output_name: Option<String>,
}

impl EncodeJob {
    /// La vidéo est-elle copiée telle quelle ? Une coupe oblige à la ré-encoder (filtre `select`), même en
    /// préréglage « Copie ».
    pub fn video_copied(&self) -> bool {
        self.video_mode == "copy" && self.cuts.is_empty()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ProgressEvent {
    /// Job en cours : seul repère sûr du fichier. `file_index` n'est qu'un rang dans le lot, dont l'ordre peut
    /// changer pendant l'encodage.
    pub job_id: String,
    pub file_index: usize,
    pub file_total: usize,
    pub file_name: String,
    pub percent: f64,
    pub speed: f64,
    pub remaining_file: f64,
    pub remaining_total: f64,
    /// Octets déjà écrits dans la sortie ; `None` tant que FFmpeg ne les annonce pas.
    pub encoded_bytes: Option<u64>,
}

/// Résultat d'un critère de vérification post-encodage. L'ordre des variantes sert à
/// agréger : le pire résultat l'emporte (`Ok` < `Warning` < `Failed`).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum VerifyStatus {
    Ok,
    Warning,
    Failed,
}

/// Un critère vérifié. `id` : `"probe"` | `"duration"` | `"video_tracks"` | `"audio_tracks"` |
/// `"subtitle_tracks"` | `"video_codec"` | `"video_pixfmt"` | `"video_resolution"` | `"video_fps"` |
/// `"hdr"` | `"dolby_vision"` | `"video_bitrate"` | `"audio_languages"` | `"sub_languages"` |
/// `"audio_default"` | `"sub_default"` | `"track_titles"` | `"title"` | `"chapters"`
/// (miroir de `VerifyCheckId` côté front ; voir `services::verify`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct VerifyCheck {
    pub id: String,
    pub status: VerifyStatus,
    /// Valeur attendue, déjà formatée pour l'affichage (« 4 », « 7200.5 s ± 72.0 s »…).
    #[serde(default)]
    pub expected: String,
    /// Valeur constatée dans le fichier produit.
    #[serde(default)]
    pub actual: String,
    /// Explication lisible (français).
    #[serde(default)]
    pub message: String,
}

/// Rapport de vérification d'un fichier encodé : statut global = pire des critères.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct VerifyReport {
    pub status: VerifyStatus,
    pub checks: Vec<VerifyCheck>,
}

/// Issue d'un fichier du lot. Sérialisé en minuscules (`"ok"`, `"error"`, `"skipped"`, `"cancelled"`), comme le
/// type `FileResult.status` de l'interface.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FileStatus {
    Ok,
    Error,
    Skipped,
    Cancelled,
}

impl FileResult {
    /// Encodé, et contrôle final sans échec : compte dans les réussites, l'espace gagné et les moyennes. Une sortie
    /// coupée (source incomplète) n'en est pas une. Même règle côté interface : `resultVerdict.ts`.
    pub fn usable(&self) -> bool {
        self.status == FileStatus::Ok && !self.suspect()
    }

    /// Vidéo écrite, mais dont le contrôle a échoué : à vérifier.
    pub fn suspect(&self) -> bool {
        self.status == FileStatus::Ok
            && self.verify.as_ref().is_some_and(|v| v.status == crate::models::VerifyStatus::Failed)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileResult {
    pub job_id: String,
    pub path: String,
    pub name: String,
    pub status: FileStatus,
    pub original_mb: f64,
    pub encoded_mb: f64,
    pub duration_secs: f64,
    /// Durée réelle de l'encodage FFmpeg (secondes horloge).
    pub encode_secs: f64,
    pub error_msg: Option<String>,
    /// Vérification post-encodage. `None` = vérification désactivée (défaut) ou fichier non
    /// encodé (ignoré / annulé / en erreur) : aucun badge n'est alors affiché.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verify: Option<VerifyReport>,
    /// Garde-fou « sortie ≥ source » déclenché pour ce fichier. `None` = non déclenché (défaut).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_guard: Option<SizeGuardHit>,
    /// Action sur la source (déplacement / corbeille). `None` = aucune action configurée (défaut),
    /// vérification désactivée, ou fichier non encodé : rien à signaler.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_action: Option<SourceActionResult>,
    /// Rangement du fichier encodé en bibliothèque. `None` = tri désactivé (défaut) ou fichier non encodé.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub library_sort: Option<crate::services::library_sort::LibrarySortResult>,
    /// Métrique de qualité effectivement demandée (`"vmaf"` | `"ssim"`). `None` = désactivée (défaut).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality_metric: Option<String>,
    /// Score obtenu (VMAF 0–100, SSIM 0–1). `None` = non demandé, non calculable ou en échec.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality_score: Option<f32>,
}

/// Ce qu'est devenue la SOURCE d'un fichier encodé quand une action (`move` / `trash`) est configurée.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SourceActionResult {
    /// Action configurée : `"move"` | `"trash"`.
    pub action: String,
    /// `"moved"` | `"trashed"` (faite) · `"kept"` (volontairement non faite : vérification
    /// pas OK…) · `"failed"` (tentée, impossible). Dans les deux derniers cas la source est intacte.
    pub outcome: String,
    /// Chemin final de la source après un déplacement (`"moved"`) ; sinon `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    /// Phrase lisible (français) pour le journal et la notification.
    pub message: String,
}

/// Le garde-fou « sortie ≥ source » s'est déclenché.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SizeGuardHit {
    /// `true` = sortie supprimée (mode `discard`) ; `false` = conservée avec avertissement (`warn`).
    pub discarded: bool,
    /// Mode `keep` : la sortie contient la vidéo d'origine, copiée sans perte. `encoded_mb` reste la taille de
    /// l'encodage abandonné ; celle du fichier obtenu est dans `FileResult::encoded_mb`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub video_kept: bool,
    pub original_mb: f64,
    pub encoded_mb: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct EncodeSummary {
    pub files: Vec<FileResult>,
    pub total_original_mb: f64,
    pub total_encoded_mb: f64,
    pub total_secs: f64,
    /// Métrique de qualité de la session (celle des fichiers notés), `None` si aucune.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality_metric: Option<String>,
    /// Score moyen des fichiers notés de la session, `None` si aucun.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality_score: Option<f32>,
    /// Récap de la machine pendant le lot ; absent des résumés enregistrés avant son ajout.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine: Option<MachineSummary>,
}

/// Machine pendant un lot, pauses exclues (services/batch_monitor.rs). `None` = valeur illisible.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct MachineSummary {
    pub cpu_temp_avg_c: Option<u32>,
    pub cpu_temp_max_c: Option<u32>,
    pub cpu_load_avg_pct: Option<u32>,
    pub gpu_temp_avg_c: Option<u32>,
    pub gpu_temp_max_c: Option<u32>,
    pub gpu_load_avg_pct: Option<u32>,
    /// Encodeur matériel (NVENC).
    pub encoder_load_avg_pct: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct AppConfig {
    pub ffmpeg_path: String,
    pub dark_mode: bool,
    pub discord_bot_token: String,
    pub discord_log_channel_id: String,
    pub discord_cmd_channel_id: String,
    pub discord_enabled: bool,
    pub discord_notify_start:    bool,
    pub discord_notify_file_done: bool,
    pub discord_notify_summary:   bool,
    pub discord_notify_error:     bool,
    pub discord_notify_progress:  bool,
    pub discord_progress_interval: u64,
    #[serde(default)]
    pub discord_fields: HashMap<String, Vec<String>>,
    /// Version du catalogue suivie par `discord_fields` : les champs ajoutés depuis sont activés une seule fois
    /// (`discord_fields::upgrade`). Absente d'un ancien fichier = 0, d'où le défaut propre au champ.
    #[serde(default)]
    pub discord_fields_version: u32,
    #[serde(default = "default_nav_layout")]
    pub nav_layout: String,
    #[serde(default)]
    pub output_dir_presets: Vec<String>,
    #[serde(default)]
    pub output_dir_history: Vec<String>,
    /// Dossier de sortie par défaut choisi par l'utilisateur, utilisé au
    /// démarrage à la place du dossier Téléchargements. Vide = aucun défaut
    /// personnalisé (comportement historique : Téléchargements système).
    #[serde(default)]
    pub default_output_dir: String,
    /// Note personnalisée affichée en bas de l'embed pour chaque type de notif.
    /// Clés : "summary", "start", "file_done", "error", "progress".
    #[serde(default)]
    pub discord_custom_notes: HashMap<String, String>,
    /// Fonction « Encodage » du bot coupée : ni message, ni commande, ni panneau à jour. Le bot reste connecté.
    #[serde(default)]
    pub discord_encoding_off: bool,
    /// true = l'utilisateur a arrêté le bot manuellement ; ne pas redémarrer au prochain lancement.
    #[serde(default)]
    pub discord_bot_stopped: bool,
    /// ID Discord (snowflake) de l'utilisateur à mentionner. Vide = personne.
    #[serde(default)]
    pub discord_mention_user_id: String,
    /// ID Discord (snowflake) du rôle à mentionner. Vide = aucun rôle.
    #[serde(default)]
    pub discord_mention_role_id: String,
    /// Mentionner sur les notifications d'erreur.
    #[serde(default)]
    pub discord_mention_on_error: bool,
    /// Mentionner sur le résumé de fin de file.
    #[serde(default)]
    pub discord_mention_on_summary: bool,
    /// Whitelist : ID Discord (snowflakes) autorisés à piloter le bot.
    /// Sérialisé en chaînes pour ne pas perdre de précision côté JS
    /// (un snowflake dépasse 2^53). Accepte aussi des nombres à la lecture.
    #[serde(default, with = "u64_list_as_strings")]
    pub allowed_user_ids: Vec<u64>,
    /// true = seuls les IDs de `allowed_user_ids` peuvent envoyer des commandes.
    #[serde(default)]
    pub restrict_access: bool,
    /// Détection du type de contenu par base distante (phase 2). `None` = champ absent du JSON
    /// reçu : `save_config` conserve alors la valeur déjà sur disque. Sans cela, tout appelant qui
    /// reconstruit la config champ par champ (le formulaire Discord / chemins) effacerait la clé API
    /// et désactiverait la détection à chaque enregistrement. `load_config` renvoie toujours `Some`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detection: Option<DetectionConfig>,
    /// Sous-titres OpenSubtitles (phase 1). Même logique que `detection` : `None` = absent du JSON reçu,
    /// `save_config` conserve alors le bloc du disque ; `load_config` renvoie toujours `Some`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opensubtitles: Option<OpenSubtitlesConfig>,
}

/// (dé)sérialise `Vec<u64>` sous forme de chaînes, tolère nombres et chaînes en entrée.
pub(crate) mod u64_list_as_strings {
    use serde::{Deserialize, Deserializer, Serializer};

    #[derive(Deserialize)]
    #[serde(untagged)]
    enum StrOrNum {
        Num(u64),
        Str(String),
        // Toute autre valeur (null, float, bool…) est ignorée sans faire échouer
        // le parsing : une erreur ici viderait toute la config (cf. load_config).
        Other(serde::de::IgnoredAny),
    }

    pub fn serialize<S: Serializer>(v: &[u64], ser: S) -> Result<S::Ok, S::Error> {
        ser.collect_seq(v.iter().map(|id| id.to_string()))
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(de: D) -> Result<Vec<u64>, D::Error> {
        let raw = Option::<Vec<StrOrNum>>::deserialize(de)?.unwrap_or_default();
        Ok(raw
            .into_iter()
            .filter_map(|x| match x {
                StrOrNum::Num(n) => Some(n),
                StrOrNum::Str(s) => s.trim().parse::<u64>().ok(),
                StrOrNum::Other(_) => None,
            })
            .collect())
    }
}

impl AppConfig {
    /// Nettoie la whitelist : retire les 0 et les doublons, et applique le
    /// garde-fou « liste vide ⇒ restriction désactivée ».
    pub fn normalize_access(&mut self) {
        let mut seen = std::collections::HashSet::new();
        self.allowed_user_ids.retain(|id| *id != 0 && seen.insert(*id));
        if self.allowed_user_ids.is_empty() {
            self.restrict_access = false;
        }
    }

    /// Après lecture de `config.json` : déchiffre la clé API (DPAPI), borne les TTL et garantit
    /// que `detection` est renseigné. Une valeur en clair (sans préfixe) est renvoyée telle quelle.
    pub fn open_detection_from_disk(&mut self) {
        let mut d = self.detection.take().unwrap_or_default();
        d.tmdb_api_key = crate::crypto::decrypt_secret(&d.tmdb_api_key);
        d.normalize();
        self.detection = Some(d);
    }

    /// Valeur de `detection` à écrire dans `config.json` : clé chiffrée (DPAPI), TTL bornés.
    /// `self.detection == None` (appelant qui ignore ce bloc) → on reprend `existing`, déjà
    /// chiffré tel qu'il est sur disque, au lieu de réinitialiser le bloc.
    pub fn detection_for_disk(&self, existing: Option<&AppConfig>) -> Option<DetectionConfig> {
        match &self.detection {
            Some(d) => {
                let mut d = d.clone();
                d.normalize();
                let stored = existing.and_then(|c| c.detection.as_ref()).map(|e| e.tmdb_api_key.as_str());
                d.tmdb_api_key = crate::crypto::seal_secret(&d.tmdb_api_key, stored);
                Some(d)
            }
            None => existing.and_then(|c| c.detection.clone()),
        }
    }

    /// Les messages d'encodage partent-ils sur Discord ?
    pub fn discord_messages_on(&self) -> bool {
        self.discord_enabled && !self.discord_encoding_off
    }

    /// La config (en mémoire) porte-t-elle au moins un secret à protéger ?
    pub fn has_secrets(&self) -> bool {
        let filled = |v: Option<&String>| v.is_some_and(|s| !s.is_empty());
        !self.discord_bot_token.is_empty()
            || self.detection.as_ref().is_some_and(|d| !d.tmdb_api_key.is_empty())
            || self.opensubtitles.as_ref().is_some_and(|o| filled(o.api_key.as_ref()) || filled(o.password.as_ref()))
    }

    /// Retire de la config tout ce qui ne doit jamais quitter le poste (export, partage) :
    /// token Discord et bloc `detection` entier (clé TMDB comprise).
    pub fn strip_secrets_for_export(&mut self) {
        self.discord_bot_token.clear();
        self.detection = None;
        self.opensubtitles = None;
    }

    /// Applique les réglages de détection d'une config importée / d'usine, SANS JAMAIS reprendre
    /// la clé API : celle de la machine est conservée. `imported.detection == None` (export qui
    /// n'en contient pas) → réglages actuels inchangés.
    pub fn apply_detection_settings_from(&mut self, imported: &AppConfig) {
        let Some(imp) = &imported.detection else { return };
        let key = self.detection.as_ref().map(|d| d.tmdb_api_key.clone()).unwrap_or_default();
        let mut next = DetectionConfig { tmdb_api_key: key, ..imp.clone() };
        next.normalize();
        self.detection = Some(next);
    }

    /// Après lecture de `config.json` : déchiffre clé API et mot de passe OpenSubtitles, normalise et
    /// garantit que `opensubtitles` est renseigné. Une valeur en clair (sans préfixe) est renvoyée telle quelle.
    pub fn open_opensubtitles_from_disk(&mut self) {
        let mut o = self.opensubtitles.take().unwrap_or_default();
        o.api_key = o.api_key.as_deref().map(crate::crypto::decrypt_secret);
        o.password = o.password.as_deref().map(crate::crypto::decrypt_secret);
        o.normalize();
        self.opensubtitles = Some(o);
    }

    /// Valeur de `opensubtitles` à écrire dans `config.json` : clé et mot de passe chiffrés (DPAPI).
    /// `self.opensubtitles == None` → on reprend `existing` (déjà chiffré tel que sur disque).
    pub fn opensubtitles_for_disk(&self, existing: Option<&AppConfig>) -> Option<OpenSubtitlesConfig> {
        match &self.opensubtitles {
            Some(o) => {
                let mut o = o.clone();
                o.normalize();
                let stored = existing.and_then(|c| c.opensubtitles.as_ref());
                o.api_key = o.api_key.as_deref()
                    .map(|v| crate::crypto::seal_secret(v, stored.and_then(|s| s.api_key.as_deref())));
                o.password = o.password.as_deref()
                    .map(|v| crate::crypto::seal_secret(v, stored.and_then(|s| s.password.as_deref())));
                Some(o)
            }
            None => existing.and_then(|c| c.opensubtitles.clone()),
        }
    }

    /// Applique les réglages OpenSubtitles d'une config importée / d'usine (activation, langues) SANS
    /// JAMAIS reprendre clé API, identifiant ni mot de passe : ceux de la machine sont conservés.
    pub fn apply_opensubtitles_settings_from(&mut self, imported: &AppConfig) {
        let Some(imp) = &imported.opensubtitles else { return };
        let cur = self.opensubtitles.clone().unwrap_or_default();
        let mut next = OpenSubtitlesConfig { api_key: cur.api_key, username: cur.username, password: cur.password, ..imp.clone() };
        next.normalize();
        self.opensubtitles = Some(next);
    }
}

// ─── Détection du type de contenu par base distante (phase 2) ───────────────

/// Réglages de la détection distante. Désactivée tant qu'elle n'est pas activée ET qu'une clé
/// n'est pas saisie (opt-in). La clé est chiffrée (DPAPI) sur disque, comme le token Discord.
#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(default)]
pub struct DetectionConfig {
    /// Interrupteur général. Faux = comportement de la phase 1 (heuristique seule), aucun accès réseau.
    pub enabled: bool,
    /// Clé API TMDB fournie par l'utilisateur. En clair en mémoire, chiffrée sur disque, jamais exportée.
    pub tmdb_api_key: String,
    /// Durée de validité d'une réponse « trouvé », en jours.
    pub ttl_found_days: u32,
    /// Durée de validité d'un « introuvable », en jours (TMDB s'enrichit : court).
    pub ttl_miss_days: u32,
    /// Détection désactivée (ou sans clé) : reconnaître quand même les séries / films déjà présents dans le cache
    /// local, sans aucun accès réseau. Sans effet quand la détection est active (le cache est alors toujours lu).
    pub use_cache_when_disabled: bool,
}

pub const DETECTION_TTL_FOUND_DEFAULT_DAYS: u32 = 90;
pub const DETECTION_TTL_MISS_DEFAULT_DAYS: u32 = 7;
/// Bornes appliquées par `normalize` (0 jour désactiverait de fait le cache).
pub const DETECTION_TTL_FOUND_MAX_DAYS: u32 = 365;
pub const DETECTION_TTL_MISS_MAX_DAYS: u32 = 90;

impl Default for DetectionConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            tmdb_api_key: String::new(),
            ttl_found_days: DETECTION_TTL_FOUND_DEFAULT_DAYS,
            ttl_miss_days: DETECTION_TTL_MISS_DEFAULT_DAYS,
            use_cache_when_disabled: true,
        }
    }
}

impl DetectionConfig {
    /// Borne les TTL à [1, max] et retire les espaces autour de la clé.
    pub fn normalize(&mut self) {
        self.ttl_found_days = self.ttl_found_days.clamp(1, DETECTION_TTL_FOUND_MAX_DAYS);
        self.ttl_miss_days = self.ttl_miss_days.clamp(1, DETECTION_TTL_MISS_MAX_DAYS);
        let trimmed = self.tmdb_api_key.trim();
        if trimmed.len() != self.tmdb_api_key.len() {
            self.tmdb_api_key = trimmed.to_string();
        }
    }

    /// La détection peut interroger le réseau : activée ET clé présente.
    pub fn is_active(&self) -> bool {
        self.enabled && !self.tmdb_api_key.trim().is_empty()
    }
}

// `Debug` écrit à la main : la clé API ne doit jamais apparaître dans un journal ou un panic.
impl std::fmt::Debug for DetectionConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DetectionConfig")
            .field("enabled", &self.enabled)
            .field("tmdb_api_key", &if self.tmdb_api_key.is_empty() { "<empty>" } else { "<redacted>" })
            .field("ttl_found_days", &self.ttl_found_days)
            .field("ttl_miss_days", &self.ttl_miss_days)
            .field("use_cache_when_disabled", &self.use_cache_when_disabled)
            .finish()
    }
}

// ─── Sous-titres OpenSubtitles (phase 1) ────────────────────────────────────

/// Réglages OpenSubtitles. Clé API et mot de passe : en clair en mémoire, chiffrés (DPAPI) sur disque,
/// jamais exportés. L'identifiant n'est pas un secret mais voyage avec eux (jamais exporté non plus).
#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(default)]
pub struct OpenSubtitlesConfig {
    /// Interrupteur général (opt-in). Faux = aucun accès réseau vers OpenSubtitles.
    pub enabled: bool,
    pub api_key: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    /// Codes de langue préférés (« fr », « en »…), par ordre de préférence.
    pub preferred_languages: Vec<String>,
}

impl Default for OpenSubtitlesConfig {
    fn default() -> Self {
        Self { enabled: false, api_key: None, username: None, password: None, preferred_languages: vec!["fr".to_string()] }
    }
}

impl OpenSubtitlesConfig {
    /// Retire les espaces, transforme les valeurs vides en `None`, met les langues en minuscules sans doublon.
    /// Le mot de passe n'est pas rogné (les espaces y sont légitimes), seulement vidé s'il est vide.
    pub fn normalize(&mut self) {
        let trim = |o: &mut Option<String>| {
            *o = o.take().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        };
        trim(&mut self.api_key);
        trim(&mut self.username);
        self.password = self.password.take().filter(|s| !s.is_empty());
        let mut seen = std::collections::HashSet::new();
        self.preferred_languages = self
            .preferred_languages
            .iter()
            .map(|l| l.trim().to_lowercase())
            .filter(|l| !l.is_empty() && seen.insert(l.clone()))
            .collect();
    }

    /// Peut interroger le réseau : activé ET clé API présente.
    #[allow(dead_code)] // utilisé par les tests d'intégration (lib), pas par le binaire
    pub fn is_active(&self) -> bool {
        self.enabled && self.api_key.as_deref().is_some_and(|k| !k.trim().is_empty())
    }

    /// Identifiant ET mot de passe présents (requis pour le login, donc les téléchargements).
    #[allow(dead_code)] // idem
    pub fn has_credentials(&self) -> bool {
        self.username.as_deref().is_some_and(|u| !u.is_empty()) && self.password.as_deref().is_some_and(|p| !p.is_empty())
    }
}

// `Debug` écrit à la main : clé API, mot de passe et identifiant ne doivent jamais apparaître dans un journal.
impl std::fmt::Debug for OpenSubtitlesConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let mask = |o: &Option<String>| if o.as_deref().is_some_and(|s| !s.is_empty()) { "<redacted>" } else { "<empty>" };
        f.debug_struct("OpenSubtitlesConfig")
            .field("enabled", &self.enabled)
            .field("api_key", &mask(&self.api_key))
            .field("username", &mask(&self.username))
            .field("password", &mask(&self.password))
            .field("preferred_languages", &self.preferred_languages)
            .finish()
    }
}

/// D'où vient le type de contenu retenu pour un fichier.
/// Miroir du contrat TS (`shared/remote_kind_contract.json`), vérifié par `tests/tests_remote_kind_contract.rs` ; le binaire ne l'emploie pas.
#[allow(dead_code)]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DetectionSource {
    Override,
    Remote,
    Heuristic,
}

impl DetectionSource {
    /// Liste exhaustive des valeurs (contrat Rust ↔ TS, test `tests_remote_kind_contract`).
    #[allow(dead_code)]
    pub const ALL: [DetectionSource; 3] = [Self::Override, Self::Remote, Self::Heuristic];
}

/// État de la recherche distante pour un fichier.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LookupState {
    Disabled,
    Pending,
    Resolved,
    Unreachable,
}

impl LookupState {
    /// Liste exhaustive des valeurs (contrat Rust ↔ TS, test `tests_remote_kind_contract`).
    #[allow(dead_code)]
    pub const ALL: [LookupState; 4] = [Self::Disabled, Self::Pending, Self::Resolved, Self::Unreachable];
}

/// Fiabilité de la correspondance entre le fichier et une œuvre de la base (calculée côté Rust).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RemoteConfidence {
    Exact,
    Close,
    Ambiguous,
    #[serde(rename = "none")]
    NoMatch,
}

impl RemoteConfidence {
    /// Liste exhaustive des valeurs (contrat Rust ↔ TS, test `tests_remote_kind_contract`).
    #[allow(dead_code)]
    pub const ALL: [RemoteConfidence; 4] = [Self::Exact, Self::Close, Self::Ambiguous, Self::NoMatch];
}

/// Type d'œuvre côté base de métadonnées.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RemoteMediaType {
    Movie,
    Tv,
}

impl RemoteMediaType {
    /// Liste exhaustive des valeurs (contrat Rust ↔ TS, test `tests_remote_kind_contract`).
    #[allow(dead_code)]
    pub const ALL: [RemoteMediaType; 2] = [Self::Movie, Self::Tv];
}

/// Verdict de la base pour un fichier. Le matching et la confiance sont calculés par Rust ;
/// la DÉCISION (priorité, ±4, veto) est prise côté TS. Tous les champs sont toujours sérialisés
/// (`null` inclus) : le contrat `shared/remote_kind_contract.json` compare les clés exactes.
///
/// `confidence = ambiguous` : les champs décrivent le meilleur candidat à titre informatif ;
/// la décision doit l'ignorer. `none` : aucun candidat, champs vides.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RemoteKindResult {
    /// Base interrogée (`tmdb` en v1).
    pub provider: String,
    pub provider_id: Option<u64>,
    pub media_type: Option<RemoteMediaType>,
    /// Titre de l'œuvre reconnue (vide si aucune).
    pub title: String,
    pub year: Option<u16>,
    /// Genre « Animation » présent chez le fournisseur.
    pub is_animation: bool,
    /// Code ISO 639-1 (`ja`, `en`…).
    pub original_language: Option<String>,
    /// Codes ISO 3166-1 (`JP`, `US`…) ; vide si inconnu.
    pub origin_country: Vec<String>,
    pub confidence: RemoteConfidence,
    /// Réponse servie par le cache SQLite (aucune requête réseau).
    pub from_cache: bool,
    /// Horodatage ISO-8601 UTC de la requête d'origine ; `null` si jamais interrogé.
    pub fetched_at: Option<String>,
    /// Entrée de cache expirée, servie faute de réseau.
    pub stale: bool,
}

/// État + verdict éventuel, tels que les événements de lookup (lot 2) les transporteront.
/// `remote` est `null` pour `disabled`, `pending` et `unreachable`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct KindLookup {
    pub state: LookupState,
    pub remote: Option<RemoteKindResult>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            ffmpeg_path: r"C:\Outil\ffmpeg\bin\ffmpeg.exe".to_string(),
            dark_mode: true,
            discord_bot_token: String::new(),
            discord_log_channel_id: String::new(),
            discord_cmd_channel_id: String::new(),
            discord_enabled: false,
            discord_notify_start:    true,
            discord_notify_file_done: true,
            discord_notify_summary:   true,
            discord_notify_error:     true,
            discord_notify_progress:  false,
            discord_progress_interval: 30,
            discord_fields: HashMap::new(),
            discord_fields_version: crate::services::discord_fields::CATALOG_VERSION,
            nav_layout: default_nav_layout(),
            output_dir_presets: Vec::new(),
            output_dir_history: Vec::new(),
            default_output_dir: String::new(),
            discord_custom_notes: HashMap::new(),
            discord_encoding_off: false,
            discord_bot_stopped: false,
            discord_mention_user_id: String::new(),
            discord_mention_role_id: String::new(),
            discord_mention_on_error: false,
            discord_mention_on_summary: false,
            allowed_user_ids: Vec::new(),
            restrict_access: false,
            detection: None,
            opensubtitles: None,
        }
    }
}

/// Preset audio personnalisé. Le contenu de `rules` est volontairement opaque
/// (`Value`) : le frontend le valide/assainit, et une entrée inattendue ne doit
/// jamais faire échouer la lecture de tout `encoding_prefs.json`.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct AudioPresetDef {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub rules: serde_json::Value,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct EncodingPrefs {
    #[serde(default = "default_crf")]
    pub crf: u32,
    #[serde(default = "default_preset")]
    pub preset: String,
    #[serde(default = "default_se_format")]
    pub se_format: String,
    #[serde(default = "default_ep_format")]
    pub ep_format: String,
    #[serde(default = "default_tag_order")]
    pub tag_order: Vec<String>,
    #[serde(default)]
    pub team: String,
    #[serde(default = "default_video_mode")]
    pub video_mode: String,
    /// "hevc" | "h264" — un ancien préréglage sans ce champ retombe sur "hevc".
    #[serde(default = "default_video_codec")]
    pub video_codec: String,
    #[serde(default = "default_audio_mode")]
    pub audio_mode: String,
    /// Map codec source → { action, targetCodec } — sérialisé depuis le frontend
    #[serde(default)]
    pub audio_codec_rules: std::collections::HashMap<String, StreamAudioRule>,
    /// Map codec source sous-titre → { action, targetCodec } — sérialisé depuis le frontend
    #[serde(default)]
    pub subtitle_codec_rules: std::collections::HashMap<String, StreamSubtitleRule>,
    #[serde(default = "default_audio_bitrate")]
    pub audio_bitrate: u32,
    #[serde(default)]
    pub spatial_aq: bool,
    #[serde(default)]
    pub temporal_aq: bool,
    #[serde(default = "default_aq_strength")]
    pub aq_strength: u32,
    #[serde(default = "default_multipass")]
    pub multipass: String,
    #[serde(default = "default_container")]
    pub container: String,
    /// Conteneur choisi par l'utilisateur, pour les préréglages qui n'en imposent pas ; absent = `container`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub container_default: Option<String>,
    /// Titre du fichier de sortie : "keep" (défaut) | "clear" | "cleaned" (voir `EncodeJob::title_mode`).
    #[serde(default = "default_title_mode")]
    pub title_mode: String,
    /// Mention « encodeur » : "ffmpeg" (défaut) | "rencodex" | "none" (voir `EncodeJob::encoder_tag`).
    #[serde(default = "default_encoder_tag")]
    pub encoder_tag: String,
    /// Titres des pistes audio : "keep" (défaut) | "clear" | "normalize" (voir `EncodeJob::track_title_mode`).
    #[serde(default = "default_track_title_mode")]
    pub track_title_mode: String,
    /// Chapitres : "keep" (défaut) | "remove" (voir `EncodeJob::chapters_mode`).
    #[serde(default = "default_chapters_mode")]
    pub chapters_mode: String,
    /// Tags globaux : "keep" (défaut) | "clear" | "title_only" (voir `EncodeJob::metadata_mode`).
    #[serde(default = "default_metadata_mode")]
    pub metadata_mode: String,
    /// Pièces jointes : "keep" (défaut) | "remove" (voir `EncodeJob::attachments_mode`).
    #[serde(default = "default_attachments_mode")]
    pub attachments_mode: String,
    /// Vérification post-encodage : `false` (défaut) = désactivée (voir `EncodeJob::verify_enabled`).
    #[serde(default)]
    pub verify_enabled: bool,
    /// Tolérance de durée en secondes (voir `EncodeJob::verify_duration_tol_secs`).
    #[serde(default = "default_verify_tol_secs")]
    pub verify_duration_tol_secs: f64,
    /// Tolérance de durée en % de la durée source (voir `EncodeJob::verify_duration_tol_pct`).
    #[serde(default = "default_verify_tol_pct")]
    pub verify_duration_tol_pct: f64,
    /// Réglage par critère de vérification (voir `EncodeJob::verify_check_overrides`).
    #[serde(default)]
    pub verify_check_overrides: HashMap<String, String>,
    /// Garde-fou taille de sortie : "keep" (défaut) | "off" | "warn" | "discard" (voir `EncodeJob::size_guard_mode`).
    #[serde(default = "default_size_guard_mode")]
    pub size_guard_mode: String,
    /// 0 = réglages enregistrés quand le défaut était "off" : l'interface le passe une fois à "keep".
    #[serde(default)]
    pub size_guard_version: u32,
    /// Action sur la source après vérification OK : "keep" (défaut) | "move" | "trash"
    /// (voir `EncodeJob::source_action`).
    #[serde(default = "default_source_action")]
    pub source_action: String,
    /// Dossier de déplacement de la source (voir `EncodeJob::source_move_dir`).
    #[serde(default = "default_source_move_dir")]
    pub source_move_dir: String,
    /// Réglages du tri en bibliothèque (voir `services::library_sort`). Désactivé par défaut.
    #[serde(default)]
    pub library_sort: crate::services::library_sort::LibrarySortConfig,
    /// Profils de rangement INACTIFS + id / nom du profil actif (dont la config est `library_sort`).
    /// `None` = jamais créés : le front migre alors `library_sort` en profil « Principal ». Opaque : validé côté frontend.
    #[serde(default)]
    pub library_profiles: Option<serde_json::Value>,
    /// Score de qualité après encodage : "none" (défaut) | "vmaf" | "ssim" (voir `EncodeJob::quality_metric`).
    #[serde(default = "default_quality_metric")]
    pub quality_metric: String,
    /// Seuil du score de qualité : `None` = défaut de la métrique (voir `EncodeJob::quality_threshold`).
    #[serde(default)]
    pub quality_threshold: Option<f64>,
    /// Réaction à un score sous le seuil : "off" (défaut) | "warn" | "fail" (voir `EncodeJob::quality_threshold_mode`).
    #[serde(default = "default_quality_threshold_mode")]
    pub quality_threshold_mode: String,
    /// Contrôle du volume audio de sortie (voir `EncodeJob::audio_check_enabled`).
    #[serde(default)]
    pub audio_check_enabled: bool,
    /// Style appliqué aux sous-titres SRT à l'encodage (voir `SubtitleStyle`).
    #[serde(default)]
    pub subtitle_style: SubtitleStyle,
    #[serde(default = "default_sub_extract_format")]
    pub sub_extract_format: String,
    #[serde(default = "default_sub_extract_naming")]
    pub sub_extract_naming: String,
    #[serde(default = "default_sub_extract_path_mode")]
    pub sub_extract_path_mode: String,
    #[serde(default)]
    pub sub_extract_custom_path: String,
    #[serde(default = "default_show_extract_button")]
    pub show_extract_button: bool,
    /// Ouvre seule la synthèse de fin de lot (lots de plusieurs fichiers).
    #[serde(default = "default_batch_summary_auto")]
    pub batch_summary_auto: bool,
    /// Affiche la vue « Lot en cours » à la place de la file au lancement d'un lot.
    #[serde(default = "default_batch_run_auto")]
    pub batch_run_auto: bool,
    /// Affiche le récapitulatif avant encodage à chaque lancement de lot.
    #[serde(default = "default_start_recap_auto")]
    pub start_recap_auto: bool,
    /// Notification Windows à chaque fichier terminé, en échec, ignoré ou annulé.
    #[serde(default = "default_native_notify_file")]
    pub native_notify_file: bool,
    /// Notification Windows à la fin d'un lot (ou à son annulation).
    #[serde(default = "default_native_notify_batch")]
    pub native_notify_batch: bool,
    #[serde(default)]
    pub disabled_tags: Vec<String>,
    #[serde(default = "default_resolution_case")]
    pub resolution_case: String,
    #[serde(default = "default_title_case")]
    pub title_case: String,
    /// Source du titre / de l'année du nom de sortie : `file` | `tmdb_exact` | `tmdb_close`.
    #[serde(default = "default_title_source")]
    pub title_source: String,
    /// Ajoute `{tmdb-ID}` au nom de sortie (mode tags) quand l'identifiant TMDB est connu.
    #[serde(default)]
    pub tmdb_id_in_name: bool,
    /// Nom source sans année : celle de la fiche TMDB (exacte ou proche) la complète. Absent = activé.
    #[serde(default = "default_tmdb_year_fallback")]
    pub tmdb_year_fallback: bool,
    #[serde(default = "default_codec_format")]
    pub codec_format: String,
    #[serde(default = "default_source_case")]
    pub source_case: String,
    #[serde(default = "default_tag_separator")]
    pub tag_separator: String,
    #[serde(default = "default_provider_case")]
    pub provider_case: String,
    #[serde(default = "default_year_parentheses")]
    pub year_format: String,
    #[serde(default = "default_web_source_format")]
    pub web_source_format: String,
    #[serde(default = "default_dcp_source_format")]
    pub dcp_source_format: String,
    #[serde(default)]
    pub keep_japanese_ver: bool,
    /// Retire les accents du nom de sortie (Pokémon → Pokemon). Lu par le frontend seulement.
    #[serde(default)]
    pub strip_accents: bool,
    /// Écriture du tag de profondeur : "10bit" (défaut) | "10-bit" | "10Bit". Frontend seulement.
    #[serde(default = "default_bit_depth_format")]
    pub bit_depth_format: String,
    /// Codecs audio Dolby dans le nom : "codec" (AC3 / EAC3, défaut) | "dolby" (DD / DDP). Frontend seulement.
    #[serde(default = "default_audio_codec_style")]
    pub audio_codec_style: String,
    /// Préserve les métadonnées Dolby Vision lors du ré-encodage
    #[serde(default)]
    pub preserve_dv: bool,
    /// Que faire si le fichier de sortie existe déjà :
    /// `"skip"` (ignorer, défaut), `"overwrite"` (écraser) ou `"number"` (`nom (1).mkv`).
    #[serde(default = "default_on_output_exists")]
    pub on_output_exists: String,
    #[serde(default)]
    pub lang_order: Vec<String>,
    #[serde(default = "default_audio_langs")]
    pub default_audio_langs: Vec<String>,
    #[serde(default = "default_sub_langs")]
    pub default_sub_langs: Vec<String>,
    /// Aucun sous-titre dans les langues demandées → les garder tous (`true`, défaut) au lieu de tous les retirer.
    /// Résolu par le frontend : le job reçoit les langues réellement gardées.
    #[serde(default = "default_keep_unmatched_subs")]
    pub keep_unmatched_subs: bool,
    /// Piste de sous-titres « par défaut » du fichier de sortie (voir `EncodeJob::default_sub_lang`).
    #[serde(default)]
    pub default_sub_lang: String,
    /// Règles de la piste audio « par défaut » par type de contenu (voir `DefaultAudioRules`).
    #[serde(default)]
    pub default_audio_rules: DefaultAudioRules,
    /// Mapping éditable des tags de langue (VF, VFQ, VOSTFR…). Absent des anciennes configs → défaut.
    #[serde(default)]
    pub lang_tag_mapping: LangTagMapping,
    /// Presets audio personnalisés. `None` = jamais migrés depuis l'ancien
    /// stockage `localStorage` (le frontend effectue alors la migration unique
    /// au premier lancement, puis écrit `Some(..)`, éventuellement vide).
    #[serde(default)]
    pub audio_presets: Option<Vec<AudioPresetDef>>,
    /// Gabarits de nommage par type de média ("movie" | "series" | "anime").
    #[serde(default)]
    pub naming_templates: HashMap<String, String>,
    /// true = les gabarits ci-dessus remplacent le nommage par tags.
    #[serde(default)]
    pub use_template: bool,
    /// Règles automatiques de préréglage actives (désactivable dans l'onglet Préréglages).
    #[serde(default = "default_auto_preset_enabled")]
    pub auto_preset_enabled: bool,
    /// Règles « si la source est … → préréglage … ». `None` = jamais personnalisées
    /// (le frontend utilise alors ses règles par défaut). Contenu opaque : validé côté frontend.
    #[serde(default)]
    pub auto_preset_rules: Option<serde_json::Value>,
    /// Profils par type de contenu (film / série / animé) actifs — mécanisme distinct des règles ci-dessus.
    #[serde(default = "default_auto_preset_enabled")]
    pub content_profiles_enabled: bool,
    /// true = le profil du type passe avant les règles source ; false = l'inverse.
    #[serde(default = "default_auto_preset_enabled")]
    pub content_profiles_first: bool,
    /// `{ "movie": "<id préréglage>", "series": …, "anime": … }`. `None` = jamais personnalisés
    /// (le frontend migre alors d'éventuelles règles « type » de l'ancienne version). Opaque : validé côté frontend.
    #[serde(default)]
    pub content_profiles: Option<serde_json::Value>,
}

fn default_nav_layout() -> String { "vertical".to_string() }
fn default_crf() -> u32 { 28 }
fn default_preset() -> String { "p5".to_string() }
fn default_se_format() -> String { "S01E01".to_string() }
fn default_ep_format() -> String { "EP1180".to_string() }
fn default_tag_order() -> Vec<String> {
    vec![
        "title", "year", "tmdbid", "se", "edition", "audio", "resolution", "provider", "source",
        "hdr", "codec", "bitdepth", "audioCodec", "team", "japver",
    ].into_iter().map(String::from).collect()
}
fn default_video_mode() -> String { "encode".to_string() }
fn default_video_codec() -> String { "hevc".to_string() }
fn default_audio_mode() -> String { "reencode".to_string() }
fn default_audio_bitrate() -> u32 { 192 }
fn default_aq_strength() -> u32 { 8 }
fn default_multipass() -> String { "disabled".to_string() }
fn default_container() -> String { "mkv".to_string() }
fn default_title_mode() -> String { "keep".to_string() }
fn default_encoder_tag() -> String { "ffmpeg".to_string() }
fn default_track_title_mode() -> String { "keep".to_string() }
fn default_chapters_mode() -> String { "keep".to_string() }
fn default_metadata_mode() -> String { "keep".to_string() }
// « keep » : sans leurs polices jointes, les sous-titres ASS conservés perdent leurs styles (voir `DEFAULT_ATTACHMENTS_MODE`).
fn default_attachments_mode() -> String { "keep".to_string() }
fn default_verify_tol_secs() -> f64 { 2.0 }
fn default_verify_tol_pct() -> f64 { 1.0 }
fn default_size_guard_mode() -> String { "off".to_string() }
fn default_source_action() -> String { "keep".to_string() }
fn default_source_move_dir() -> String { "_originals".to_string() }
fn default_quality_metric() -> String { "none".to_string() }
fn default_quality_threshold_mode() -> String { "off".to_string() }
fn default_sub_extract_format() -> String { "srt".to_string() }
fn default_sub_extract_naming() -> String { "source".to_string() }
fn default_sub_extract_path_mode() -> String { "source".to_string() }
fn default_show_extract_button() -> bool { true }
fn default_batch_summary_auto() -> bool { true }
fn default_batch_run_auto() -> bool { true }
fn default_start_recap_auto() -> bool { true }
fn default_native_notify_file() -> bool { true }
fn default_native_notify_batch() -> bool { true }
fn default_on_output_exists() -> String { "skip".to_string() }
fn default_auto_preset_enabled() -> bool { true }
fn default_resolution_case()   -> String { "upper".to_string() }
fn default_title_case()        -> String { "original".to_string() }
fn default_title_source()      -> String { "file".to_string() }
fn default_tmdb_year_fallback() -> bool { true }
fn default_codec_format()      -> String { "H265".to_string() }
fn default_source_case()       -> String { "original".to_string() }
fn default_year_parentheses()  -> String { "parentheses".to_string() }
fn default_web_source_format() -> String { "WEB-DL".to_string() }
fn default_dcp_source_format() -> String { "DCP".to_string() }
fn default_tag_separator()     -> String { " ".to_string() }
fn default_bit_depth_format()  -> String { "10bit".to_string() }
fn default_audio_codec_style() -> String { "codec".to_string() }
fn default_provider_case()     -> String { "original".to_string() }
fn default_audio_langs()       -> Vec<String> { vec!["fre".into(), "eng".into(), "jpn".into()] }
fn default_sub_langs()         -> Vec<String> { vec!["fre".into()] }
fn default_keep_unmatched_subs() -> bool { true }

/// Critères ignorés au niveau « Essentielle » (miroir de `ESSENTIAL_OVERRIDES`, verifyLevels.ts ; un test compare les deux).
const NOT_ESSENTIAL_CHECKS: [&str; 14] = [
    "video_codec", "video_pixfmt", "video_resolution", "video_fps", "hdr", "dolby_vision", "video_bitrate",
    "audio_languages", "sub_languages", "audio_default", "sub_default", "track_titles", "title", "chapters",
];
fn essential_verify_overrides() -> HashMap<String, String> {
    NOT_ESSENTIAL_CHECKS.iter().map(|id| ((*id).to_string(), "off".to_string())).collect()
}

impl Default for EncodingPrefs {
    fn default() -> Self {
        Self {
            crf: default_crf(),
            preset: default_preset(),
            se_format: default_se_format(),
            ep_format: default_ep_format(),
            tag_order: default_tag_order(),
            team: String::new(),
            video_mode: default_video_mode(),
            video_codec: default_video_codec(),
            audio_mode: default_audio_mode(),
            audio_codec_rules: std::collections::HashMap::new(),
            subtitle_codec_rules: std::collections::HashMap::new(),
            audio_bitrate: default_audio_bitrate(),
            spatial_aq: false,
            temporal_aq: false,
            aq_strength: default_aq_strength(),
            multipass: default_multipass(),
            container: default_container(),
            container_default: None,
            title_mode: default_title_mode(),
            encoder_tag: default_encoder_tag(),
            track_title_mode: default_track_title_mode(),
            chapters_mode: default_chapters_mode(),
            metadata_mode: default_metadata_mode(),
            attachments_mode: default_attachments_mode(),
            // Nouvelle installation : niveau « Essentielle » (une lecture ffprobe, environ 0,2 s même sur 3 h). Une
            // config enregistrée garde son choix : champ absent = désactivée, pour ne pas activer d'un coup un
            // `source_action` resté sans effet.
            verify_enabled: true,
            verify_duration_tol_secs: default_verify_tol_secs(),
            verify_duration_tol_pct: default_verify_tol_pct(),
            verify_check_overrides: essential_verify_overrides(),
            size_guard_mode: "keep".to_string(),
            size_guard_version: 1,
            source_action: default_source_action(),
            source_move_dir: default_source_move_dir(),
            library_sort: Default::default(),
            library_profiles: None,
            quality_metric: default_quality_metric(),
            quality_threshold: None,
            quality_threshold_mode: default_quality_threshold_mode(),
            audio_check_enabled: false,
            subtitle_style: SubtitleStyle::default(),
            sub_extract_format: default_sub_extract_format(),
            sub_extract_naming: default_sub_extract_naming(),
            sub_extract_path_mode: default_sub_extract_path_mode(),
            sub_extract_custom_path: String::new(),
            show_extract_button: default_show_extract_button(),
            batch_summary_auto: default_batch_summary_auto(),
            batch_run_auto: default_batch_run_auto(),
            start_recap_auto: default_start_recap_auto(),
            native_notify_file: default_native_notify_file(),
            native_notify_batch: default_native_notify_batch(),
            disabled_tags: Vec::new(),
            resolution_case: default_resolution_case(),
            title_case: default_title_case(),
            title_source: default_title_source(),
            tmdb_id_in_name: false,
            tmdb_year_fallback: true,
            codec_format: default_codec_format(),
            source_case: default_source_case(),
            tag_separator: default_tag_separator(),
            provider_case: default_provider_case(),
            year_format: default_year_parentheses(),
            web_source_format: default_web_source_format(),
            dcp_source_format: default_dcp_source_format(),
            keep_japanese_ver: false,
            strip_accents: false,
            bit_depth_format: default_bit_depth_format(),
            audio_codec_style: default_audio_codec_style(),
            preserve_dv: false,
            on_output_exists: default_on_output_exists(),
            lang_order: Vec::new(),
            default_audio_langs: default_audio_langs(),
            default_sub_langs: default_sub_langs(),
            keep_unmatched_subs: default_keep_unmatched_subs(),
            default_sub_lang: String::new(),
            default_audio_rules: DefaultAudioRules::default(),
            lang_tag_mapping: LangTagMapping::default(),
            audio_presets: None,
            naming_templates: HashMap::new(),
            // Installation neuve : gabarits d'usine (« Complet »). À false, l'interface convertissait l'ordre des
            // tags d'usine en gabarits « Personnalisé » dès le premier lancement. Une ancienne config sans le
            // champ garde `false` (attribut serde au niveau du champ) et reste convertie une fois.
            use_template: true,
            auto_preset_enabled: default_auto_preset_enabled(),
            auto_preset_rules: None,
            content_profiles_enabled: default_auto_preset_enabled(),
            content_profiles_first: default_auto_preset_enabled(),
            content_profiles: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct CleanedName {
    pub title: String,
    pub year: String,
    pub season_episode: String,
    pub resolution: String,
    pub source: String,
    pub provider: String,
    pub hdr: String,
    pub edition: String,
    pub audio_tags: String,
    pub suggested: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct FileRecord {
    #[serde(default)] pub name:        String,
    #[serde(default)] pub original_mb: f64,
    #[serde(default)] pub encoded_mb:  f64,
    #[serde(default)] pub ratio_pct:   f64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct EncodeSession {
    #[serde(default)] pub date:      String,
    #[serde(default)] pub files:     u32,
    #[serde(default)] pub ratio_pct: f64,
    #[serde(default)] pub saved_mb:  f64,
    #[serde(default)] pub encode_secs: f64,
    /// Codec de la session : "hevc" | "h264" | "mixed" (préréglages par fichier différents).
    /// Absent d'un ancien `stats.json` / d'une ancienne session → "hevc" (comportement historique).
    #[serde(default = "default_video_codec")] pub video_codec: String,
    /// Métrique de qualité de la session (`"vmaf"` | `"ssim"`), `None` = non calculée.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub quality_metric: Option<String>,
    /// Score moyen de la session, `None` = non calculé.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub quality_score: Option<f32>,
    /// Récap machine du lot, `None` = non mesuré (lot d'avant ALE-117) ou rien de lisible.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub machine: Option<MachineSummary>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct ExtractSession {
    #[serde(default)] pub date:   String,
    #[serde(default)] pub files:  u32,
    #[serde(default)] pub tracks: u32,
}

/// Ligne de l'historique détaillé par fichier (`encoded_files`), exposée au dashboard.
/// `crf` / `preset` / `video_mode` valent 0 / "" / "" pour les fichiers encodés
/// avant l'ajout de ces colonnes.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct EncodedFileRow {
    pub name: String,
    pub original_mb: f64,
    pub encoded_mb: f64,
    pub ratio_pct: f64,
    pub duration_s: f64,
    pub encode_secs: f64,
    pub encoded_at: String,
    pub crf: i32,
    pub preset: String,
    pub video_mode: String,
    /// "hevc" | "h264" ; "hevc" pour les fichiers encodés avant l'ajout de la colonne.
    #[serde(default = "default_video_codec")]
    pub video_codec: String,
    /// `None` pour les fichiers encodés sans calcul de qualité (ou avant l'ajout de la colonne).
    #[serde(default)]
    pub quality_metric: Option<String>,
    #[serde(default)]
    pub quality_score: Option<f32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Stats {
    #[serde(default)] pub total_files:             u32,
    #[serde(default)] pub total_launched:           u32,
    #[serde(default)] pub total_original_mb:        f64,
    #[serde(default)] pub total_encoded_mb:         f64,
    #[serde(default)] pub sum_ratio_pct:            f64,
    #[serde(default)] pub total_secs:               f64,
    #[serde(default)] pub last_updated:             Option<String>,
    #[serde(default)] pub total_extracted_files:    u32,
    #[serde(default)] pub total_extract_launched:   u32,
    #[serde(default)] pub total_tracks_extracted:   u32,
    #[serde(default)] pub record_heaviest:          Option<FileRecord>,
    #[serde(default)] pub record_best_ratio:        Option<FileRecord>,
    #[serde(default)] pub encode_sessions:          Vec<EncodeSession>,
    #[serde(default)] pub extract_sessions:         Vec<ExtractSession>,
}
#[cfg(test)]
mod file_status_tests {
    use super::FileStatus;

    /// Le JSON doit rester celui du type `FileResult.status` de l'interface.
    #[test]
    fn serializes_as_lowercase_strings() {
        for (status, text) in [
            (FileStatus::Ok, "\"ok\""),
            (FileStatus::Error, "\"error\""),
            (FileStatus::Skipped, "\"skipped\""),
            (FileStatus::Cancelled, "\"cancelled\""),
        ] {
            assert_eq!(serde_json::to_string(&status).unwrap(), text);
            assert_eq!(serde_json::from_str::<FileStatus>(text).unwrap(), status);
        }
        assert!(serde_json::from_str::<FileStatus>("\"OK\"").is_err());
    }
}
