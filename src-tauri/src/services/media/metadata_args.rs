//! Arguments FFmpeg de métadonnées de sortie : titre du fichier, mention « encodeur »,
//! titres des pistes, tags globaux, chapitres et pièces jointes.
//!
//! Fonctions pures (aucun état global, aucun FFmpeg) : testables isolément. Les constantes
//! décrivent les valeurs possibles des champs `*_mode` d'`EncodeJob` ; toute valeur inconnue
//! retombe sur le comportement historique (« keep »).

// ─── Métadonnées de sortie : titre du fichier et mention « encodeur » ───────

/// `EncodeJob::title_mode` : le titre de la source est conservé (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const TITLE_KEEP: &str = "keep";
/// `EncodeJob::title_mode` : le titre est supprimé.
pub const TITLE_CLEAR: &str = "clear";
/// `EncodeJob::title_mode` : le nom nettoyé devient le titre.
pub const TITLE_CLEANED: &str = "cleaned";

/// `EncodeJob::encoder_tag` : FFmpeg écrit sa mention habituelle (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const ENCODER_FFMPEG: &str = "ffmpeg";
/// `EncodeJob::encoder_tag` : les pistes encodées sont marquées « RenCodeX ».
pub const ENCODER_RENCODEX: &str = "rencodex";
/// `EncodeJob::encoder_tag` : mention minimale, sans numéro de version (`-fflags +bitexact`).
pub const ENCODER_NONE: &str = "none";

/// Valeur écrite dans le tag `encoder` des pistes quand `encoder_tag == "rencodex"`.
pub const ENCODER_BRAND: &str = "RenCodeX";

/// Texte sûr pour une valeur de métadonnée : sans caractères de contrôle
/// (retours à la ligne, tabulations…), sans espaces de bord.
pub fn sanitize_metadata_text(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string()
}

/// Arguments FFmpeg du titre global du fichier de sortie.
///
/// - `keep` (et toute valeur inconnue) → rien : `-map_metadata 0` reporte le titre de la source ;
/// - `clear` → `-metadata title=` (une valeur vide SUPPRIME le tag, vérifié sur FFmpeg 6.1) ;
/// - `cleaned` → `-metadata title=<nom nettoyé>` ; un nom vide après nettoyage n'écrit rien
///   (on ne vide jamais un titre par accident).
pub fn title_metadata_args(mode: &str, cleaned_title: &str) -> Vec<String> {
    match mode {
        TITLE_CLEAR => vec!["-metadata".into(), "title=".into()],
        TITLE_CLEANED => {
            let t = sanitize_metadata_text(cleaned_title);
            if t.is_empty() {
                Vec::new()
            } else {
                vec!["-metadata".into(), format!("title={t}")]
            }
        }
        _ => Vec::new(),
    }
}

/// Arguments globaux (niveau fichier) de la mention « encodeur ».
///
/// Seul `none` ajoute quelque chose : `-fflags +bitexact` supprime les numéros de version
/// (« Lavf60.16.100 » → « Lavf » en MKV ; tag `encoder` du fichier absent en MP4).
///
/// ⚠ Le tag `encoder` du FICHIER ne peut pas être personnalisé : le muxer FFmpeg le réécrit
/// systématiquement (`-metadata encoder=RenCodeX` est ignoré en MKV comme en MP4, vérifié sur
/// FFmpeg 6.1). C'est pourquoi « rencodex » passe par les tags de PISTE (`encoder_stream_args`).
pub fn encoder_format_args(encoder_tag: &str) -> Vec<String> {
    if encoder_tag == ENCODER_NONE {
        vec!["-fflags".into(), "+bitexact".into()]
    } else {
        Vec::new()
    }
}

