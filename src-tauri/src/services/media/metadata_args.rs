//! Arguments FFmpeg de métadonnées de sortie : titre du fichier, mention « encodeur »,
//! titres des pistes, tags globaux, chapitres et pièces jointes.
//!
//! Fonctions pures (aucun état global, aucun FFmpeg) : testables isolément. Les constantes
//! décrivent les valeurs possibles des champs `*_mode` d'`EncodeJob` ; toute valeur inconnue
//! retombe sur le comportement historique (« keep »).

use crate::models::ChapterInfo;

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

/// Nom d'une variante régionale (« fre » + « CA » → « Français canadien »), ou `None` si la
/// région n'a pas de nom propre (FR, US…) : la langue seule est alors utilisée.
/// Miroir de `REGIONAL_NAMES` (`trackTitles.ts`).
pub fn regional_display_name(lang: &str, region: &str) -> Option<&'static str> {
    match (lang, region.trim().to_ascii_uppercase().as_str()) {
        ("fre", "CA") => Some("Français canadien"),
        ("fre", "BE") => Some("Français belge"),
        ("fre", "CH") => Some("Français suisse"),
        _ => None,
    }
}

/// Titre normalisé d'une piste audio : « Français 5.1 », « Français canadien 5.1 », « Anglais 2.0 »…
///
/// - langue inconnue (`und`, code hors table) → `None` : on ne remplace pas un titre par
///   un libellé inventé, le titre de la source est alors conservé ;
/// - région nommée (`regional_display_name`) → la variante remplace le nom de la langue ;
/// - nombre de canaux inconnu (analyse ancienne) ou sans disposition usuelle → la langue seule.
pub fn normalized_audio_title(lang: &str, channels: Option<u32>, region: Option<&str>) -> Option<String> {
    let base = crate::utils::lang_display_name(lang);
    if base == "Inconnu" {
        return None;
    }
    let name = region.and_then(|r| regional_display_name(lang, r)).unwrap_or(base);
    Some(match channels.and_then(channel_layout_label) {
        Some(layout) => format!("{name} {layout}"),
        None => name.to_string(),
    })
}

/// Résolution « usuelle » d'une vidéo (`1920×800` → `1080p`), ou `None` si les dimensions sont
/// inconnues. La LARGEUR prime : les films en scope (1920×800) gardent leur classe (1080p).
/// Miroir de `videoResolutionLabel` (`trackTitles.ts`).
pub fn video_resolution_label(width: Option<u32>, height: Option<u32>) -> Option<String> {
    let h = match (width, height) {
        (Some(w), _) if w >= 3200 => 2160,
        (Some(w), _) if w >= 2400 => 1440,
        (Some(w), _) if w >= 1700 => 1080,
        (Some(w), _) if w >= 1100 => 720,
        (Some(w), h) if w >= 700 => if h.unwrap_or(0) > 500 { 576 } else { 480 },
        (_, Some(h)) if h > 0 => h,
        _ => return None,
    };
    Some(format!("{h}p"))
}

/// Libellé d'un codec vidéo dans un titre (`hevc` → `HEVC`, `h264` → `H.264`).
pub fn video_codec_label(codec: &str) -> String {
    match codec.to_ascii_lowercase().as_str() {
        "hevc" | "h265" => "HEVC".into(),
        "h264" | "avc" => "H.264".into(),
        "av1" => "AV1".into(),
        "vp9" => "VP9".into(),
        "vc1" => "VC-1".into(),
        "mpeg2video" => "MPEG-2".into(),
        "mpeg4" => "MPEG-4".into(),
        other => other.to_ascii_uppercase(),
    }
}

/// Titre normalisé d'une piste vidéo : « 1080p HEVC ». `codec` = codec de la SORTIE (celui de la
/// source en copie, `hevc` ou `h264` selon le codec choisi si la vidéo est ré-encodée). Dimensions inconnues → `None` : le titre
/// de la source est alors conservé (on n'invente pas de libellé).
pub fn normalized_video_title(width: Option<u32>, height: Option<u32>, codec: &str) -> Option<String> {
    let res = video_resolution_label(width, height)?;
    Some(format!("{res} {}", video_codec_label(codec)))
}

