//! Construction de la ligne de commande FFmpeg d'un job d'encodage.
//!
//! Tout est pur (aucun état global, aucun FFmpeg) : `build_ffmpeg_args` est partagée entre
//! l'encodage réel et l'aperçu de commande affiché dans le front.

use std::collections::HashMap;

use crate::models::{EncodeJob, StreamInfo, StreamSubtitleRule, TrackEdit};
use crate::services::default_audio::{audio_disposition_args, AudioContext, OutAudio};
use crate::utils::normalize_lang;

use super::metadata_args::{
    active_custom_chapters, attachments_map_args, audio_title_args, chapters_map_arg,
    chapters_meta_path, encoder_format_args,
    encoder_stream_args, kept_source_title_args, metadata_map_args, refresh_codec_in_title,
    normalized_video_title, sanitize_metadata_text, title_metadata_args, track_title_edit_args,
    TRACK_TITLE_CLEAR, TRACK_TITLE_NORMALIZE,
};

// ─── Affichage de la commande ───────────────────────────────────────────────

/// Met un argument entre guillemets s'il contient des espaces ou des caractères
/// spéciaux, pour que la commande affichée soit copiable/collable dans un terminal.
pub fn quote_arg(arg: &str) -> String {
    let needs_quote = arg.is_empty()
        || arg.chars().any(|c| c.is_whitespace() || "\"'$`\\&|;<>()[]{}*?!#~".contains(c));
    if needs_quote {
        format!("\"{}\"", arg.replace('"', "\\\""))
    } else {
        arg.to_string()
    }
}

/// Reconstruit la ligne de commande FFmpeg complète (pour affichage dans le front).
pub fn format_command_line(program: &str, args: &[String]) -> String {
    let mut out = quote_arg(program);
    for a in args {
        out.push(' ');
        out.push_str(&quote_arg(a));
    }
    out
}

/// Variante lisible : une option (et sa valeur) par ligne. Affichage uniquement —
/// pour copier/coller, utiliser `format_command_line`.
pub fn format_command_multiline(program: &str, args: &[String]) -> String {
    let mut out = quote_arg(program);
    for (i, a) in args.iter().enumerate() {
        if i > 0 && a.starts_with('-') && a.len() > 1 {
            out.push_str("\n  ");
        } else {
            out.push(' ');
        }
        out.push_str(&quote_arg(a));
    }
    out
}

// ─── Piste de sous-titres « par défaut » ─────────────────────────────────────

/// Valeur de `default_sub_lang` : aucune piste de sous-titres par défaut.
pub const DEFAULT_SUB_NONE: &str = "__none__";

/// Vrai si le titre d'une piste indique une piste « forcée » ou pour malentendants :
/// on évite de la choisir comme piste par défaut quand une piste complète existe.
pub fn is_forced_or_sdh_title(title: &str) -> bool {
    let t = title.to_lowercase();
    ["forced", "forcé", "force", "sdh", "malentendant", "sourd", "hearing", "closed caption", "cc"]
        .iter()
        .any(|k| {
            if *k == "cc" || *k == "force" {
                // mots courts : uniquement en mot entier (évite « enforcement », « accord »…)
                t.split(|c: char| !c.is_alphanumeric()).any(|w| w == *k)
            } else {
                t.contains(k)
            }
        })
}

/// Choisit l'index (dans la liste des pistes de sortie) de la piste à marquer « par défaut ».
/// `tracks` = (langue, titre). Préfère une piste complète à une piste forcée/SDH de la
/// même langue ; à défaut, prend la première piste de cette langue.
pub fn pick_default_subtitle(tracks: &[(String, String)], wanted: &str) -> Option<usize> {
    let wanted = wanted.trim().to_lowercase();
    if wanted.is_empty() || wanted == DEFAULT_SUB_NONE {
        return None;
    }
    let same_lang = |t: &&(String, String)| t.0.trim().to_lowercase() == wanted;
    tracks
        .iter()
        .position(|t| same_lang(&t) && !is_forced_or_sdh_title(&t.1))
        .or_else(|| tracks.iter().position(|t| same_lang(&t)))
}

/// Arguments FFmpeg `-disposition:s:N` pour appliquer la piste par défaut.
///   - `wanted` vide  → aucun argument (les flags de la source sont conservés)
///   - `__none__`     → retire `default` de toutes les pistes
///   - une langue     → `+default` sur la piste choisie, `-default` sur les autres
///                      (les flags « forced » etc. ne sont jamais touchés)
///   - langue absente des pistes de sortie → aucun argument
pub fn subtitle_disposition_args(tracks: &[(String, String)], wanted: &str) -> Vec<String> {
    let wanted_trim = wanted.trim();
    if wanted_trim.is_empty() || tracks.is_empty() {
        return Vec::new();
    }
    let chosen = if wanted_trim == DEFAULT_SUB_NONE {
        None
    } else {
        match pick_default_subtitle(tracks, wanted_trim) {
            Some(i) => Some(i),
            None => return Vec::new(),
        }
    };
    let mut args = Vec::with_capacity(tracks.len() * 2);
    for i in 0..tracks.len() {
        args.push(format!("-disposition:s:{}", i));
        args.push(if Some(i) == chosen { "+default".to_string() } else { "-default".to_string() });
    }
    args
}

// ─── Corrections manuelles par piste (panneau « Pistes » d'un fichier) ──────

/// Réordonne des pistes selon `order` (index de flux SOURCE) : les pistes citées d'abord, dans
/// l'ordre cité, puis les autres dans l'ordre d'origine. Index inconnus ou répétés ignorés.
/// `order` vide → ordre d'origine inchangé.
pub fn order_streams<'a>(streams: Vec<&'a StreamInfo>, order: &[u32]) -> Vec<&'a StreamInfo> {
    let mut rest = streams;
    let mut out: Vec<&'a StreamInfo> = Vec::with_capacity(rest.len());
    for idx in order {
        if let Some(pos) = rest.iter().position(|s| s.index == *idx) {
            out.push(rest.remove(pos));
        }
    }
    out.extend(rest);
    out
}

