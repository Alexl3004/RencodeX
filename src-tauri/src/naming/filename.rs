//! Nettoyage et analyse de noms de fichiers vidéo.
//!
//! Le pipeline de `clean_filename` suit cet ordre :
//!   1. Détections précoces (année, résolution, source, HDR, édition, provider)
//!      sur le nom brut — avant tout remplacement.
//!   2. Nettoyage du titre : points/tirets bas → espaces, crochets, groupes
//!      de release, sigles techniques.
//!   3. Détection saison/épisode.
//!   4. Construction du nom suggéré.

use crate::models::CleanedName;
use crate::naming::lang_tags::compute_tag_from_langs_hint;
use crate::naming::regex;
use crate::utils::{normalize_lang, normalize_resolution, format_title_case, sanitize_filename};

// ── Détection du tag audio/langue ────────────────────────────────────────

/// Calcule le tag audio (VF, VFQ, VO, MULTI, VOSTFR…) à partir :
/// - des langues audio normalisées,
/// - des langues de sous-titres normalisées,
/// - de la présence du tag MULTI dans le nom original.
///
/// La logique (règles, textes des tags) vit dans `naming::lang_tags` et est
/// pilotée par le mapping éditable de l'utilisateur (onglet Renommage →
/// Langues). Ici, seules les langues sont connues (pas la région des pistes) :
/// le frontend recalcule le tag définitif avec la région.
///
/// `has_multi_tag` force le tag « plusieurs audios » même avec une seule piste.
fn compute_audio_tag(
    audio_langs: &[String],
    sub_langs: &[String],
    has_multi_tag: bool,
) -> String {
    compute_tag_from_langs_hint(audio_langs, sub_langs, has_multi_tag)
}

// ── Helper TRAIL_GROUP ────────────────────────────────────────────────────

/// Tente de supprimer un groupe de release en fin de `base` (ex: " - SubsPlease").
///
/// Ne supprime pas si le token capturé ressemble à un marqueur saison/épisode
/// (S01E01, E02…) ou à un mot commun court commençant par une majuscule
/// (évite de couper "Dragon Ball - Super" sur "Super").
///
/// Appelée deux fois dans le pipeline :
/// - Phase 2c : avant la suppression des tags techniques.
/// - Phase 7   : après, pour attraper les résidus collés à un codec.
///
/// # MORT-03 / BUG-04 — correction
/// Ce bloc était dupliqué à l'identique dans le fichier original.
/// Il est maintenant extrait en fonction pour éviter la divergence silencieuse.
fn try_strip_trail_group(base: &mut String) {
    if let Some(cap) = regex::TRAIL_GROUP.captures(base) {
        let matched = &cap[1];
        let is_se = regex::S_E.is_match(matched)
            || regex::S_E_MULTI.is_match(matched)
            || regex::E_LONG.is_match(matched)
            || regex::EP_LONG.is_match(matched);
        let is_common_word =
            matched.len() <= 8
                && matched.chars().next().is_some_and(|c| c.is_uppercase())
                && matched.chars().skip(1).all(|c| c.is_lowercase());
        if !is_se && !is_common_word {
            *base = regex::TRAIL_GROUP.replace(base, "").to_string();
        }
    }
}

// ── Choix de l'année ──────────────────────────────────────────────────────

/// Le texte qui suit l'année ressemble-t-il à des tags techniques
/// (résolution, source, langue) ? Condition unique, partagée par les
/// Phases 4 et 10 pour qu'elles restent cohérentes.
fn looks_technical(after: &str) -> bool {
    if regex::RESOLUTION.is_match(after) || regex::RESOLUTION_NUM.is_match(after) || regex::has_source_hint(after) {
        return true;
    }
    let up = after.to_uppercase();
    up.contains("SUBFRENCH") || up.contains("VOSTFR")
        || up.contains("FRENCH") || up.contains("MULTI")
}