/// `-metadata:s:<spec> title=…` d'une piste audio de sortie (`spec` : `a:0`, `a:1`…).
///
/// - `keep` (et toute valeur inconnue) → rien : le titre de la source est reporté ;
/// - `clear` → `title=` (valeur vide = tag SUPPRIMÉ, même mécanisme que le titre du fichier) ;
/// - `normalize` → `title=<Langue> <canaux>` ; langue inconnue → rien (voir `normalized_audio_title`).
///
/// `lang` est la langue EFFECTIVE de la piste (surcharges « und » déjà appliquées) ; `region`
/// celle du flux (correction manuelle déjà appliquée par le frontend).
pub fn audio_title_args(mode: &str, spec: &str, lang: &str, channels: Option<u32>, region: Option<&str>) -> Vec<String> {
    match mode {
        TRACK_TITLE_CLEAR => vec![format!("-metadata:s:{spec}"), "title=".into()],
        TRACK_TITLE_NORMALIZE => match normalized_audio_title(lang, channels, region) {
            Some(t) => vec![format!("-metadata:s:{spec}"), format!("title={t}")],
            None => Vec::new(),
        },
        _ => Vec::new(),
    }
}

/// Noms sous lesquels un codec source apparaît dans un titre de piste, du plus long au plus court
/// (« DTS-HD MA » avant « DTS »). Vide = codec non reconnu : le titre n'est jamais touché.
fn codec_title_aliases(codec: &str) -> &'static [&'static str] {
    match codec.to_ascii_lowercase().as_str() {
        "flac" => &["FLAC"],
        "ac3" => &["Dolby Digital", "AC-3", "AC3", "DD"],
        "eac3" => &["Dolby Digital Plus", "E-AC-3", "E-AC3", "EAC3", "DD+", "DDP"],
        "dts" => &["DTS-HD MA", "DTS-HD.MA", "DTS-HD", "DTS-ES", "DTS"],
        "truehd" => &["Dolby TrueHD", "TrueHD"],
        "aac" => &["AAC"],
        "opus" => &["Opus"],
        "mp3" => &["MP3"],
        "vorbis" => &["Vorbis"],
        "subrip" | "srt" => &["SubRip", "SRT"],
        "ass" | "ssa" => &["ASS", "SSA"],
        c if c.starts_with("pcm") => &["LPCM", "PCM"],
        _ => &[],
    }
}

/// Libellé d'un codec CIBLE tel qu'on l'écrit dans un titre. `None` = pas de libellé usuel
/// (ex. `mov_text`) : le titre n'est pas réécrit.
fn codec_title_label(target: &str) -> Option<&'static str> {
    match target.to_ascii_lowercase().as_str() {
        "aac" => Some("AAC"),
        "ac3" => Some("AC3"),
        "opus" => Some("Opus"),
        "srt" => Some("SRT"),
        "ass" => Some("ASS"),
        _ => None,
    }
}

/// Met à jour le codec cité dans le titre d'une piste RÉ-ENCODÉE / CONVERTIE :
/// « JP FLAC 2.0 » + FLAC → AAC = « JP AAC 2.0 ».
///
/// Renvoie `None` quand il n'y a rien à changer : codec source absent du titre, codec cible
/// sans libellé usuel, ou titre déjà au bon codec. Seul un mot entier est remplacé
/// (« DTS » dans « DTSX » n'est pas touché) et seule la première occurrence l'est.
pub fn refresh_codec_in_title(title: &str, source_codec: &str, target_codec: &str) -> Option<String> {
    let label = codec_title_label(target_codec)?;
    // Minuscules ASCII : même longueur en octets que `title`, donc mêmes indices.
    let lower = title.to_ascii_lowercase();
    let bytes = title.as_bytes();
    let is_word = |b: u8| b.is_ascii_alphanumeric();
    for alias in codec_title_aliases(source_codec) {
        let needle = alias.to_ascii_lowercase();
        let mut from = 0usize;
        while let Some(pos) = lower[from..].find(&needle) {
            let start = from + pos;
            let end = start + needle.len();
            let before_ok = start == 0 || !is_word(bytes[start - 1]);
            let after_ok = end >= bytes.len() || !is_word(bytes[end]);
            if before_ok && after_ok {
                if &title[start..end] == label {
                    return None;
                }
                return Some(format!("{}{}{}", &title[..start], label, &title[end..]));
            }
            from = start + 1; // le motif commence par un caractère ASCII : frontière valide
        }
    }
    None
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

/// Chapitres édités à la main à écrire dans la sortie, ou `None` quand la source décide.
///
/// - mode « remove » : `None` — la suppression demandée l'emporte sur toute édition ;
/// - liste vide : `None` — plus aucun chapitre (voir `chapters_map_arg`, `-1`) ;
/// - liste non vide : `Some` — elle est écrite dans un fichier FFMETADATA relu en entrée.
pub fn active_custom_chapters<'a>(
    mode: &str,
    custom: &'a Option<Vec<ChapterInfo>>,
) -> Option<&'a [ChapterInfo]> {
    if mode == CHAPTERS_REMOVE {
        return None;
    }
    match custom {
        Some(list) if !list.is_empty() => Some(list.as_slice()),
        _ => None,
    }
}