/// Flags de disposition « d'attribut » d'une piste, imposés à la main : (nom FFmpeg, activé).
/// Noms FFmpeg : `hearing_impaired` (SDH), `visual_impaired` (audiodescription), `comment`,
/// `original`. Vide = aucun choix, le flag de la source est conservé.
pub type ExtraFlags = Vec<(&'static str, bool)>;

/// Fusionne les `-disposition:<kind>:N` AUTOMATIQUES (piste par défaut) et les choix MANUELS.
///
/// `kind` : `'a'` (audio) ou `'s'` (sous-titres) ; `manual[i]` = (défaut, forcé) de la piste de
/// SORTIE `i` (les pistes sans choix portent `(None, None)`).
///
/// - aucun choix manuel → `auto` repris tel quel (comportement historique inchangé) ;
/// - une piste « par défaut » désignée à la main → c'est la SEULE : toutes les autres perdent
///   `default`, y compris celles que les règles auto avaient choisies ;
/// - sinon, `default` retombe sur la règle auto pour les pistes sans choix ;
/// - `forced` n'est écrit que si l'utilisateur l'a demandé : sinon le flag de la source est conservé.
#[allow(dead_code)]
pub fn merge_dispositions(
    auto: &[String],
    kind: char,
    manual: &[(Option<bool>, Option<bool>)],
) -> Vec<String> {
    merge_dispositions_ext(auto, kind, manual, &[])
}

/// Comme [`merge_dispositions`], avec en plus les flags d'attribut (`extra[i]` = ceux de la piste
/// de SORTIE `i`, liste plus courte ou vide acceptée).
///
/// Un seul `-disposition:<kind>:N` par piste : FFmpeg ne retient que le dernier. Tous les flags
/// d'une piste sont donc écrits dans la MÊME valeur (`+default+forced+hearing_impaired`).
/// Un attribut absent de `extra` n'est jamais écrit : le flag de la source est conservé.
pub fn merge_dispositions_ext(
    auto: &[String],
    kind: char,
    manual: &[(Option<bool>, Option<bool>)],
    extra: &[ExtraFlags],
) -> Vec<String> {
    let no_extra = extra.iter().all(|e| e.is_empty());
    if no_extra && manual.iter().all(|m| m.0.is_none() && m.1.is_none()) {
        return auto.to_vec();
    }
    let prefix = format!("-disposition:{kind}:");
    let mut auto_default: std::collections::HashMap<usize, bool> = std::collections::HashMap::new();
    for pair in auto.chunks(2) {
        if let [flag, val] = pair {
            if let Some(n) = flag.strip_prefix(prefix.as_str()).and_then(|n| n.parse::<usize>().ok()) {
                auto_default.insert(n, val.starts_with('+'));
            }
        }
    }
    let manual_pick = manual.iter().any(|m| m.0 == Some(true));
    let count = manual
        .len()
        .max(extra.len())
        .max(auto_default.keys().max().map_or(0, |m| m + 1));
    let fl = |on: bool, name: &str| format!("{}{}", if on { '+' } else { '-' }, name);

    let mut args = Vec::new();
    for i in 0..count {
        let (m_def, m_forced) = manual.get(i).copied().unwrap_or((None, None));
        let def = m_def.or_else(|| {
            if manual_pick { Some(false) } else { auto_default.get(&i).copied() }
        });
        let mut val = String::new();
        if let Some(d) = def { val.push_str(&fl(d, "default")); }
        if let Some(f) = m_forced { val.push_str(&fl(f, "forced")); }
        for (name, on) in extra.get(i).into_iter().flatten() {
            val.push_str(&fl(*on, name));
        }
        if !val.is_empty() {
            args.push(format!("{prefix}{i}"));
            args.push(val);
        }
    }
    args
}

/// Millisecondes → secondes décimales pour `-itsoffset` (ex. 1500 → "1.500", -250 → "-0.250").
/// Arithmétique entière : pas d'erreur d'arrondi flottant.
pub fn format_offset_secs(ms: i64) -> String {
    let sign = if ms < 0 { "-" } else { "" };
    let abs = ms.unsigned_abs();
    format!("{sign}{}.{:03}", abs / 1000, abs % 1000)
}

// ─── Construction de la ligne de commande FFmpeg ────────────────────────────
//
// `build_ffmpeg_args` assemble des SECTIONS indépendantes (audio, sous-titres, vidéo,
// sortie). Chaque section renvoie ses propres listes d'arguments ; l'ordre final — qui est
// contractuel pour FFmpeg — n'est décidé qu'à un seul endroit : l'assemblage.

/// Construit les arguments FFmpeg d'un job (sans le binaire ni le spawn).
///
/// Fonction pure, partagée entre l'encodage réel et l'aperçu de commande affiché
/// dans le front. Retourne les arguments et, le cas échéant, l'avertissement de
/// repli audio (aucune piste ne correspond aux langues demandées).
pub fn build_ffmpeg_args(job: &EncodeJob) -> (Vec<String>, Option<String>) {
    let audio = build_audio_section(job);
    // Les entrées « décalées » des sous-titres internes viennent APRÈS celles de l'audio :
    // leur premier index = 0 (principal) + sous-titres externes + entrées audio décalées.
    let subs = build_subtitle_section(job, 1 + job.external_subs.len() + audio.extra_inputs.len());
    let video = build_video_section(job);

    // ⚠️ Ordre critique : tous les -i doivent précéder les -map.
    // Input 0 = fichier principal, inputs 1..N = sous-titres externes, puis le fichier principal
    // relu une fois par piste audio décalée, puis une fois par sous-titre interne décalé.
    let mut extra_inputs: Vec<ExtraInput> = audio.extra_inputs.iter().map(|&offset_ms| ExtraInput { path: None, offset_ms }).collect();
    extra_inputs.extend(subs.extra_inputs.iter().cloned());
    let mut cmd_args = input_args(job, &extra_inputs);

    // Chapitres édités à la main : fichier FFMETADATA relu comme DERNIÈRE entrée (il ne décale donc
    // aucun index de flux) ; `-map_chapters` le désigne en fin de commande. Le fichier est écrit par
    // l'appelant avant le lancement (`ChaptersFile::create`).
    let chapters_input = 1 + job.external_subs.len() + extra_inputs.len();
    let has_chapters_input = active_custom_chapters(&job.chapters_mode, &job.custom_chapters).is_some();
    if has_chapters_input {
        cmd_args.extend([
            "-f".into(), "ffmetadata".into(),
            "-i".into(), chapters_meta_path(&job.job_id).to_string_lossy().to_string(),
        ]);
    }

    // Pistes audio externes (Studio › Ajouter) : entrées APRÈS toutes les autres (aucun index existant ne bouge),
    // pistes de sortie après l'audio de la source.
    let mut audio = audio;
    push_external_audios(&mut audio, job, chapters_input + usize::from(has_chapters_input));
    for ext in &job.external_audios {
        if ext.offset_ms != 0 {
            cmd_args.extend(["-itsoffset".into(), format_offset_secs(ext.offset_ms)]);
        }
        cmd_args.extend(["-i".into(), ext.path.clone()]);
    }

    // Ordre des flux de sortie : vidéo, audio, sous-titres, pièces jointes.
    cmd_args.extend(["-map".into(), "0:v:0".into()]);
    cmd_args.extend(audio.maps);
    let subs_mapped = subs.count > 0;
    cmd_args.extend(subs.maps);
    if !subs_mapped { cmd_args.push("-sn".into()); }

    // Pièces jointes de la source (polices ASS, jaquette) : mappées en DERNIER pour ne pas
    // décaler l'ordre des autres flux. « remove » → aucun argument ajouté.
    cmd_args.extend(attachments_map_args(&job.attachments_mode, &job.container));

    // Codecs et réglages par flux.
    cmd_args.extend(video.args);
    cmd_args.extend(audio.codec_args);
    cmd_args.extend(audio.disposition_args);
    if !subs.meta.is_empty() {
        cmd_args.extend(subs.meta);
        // Les codecs sont spécifiés par piste via `codec_args` (ex: -c:s:0 subrip -c:s:1 copy)
        cmd_args.extend(subs.codec_args);
        cmd_args.extend(subs.disposition_args);
    }

    // Mention « encodeur » des pistes encodées (mode « rencodex ») : audio, puis
    // sous-titres, puis vidéo.
    cmd_args.extend(audio.encoder_meta);
    cmd_args.extend(subs.encoder_meta);
    cmd_args.extend(video.encoder_meta);

    cmd_args.extend(output_args(job, chapters_input));

    (cmd_args, audio.fallback_warning)
}

/// `-i` du fichier principal (input 0), des sous-titres externes (inputs 1..N), puis du même
/// fichier principal une fois par piste décalée (inputs N+1..) : d'abord les pistes audio, puis
/// les sous-titres internes.
///
/// `-itsoffset` est une option d'entrée : il doit précéder immédiatement son `-i`.
/// Un sous-titre interne stylé (`styled_subs`) est lu depuis son fichier ASS (entrée supplémentaire, `path`).
fn input_args(job: &EncodeJob, extra_inputs: &[ExtraInput]) -> Vec<String> {
    let mut args: Vec<String> = vec!["-i".into(), job.input_path.clone()];
    for ext in &job.external_subs {
        if ext.offset_ms != 0 {
            args.extend(["-itsoffset".into(), format_offset_secs(ext.offset_ms)]);
        }
        args.extend(["-i".into(), ext.path.clone()]);
    }
    for x in extra_inputs {
        if x.offset_ms != 0 || x.path.is_none() {
            args.extend(["-itsoffset".into(), format_offset_secs(x.offset_ms)]);
        }
        args.extend(["-i".into(), x.path.clone().unwrap_or_else(|| job.input_path.clone())]);
    }
    args
}

/// Entrée FFmpeg supplémentaire : le fichier principal relu avec un décalage (`path: None`), ou le fichier ASS stylé
/// d'un sous-titre interne (`path`, décalage éventuel de la piste).
#[derive(Clone, Debug)]
struct ExtraInput {
    path: Option<String>,
    offset_ms: i64,
}

/// Décalage de synchronisation (ms) imposé à une piste audio ; 0 = aucun.
fn audio_delay_ms(job: &EncodeJob, stream: &StreamInfo) -> i64 {
    job.track_edits
        .get(&stream.index.to_string())
        .and_then(|e| e.audio_delay_ms)
        .unwrap_or(0)
}

/// Décalage de synchronisation (ms) imposé à un sous-titre INTERNE ; 0 = aucun.
fn sub_delay_ms(job: &EncodeJob, stream: &StreamInfo) -> i64 {
    job.track_edits
        .get(&stream.index.to_string())
        .and_then(|e| e.sub_delay_ms)
        .unwrap_or(0)
}

/// Langue EFFECTIVE d'une piste : surcharge manuelle (`overrides`, clé = index de flux source)
/// sinon langue normalisée du flux.
fn effective_lang(overrides: &HashMap<String, String>, stream: &StreamInfo) -> String {
    let raw_lang = normalize_lang(&stream.language);
    overrides.get(&stream.index.to_string())
        .map(|s| s.as_str()).unwrap_or(&raw_lang).to_string()
}

/// Titre corrigé à la main pour une piste (nettoyé), s'il y en a un.
fn edited_title(job: &EncodeJob, stream: &StreamInfo) -> Option<String> {
    job.track_edits.get(&stream.index.to_string())
        .and_then(|e| e.title.as_deref())
        .map(sanitize_metadata_text)
}

/// Choix manuels (défaut, forcé) d'une piste, alignés sur son rang de SORTIE.
fn manual_flags(job: &EncodeJob, stream: &StreamInfo) -> (Option<bool>, Option<bool>) {
    let edit = job.track_edits.get(&stream.index.to_string());
    (edit.and_then(|e| e.default), edit.and_then(|e| e.forced))
}

/// Flags d'attribut imposés à la main pour une piste (SDH, audiodescription, commentaire, langue
/// originale), dans un ordre fixe. Absent = flag de la source conservé (rien n'est écrit).
fn manual_extra_flags(job: &EncodeJob, stream: &StreamInfo) -> ExtraFlags {
    let Some(e) = job.track_edits.get(&stream.index.to_string()) else { return Vec::new() };
    [
        ("hearing_impaired", e.hearing_impaired),
        ("visual_impaired", e.visual_impaired),
        ("comment", e.commentary),
        ("original", e.original),
    ]
    .into_iter()
    .filter_map(|(name, v)| v.map(|on| (name, on)))
    .collect()
}

/// Inclusion manuelle d'une piste (case à cocher) : `Some(b)` l'emporte sur la règle de langue.
fn manual_include(job: &EncodeJob, stream: &StreamInfo) -> Option<bool> {
    job.track_edits.get(&stream.index.to_string()).and_then(|e| e.included)
}

/// Au moins une piste de la liste a un choix d'inclusion manuel ?
fn has_manual_include(job: &EncodeJob, streams: &[&StreamInfo]) -> bool {
    streams.iter().any(|s| manual_include(job, s).is_some())
}

// ── Audio ───────────────────────────────────────────────────────────────────

/// Résultat de la section audio.
struct AudioSection {
    /// `-map` des pistes retenues (ou `-map 0:a` en repli).
    maps: Vec<String>,
    /// Nombre de pistes audio de sortie issues de la source (rang `a:N` de la première piste externe).
    out_count: usize,
    /// `-c:a:N`, `-b:a:N`, langue et titre de chaque piste.
    codec_args: Vec<String>,
    /// Tags `encoder` par piste (mode « rencodex ») : uniquement les pistes ré-encodées.
    encoder_meta: Vec<String>,
    /// `-disposition:a:N` (règles auto + choix manuels).
    disposition_args: Vec<String>,
    /// Avertissement du repli « toutes les pistes » (aucune langue ne correspond).
    fallback_warning: Option<String>,
    /// Décalages (ms) des entrées SUPPLÉMENTAIRES du fichier principal, une par piste audio
    /// décalée. L'entrée `k` (0-based dans cette liste) porte l'index `1 + sous-titres externes + k`.
    extra_inputs: Vec<i64>,
}

/// Filtre de normalisation du volume (EBU R128, une passe) d'une piste audio.
const AUDIO_NORMALIZE_FILTER: &str = "loudnorm=I=-16:TP=-1.5:LRA=11";

/// Règle audio appliquée quand rien n'est défini pour la piste : ré-encodage AAC.
fn default_audio_rule() -> crate::models::StreamAudioRule {
    crate::models::StreamAudioRule {
        action: "reencode".to_string(),
        target_codec: "aac".to_string(),
    }
}

/// Encodeur FFmpeg correspondant au codec audio cible de la règle.
fn audio_encoder_name(target_codec: &str) -> &'static str {
    match target_codec {
        "ac3"  => "ac3",
        "opus" => "libopus",
        _      => "aac",
    }
}