/// Choisit l'année de sortie parmi tous les nombres 19xx/20xx du nom.
/// Un titre peut en contenir un (« Blade Runner 2049 », « Wonder Woman 1984 »),
/// donc on ne prend pas aveuglément le premier :
///   1. une année entre parenthèses l'emporte (dernière si plusieurs) ;
///   2. sinon, la dernière année suivie de tags techniques ;
///   3. sinon, la première (comportement historique).
/// Retourne (année, offset de fin dans `base_raw_sp`).
fn pick_year(base_raw: &str, base_raw_sp: &str) -> Option<(String, usize)> {
    if let Some(c) = regex::YEAR_PAREN.captures_iter(base_raw).last() {
        let m = c.get(0).unwrap();
        let digits = m.as_str().trim_matches(|ch| ch == '(' || ch == ')');
        return Some((digits.to_string(), m.end()));
    }
    let all: Vec<(String, usize)> = regex::YEAR
        .captures_iter(base_raw_sp)
        .map(|c| (c[1].to_string(), c.get(0).unwrap().end()))
        .collect();
    all.iter()
        .rev()
        .find(|(_, end)| looks_technical(base_raw_sp[*end..].trim()))
        .or_else(|| all.first())
        .cloned()
}

/// Retire de `base` uniquement l'occurrence de l'année choisie (la dernière
/// de même valeur), sans toucher aux nombres du titre.
fn remove_year(base: &str, year: &str) -> String {
    match regex::YEAR.find_iter(base).filter(|m| m.as_str() == year).last() {
        Some(m) => format!("{} {}", &base[..m.start()], &base[m.end()..]),
        None => base.to_string(),
    }
}

// ── Détection de l'année ─────────────────────────────────────────────────

/// Résultat de la détection d'année, calculé une seule fois sur le nom brut.
struct YearInfo {
    /// Année retenue (vide si aucune).
    value: String,
    /// `true` si l'année est celle d'un film : entre parenthèses, ou suivie de
    /// tags techniques. C'est LA condition unique qui décide à la fois du
    /// retrait de l'année dans le titre (Phase 4), de l'interdiction d'inventer
    /// un épisode (Phase 5c) et du suffixe « (année) » (Phase 10) : elles
    /// doivent rester cohérentes entre elles (cf. ancien BUG-01).
    is_release_year: bool,
    /// Fin de l'année dans le nom brut (octets).
    end: usize,
}

/// Début de la zone technique du nom : après l'année du film ou la résolution,
/// la première des deux. Une série datée (« Show 2024 S01E01 Titre ») ne compte
/// pas l'année : le titre de l'épisode la suit.
fn technical_start(base_raw_sp: &str, year: &YearInfo) -> Option<usize> {
    let episode = [&regex::S_E, &regex::S_E_SHORT, &regex::NUM_X, &regex::EP_LONG, &regex::E_LONG]
        .iter()
        .any(|r| r.is_match(base_raw_sp));
    let after_year = (year.is_release_year && !episode).then_some(year.end);
    let after_res = [&regex::RESOLUTION, &regex::RESOLUTION_NUM]
        .iter()
        .filter_map(|r| r.find(base_raw_sp))
        .map(|m| m.end())
        .min();
    after_year.into_iter().chain(after_res).min()
}

fn detect_year(base_raw: &str, base_raw_sp: &str) -> YearInfo {
    let (value, end) = pick_year(base_raw, base_raw_sp).unwrap_or_default();
    let in_paren = regex::YEAR_PAREN.is_match(base_raw);
    let after = base_raw_sp.get(end..).unwrap_or("").trim();
    let is_release_year = !value.is_empty() && (in_paren || looks_technical(after));
    YearInfo { value, is_release_year, end }
}

// ── Résolution ───────────────────────────────────────────────────────────

fn resolution_from_height(h: u32) -> Option<String> {
    match h {
        4320 | 2160 | 1440 | 1080 | 720 | 576 | 480 => Some(format!("{h}P")),
        _ => None,
    }
}

/// Résolution lisible dans `text` : mot-clé (1080p, 4K…) puis forme « 1920x1080 ».
fn detect_resolution(text: &str) -> Option<String> {
    regex::RESOLUTION
        .captures(text)
        .map(|c| normalize_resolution(&c[1]))
        .or_else(|| {
            regex::RESOLUTION_NUM
                .captures(text)
                .and_then(|c| resolution_from_height(c[2].parse().unwrap_or(0)))
        })
}

fn strip_resolution(base: &str) -> String {
    let base = regex::RESOLUTION.replace_all(base, " ");
    regex::RESOLUTION_NUM.replace_all(&base, " ").to_string()
}

// ── Phase 1 : détections précoces (sur le nom brut) ──────────────────────