/// `-metadata:s:<spec> encoder=RenCodeX` pour une piste de sortie ENCODÉE (`spec` : `v:0`, `a:1`,
/// `s:0`, ou `a` pour toutes les pistes audio). Vide hors mode « rencodex ».
///
/// Seules les pistes que FFmpeg encode reçoivent la marque (celles qu'il marque lui-même
/// « Lavc… ») : une piste copiée garde le tag de sa source.
pub fn encoder_stream_args(encoder_tag: &str, spec: &str) -> Vec<String> {
    if encoder_tag == ENCODER_RENCODEX {
        vec![format!("-metadata:s:{spec}"), format!("encoder={ENCODER_BRAND}")]
    } else {
        Vec::new()
    }
}

// ─── Métadonnées de sortie : titres des pistes audio et chapitres ───────────

/// `EncodeJob::track_title_mode` : titres des pistes audio de la source conservés (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const TRACK_TITLE_KEEP: &str = "keep";
/// `EncodeJob::track_title_mode` : titres des pistes audio supprimés.
pub const TRACK_TITLE_CLEAR: &str = "clear";
/// `EncodeJob::track_title_mode` : titres réécrits « <Langue> <canaux> » (ex. « Français 5.1 »).
pub const TRACK_TITLE_NORMALIZE: &str = "normalize";

/// `EncodeJob::chapters_mode` : chapitres de la source conservés (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const CHAPTERS_KEEP: &str = "keep";
/// `EncodeJob::chapters_mode` : aucun chapitre dans la sortie.
pub const CHAPTERS_REMOVE: &str = "remove";

/// Disposition « usuelle » d'un nombre de canaux (`6` → `5.1`), ou `None` si inconnu / 0.
///
/// Le nombre de canaux (ffprobe `channels`) suffit : on ne se fie pas à `channel_layout`,
/// dont les variantes (`5.1(side)`, `5.1(back)`…) désignent toutes un 5.1.
pub fn channel_layout_label(channels: u32) -> Option<&'static str> {
    match channels {
        1 => Some("1.0"),
        2 => Some("2.0"),
        3 => Some("2.1"),
        4 => Some("4.0"),
        5 => Some("5.0"),
        6 => Some("5.1"),
        7 => Some("6.1"),
        8 => Some("7.1"),
        _ => None,
    }
}

/// Titre normalisé d'une piste audio : « Français 5.1 », « Anglais 2.0 »…
///
/// - langue inconnue (`und`, code hors table) → `None` : on ne remplace pas un titre par
///   un libellé inventé, le titre de la source est alors conservé ;
/// - nombre de canaux inconnu (analyse ancienne) ou sans disposition usuelle → la langue seule.
pub fn normalized_audio_title(lang: &str, channels: Option<u32>) -> Option<String> {
    let name = crate::utils::lang_display_name(lang);
    if name == "Inconnu" {
        return None;
    }
    Some(match channels.and_then(channel_layout_label) {
        Some(layout) => format!("{name} {layout}"),
        None => name.to_string(),
    })
}

/// `-metadata:s:<spec> title=…` d'une piste audio de sortie (`spec` : `a:0`, `a:1`…).
///
/// - `keep` (et toute valeur inconnue) → rien : le titre de la source est reporté ;
/// - `clear` → `title=` (valeur vide = tag SUPPRIMÉ, même mécanisme que le titre du fichier) ;
/// - `normalize` → `title=<Langue> <canaux>` ; langue inconnue → rien (voir `normalized_audio_title`).
///
/// `lang` est la langue EFFECTIVE de la piste (surcharges « und » déjà appliquées).
pub fn audio_title_args(mode: &str, spec: &str, lang: &str, channels: Option<u32>) -> Vec<String> {
    match mode {
        TRACK_TITLE_CLEAR => vec![format!("-metadata:s:{spec}"), "title=".into()],
        TRACK_TITLE_NORMALIZE => match normalized_audio_title(lang, channels) {
            Some(t) => vec![format!("-metadata:s:{spec}"), format!("title={t}")],
            None => Vec::new(),
        },
        _ => Vec::new(),
    }
}

/// `-metadata:s:<spec> title=…` imposé à la main (`spec` : `a:0`, `s:1`…). Un titre vide
/// SUPPRIME le tag (même mécanisme que `audio_title_args` en mode « clear »).
pub fn track_title_edit_args(spec: &str, title: &str) -> Vec<String> {
    vec![format!("-metadata:s:{spec}"), format!("title={title}")]
}