fn build_audio_section(job: &EncodeJob) -> AudioSection {
    let mut sec = AudioSection {
        maps: Vec::new(),
        out_count: 0,
        codec_args: Vec::new(),
        encoder_meta: Vec::new(),
        disposition_args: Vec::new(),
        fallback_warning: None,
        extra_inputs: Vec::new(),
    };

    let audio_streams: Vec<&StreamInfo> = job.streams.iter().filter(|s| s.codec_type == "audio").collect();
    let mut audio_index = 0usize;
    // Chaque piste audio de SORTIE, dans l'ordre (langue, titre, région) → flag « par défaut »
    let mut out_audios: Vec<OutAudio> = Vec::new();
    // Ordre de sortie voulu (panneau « Pistes ») : appliqué AVANT la boucle, donc avant tout
    // rang `a:N` (titres, flags, piste par défaut). Vide → ordre de la source.
    let ordered_audio = order_streams(audio_streams.clone(), &job.audio_order);
    // (défaut, forcé) manuels de chaque piste audio de SORTIE, dans l'ordre.
    let mut audio_manual: Vec<(Option<bool>, Option<bool>)> = Vec::new();
    let mut audio_extra: Vec<ExtraFlags> = Vec::new();

    for stream in &ordered_audio {
        let eff_lang = effective_lang(&job.audio_overrides, stream);

        let include = manual_include(job, stream).unwrap_or_else(|| {
            job.audio_langs.contains(&eff_lang)
                || (eff_lang == "und" && job.audio_langs.contains(&"und".to_string()))
        });
        if !include { continue; }

        sec.maps.push("-map".into());
        // Piste décalée : lue depuis une entrée supplémentaire du même fichier, précédée de
        // `-itsoffset` (marche aussi en copie, contrairement à un filtre `adelay`).
        let delay_ms = audio_delay_ms(job, stream);
        if delay_ms != 0 {
            let input_index = 1 + job.external_subs.len() + sec.extra_inputs.len();
            sec.extra_inputs.push(delay_ms);
            sec.maps.push(format!("{}:{}", input_index, stream.index));
        } else {
            sec.maps.push(format!("0:{}", stream.index));
        }
        let edit_title = edited_title(job, stream);
        // Les règles « audio par défaut » voient le titre corrigé à la main.
        let eff_title = edit_title.clone().unwrap_or_else(|| stream.title.clone());
        audio_manual.push(manual_flags(job, stream));
        audio_extra.push(manual_extra_flags(job, stream));
        out_audios.push(OutAudio::new(
            &eff_lang,
            &eff_title,
            stream.region.as_deref().unwrap_or(""),
        ));

        push_audio_track_args(&mut sec, job, stream, &eff_lang, audio_index, edit_title.as_deref());
        audio_index += 1;
    }

    // Repli « toutes les pistes » seulement si l'utilisateur n'a rien décidé à la main :
    // décocher volontairement toutes les pistes audio doit donner une sortie sans audio.
    sec.out_count = audio_index;
    if audio_index == 0 && !has_manual_include(job, &audio_streams) {
        push_audio_fallback(&mut sec, job, &audio_streams);
        sec.out_count = audio_streams.len();
    }

    // Flag « par défaut » audio : première règle (ordre de l'utilisateur) dont les conditions
    // correspondent ET dont la piste visée existe ; sinon `ifNone` (1re piste ou source inchangée).
    // Pas appliqué dans le repli « toutes les pistes » (audio_index == 0) : les pistes de
    // sortie ne sont alors pas connues une à une.
    let auto_disposition = if job.default_audio.enabled && audio_index > 0 {
        audio_auto_disposition(job, &out_audios)
    } else {
        Vec::new()
    };
    // Choix manuels « défaut » / « forcé » : passent après les règles auto, piste par piste.
    sec.disposition_args = merge_dispositions_ext(&auto_disposition, 'a', &audio_manual, &audio_extra);
    sec
}