/// Signaux lus sur le nom brut, avant tout nettoyage, pour ne pas rater des
/// patterns qui disparaîtraient ensuite.
struct EarlyDetect {
    provider: String,
    hdr: String,
    edition: String,
    resolution: String,
    source: String,
}

fn detect_early(base_raw: &str, base_raw_sp: &str) -> EarlyDetect {
    EarlyDetect {
        provider: regex::detect_provider(base_raw),
        // Formats combinés (« DV HDR10+ ») ; « SDR » est gardé tel quel.
        hdr: Some(regex::normalize_hdr_tags(base_raw_sp))
            .filter(|h| !h.is_empty())
            .or_else(|| regex::HDR.captures(base_raw_sp).map(|c| c[1].to_string()))
            .unwrap_or_default(),
        edition: regex::EDITION
            .captures(base_raw_sp)
            .map(|c| c[1].replace(['.', '_'], " "))
            .unwrap_or_default(),
        resolution: detect_resolution(base_raw).unwrap_or_default(),
        source: regex::detect_source(base_raw_sp),
    }
}

// ── Phase 2 : nettoyage du titre ─────────────────────────────────────────

fn clean_base_text(base_raw: &str) -> String {
    // 2a. Points et tirets bas → espaces
    let mut base = base_raw.replace(['.', '_'], " ");

    // 2b. Contenu entre crochets/parenthèses (groupes, tags, CRC…)
    //     On boucle car plusieurs groupes peuvent être imbriqués ou adjacents.
    for _ in 0..10 {
        let new = regex::BRACKETS.replace_all(&base, " ").to_string();
        if new == base { break; }
        base = new;
    }

    // 2b'. Codecs audio complets (+ canaux) : AVANT la détection d'épisode,
    // sinon "AC3 5 1" / "E-AC-3" laissent un chiffre final pris pour un épisode.
    base = regex::AUDIO_FULL.replace_all(&base, " ").to_string();

    // 2c. Groupe de release en fin de nom — premier passage, avant suppression
    //     des tags techniques (attrape les formes " - GroupName" encore visibles).
    try_strip_trail_group(&mut base);

    // 2d. Groupes connus — premier passage sur le nom brut nettoyé.
    regex::strip_known_groups(&base)
}

// ── Phase 5 : saison / épisode ───────────────────────────────────────────

/// 5a + 5b : marqueurs explicites (S01E01E02, S01E01, 1x01, EP1180…).
/// Coupe `base` au début du marqueur trouvé.
fn extract_explicit_episode(base: &mut String, is_release_year: bool) -> String {
    // 5a. Multi-épisodes (S01E01E02)
    if let Some(cap) = regex::S_E_MULTI.captures(base.as_str()) {
        let s:  u32 = cap[1].parse().unwrap_or(1);
        let e1: u32 = cap[2].parse().unwrap_or(1);
        let e2: u32 = cap[3].parse().unwrap_or(1);
        if s <= 50 && e1 <= 9999 && e2 <= 9999 {
            let start = cap.get(0).unwrap().start();
            base.truncate(start);
            return format!("S{:02}E{:02}-E{:02}", s, e1, e2);
        }
    }

    // 5a'. Plage abrégée (S01E01-03) : seulement si le second nombre suit le premier.
    if let Some(cap) = regex::S_E_RANGE.captures(base.as_str()) {
        let n = |i: usize| cap[i].parse::<u32>().unwrap_or(0);
        let (s, e1, e2) = (n(1), n(2), n(3));
        if s <= 50 && e2 > e1 && e2 - e1 <= 50 {
            let start = cap.get(0).unwrap().start();
            base.truncate(start);
            return format!("S{:02}E{:02}-E{:02}", s, e1, e2);
        }
    }

    // 5b. Format S01E01 et variantes
    let season_pats: &[(&once_cell::sync::Lazy<regex::Regex>, bool)] = &[
        (&regex::S_DASH_EP, true),  // "S3 - 01" / "S3 – 01" (anime fansub)
        (&regex::S_E,      true),
        (&regex::S_E_SHORT, true),
        (&regex::NUM_X,    true),
        (&regex::SAISON_EP, true),
        (&regex::EP_LONG,  false), // "EP1180" — avant E_LONG (plus spécifique)
        (&regex::E_LONG,   false),
        (&regex::EPISODE_WORD, false),
    ];
    for (r, two_groups) in season_pats {
        // « Star Wars Episode 4 (1977) » est un film : « Episode » y fait partie du titre.
        if is_release_year && std::ptr::eq(*r, &regex::EPISODE_WORD) {
            continue;
        }
        if let Some(cap) = r.captures(base.as_str()) {
            let se = if *two_groups {
                let s: u32 = cap[1].parse().unwrap_or(1);
                let e: u32 = cap[2].parse().unwrap_or(1);
                if s <= 50 && e <= 9999 {
                    format!("S{:02}E{:02}", s, e)
                } else { String::new() }
            } else {
                let e: u32 = cap[1].parse().unwrap_or(1);
                if e <= 9999 { format!("E{:02}", e) } else { String::new() }
            };
            if !se.is_empty() {
                let start = cap.get(0).unwrap().start();
                base.truncate(start);
                return se;
            }
        }
    }
    String::new()
}