/// Valeur de `-map_chapters` en tenant compte des chapitres édités.
///
/// `chapters_input` : index de l'entrée FFmpeg portant le fichier FFMETADATA des chapitres.
/// - mode « remove » → `-1` ;
/// - liste éditée non vide → `chapters_input` ;
/// - liste éditée vide (tout supprimé) → `-1` ;
/// - pas d'édition → `chapters_map_value(mode)` (`0` ou `-1`).
pub fn chapters_map_arg(mode: &str, custom: &Option<Vec<ChapterInfo>>, chapters_input: usize) -> String {
    if mode == CHAPTERS_REMOVE {
        return "-1".to_string();
    }
    match custom {
        Some(list) if list.is_empty() => "-1".to_string(),
        Some(_) => chapters_input.to_string(),
        None => chapters_map_value(mode).to_string(),
    }
}

/// Échappe une valeur FFMETADATA : `=`, `;`, `#`, `\` et le retour à la ligne sont précédés d'un `\`.
fn ffmetadata_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars() {
        if matches!(c, '=' | ';' | '#' | '\\' | '\n') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Contenu d'un fichier FFMETADATA (`-f ffmetadata`) décrivant ces chapitres, au millième de seconde.
///
/// Les chapitres sont triés par début ; ceux dont le début est négatif ou non fini sont ignorés ;
/// la fin est ramenée au début du chapitre suivant (pas de chevauchement) et reste strictement
/// supérieure au début. Les titres passent par `sanitize_metadata_text` (aucun caractère de contrôle).
pub fn chapters_ffmetadata(chapters: &[ChapterInfo]) -> String {
    let mut list: Vec<&ChapterInfo> = chapters
        .iter()
        .filter(|c| c.start_secs.is_finite() && c.start_secs >= 0.0)
        .collect();
    list.sort_by(|a, b| a.start_secs.partial_cmp(&b.start_secs).unwrap_or(std::cmp::Ordering::Equal));

    let ms = |secs: f64| -> i64 { (secs * 1000.0).round() as i64 };
    let mut out = String::from(";FFMETADATA1\n");
    for (i, c) in list.iter().enumerate() {
        let start = ms(c.start_secs);
        let next_start = list.get(i + 1).map(|n| ms(n.start_secs));
        // Fin invalide (absente, non finie ou avant le début) : le chapitre court jusqu'au suivant.
        let mut end = if c.end_secs.is_finite() && ms(c.end_secs) > start {
            ms(c.end_secs)
        } else {
            next_start.unwrap_or(start + 1)
        };
        if let Some(next) = next_start {
            end = end.min(next);
        }
        if end <= start {
            end = start + 1;
        }
        out.push_str("[CHAPTER]\nTIMEBASE=1/1000\n");
        out.push_str(&format!("START={start}\nEND={end}\n"));
        let title = sanitize_metadata_text(&c.title);
        if !title.is_empty() {
            out.push_str(&format!("title={}\n", ffmetadata_escape(&title)));
        }
    }
    out
}

/// Fichier temporaire FFMETADATA des chapitres d'un job (un fichier par `job_id`).
pub fn chapters_meta_path(job_id: &str) -> std::path::PathBuf {
    let safe: String = job_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' })
        .collect();
    std::env::temp_dir().join(format!("rencodex_chapters_{safe}.ffmeta"))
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


#[cfg(test)]
mod refresh_codec_tests {
    use super::refresh_codec_in_title as r;

    #[test]
    fn flac_to_aac() {
        assert_eq!(r("JP FLAC 2.0", "flac", "aac").as_deref(), Some("JP AAC 2.0"));
    }
    #[test]
    fn case_insensitive_and_long_alias_first() {
        assert_eq!(r("EN dts-hd ma 7.1", "dts", "ac3").as_deref(), Some("EN AC3 7.1"));
    }
    #[test]
    fn eac3_plus() {
        assert_eq!(r("FR DD+ 5.1", "eac3", "aac").as_deref(), Some("FR AAC 5.1"));
    }
    #[test]
    fn subtitles_ass_to_srt() {
        assert_eq!(r("FR ASS", "ass", "srt").as_deref(), Some("FR SRT"));
    }
    #[test]
    fn untouched_cases() {
        assert_eq!(r("JP AAC 2.0", "aac", "aac"), None); // déjà au bon codec
        assert_eq!(r("Français 5.1", "flac", "aac"), None); // codec absent du titre
        assert_eq!(r("JP FLAC 2.0", "flac", "mov_text"), None); // pas de libellé cible
        assert_eq!(r("JP DTSX 2.0", "dts", "aac"), None); // mot entier seulement
        assert_eq!(r("", "flac", "aac"), None);
        assert_eq!(r("JP FLAC", "unknowncodec", "aac"), None);
    }
    #[test]
    fn non_ascii_titles_keep_their_text() {
        assert_eq!(r("Français FLAC 2.0", "flac", "opus").as_deref(), Some("Français Opus 2.0"));
    }
}

#[cfg(test)]
mod chapters_edit_tests {
    use super::*;

    fn c(start: f64, end: f64, title: &str) -> ChapterInfo {
        ChapterInfo { start_secs: start, end_secs: end, title: title.into() }
    }

    #[test]
    fn ffmetadata_lists_chapters_in_milliseconds() {
        let out = chapters_ffmetadata(&[c(0.0, 90.5, "Intro"), c(90.5, 300.0, "Suite")]);
        assert_eq!(
            out,
            ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=90500\ntitle=Intro\n\
             [CHAPTER]\nTIMEBASE=1/1000\nSTART=90500\nEND=300000\ntitle=Suite\n"
        );
    }

    #[test]
    fn ffmetadata_sorts_clamps_overlaps_and_skips_invalid_starts() {
        let out = chapters_ffmetadata(&[
            c(100.0, 500.0, "B"), // chevauche C → fin ramenée à 200 s
            c(0.0, 100.0, "A"),
            c(200.0, 200.0, "C"), // fin <= début → +1 ms
            c(-5.0, 10.0, "neg"),
            c(f64::NAN, 10.0, "nan"),
        ]);
        assert!(!out.contains("neg") && !out.contains("nan"), "{out}");
        assert!(out.find("title=A").unwrap() < out.find("title=B").unwrap());
        assert!(out.contains("START=100000\nEND=200000\ntitle=B"), "{out}");
        assert!(out.contains("START=200000\nEND=200001\ntitle=C"), "{out}");
    }

    #[test]
    fn ffmetadata_extends_an_invalid_end_to_the_next_chapter() {
        let out = chapters_ffmetadata(&[c(0.0, 0.0, "A"), c(30.0, f64::NAN, "B"), c(60.0, 90.0, "C")]);
        assert!(out.contains("START=0\nEND=30000\ntitle=A"), "{out}");
        assert!(out.contains("START=30000\nEND=60000\ntitle=B"), "{out}");
        assert!(out.contains("START=60000\nEND=90000\ntitle=C"), "{out}");
    }

    #[test]
    fn ffmetadata_escapes_special_characters_and_drops_control_chars() {
        let out = chapters_ffmetadata(&[c(0.0, 1.0, "a=b;c#d\\e\nf")]);
        // `\n` est un caractère de contrôle : retiré avant l'échappement.
        assert!(out.contains("title=a\\=b\\;c\\#d\\\\ef\n"), "{out}");
    }

    #[test]
    fn ffmetadata_omits_empty_titles() {
        let out = chapters_ffmetadata(&[c(0.0, 1.0, "  ")]);
        assert!(!out.contains("title="), "{out}");
        assert!(out.contains("START=0\nEND=1000"), "{out}");
    }

    #[test]
    fn map_chapters_value_follows_edits_and_mode() {
        let some = Some(vec![c(0.0, 1.0, "A")]);
        let empty: Option<Vec<ChapterInfo>> = Some(vec![]);
        assert_eq!(chapters_map_arg("keep", &None, 3), "0");
        assert_eq!(chapters_map_arg("remove", &None, 3), "-1");
        assert_eq!(chapters_map_arg("keep", &some, 3), "3");
        assert_eq!(chapters_map_arg("keep", &empty, 3), "-1");
        assert_eq!(chapters_map_arg("remove", &some, 3), "-1");
        assert_eq!(chapters_map_arg("n'importe quoi", &some, 2), "2");
    }

    #[test]
    fn active_custom_chapters_ignores_removal_and_empty_lists() {
        let some = Some(vec![c(0.0, 1.0, "A")]);
        assert!(active_custom_chapters("keep", &some).is_some());
        assert!(active_custom_chapters("remove", &some).is_none());
        assert!(active_custom_chapters("keep", &Some(vec![])).is_none());
        assert!(active_custom_chapters("keep", &None).is_none());
    }

    #[test]
    fn meta_path_is_per_job_and_filesystem_safe() {
        let p = chapters_meta_path("job/../x:1");
        let name = p.file_name().unwrap().to_string_lossy().to_string();
        assert_eq!(name, "rencodex_chapters_job____x_1.ffmeta");
        assert_ne!(chapters_meta_path("a"), chapters_meta_path("b"));
    }
}

#[cfg(test)]
mod video_title_tests {
    use super::{normalized_video_title as t, video_codec_label as l};

    #[test]
    fn libelle_du_codec_de_sortie() {
        assert_eq!(l("hevc"), "HEVC");
        assert_eq!(l("h264"), "H.264");
        assert_eq!(l("H264"), "H.264");
    }

    #[test]
    fn titre_normalise_suit_le_codec_de_sortie() {
        assert_eq!(t(Some(1920), Some(1080), "hevc").as_deref(), Some("1080p HEVC"));
        assert_eq!(t(Some(1920), Some(1080), "h264").as_deref(), Some("1080p H.264"));
        assert_eq!(t(None, None, "h264"), None); // dimensions inconnues : titre de la source conservé
    }
}

#[cfg(test)]
mod audio_title_tests {
    use super::{audio_title_args, normalized_audio_title as t};

    #[test]
    fn variante_regionale_nommee() {
        assert_eq!(t("fre", Some(6), Some("CA")).as_deref(), Some("Français canadien 5.1"));
        assert_eq!(t("fre", Some(2), Some("ca")).as_deref(), Some("Français canadien 2.0"));
        assert_eq!(t("fre", None, Some("BE")).as_deref(), Some("Français belge"));
    }

    #[test]
    fn region_sans_nom_propre_garde_la_langue() {
        assert_eq!(t("fre", Some(6), Some("FR")).as_deref(), Some("Français 5.1"));
        assert_eq!(t("fre", Some(6), None).as_deref(), Some("Français 5.1"));
        assert_eq!(t("eng", Some(2), Some("CA")).as_deref(), Some("Anglais 2.0"));
        assert_eq!(t("und", Some(2), Some("CA")), None);
    }

    #[test]
    fn arguments_ffmpeg_en_mode_normaliser() {
        assert_eq!(
            audio_title_args("normalize", "a:1", "fre", Some(6), Some("CA")),
            vec!["-metadata:s:a:1".to_string(), "title=Français canadien 5.1".to_string()]
        );
        assert!(audio_title_args("keep", "a:1", "fre", Some(6), Some("CA")).is_empty());
    }
}