/// Codec, débit, langue et titre d'UNE piste audio retenue (rang de sortie `audio_index`).
fn push_audio_track_args(
    sec: &mut AudioSection,
    job: &EncodeJob,
    stream: &StreamInfo,
    eff_lang: &str,
    audio_index: usize,
    edit_title: Option<&str>,
) {
    // Résoudre la règle pour ce stream
    let default_rule = default_audio_rule();
    let rule = job.stream_audio_rules
        .get(&stream.index.to_string())
        .unwrap_or(&default_rule);

    // Réglages propres à la piste (panneau « Pistes ») : ils remplacent la règle du profil.
    // Normaliser le volume impose de ré-encoder (impossible en copie).
    let edit = job.track_edits.get(&stream.index.to_string());
    let normalize = edit.and_then(|e| e.normalize).unwrap_or(false);
    let action = edit
        .and_then(|e| e.audio_action.as_deref())
        .unwrap_or(rule.action.as_str());
    let target_codec = edit
        .and_then(|e| e.audio_codec.as_deref())
        .unwrap_or(rule.target_codec.as_str());
    // Une coupe filtre l'audio (`aselect`) : impossible en copie.
    let cut = super::cuts::audio_filter(&job.cuts);
    let copy = action == "copy" && !normalize && cut.is_none();

    if copy {
        sec.codec_args.extend([
            format!("-c:a:{}", audio_index), "copy".into(),
            format!("-metadata:s:a:{}", audio_index), format!("language={}", eff_lang),
        ]);
    } else {
        let codec = audio_encoder_name(target_codec);
        sec.codec_args.extend([
            format!("-c:a:{}", audio_index), codec.into(),
            format!("-b:a:{}", audio_index), format!("{}k", job.audio_bitrate),
            format!("-metadata:s:a:{}", audio_index), format!("language={}", eff_lang),
        ]);
        // Coupe d'abord (ligne de temps de la source), puis normalisation : une seule chaîne par piste.
        let filters: Vec<&str> = cut.as_deref().into_iter()
            .chain(normalize.then_some(AUDIO_NORMALIZE_FILTER))
            .collect();
        if !filters.is_empty() {
            sec.codec_args.extend([format!("-filter:a:{}", audio_index), filters.join(",")]);
        }
        if normalize {
            // EBU R128 en une passe. `loudnorm` sur-échantillonne en interne (192 kHz) : on
            // fixe la sortie à 48 kHz, supportée par AAC, AC-3 et Opus.
            sec.codec_args.extend([format!("-ar:a:{}", audio_index), "48000".into()]);
        }
        sec.encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("a:{}", audio_index)));
    }
    // Titre de la piste (copiée ou ré-encodée) : conservé / effacé / normalisé, sauf titre
    // corrigé à la main, qui l'emporte (une seule écriture : pas de `-metadata` en double).
    match edit_title {
        Some(t) => sec.codec_args.extend(track_title_edit_args(&format!("a:{}", audio_index), t)),
        None => {
            let spec = format!("a:{}", audio_index);
            let mut args = audio_title_args(&job.track_title_mode, &spec, eff_lang, stream.channels, stream.region.as_deref());
            // Le titre de la source est reporté tel quel (aucun argument ci-dessus) : si la piste
            // est ré-encodée, le codec qu'il cite (« JP FLAC 2.0 ») est mis à jour (« JP AAC 2.0 »).
            if args.is_empty() && !copy {
                if let Some(t) = refresh_codec_in_title(&stream.title, &stream.codec_name, target_codec) {
                    args = track_title_edit_args(&spec, &sanitize_metadata_text(&t));
                }
            }
            sec.codec_args.extend(args);
        }
    }
}