/// 5b'. Numéro entre deux tirets suivi du titre de l'épisode
/// ("Show - 01 - Welcome, Commoner") : coupe `base` avant le numéro, ce qui
/// retire aussi le titre de l'épisode.
fn extract_mid_dash_episode(base: &mut String) -> String {
    let Some(cap) = regex::EP_MID_DASH.captures(base.as_str()) else {
        return String::new();
    };
    let num: u32 = cap[1].parse().unwrap_or(0);
    if num == 0 {
        return String::new();
    }
    let start = cap.get(0).unwrap().start();
    base.truncate(start);
    format!("E{:02}", num)
}

/// 5c. Numéro d'épisode trailing isolé (ex: "Show - 12").
/// Jamais pour un film : seul " - N" explicite reste accepté.
fn extract_trailing_episode(base: &mut String, is_release_year: bool) -> String {
    let has_ova_context = regex::OVA_CONTEXT.is_match(base);
    let allowed = !is_release_year || regex::EP_TRAIL_DASH.is_match(base);
    if has_ova_context || !allowed {
        return String::new();
    }
    if let Some(cap) = regex::EP_TRAIL.captures(base.as_str()) {
        let num: u32 = cap[1].parse().unwrap_or(0);
        // Exclure les années et les 0
        if !(1900..=2099).contains(&num) && (1..=999).contains(&num) {
            let replaced = regex::EP_TRAIL.replace(base.as_str(), " ").to_string();
            *base = replaced;
            return format!("E{:02}", num);
        }
    }
    String::new()
}

/// 5d. OVA / Spécial / ONA / OAD.
fn extract_ova_special(base: &mut String) -> String {
    let Some(cap) = regex::OVA_SPECIAL.captures(base.as_str()) else {
        return String::new();
    };
    let type_tag = cap.get(1)
        .map(|m| m.as_str().to_uppercase())
        .unwrap_or_else(|| "SPECIAL".to_string());

    let num_str = cap.get(2)
        .or_else(|| cap.get(3))
        .map(|m| m.as_str().trim())
        .unwrap_or("")
        .to_string();

    let season_episode = if num_str.is_empty() {
        type_tag
    } else if let Ok(n) = num_str.parse::<u32>() {
        format!("{} {:02}", type_tag, n)
    } else {
        type_tag
    };
    let replaced = regex::OVA_SPECIAL.replace(base.as_str(), " ").to_string();
    *base = replaced;
    season_episode
}

/// Phase 5 complète : retourne le marqueur (« S01E03 », « E12 », « OVA 02 »…)
/// ou une chaîne vide, et retire ce marqueur de `base`.
fn extract_season_episode(base: &mut String, is_release_year: bool) -> String {
    let mut season_episode = extract_explicit_episode(base, is_release_year);
    if season_episode.is_empty() {
        season_episode = extract_mid_dash_episode(base);
    }
    *base = regex::TRAIL_DASH.replace(base.as_str(), "").to_string();
    if season_episode.is_empty() {
        season_episode = extract_trailing_episode(base, is_release_year);
    }
    if season_episode.is_empty() {
        season_episode = extract_ova_special(base);
    }
    season_episode
}

// ── Phase 7 : tags techniques résiduels ──────────────────────────────────