/// Valeur de `-map_chapters` : `0` (chapitres de l'entrée 0, défaut) ou `-1` (aucun chapitre).
/// Toute valeur inconnue conserve les chapitres : on ne supprime jamais par accident.
pub fn chapters_map_value(mode: &str) -> &'static str {
    if mode == CHAPTERS_REMOVE { "-1" } else { "0" }
}

// ─── Métadonnées de sortie : tags globaux et pièces jointes ─────────────────

/// `EncodeJob::metadata_mode` : tags globaux de la source reportés (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const METADATA_KEEP: &str = "keep";
/// `EncodeJob::metadata_mode` : aucun tag global.
pub const METADATA_CLEAR: &str = "clear";
/// `EncodeJob::metadata_mode` : aucun tag global, sauf le titre de la source.
pub const METADATA_TITLE_ONLY: &str = "title_only";

/// `EncodeJob::attachments_mode` : aucune pièce jointe mappée (défaut = comportement historique).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const ATTACHMENTS_REMOVE: &str = "remove";
/// `EncodeJob::attachments_mode` : pièces jointes de la source reprises (`-map 0:t?`).
pub const ATTACHMENTS_KEEP: &str = "keep";

/// Arguments `-map_metadata` des tags GLOBAUX du fichier de sortie.
///
/// - `keep` (et toute valeur inconnue) → `-map_metadata 0` : tags de la source reportés
///   (commande historique, inchangée) ;
/// - `clear` / `title_only` → `-map_metadata:g -1` : aucun tag global reporté.
///
/// ⚠ Le suffixe `:g` est indispensable : un `-map_metadata -1` nu supprime AUSSI les tags de
/// piste (langue, titres) et ceux des pièces jointes (`filename` / `mimetype`) — sans eux,
/// FFmpeg refuse d'écrire une pièce jointe MKV (« Attachment stream has no filename tag »).
/// Vérifié sur FFmpeg 6.1 : avec `:g`, langues et pièces jointes sont conservées.
pub fn metadata_map_args(mode: &str) -> Vec<String> {
    match mode {
        METADATA_CLEAR | METADATA_TITLE_ONLY => vec!["-map_metadata:g".into(), "-1".into()],
        _ => vec!["-map_metadata".into(), "0".into()],
    }
}

/// Titre de la source à réécrire en mode `title_only` (`-metadata title=…`).
///
/// Vide si le mode n'est pas `title_only` ou si la source n'a pas de titre. L'appelant ne
/// l'ajoute que si `title_metadata_args` n'a rien écrit : « clear » / « cleaned » sont un choix
/// explicite de titre de sortie et l'emportent (deux `-metadata title=` seraient ambigus).
pub fn kept_source_title_args(metadata_mode: &str, source_title: &str) -> Vec<String> {
    if metadata_mode != METADATA_TITLE_ONLY {
        return Vec::new();
    }
    let t = sanitize_metadata_text(source_title);
    if t.is_empty() {
        Vec::new()
    } else {
        vec!["-metadata".into(), format!("title={t}")]
    }
}

/// `-map 0:t?` : reprend les pièces jointes de la source (polices ASS, jaquette).
///
/// - `remove` (et toute valeur inconnue) → rien : FFmpeg ne reprend pas les pièces jointes
///   avec des `-map` explicites (comportement historique) ;
/// - `keep` → `-map 0:t?` (le `?` rend le flux optionnel : source sans pièce jointe = pas d'erreur) ;
/// - MP4 → rien dans tous les cas : le muxer MP4 ne sait pas écrire de flux « attachment »
///   (FFmpeg échouerait), la demande est donc ignorée.
pub fn attachments_map_args(mode: &str, container: &str) -> Vec<String> {
    if mode == ATTACHMENTS_KEEP && container != "mp4" {
        vec!["-map".into(), "0:t?".into()]
    } else {
        Vec::new()
    }
}