/// Repli : aucune piste ne correspond aux langues — on mappe tout et on applique la règle
/// `__default__`.
///
/// BUG-05 : on avertit explicitement l'UI et les logs Rust pour que l'utilisateur sache
/// que des pistes non désirées (commentaires, audiodescription…) peuvent être incluses.
fn push_audio_fallback(sec: &mut AudioSection, job: &EncodeJob, audio_streams: &[&StreamInfo]) {
    let langs_str = job.audio_langs.join(", ");
    eprintln!(
        "[WARN][audio-fallback] Aucune piste audio ne correspond aux langues [{}] \
         pour « {} » — fallback sur 0:a (toutes les pistes incluses).",
        langs_str,
        job.input_path,
    );
    sec.fallback_warning = Some(format!(
        "aucune piste audio dans les langues choisies ({}), toutes les pistes audio sont gardées",
        langs_str,
    ));
    sec.maps.extend(["-map".into(), "0:a".into()]);
    let default_rule = default_audio_rule();
    let rule = job.stream_audio_rules.get("__default__").unwrap_or(&default_rule);
    let cut = super::cuts::audio_filter(&job.cuts);
    if rule.action == "copy" && cut.is_none() {
        sec.codec_args.extend(["-c:a".into(), "copy".into()]);
    } else {
        let codec = audio_encoder_name(rule.target_codec.as_str());
        sec.codec_args.extend(["-c:a".into(), codec.into(), "-b:a".into(), format!("{}k", job.audio_bitrate)]);
        if let Some(f) = cut {
            sec.codec_args.extend(["-filter:a".into(), f]);
        }
        sec.encoder_meta.extend(encoder_stream_args(&job.encoder_tag, "a"));
    }
    // `-map 0:a` reprend TOUTES les pistes audio, dans l'ordre de la source : leur rang de
    // sortie est donc connu, ce qui permet d'effacer / normaliser les titres piste par piste.
    for (i, stream) in audio_streams.iter().enumerate() {
        let eff_lang = effective_lang(&job.audio_overrides, stream);
        sec.codec_args.extend(audio_title_args(
            &job.track_title_mode,
            &format!("a:{i}"),
            &eff_lang,
            stream.channels,
            stream.region.as_deref(),
        ));
    }
}

/// Codec audio copiable tel quel dans le conteneur de sortie ?
fn audio_copyable(container: &str, codec: &str) -> bool {
    let codec = codec.trim().to_lowercase();
    if codec.is_empty() { return false; }
    if container == "mp4" {
        matches!(codec.as_str(), "aac" | "ac3" | "eac3" | "mp3" | "alac" | "flac" | "opus")
    } else {
        true
    }
}

/// Pistes audio externes : `-map N:a:0` (entrées à partir de `input_base`), rangs de sortie après l'audio de la
/// source. Copiées si le conteneur l'accepte et sans coupe ; sinon ré-encodées (AAC, débit du profil). Jamais
/// « par défaut » (`-disposition 0`) : la piste par défaut reste choisie parmi celles de la source.
fn push_external_audios(sec: &mut AudioSection, job: &EncodeJob, input_base: usize) {
    let cut = super::cuts::audio_filter(&job.cuts);
    for (i, ext) in job.external_audios.iter().enumerate() {
        let n = sec.out_count + i;
        sec.maps.extend(["-map".into(), format!("{}:a:0", input_base + i)]);
        let lang = if ext.language.trim().is_empty() { "und".to_string() } else { ext.language.trim().to_string() };
        if cut.is_none() && audio_copyable(&job.container, &ext.codec) {
            sec.codec_args.extend([format!("-c:a:{n}"), "copy".into()]);
        } else {
            sec.codec_args.extend([
                format!("-c:a:{n}"), "aac".into(),
                format!("-b:a:{n}"), format!("{}k", job.audio_bitrate),
            ]);
            if let Some(f) = &cut {
                sec.codec_args.extend([format!("-filter:a:{n}"), f.clone()]);
            }
            sec.encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("a:{n}")));
        }
        sec.codec_args.extend([format!("-metadata:s:a:{n}"), format!("language={lang}")]);
        if !ext.title.trim().is_empty() {
            sec.codec_args.extend(track_title_edit_args(&format!("a:{n}"), &sanitize_metadata_text(ext.title.trim())));
        }
        sec.disposition_args.extend([format!("-disposition:a:{n}"), "0".into()]);
    }
}

/// `-disposition:a:N` issus des règles « audio par défaut » (avant choix manuels).
fn audio_auto_disposition(job: &EncodeJob, out_audios: &[OutAudio]) -> Vec<String> {
    // Langues des sous-titres de SORTIE (mêmes critères d'inclusion que la section
    // sous-titres) → conditions « ST ».
    let mut out_sub_langs: Vec<String> = job.streams.iter()
        .filter(|s| s.codec_type == "subtitle")
        .filter_map(|s| {
            let eff = effective_lang(&job.sub_overrides, s);
            job.sub_langs.contains(&eff).then_some(eff)
        })
        .collect();
    out_sub_langs.extend(job.external_subs.iter().map(|e| normalize_lang(&e.language)));
    let ctx = AudioContext {
        kind: job.media_kind.trim(),
        subs: &out_sub_langs,
    };
    audio_disposition_args(out_audios, &job.default_audio, &ctx)
}

// ── Sous-titres ─────────────────────────────────────────────────────────────

/// Résultat de la section sous-titres (pistes internes puis externes).
struct SubtitleSection {
    /// `-map` des sous-titres internes puis externes.
    maps: Vec<String>,
    /// `-metadata:s:s:N` : langue et titre de chaque piste.
    meta: Vec<String>,
    /// `-c:s:N` par piste (gère les conversions mixtes).
    codec_args: Vec<String>,
    /// Tags `encoder` des pistes converties / externes (mode « rencodex »).
    encoder_meta: Vec<String>,
    /// `-disposition:s:N` (piste par défaut + choix manuels).
    disposition_args: Vec<String>,
    /// Nombre de pistes de sortie (= rang du prochain `s:N`).
    count: usize,
    /// Entrées SUPPLÉMENTAIRES, une par sous-titre interne décalé (fichier principal) ou stylé (fichier ASS).
    /// L'entrée `k` (0-based dans cette liste) porte l'index `input_base + k`.
    extra_inputs: Vec<ExtraInput>,
}

/// Règle par défaut : copier, ou convertir selon le container si non spécifié.
fn default_subtitle_rule(container: &str) -> StreamSubtitleRule {
    if container == "mp4" {
        StreamSubtitleRule { action: "convert".to_string(), target_codec: "mov_text".to_string() }
    } else {
        StreamSubtitleRule { action: "copy".to_string(), target_codec: "srt".to_string() }
    }
}

/// Sous-titre texte : FFmpeg sait le convertir en `mov_text`, contrairement aux images (PGS, VobSub, DVB).
fn is_text_subtitle(codec: &str) -> bool {
    matches!(codec, "subrip" | "srt" | "ass" | "ssa" | "webvtt" | "mov_text" | "text")
}