fn strip_technical_tags(base: &str) -> String {
    let mut base = regex::HDR.replace_all(base, " ").to_string();
    base = regex::EDITION.replace_all(&base, " ").to_string();

    // Tags intégrés (sauf ceux désactivés dans l'UI) puis tags personnalisés
    // (y compris les tags de langue personnalisés du mapping).
    base = regex::strip_tech_tags(&base);

    base = regex::AUDIO_CODEC_NUM.replace_all(&base, " ").to_string();
    base = regex::AUDIO_DD.replace_all(&base, " ").to_string();
    base = regex::AUDIO_DTS.replace_all(&base, " ").to_string();

    base = regex::H264_SPACE.replace_all(&base, " ").to_string();
    base = regex::H265_SPACE.replace_all(&base, " ").to_string();

    base = regex::strip_providers(&base);

    // Second passage KNOWN_GROUPS : après suppression des tech tags,
    // les formes collées type "x264-Tsundere-Raws" sont maintenant accessibles.
    // Variante « tiret obligatoire » : à ce stade `base` ne contient plus que
    // le titre, et un titre finissant par un nom de groupe séparé d'un simple
    // espace ("The Crow", "Finding Nemo") ne doit pas être amputé.
    base = regex::strip_known_groups_dashed(&base);

    // Second passage TRAIL_GROUP : cas résiduels après nettoyage technique.
    try_strip_trail_group(&mut base);

    // TRAIL_GROUP_STUCK : groupe collé après un tag codec (ex: résidu "x264-Tsundere-Raws").
    regex::TRAIL_GROUP_STUCK.replace(&base, "").to_string()
}

// ── Phase 8 : nettoyage final du titre ───────────────────────────────────

fn finalize_title(base: &str) -> String {
    let base = regex::TRAIL_DASH.replace(base, "");
    let base = regex::MULTI_SP.replace_all(&base, " ");
    format_title_case(base.trim())
}

// ── Phase 10 : nom suggéré ───────────────────────────────────────────────

/// Tags techniques fixes du nom suggéré selon le codec de sortie : HEVC → « H265 10bit AAC » ;
/// H.264 (`h264_nvenc`, 8 bits) → « H264 AAC », sans « 10bit ». Tout codec autre que « h264 »
/// (vide, inconnu, « hevc ») garde le comportement historique.
fn codec_tags(video_codec: &str) -> &'static [&'static str] {
    if video_codec.trim().eq_ignore_ascii_case("h264") {
        &["H264", "AAC"]
    } else {
        &["H265", "10bit", "AAC"]
    }
}

/// Assemble le nom suggéré à partir des champs déjà calculés de `c`
/// (`c.suggested` est ignoré). `is_movie` : suffixe « (année) » au lieu du
/// marqueur d'épisode. `video_codec` : « hevc » | « h264 » (voir `codec_tags`).
fn build_suggested(c: &CleanedName, is_movie: bool, video_codec: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    let year_paren = format!("({})", c.year);
    if !c.title.is_empty() { parts.push(&c.title); }
    if is_movie {
        parts.push(&year_paren);
    } else if !c.season_episode.is_empty() {
        parts.push(&c.season_episode);
    }
    for field in [&c.audio_tags, &c.resolution, &c.hdr, &c.provider, &c.source, &c.edition] {
        if !field.is_empty() { parts.push(field); }
    }
    parts.extend(codec_tags(video_codec).iter().copied());

    let joined = parts.join(" ");
    let joined = regex::MULTI_SP.replace_all(&joined, " ");
    // Sanitize le nom final pour le système de fichiers Windows
    sanitize_filename(joined.trim())
}

// ── Fonction principale ───────────────────────────────────────────────────

/// Analyse un nom de fichier vidéo brut et retourne ses composantes structurées
/// ainsi qu'un nom suggéré normalisé.
///
/// # Arguments
/// * `raw`         – Nom de fichier brut (avec ou sans extension).
/// * `audio_langs` – Codes de langue des pistes audio (ISO 639-1 ou 639-2).
/// * `sub_langs`   – Codes de langue des pistes de sous-titres.
#[allow(dead_code)] 
pub fn clean_filename(
    raw: String,
    audio_langs: Vec<String>,
    sub_langs: Vec<String>,
) -> CleanedName {
    clean_filename_with_codec(raw, audio_langs, sub_langs, "hevc")
}

