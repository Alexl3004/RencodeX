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
                && matched.chars().next().map_or(false, |c| c.is_uppercase())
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
    if regex::RESOLUTION.is_match(after) || regex::has_source_hint(after) {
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

// ── Fonction principale ───────────────────────────────────────────────────

/// Analyse un nom de fichier vidéo brut et retourne ses composantes structurées
/// ainsi qu'un nom suggéré normalisé.
///
/// # Arguments
/// * `raw`         – Nom de fichier brut (avec ou sans extension).
/// * `audio_langs` – Codes de langue des pistes audio (ISO 639-1 ou 639-2).
/// * `sub_langs`   – Codes de langue des pistes de sous-titres.
pub fn clean_filename(
    raw: String,
    audio_langs: Vec<String>,
    sub_langs: Vec<String>,
) -> CleanedName {
    // ── Normalisation des langues ────────────────────────────────────────
    let audio_langs: Vec<String> = audio_langs.iter().map(|l| normalize_lang(l)).collect();
    let sub_langs:   Vec<String> = sub_langs.iter().map(|l| normalize_lang(l)).collect();

    let has_multi_tag = regex::MULTI_TAG.is_match(&raw);

    // Extraire le nom sans extension
    let base_raw = std::path::Path::new(&raw)
        .file_stem()
        .and_then(|f| f.to_str())
        .unwrap_or(&raw)
        .to_string();

    // « HD.Light » ne doit jamais être lu comme une résolution (HD → 720P).
    let base_raw = regex::HDLIGHT.replace_all(&base_raw, " ").to_string();

    // ── Phase 1 : Détections précoces (sur le nom brut) ─────────────────
    // On détecte avant tout remplacement pour ne pas rater des patterns
    // qui disparaîtraient lors du nettoyage.

    // Version du nom brut avec `.` et `_` → espace (mêmes offsets d'octets).
    // Les regex de source (`WEB`, `BD`…) exigent des espaces : sur
    // "Show.S01E03.1080p.WEB.x265" elles ne voient rien.
    let base_raw_sp = base_raw.replace(['.', '_'], " ");

    let provider = regex::detect_provider(&base_raw);

    // L'année est dans le groupe 1 du nouveau pattern (le contexte avant n'est pas capturé)
    let (year, year_end) = pick_year(&base_raw, &base_raw_sp)
        .unwrap_or_default();
    let after_year_raw = base_raw_sp.get(year_end..).unwrap_or("").trim();

    // Détection explicite année entre parenthèses (film) — priorité sur l'heuristique
    let year_in_paren = regex::YEAR_PAREN.is_match(&base_raw);

    let hdr = regex::HDR.captures(&base_raw)
        .map(|c| c[1].to_string())
        .unwrap_or_default();

    let edition = regex::EDITION.captures(&base_raw)
        .map(|c| c[1].replace(['.', '_'], " "))
        .unwrap_or_default();

    let resolution_early = regex::RESOLUTION
        .captures(&base_raw)
        .map(|c| normalize_resolution(&c[1]))
        .or_else(|| {
            regex::RESOLUTION_NUM.captures(&base_raw).and_then(|c| {
                let h: u32 = c[2].parse().unwrap_or(0);
                match h {
                    2160 => Some("2160P".to_string()),
                    1080 => Some("1080P".to_string()),
                    720  => Some("720P".to_string()),
                    480  => Some("480P".to_string()),
                    _    => None,
                }
            })
        })
        .unwrap_or_default();

    let source_early = regex::detect_source(&base_raw_sp);

    // ── Phase 2 : Nettoyage du titre ────────────────────────────────────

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

    // 2d. Groupes connus — premier passage sur le nom brut nettoyé
    // (attrape les formes " - GroupName" avant suppression des tech tags)
    base = regex::strip_known_groups(&base);

    // ── Phase 3 : Résolution ────────────────────────────────────────────

    let resolution = regex::RESOLUTION
        .captures(&base)
        .map(|c| normalize_resolution(&c[1]))
        .or_else(|| {
            regex::RESOLUTION_NUM.captures(&base).and_then(|c| {
                let h: u32 = c[2].parse().unwrap_or(0);
                match h {
                    2160 => Some("2160P".to_string()),
                    1080 => Some("1080P".to_string()),
                    720  => Some("720P".to_string()),
                    480  => Some("480P".to_string()),
                    _    => None,
                }
            })
        })
        .unwrap_or(resolution_early);

    base = regex::RESOLUTION.replace_all(&base, " ").to_string();
    base = regex::RESOLUTION_NUM.replace_all(&base, " ").to_string();

    // Indice « film » : calculé une fois, utilisé pour interdire l'invention
    // d'un épisode (Phase 5c). Même condition que Phase 4 et Phase 10.
    let movie_hint = !year.is_empty() && (year_in_paren || looks_technical(after_year_raw));

    // ── Phase 4 : Année ──────────────────────────────────────────────────────
    // Suppression de l'année uniquement si c'est clairement un film.
    // Si ce qui suit l'année dans le nom brut contient des tags techniques,
    // c'est un millésime de série (ex: "HEROINES 2026 SUBFRENCH") — on garde.
    if !year.is_empty() && (year_in_paren || looks_technical(after_year_raw)) {
        base = remove_year(&base, &year);
    }

    // ── Phase 5 : Saison / Épisode ──────────────────────────────────────

    let mut season_episode = String::new();

    // 5a. Multi-épisodes (S01E01E02)
    if let Some(cap) = regex::S_E_MULTI.captures(&base) {
        let s:  u32 = cap[1].parse().unwrap_or(1);
        let e1: u32 = cap[2].parse().unwrap_or(1);
        let e2: u32 = cap[3].parse().unwrap_or(1);
        if s <= 50 && e1 <= 9999 && e2 <= 9999 {
            season_episode = format!("S{:02}E{:02}-E{:02}", s, e1, e2);
            let m = cap.get(0).unwrap();
            base = base[..m.start()].to_string();
        }
    }

    // 5b. Format S01E01 et variantes
    if season_episode.is_empty() {
        let season_pats: &[(&once_cell::sync::Lazy<regex::Regex>, bool)] = &[
            (&regex::S_DASH_EP, true),  // "S3 - 01" / "S3 – 01" (anime fansub)
            (&regex::S_E,      true),
            (&regex::NUM_X,    true),
            (&regex::SAISON_EP, true),
            (&regex::EP_LONG,  false), // "EP1180" — avant E_LONG (plus spécifique)
            (&regex::E_LONG,   false),
        ];
        for (r, two_groups) in season_pats {
            if let Some(cap) = r.captures(&base) {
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
                    season_episode = se;
                    let m = cap.get(0).unwrap();
                    base = base[..m.start()].to_string();
                    break;
                }
            }
        }
    }

    base = regex::TRAIL_DASH.replace(&base, "").to_string();

    // 5c. Numéro d'épisode trailing isolé (ex: "Show - 12")
    // Jamais pour un film : seul " - N" explicite reste accepté.
    if season_episode.is_empty() {
        let has_ova_context = regex::OVA_CONTEXT.is_match(&base);
        let ep_trail_allowed = !movie_hint || regex::EP_TRAIL_DASH.is_match(&base);
        if !has_ova_context && ep_trail_allowed {
            if let Some(cap) = regex::EP_TRAIL.captures(&base) {
                let num: u32 = cap[1].parse().unwrap_or(0);
                // Exclure les années et les 0
                if !(1900..=2099).contains(&num) && num >= 1 && num <= 999 {
                    season_episode = format!("E{:02}", num);
                    base = regex::EP_TRAIL.replace(&base, " ").to_string();
                }
            }
        }
    }

    // 5d. OVA / Spécial / ONA / OAD
    if season_episode.is_empty() {
        if let Some(cap) = regex::OVA_SPECIAL.captures(&base) {
            let type_tag = cap.get(1)
                .map(|m| m.as_str().to_uppercase())
                .unwrap_or_else(|| "SPECIAL".to_string());

            let num_str = cap.get(2)
                .or_else(|| cap.get(3))
                .map(|m| m.as_str().trim())
                .unwrap_or("")
                .to_string();

            season_episode = if num_str.is_empty() {
                type_tag
            } else if let Ok(n) = num_str.parse::<u32>() {
                format!("{} {:02}", type_tag, n)
            } else {
                type_tag
            };
            base = regex::OVA_SPECIAL.replace(&base, " ").to_string();
        }
    }

    // ── Phase 6 : Source ────────────────────────────────────────────────
    // Re-détecter sur la base nettoyée ; sinon garder la détection précoce.
    let source = {
        let s = regex::detect_source(&base);
        if s.is_empty() { source_early } else { s }
    };
    base = regex::strip_sources(&base);

    // ── Phase 7 : Suppression des tags techniques résiduels ──────────────

    base = regex::HDR.replace_all(&base, " ").to_string();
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
    base = regex::TRAIL_GROUP_STUCK.replace(&base, "").to_string();

    // ── Phase 8 : Nettoyage final du titre ───────────────────────────────

    base = regex::TRAIL_DASH.replace(&base, "").to_string();
    base = regex::MULTI_SP.replace_all(&base, " ").to_string();
    let base = format_title_case(base.trim());

    // ── Phase 9 : Tag audio / langue ─────────────────────────────────────

    let audio_tag = compute_audio_tag(&audio_langs, &sub_langs, has_multi_tag);

    // ── Phase 10 : Construction du nom suggéré ───────────────────────────

    // Un fichier est considéré comme un film si toutes ces conditions sont vraies :
    //   - aucun marqueur saison/épisode détecté,
    //   - une année a été trouvée dans le nom,
    //   - ET l'année a été retirée du titre en Phase 4 (même condition :
    //     `year_in_paren || looks_technical`).
    //
    // BUG-01 (v2) — correction : la version précédente utilisait
    // `!looks_technical` ici (« BUG-01 » d'origine), en s'appuyant sur le
    // contre-exemple "Heroines.2026.VOSTFR.1080p.WEB-DL.mkv" censé être un
    // millésime de série plutôt qu'une année de film. Mais `looks_technical`
    // est vrai pour quasiment TOUS les films standards (résolution/source
    // juste après l'année, ex: "Movie.Title.2022.1080p.BluRay.x264"), donc
    // cette négation cassait le cas normal : la Phase 4 retirait l'année du
    // titre (via `looks_technical` SANS négation) mais la Phase 10 refusait
    // de la rajouter en suffixe « (année) », la faisant disparaître du nom
    // suggéré. Les deux phases doivent utiliser exactement la même
    // condition pour rester cohérentes entre elles.
    let is_movie = season_episode.is_empty() && !year.is_empty()
        && (year_in_paren || looks_technical(after_year_raw));

    let mut parts: Vec<String> = Vec::new();
    if !base.is_empty()  { parts.push(base.clone()); }
    if is_movie {
        if !year.is_empty() { parts.push(format!("({})", year)); }
    } else if !season_episode.is_empty() {
        parts.push(season_episode.clone());
    }
    if !audio_tag.is_empty()  { parts.push(audio_tag.clone()); }
    if !resolution.is_empty() { parts.push(resolution.clone()); }
    if !hdr.is_empty()        { parts.push(hdr.clone()); }
    if !provider.is_empty()   { parts.push(provider.clone()); }
    if !source.is_empty()     { parts.push(source.clone()); }
    if !edition.is_empty()    { parts.push(edition.clone()); }
    parts.push("H265".to_string());
    parts.push("10bit".to_string());
    parts.push("AAC".to_string());

    let suggested_raw = regex::MULTI_SP
        .replace_all(&parts.join(" "), " ")
        .trim()
        .to_string();

    // Sanitize le nom final pour le système de fichiers Windows
    let suggested = sanitize_filename(&suggested_raw);

    CleanedName {
        title: base,
        year,
        season_episode,
        resolution,
        source,
        provider,
        hdr,
        edition,
        audio_tags: audio_tag,
        suggested,
    }
}