/// Règle appliquée à une piste : par index, puis par codec source, puis par défaut. En MP4, un sous-titre texte finit
/// toujours en `mov_text` quelle que soit la règle : « copier » du SRT, de l'ASS ou du WebVTT y fait échouer FFmpeg.
fn subtitle_rule(job: &EncodeJob, stream: &StreamInfo) -> StreamSubtitleRule {
    let codec = stream.codec_name.to_lowercase();
    if job.container == "mp4" && is_text_subtitle(&codec) {
        let action = if codec == "mov_text" { "copy" } else { "convert" };
        return StreamSubtitleRule { action: action.to_string(), target_codec: "mov_text".to_string() };
    }
    job.stream_subtitle_rules
        .get(&stream.index.to_string())
        .or_else(|| job.stream_subtitle_rules.get(&codec))
        .cloned()
        .unwrap_or_else(|| default_subtitle_rule(&job.container))
}

/// Pistes de sous-titres INTERNES à styler à l'encodage (`EncodeJob::subtitle_style`) : (index du flux, rang parmi
/// les sous-titres du fichier pour `-map 0:s:N`). Retenues : style actif, sortie MKV, piste SRT incluse dans la sortie
/// et copiée (ou convertie en ASS) — une conversion demandée vers SRT ou mov_text est respectée.
pub fn styleable_internal_subs(job: &EncodeJob) -> Vec<(u32, usize)> {
    if !job.subtitle_style.as_ref().is_some_and(|s| s.enabled) || job.container == "mp4" {
        return Vec::new();
    }
    job.streams
        .iter()
        .filter(|s| s.codec_type == "subtitle")
        .enumerate()
        .filter(|(_, s)| matches!(s.codec_name.to_lowercase().as_str(), "subrip" | "srt"))
        .filter(|(_, s)| {
            manual_include(job, s).unwrap_or_else(|| job.sub_langs.contains(&effective_lang(&job.sub_overrides, s)))
        })
        .filter(|(_, s)| {
            let rule = subtitle_rule(job, s);
            rule.action == "copy" || rule.target_codec == "ass"
        })
        .map(|(rank, s)| (s.index, rank))
        .collect()
}

/// Pistes de sous-titres INTERNES retenues dans la sortie : (index du flux, rang parmi les sous-titres du fichier pour
/// `-map 0:s:N`, codec source). Mêmes critères d'inclusion que `build_subtitle_section` (utilisé par les coupes).
pub fn included_internal_subs(job: &EncodeJob) -> Vec<(u32, usize, String)> {
    job.streams
        .iter()
        .filter(|s| s.codec_type == "subtitle")
        .enumerate()
        .filter(|(_, s)| manual_include(job, s).unwrap_or_else(|| job.sub_langs.contains(&effective_lang(&job.sub_overrides, s))))
        .map(|(rank, s)| (s.index, rank, s.codec_name.clone()))
        .collect()
}

/// `input_base` = index FFmpeg de la première entrée « décalée » disponible pour les sous-titres
/// (après le fichier principal, les sous-titres externes et les entrées audio décalées).
fn build_subtitle_section(job: &EncodeJob, input_base: usize) -> SubtitleSection {
    let mut sec = SubtitleSection {
        maps: Vec::new(),
        meta: Vec::new(),
        codec_args: Vec::new(),
        encoder_meta: Vec::new(),
        disposition_args: Vec::new(),
        count: 0,
        extra_inputs: Vec::new(),
    };
    // (langue, titre) de chaque piste de sous-titres de SORTIE, dans l'ordre → flag « par défaut »
    let mut out_subs: Vec<(String, String)> = Vec::new();
    // Même principe que l'audio : ordre voulu, puis choix manuels par piste de SORTIE.
    let mut sub_manual: Vec<(Option<bool>, Option<bool>)> = Vec::new();
    let mut sub_extra: Vec<ExtraFlags> = Vec::new();

    let sub_streams: Vec<&StreamInfo> = job.streams.iter().filter(|s| s.codec_type == "subtitle").collect();
    let ordered_subs = order_streams(sub_streams, &job.sub_order);

    for stream in &ordered_subs {
        let eff_lang = effective_lang(&job.sub_overrides, stream);
        let include = manual_include(job, stream)
            .unwrap_or_else(|| job.sub_langs.contains(&eff_lang));
        if !include { continue; }

        let sub_index = sec.count;
        sec.maps.push("-map".into());
        // Sous-titre décalé : lu depuis une entrée supplémentaire du même fichier, précédée de
        // `-itsoffset` (marche aussi en copie). Sous-titre stylé : lu depuis son fichier ASS (même décalage).
        let delay_ms = sub_delay_ms(job, stream);
        let styled = job.styled_subs.get(&stream.index.to_string());
        // Sous-titre recalé sur les coupes : lu depuis son fichier (même codec que la source, déjà décalé).
        let cut_file = job.cut_subs.get(&stream.index.to_string()).filter(|_| styled.is_none());
        if let Some(path) = styled.or(cut_file) {
            let input_index = input_base + sec.extra_inputs.len();
            sec.extra_inputs.push(ExtraInput { path: Some(path.clone()), offset_ms: delay_ms });
            sec.maps.push(format!("{}:s:0", input_index));
        } else if delay_ms != 0 {
            let input_index = input_base + sec.extra_inputs.len();
            sec.extra_inputs.push(ExtraInput { path: None, offset_ms: delay_ms });
            sec.maps.push(format!("{}:{}", input_index, stream.index));
        } else {
            sec.maps.push(format!("0:{}", stream.index));
        }
        sec.meta.extend([
            format!("-metadata:s:s:{}", sub_index), format!("language={}", eff_lang),
        ]);
        let edit_title = edited_title(job, stream);
        let has_edit_title = edit_title.is_some();
        if let Some(t) = &edit_title {
            sec.meta.extend(track_title_edit_args(&format!("s:{}", sub_index), t));
        }
        // Le choix de la piste par défaut (évite « forcé »/SDH) voit le titre corrigé.
        out_subs.push((eff_lang.clone(), edit_title.unwrap_or_else(|| stream.title.clone())));
        sub_manual.push(manual_flags(job, stream));
        sub_extra.push(manual_extra_flags(job, stream));

        let rule = subtitle_rule(job, stream);

        if styled.is_some() {
            // ASS généré par RenCodeX (style des sous-titres) : copié tel quel, marqué comme encodé.
            sec.codec_args.extend([format!("-c:s:{}", sub_index), "copy".into()]);
            sec.encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("s:{}", sub_index)));
            if !has_edit_title {
                if let Some(t) = refresh_codec_in_title(&stream.title, &stream.codec_name, "ass") {
                    sec.meta.extend(track_title_edit_args(&format!("s:{}", sub_index), &sanitize_metadata_text(&t)));
                }
            }
        } else if rule.action == "copy" {
            // Recalé et extrait en SRT, il ne peut pas être copié tel quel en MP4 : mov_text.
            let codec = if cut_file.is_some() && job.container == "mp4" { "mov_text" } else { "copy" };
            sec.codec_args.extend([
                format!("-c:s:{}", sub_index), codec.into(),
            ]);
        } else {
            // Conversion : choisir l'encodeur ffmpeg selon le codec cible
            let ffmpeg_codec = match rule.target_codec.as_str() {
                "ass"      => "ass",
                "mov_text" => "mov_text",
                _          => "subrip",  // "srt" → encodeur subrip
            };
            sec.codec_args.extend([
                format!("-c:s:{}", sub_index), ffmpeg_codec.into(),
            ]);
            sec.encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("s:{}", sub_index)));
            // Piste convertie : le format cité dans le titre (« FR ASS ») suit le nouveau codec
            // (« FR SRT »), sauf titre corrigé à la main (déjà écrit plus haut).
            if !has_edit_title {
                if let Some(t) = refresh_codec_in_title(&stream.title, &stream.codec_name, &rule.target_codec) {
                    sec.meta.extend(track_title_edit_args(&format!("s:{}", sub_index), &sanitize_metadata_text(&t)));
                }
            }
        }

        sec.count += 1;
    }

    push_external_subtitles(&mut sec, job, &mut out_subs, &mut sub_manual, &mut sub_extra);

    // Une seule piste par défaut : l'étoile posée sur un sous-titre ajouté l'emporte sur celle d'une piste de la source
    // (réglages recopiés d'un autre fichier). Miroir : `defaultIndexes` (tracksModel.ts).
    if job.external_subs.iter().any(|e| e.default == Some(true)) {
        let internal = sub_manual.len() - job.external_subs.len();
        for m in &mut sub_manual[..internal] { m.0 = Some(false); }
    }

    // Flag « par défaut » : la piste choisie est lue directement par les lecteurs.
    sec.disposition_args = merge_dispositions_ext(
        &subtitle_disposition_args(&out_subs, &job.default_sub_lang),
        's',
        &sub_manual,
        &sub_extra,
    );
    sec
}