/// Comme `clean_filename`, mais le nom suggéré porte le tag du codec de sortie
/// (`video_codec` : « hevc » → « H265 10bit », « h264 » → « H264 », sans « 10bit »).
/// L'analyse du nom d'origine (titre, année, épisode…) ne dépend jamais du codec choisi.
pub fn clean_filename_with_codec(
    raw: String,
    audio_langs: Vec<String>,
    sub_langs: Vec<String>,
    video_codec: &str,
) -> CleanedName {
    let audio_langs: Vec<String> = audio_langs.iter().map(|l| normalize_lang(l)).collect();
    let sub_langs:   Vec<String> = sub_langs.iter().map(|l| normalize_lang(l)).collect();
    let has_multi_tag = regex::MULTI_TAG.is_match(&raw);

    // Nom sans extension ; « HD.Light » ne doit jamais être lu comme une
    // résolution (HD → 720P).
    let base_raw = std::path::Path::new(&raw)
        .file_stem()
        .and_then(|f| f.to_str())
        .unwrap_or(&raw)
        .to_string();
    let base_raw = regex::HDLIGHT.replace_all(&base_raw, " ").to_string();
    let base_raw = regex::LIGHT_SUFFIX.replace_all(&base_raw, "$1").to_string();
    let base_raw = regex::MINI_HD.replace_all(&base_raw, " ").to_string();

    // Même nom avec `.` et `_` → espace (mêmes offsets d'octets). Les regex de
    // source (`WEB`, `BD`…) exigent des espaces : sur "Show.S01E03.1080p.WEB.x265"
    // elles ne voient rien.
    let base_raw_sp = base_raw.replace(['.', '_'], " ");

    let year = detect_year(&base_raw, &base_raw_sp);

    // Zone technique : mots courants qui n'y sont jamais un titre (« Uncut », « Paramount »…).
    let (base_raw, tail) = match technical_start(&base_raw_sp, &year) {
        Some(at) => {
            let (rest, tail) = regex::take_tail_tags(&base_raw[at..]);
            (format!("{}{rest}", &base_raw[..at]), tail)
        }
        None => (base_raw, regex::TailTags::default()),
    };
    let base_raw_sp = base_raw.replace(['.', '_'], " ");

    // Phase 1 : détections précoces sur le nom brut
    let mut early = detect_early(&base_raw, &base_raw_sp);
    if early.source.is_empty() { early.source = tail.source; }
    if early.provider.is_empty() { early.provider = tail.provider; }
    early.edition = [early.edition, tail.edition].join(" ").trim().to_string();

    // Phase 2 : nettoyage du titre
    let mut base = clean_base_text(&base_raw);

    // Phase 3 : résolution (sur la base nettoyée, repli sur la détection précoce)
    let resolution = detect_resolution(&base).unwrap_or(early.resolution);
    base = strip_resolution(&base);

    // Phase 4 : année — retirée du titre uniquement si c'est clairement un
    // film. Sinon c'est un millésime de série (ex: "HEROINES 2026 SUBFRENCH").
    if year.is_release_year {
        base = remove_year(&base, &year.value);
    }

    // Phase 5 : saison / épisode
    let season_episode = extract_season_episode(&mut base, year.is_release_year);

    // Phase 6 : source (re-détectée sur la base nettoyée, sinon détection précoce)
    let source = {
        let s = regex::detect_source(&base);
        if s.is_empty() { early.source } else { s }
    };
    base = regex::strip_sources(&base);

    // Phases 7 et 8 : tags techniques résiduels, puis titre final
    let title = finalize_title(&strip_technical_tags(&base));

    // Phase 9 : tag audio / langue
    let audio_tags = compute_audio_tag(&audio_langs, &sub_langs, has_multi_tag);

    // Phase 10 : un fichier est un film s'il n'a aucun marqueur d'épisode et
    // que son année a été reconnue comme année de film.
    let is_movie = season_episode.is_empty() && year.is_release_year;

    let mut cleaned = CleanedName {
        title,
        year: year.value,
        season_episode,
        resolution,
        source,
        provider: early.provider,
        hdr: early.hdr,
        edition: early.edition,
        audio_tags,
        suggested: String::new(),
    };
    cleaned.suggested = build_suggested(&cleaned, is_movie, video_codec);
    cleaned
}