/// Sous-titres externes (.srt / .ass), ajoutés APRÈS les pistes internes.
///
/// Les inputs externes sont à l'index 1 + i dans la liste FFmpeg ; on mappe le premier (et
/// unique) stream sous-titre de chaque input.
fn push_external_subtitles(
    sec: &mut SubtitleSection,
    job: &EncodeJob,
    out_subs: &mut Vec<(String, String)>,
    sub_manual: &mut Vec<(Option<bool>, Option<bool>)>,
    sub_extra: &mut Vec<ExtraFlags>,
) {
    for (i, ext) in job.external_subs.iter().enumerate() {
        let input_index = i + 1; // 0 = fichier principal
        let sub_index = sec.count;
        sec.maps.push("-map".into());
        sec.maps.push(format!("{}:s:0", input_index));

        sec.meta.extend([
            format!("-metadata:s:s:{}", sub_index),
            format!("language={}", ext.language),
        ]);
        if !ext.title.is_empty() {
            sec.meta.extend([
                format!("-metadata:s:s:{}", sub_index),
                format!("title={}", ext.title),
            ]);
        }

        // MP4 n'accepte ni SRT ni ASS : mov_text, comme les pistes internes.
        let ffmpeg_codec = if job.container == "mp4" { "mov_text" } else if ext.codec == "ass" { "ass" } else { "subrip" };
        sec.codec_args.extend([
            format!("-c:s:{}", sub_index), ffmpeg_codec.into(),
        ]);
        // Un sous-titre externe est toujours encodé (srt/ass) → marqué comme tel.
        sec.encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("s:{}", sub_index)));
        out_subs.push((ext.language.clone(), ext.title.clone()));
        sub_manual.push((ext.default, ext.forced));
        sub_extra.push(Vec::new());

        sec.count += 1;
    }
}

// ── Vidéo ───────────────────────────────────────────────────────────────────

/// Résultat de la section vidéo.
struct VideoSection {
    /// `-c:v` et réglages associés.
    args: Vec<String>,
    /// Tag `encoder` de `v:0` (uniquement si la vidéo est ré-encodée).
    encoder_meta: Vec<String>,
}

/// Correction manuelle de la piste vidéo (celle que `-map 0:v:0` retient : le premier flux vidéo
/// de la source), s'il y en a une.
fn video_stream(job: &EncodeJob) -> Option<&StreamInfo> {
    job.streams.iter().find(|s| s.codec_type == "video")
}

fn video_edit(job: &EncodeJob) -> Option<&TrackEdit> {
    job.track_edits.get(&video_stream(job)?.index.to_string())
}

/// Langue imposée à la piste vidéo : code ISO 639-2 sur 3 lettres, ou rien. Une valeur
/// inexploitable est ignorée (on n'écrit jamais un tag `language` invalide).
fn video_language(edit: &TrackEdit) -> Option<String> {
    let lang = normalize_lang(edit.language.as_deref()?.trim());
    (lang.len() == 3 && lang.chars().all(|c| c.is_ascii_lowercase())).then_some(lang)
}

/// `-metadata:s:v:0 language=…` / `title=…` de la piste vidéo.
///
/// - langue : seulement si elle est imposée à la main (panneau « Pistes ») ;
/// - titre : la correction manuelle l'emporte ; sinon il suit le mode des titres de pistes
///   (`track_title_mode`) : `clear` → titre effacé ; `normalize` → « 1080p HEVC » ou « 1080p H.264 »
///   (codec de la sortie ; dimensions inconnues → titre de la source) ; `keep` → titre de la source reporté.
fn video_tag_args(job: &EncodeJob) -> Vec<String> {
    let edit = video_edit(job);
    let mut args: Vec<String> = Vec::new();
    if let Some(lang) = edit.and_then(video_language) {
        args.extend(["-metadata:s:v:0".into(), format!("language={lang}")]);
    }
    let title = match edit.and_then(|e| e.title.as_deref()) {
        Some(t) => Some(sanitize_metadata_text(t)),
        None if job.track_title_mode == TRACK_TITLE_CLEAR => Some(String::new()),
        None if job.track_title_mode == TRACK_TITLE_NORMALIZE => video_stream(job).and_then(|s| {
            let codec = if job.video_mode == "copy" {
                s.codec_name.as_str()
            } else if is_h264(job) {
                "h264"
            } else {
                "hevc"
            };
            normalized_video_title(s.width, s.height, codec)
        }),
        None => None,
    };
    if let Some(t) = title {
        args.extend(track_title_edit_args("v:0", &t));
    }
    args
}

/// Le job demande-t-il du H.264 (`h264_nvenc`) ? Toute autre valeur (« hevc », vide, inconnue)
/// garde le comportement historique : HEVC. Sans effet en mode copie (aucun encodeur lancé).
fn is_h264(job: &EncodeJob) -> bool {
    job.video_codec.trim().eq_ignore_ascii_case("h264")
}

/// La vidéo de sortie est-elle du HEVC à étiqueter « hvc1 » ? Une copie Dolby Vision garde l'étiquette de la source
/// (« dvh1 » le cas échéant).
fn writes_hvc1(job: &EncodeJob) -> bool {
    if !job.video_copied() {
        return !is_h264(job);
    }
    let hevc = job.streams.iter().find(|s| s.codec_type == "video").is_some_and(|s| s.codec_name == "hevc");
    hevc && !job.hdr_tag.contains("DV")
}

/// Codec vidéo : copie ou réencodage NVENC (`hevc_nvenc` main10 / `h264_nvenc` high 8 bits).
fn build_video_section(job: &EncodeJob) -> VideoSection {
    let mut args: Vec<String> = Vec::new();
    let mut encoder_meta: Vec<String> = Vec::new();

    if job.video_copied() {
        // Remuxage pur : le flux vidéo est copié bit-à-bit, aucune dégradation.
        // Les paramètres CRF, preset, AQ et multipass sont ignorés.
        args.extend([
            "-c:v".into(), "copy".into(),
        ]);
    } else {
        // Paramètres d'encodage DYNAMIQUES (CRF et Preset depuis le job)
        let h264 = is_h264(job);
        if h264 {
            // NVENC H.264 ne sait PAS encoder en 10 bits : High 4:2:0 8 bits (ni main10, ni p010le).
            args.extend([
                "-c:v".into(), "h264_nvenc".into(),
                "-profile:v".into(), "high".into(),
                "-pix_fmt".into(), "yuv420p".into(),
            ]);
        } else {
            args.extend([
                "-c:v".into(), "hevc_nvenc".into(),
                "-profile:v".into(), "main10".into(),
                "-pix_fmt".into(), "p010le".into(),
            ]);
        }
        args.extend([
            "-preset".into(), job.preset.clone(),
            "-cq".into(), job.crf.to_string(),
        ]);
        // Seule la vidéo ré-encodée (NVENC) est marquée ; en copie le tag source est conservé.
        encoder_meta.extend(encoder_stream_args(&job.encoder_tag, "v:0"));

        // Préservation des métadonnées de couleur HDR
        // Si les champs sont remplis (source HDR), on les copie explicitement.
        // Si vides (source SDR), on ne touche pas — FFmpeg utilisera ses propres défauts.
        // Identique en H.264 : on reporte les tags de la source tels quels (jamais de tone-mapping
        // silencieux) ; une source SDR BT.709 n'ajoute donc ni tags ni `-color_range`.
        if !job.color_primaries.is_empty() {
            args.extend([
                "-color_primaries".into(), job.color_primaries.clone(),
                "-color_trc".into(),       job.color_transfer.clone(),
                "-colorspace".into(),      job.color_space.clone(),
            ]);
        }
        // color_range : les sources BD/streaming HDR sont toujours "tv" (limited range).
        // On force "tv" si HDR, on laisse FFmpeg décider sinon.
        if !job.hdr_tag.is_empty() {
            args.extend(["-color_range".into(), "tv".into()]);
        }

        // Qualité NVENC avancée : AQ spatiale/temporelle + multipass
        args.extend([
            "-spatial-aq".into(), if job.spatial_aq { "1".into() } else { "0".into() },
            "-temporal-aq".into(), if job.temporal_aq { "1".into() } else { "0".into() },
        ]);
        if job.spatial_aq || job.temporal_aq {
            args.extend(["-aq-strength".into(), job.aq_strength.to_string()]);
        }
        // Dolby Vision — transmission du RPU à travers l'encodeur NVENC.
        //
        // `-strict experimental` est nécessaire parce que le support des
        // side-data Dolby Vision (RPU) dans les encodeurs n'est pas encore
        // stabilisé dans l'API publique de FFmpeg. Sans ce flag, FFmpeg
        // silencieusement supprime les side-data DV et le fichier de sortie
        // ne contiendra que la couche HDR10 de base.
        //
        // Pré-requis :
        //   • FFmpeg ≥ 5.1 compilé avec le support Dolby Vision (libdovi ou
        //     le patch interne, selon la build).
        //   • Source contenant un flux DV valide (profil 5, 7 ou 8).
        //   • Container MKV recommandé — MP4 ne supporte pas le DV RPU natif.
        //
        // Si la source ne contient pas de DV, le flag est inoffensif.
        //
        // H.264 : pas de Dolby Vision (`preserve_dv` ignoré) et jamais de `-strict experimental`.
        if job.preserve_dv && !h264 {
            args.extend(["-strict".into(), "experimental".into()]);
        }

        // Coupe : images retirées jetées, horodatages suivants avancés (précis à l'image près).
        if let Some(f) = super::cuts::video_filter(&job.cuts) {
            args.extend(["-filter:v".into(), f]);
            // `setpts` efface la cadence : sans elle, NVENC croit à 1000 images par seconde et affame chaque image.
            let tick = job.cut_tick.clone().unwrap_or_else(|| super::cuts::tick_of_fps(job.fps));
            args.extend(["-enc_time_base:v".into(), tick]);
        }

        let multipass_val = match job.multipass.as_str() {
            "qres" => "qres",
            "fullres" => "fullres",
            _ => "disabled",
        };
        args.extend(["-multipass".into(), multipass_val.into()]);
    }

    // MP4 en HEVC : FFmpeg écrit « hev1 » par défaut, que les lecteurs Apple refusent.
    if job.container == "mp4" && writes_hvc1(job) {
        args.extend(["-tag:v".into(), "hvc1".into()]);
    }

    // Titre et langue de la piste vidéo corrigés à la main (copie comme ré-encodage).
    args.extend(video_tag_args(job));

    VideoSection { args, encoder_meta }
}

// ── Conteneur, métadonnées globales et sortie ───────────────────────────────

/// Fin de commande : métadonnées globales, chapitres, format, progression et fichier de sortie.
fn output_args(job: &EncodeJob, chapters_input: usize) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();

    // Conteneur de sortie : MKV (matroska) ou MP4
    let container_fmt = if job.container == "mp4" { "mp4" } else { "matroska" };
    args.extend(metadata_map_args(&job.metadata_mode));
    args.extend([
        "-map_chapters".into(),
        chapters_map_arg(&job.chapters_mode, &job.custom_chapters, chapters_input),
    ]);
    // Métadonnées globales du fichier (après `-map_metadata 0` : elles écrasent les valeurs
    // reportées de la source). Défauts « keep » / « ffmpeg » → aucun argument ajouté.
    let title_args = title_metadata_args(&job.title_mode, &job.cleaned_title);
    if title_args.is_empty() {
        // Aucun titre de sortie choisi : en mode « titre seul », on réécrit celui de la source.
        args.extend(kept_source_title_args(&job.metadata_mode, &job.source_title));
    } else {
        args.extend(title_args);
    }
    args.extend(encoder_format_args(&job.encoder_tag));
    // MP4 : index au début du fichier, pour lire sans attendre la fin du téléchargement.
    if job.container == "mp4" {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.extend([
        "-f".into(), container_fmt.into(),
        "-progress".into(), "pipe:1".into(),
        "-nostats".into(),
        "-stats_period".into(), "1".into(),
        // BUG-07 : `-y` reste nécessaire pour éviter que FFmpeg ne bloque sur un
        // prompt interactif, mais toute collision de nom de sortie a déjà été
        // détectée et écartée plus haut (avant le spawn) — cet écrasement ne
        // concerne donc plus que le fichier de sortie de cette exécution même.
        "-y".into(),
        job.output_path.clone(),
    ]);
    args
}
