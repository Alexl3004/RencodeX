//! Utilitaires généraux

use std::path::{Path, PathBuf};

/// Mots courts qui ne prennent pas de majuscule en position non-initiale.
/// Inclut l'anglais et le français.
const SMALL_WORDS: &[&str] = &[
    // Anglais
    "and", "or", "of", "the", "a", "an", "in", "on", "at",
    "to", "for", "by", "with", "from", "but", "nor", "yet",
    "so", "as", "if", "vs",
    // Français
    "et", "de", "du", "le", "la", "les", "un", "une",
    "en", "au", "aux", "sur", "par", "ou", "ni", "des",
];

/// Noms de fichiers réservés sous Windows (à éviter comme nom de sortie).
const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[allow(dead_code)]
pub fn filename_of(path: &str) -> String {
    Path::new(path).file_name()
        .and_then(|f| f.to_str())
        .unwrap_or(path)
        .to_string()
}

/// Dossier de configuration de l'application (`%APPDATA%\RenCodeX`).
/// `RENCODEX_CONFIG_DIR` le remplace (tests, profil de développement : jamais les vraies données de l'utilisateur).
/// Tout ce que l'app écrit chez l'utilisateur (config, base, caches, journal) doit partir d'ici.
#[allow(dead_code)]
pub fn config_dir() -> PathBuf {
    config_dir_from(std::env::var("RENCODEX_CONFIG_DIR").ok())
}

fn config_dir_from(custom: Option<String>) -> PathBuf {
    match custom {
        Some(dir) if !dir.trim().is_empty() => PathBuf::from(dir),
        _ => dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("RenCodeX"),
    }
}

#[allow(dead_code)]
pub fn config_path() -> PathBuf {
    config_dir().join("config.json")
}

/// Marqueur « encodage en cours » : écrit au lancement de chaque fichier et
/// supprimé dès qu'il est terminé. S'il existe encore au démarrage suivant,
/// l'app a planté (ou le PC s'est coupé) pendant l'encodage.
#[allow(dead_code)]
pub fn encode_marker_path() -> PathBuf {
    config_dir().join("encoding_in_progress.json")
}

/// Résultat de la récupération après crash, renvoyé au front pour affichage.
#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct CrashRecovery {
    pub path: String,
    pub name: String,
    /// `true` si le fichier partiel a bien été supprimé.
    pub deleted: bool,
}

/// Écrit le marqueur `marker` pour le fichier de sortie `output_path`.
pub fn write_marker_at(marker: &Path, output_path: &str) {
    if let Some(dir) = marker.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let body = serde_json::json!({ "output_path": output_path }).to_string();
    let _ = std::fs::write(marker, body);
}

/// Comme `write_marker_at`, avec un second temporaire écrit à côté du premier (copie de la vidéo d'origine).
pub fn write_marker_with(marker: &Path, output_path: &str, extra_path: &str) {
    let body = serde_json::json!({ "output_path": output_path, "extra_path": extra_path }).to_string();
    let _ = std::fs::write(marker, body);
}

/// Suffixe du fichier temporaire écrit par FFmpeg pendant l'encodage.
pub const PART_SUFFIX: &str = ".part";

/// Fichier temporaire d'un encodage : FFmpeg écrit `film.mkv.part`, renommé en `film.mkv` seulement
/// au succès. Une annulation, un échec ou un crash ne touchent donc jamais une sortie existante
/// (politique « Écraser ») ni une sortie complète. Le format est donné à FFmpeg par `-f`.
pub fn part_path(output_path: &str) -> String {
    format!("{output_path}{PART_SUFFIX}")
}

/// Lit puis supprime le marqueur `marker`. Si le fichier temporaire (`.part`)
/// est resté sur le disque, il est supprimé. Renvoie `None` quand il n'y a
/// rien à signaler (pas de marqueur, marqueur illisible, ou aucun fichier laissé).
///
/// Un marqueur qui ne vise pas un `.part` (écrit par une ancienne version, qui encodait directement
/// vers la sortie finale) est consommé sans rien supprimer : ce fichier peut être complet, FFmpeg
/// ayant pu finir seul après le crash.
pub fn recover_from_marker(marker: &Path) -> Option<CrashRecovery> {
    let raw = std::fs::read_to_string(marker).ok()?;
    // Le marqueur est consommé quoi qu'il arrive : jamais de double traitement.
    let _ = std::fs::remove_file(marker);
    let body = serde_json::from_str::<serde_json::Value>(&raw).ok()?;
    if let Some(extra) = body.get("extra_path").and_then(|v| v.as_str()).filter(|p| p.ends_with(PART_SUFFIX)) {
        delete_partial_output(extra);
    }
    let out = body
        .get("output_path")?
        .as_str()?
        .to_string();
    if !out.ends_with(PART_SUFFIX) || !Path::new(&out).is_file() {
        return None;
    }
    let deleted = delete_partial_output(&out);
    Some(CrashRecovery { name: filename_of(&out), path: out, deleted })
}

pub fn write_encode_marker(output_path: &str) {
    write_marker_at(&encode_marker_path(), output_path);
}

pub fn write_encode_marker_with(output_path: &str, extra_path: &str) {
    write_marker_with(&encode_marker_path(), output_path, extra_path);
}

pub fn clear_encode_marker() {
    let _ = std::fs::remove_file(encode_marker_path());
}

pub fn recover_from_crash() -> Option<CrashRecovery> {
    recover_from_marker(&encode_marker_path())
}

#[allow(dead_code)]
pub fn stats_path() -> PathBuf {
    config_dir().join("stats.json")
}



#[allow(dead_code)]
pub fn delete_partial_output(path: &str) -> bool {
    let p = Path::new(path);
    if p.exists() { std::fs::remove_file(p).is_ok() } else { false }
}

/// Normalise un code de langue brut (ISO 639-1 ou 639-2) vers un code
/// interne à 3 lettres. Retourne `"und"` pour les langues inconnues.
#[allow(dead_code)]
pub fn normalize_lang(raw: &str) -> String {
    let l = raw.to_lowercase();
    if l.starts_with("fr") || l == "fre" { return "fre".to_string(); }
    if l.starts_with("en") || l == "eng" { return "eng".to_string(); }
    if l.starts_with("ja") || l == "jpn" { return "jpn".to_string(); }
    if l.starts_with("de") || l == "ger" { return "ger".to_string(); }
    if l.starts_with("es") || l == "spa" { return "spa".to_string(); }
    if l.starts_with("ko") || l.starts_with("kr") || l == "kor" { return "kor".to_string(); }
    if l.starts_with("it") || l == "ita" { return "ita".to_string(); }
    if l.starts_with("pt") || l == "por" { return "por".to_string(); }
    if l.starts_with("ru") || l == "rus" { return "rus".to_string(); }
    if l.starts_with("zh") || l == "chi" { return "chi".to_string(); }
    if l.starts_with("ar") || l == "ara" { return "ara".to_string(); }
    if l.starts_with("nl") || l == "dut" { return "dut".to_string(); }
    if l.starts_with("pl") || l == "pol" { return "pol".to_string(); }
    if l.is_empty() || l == "und" { return "und".to_string(); }
    // Retourne les 3 premiers caractères pour les codes inconnus
    l.chars().take(3).collect()
}

#[allow(dead_code)]
pub fn lang_display_name(code: &str) -> &'static str {
    match code {
        "fre" => "Français",  "eng" => "Anglais",
        "jpn" => "Japonais",  "ger" => "Allemand",
        "spa" => "Espagnol",  "kor" => "Coréen",
        "ita" => "Italien",   "por" => "Portugais",
        "rus" => "Russe",     "chi" => "Chinois",
        "ara" => "Arabe",     "dut" => "Néerlandais",
        "pol" => "Polonais",
        _     => "Inconnu",
    }
}

/// Normalise les alias courants de résolution vers un format canonique
/// (toujours en majuscules, ex: "1080P").
#[allow(dead_code)]
pub fn normalize_resolution(r: &str) -> String {
    match r.to_uppercase().as_str() {
        "4320P" | "8K"         => "4320P".to_string(),
        "2160P" | "4K" | "UHD" => "2160P".to_string(),
        "1080P" | "FHD"        => "1080P".to_string(),
        "720P"  | "HD"         => "720P".to_string(),
        "480P"  | "SD"         => "480P".to_string(),
        other                  => other.to_string(),
    }
}

pub fn ffmpeg_path() -> PathBuf {
    // 1. Env var
    if let Ok(p) = std::env::var("RENCODEX_FFMPEG_PATH") {
        let pb = PathBuf::from(&p);
        if pb.exists() { return pb; }
    }
    // 2. Config fichier — lecture directe pour éviter la dépendance circulaire
    if let Ok(raw) = std::fs::read_to_string(config_path()) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(p) = val["ffmpeg_path"].as_str() {
                let pb = PathBuf::from(p);
                if pb.exists() { return pb; }
            }
        }
    }
    // 3. Chemin par défaut Windows
    let default = PathBuf::from(r"C:\Outil\ffmpeg\bin\ffmpeg.exe");
    if default.exists() { return default; }
    // 4. Fallback PATH système
    PathBuf::from("ffmpeg")
}

#[allow(dead_code)]
pub fn ffprobe_path() -> PathBuf {
    let ffmpeg = ffmpeg_path();
    let probe = ffmpeg.with_file_name("ffprobe.exe");
    if probe.exists() { return probe; }
    PathBuf::from("ffprobe")
}

#[allow(dead_code)]
pub fn resolve_config(mut cfg: crate::models::AppConfig) -> crate::models::AppConfig {
    // FFmpeg : l'env var reste prioritaire (utile en CI/CD ou conteneur).
    if let Ok(v) = std::env::var("RENCODEX_FFMPEG_PATH") {
        if !v.is_empty() { cfg.ffmpeg_path = v; }
    }
    // Discord : le fichier config est prioritaire.
    // L'env var ne sert que de fallback si le champ est vide dans le config,
    // afin d'éviter qu'une variable système obsolète écrase le bon token.
    if cfg.discord_bot_token.is_empty() {
        if let Ok(v) = std::env::var("RENCODEX_DISCORD_TOKEN") {
            if !v.is_empty() {
                cfg.discord_bot_token = v;
                cfg.discord_enabled = true;
            }
        }
    }
    if cfg.discord_log_channel_id.is_empty() {
        if let Ok(v) = std::env::var("RENCODEX_DISCORD_LOG_CHANNEL") {
            if !v.is_empty() { cfg.discord_log_channel_id = v; }
        }
    }
    if cfg.discord_cmd_channel_id.is_empty() {
        if let Ok(v) = std::env::var("RENCODEX_DISCORD_CMD_CHANNEL") {
            if !v.is_empty() { cfg.discord_cmd_channel_id = v; }
        }
    }
    cfg
}

/// Applique un Title Case intelligent :
/// - Les sigles (≥2 lettres toutes en majuscules) sont conservés tels quels.
/// - Les petits mots (articles, conjonctions) restent en minuscule, sauf
///   en première position ou après une apostrophe.
/// - Les apostrophes typographiques sont normalisées vers `'` ASCII.
/// - Les tirets composés (`word-word`) : chaque segment est capitalisé.
#[allow(dead_code)]
pub fn format_title_case(base: &str) -> String {
    // Normaliser les apostrophes avant de traiter
    let normalized = crate::naming::regex::APOSTROPHE.replace_all(base, "'");

    normalized
        .split_whitespace()
        .enumerate()
        .map(|(i, word)| capitalize_word(word, i == 0))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Capitalise un mot unique, en gérant les tirets internes et les sigles.
fn capitalize_word(word: &str, is_first: bool) -> String {
    // Mot avec tiret interne (ex: "Blu-Ray", "Spider-Man") :
    // chaque segment est traité indépendamment.
    if word.contains('-') {
        return word
            .split('-')
            .enumerate()
            .map(|(j, seg)| capitalize_segment(seg, is_first || j == 0))
            .collect::<Vec<_>>()
            .join("-");
    }
    capitalize_segment(word, is_first)
}

/// Capitalise un segment simple (sans tiret).
fn capitalize_segment(segment: &str, is_first: bool) -> String {
    if segment.is_empty() { return String::new(); }

    let lower = segment.to_lowercase();

    // Sigle / tag technique : toutes les lettres du token sont en majuscules.
    // Exemples préservés : "VF", "NF", "AAC", "1080P", "H265", "HDR10".
    // On extrait uniquement les lettres pour tester (les chiffres sont ignorés).
    let alpha: String = segment.chars().filter(|c| c.is_alphabetic()).collect();
    if !alpha.is_empty() && alpha.chars().all(|c| c.is_uppercase()) {
        return segment.to_string();
    }

    // Petit mot en position non-initiale → minuscule
    if !is_first && SMALL_WORDS.contains(&lower.as_str()) {
        return lower;
    }

    // Cas général : première lettre en majuscule, reste en minuscule
    let mut chars = segment.chars();
    match chars.next() {
        None => String::new(),
        Some(f) => f.to_uppercase()
            .chain(chars.flat_map(|c| c.to_lowercase()))
            .collect(),
    }
}

/// Vérifie si un nom de fichier (sans extension) est un nom réservé Windows.
#[allow(dead_code)]
pub fn is_windows_reserved(name: &str) -> bool {
    let upper = name.to_uppercase();
    // Enlever l'extension éventuelle pour la comparaison
    let stem = upper.split('.').next().unwrap_or(&upper);
    WINDOWS_RESERVED.contains(&stem)
}

/// Sanitize un nom de fichier : supprime les caractères interdits sous Windows,
/// tronque à 200 caractères, et rejette les noms réservés.
/// Retourne le nom nettoyé, ou `"output"` en dernier recours.
#[allow(dead_code)]
pub fn sanitize_filename(name: &str) -> String {
    // Supprimer les caractères interdits
    let clean = crate::naming::regex::INVALID_CHARS.replace_all(name, "").to_string();
    // Supprimer les points et espaces en fin de nom (interdit sous Windows)
    let clean = clean.trim_end_matches(['.', ' ']).to_string();
    // Tronquer à 200 caractères (garde de la marge pour extension + suffixe)
    let clean: String = clean.chars().take(200).collect();
    // Vérifier les noms réservés
    if clean.is_empty() || is_windows_reserved(&clean) {
        return "output".to_string();
    }
    clean
}

// ── Texte des notifications Windows ──────────────────────────────────────────

/// Taille lisible en français pour les notifications : « 850 Mo », « 4,2 Go ».
/// Base 1024, comme `formatSize` côté interface.
pub fn format_size_fr(mb: f64) -> String {
    if mb >= 1024.0 {
        format!("{:.1}\u{a0}Go", mb / 1024.0).replace('.', ",")
    } else {
        format!("{:.0}\u{a0}Mo", mb)
    }
}

/// Texte de la notification de fin de lot, ex. « 12 fichiers · −68 % · 4,2 Go économisés · 3 min 07 s ».
/// `total_original_mb` / `total_encoded_mb` ne comptent que les sorties conservées.
pub fn batch_summary_body(
    success: usize,
    total: usize,
    total_original_mb: f64,
    total_encoded_mb: f64,
    elapsed_secs: u64,
) -> String {
    let mut parts: Vec<String> = Vec::new();
    parts.push(if success == total {
        format!("{} fichier{}", total, if total > 1 { "s" } else { "" })
    } else {
        format!("{}/{} fichiers", success, total)
    });
    if total_original_mb > 0.0 {
        let gain = 100.0 * (total_original_mb - total_encoded_mb) / total_original_mb;
        // « −68 % » = réduction ; « +5 % » = sorties plus lourdes que les sources.
        parts.push(if gain >= 0.0 {
            format!("\u{2212}{:.0}\u{a0}%", gain)
        } else {
            format!("+{:.0}\u{a0}%", -gain)
        });
    }
    let saved = total_original_mb - total_encoded_mb;
    if saved > 0.0 {
        parts.push(format!("{} économisés", format_size_fr(saved)));
    }
    parts.push(format!("{}\u{a0}min {:02}\u{a0}s", elapsed_secs / 60, elapsed_secs % 60));
    parts.join(" \u{b7} ")
}

/// Dossier temporaire créé par le module de mise à jour : « RenCodeX-2.2.1-updater-harkk9 ».
fn is_updater_temp_dir(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.starts_with("rencodex-") && n.contains("-updater-")
}

/// Supprime les dossiers de mise à jour laissés dans `%TEMP%` (l'installeur y reste après la mise à jour).
/// Ceux de moins d'une heure sont gardés : une mise à jour peut être en cours de téléchargement.
pub fn cleanup_updater_temp_dirs() {
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else { return };
    let recent = std::time::Duration::from_secs(3600);
    for e in entries.flatten() {
        let Ok(meta) = e.metadata() else { continue };
        if !meta.is_dir() || !is_updater_temp_dir(&e.file_name().to_string_lossy()) {
            continue;
        }
        let age = meta.modified().ok().and_then(|m| m.elapsed().ok());
        if age.is_some_and(|a| a > recent) {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

#[cfg(test)]
mod notif_text_tests {
    use super::*;

    #[test]
    fn updater_temp_dir_names() {
        assert!(is_updater_temp_dir("RenCodeX-2.2.1-updater-harkk9"));
        assert!(is_updater_temp_dir("RenCodeX-1.2.0-updater-US1jnX"));
        assert!(!is_updater_temp_dir("0b25cc2b_RencodeX-default-subtitle.zip.c3a"));
        assert!(!is_updater_temp_dir("DockerDesktopUpdates"));
    }

    #[test]
    fn size_uses_french_units() {
        assert_eq!(format_size_fr(850.0), "850\u{a0}Mo");
        assert_eq!(format_size_fr(1024.0), "1,0\u{a0}Go");
        assert_eq!(format_size_fr(4300.8), "4,2\u{a0}Go");
    }

    #[test]
    fn batch_body_all_succeeded() {
        let s = batch_summary_body(12, 12, 13312.0, 4260.0, 187);
        assert_eq!(s, "12 fichiers \u{b7} \u{2212}68\u{a0}% \u{b7} 8,8\u{a0}Go économisés \u{b7} 3\u{a0}min 07\u{a0}s");
    }

    #[test]
    fn batch_body_partial_and_heavier_outputs() {
        let s = batch_summary_body(10, 12, 13312.0, 4260.0, 65);
        assert!(s.starts_with("10/12 fichiers"));
        let heavier = batch_summary_body(1, 1, 700.0, 800.0, 9);
        assert!(heavier.contains("+14\u{a0}%"));
        assert!(!heavier.contains("économisés"));
    }

    #[test]
    fn batch_body_without_sizes() {
        assert_eq!(batch_summary_body(0, 3, 0.0, 0.0, 0), "0/3 fichiers \u{b7} 0\u{a0}min 00\u{a0}s");
    }
}

#[cfg(test)]
mod config_dir_tests {
    use super::*;

    #[test]
    fn dossier_par_defaut_inchange() {
        let expected = dirs::config_dir().unwrap().join("RenCodeX");
        assert_eq!(config_dir_from(None), expected);
        assert_eq!(config_dir_from(Some("  ".into())), expected);
    }

    #[test]
    fn dossier_de_remplacement() {
        assert_eq!(config_dir_from(Some("D:\\profil".into())), PathBuf::from("D:\\profil"));
    }

    /// Un chemin construit ailleurs échapperait au profil isolé et écrirait dans les vraies données.
    #[test]
    fn aucun_autre_module_ne_construit_le_dossier() {
        fn walk(dir: &Path, found: &mut Vec<PathBuf>) {
            for entry in std::fs::read_dir(dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, found);
                } else if path.extension().is_some_and(|e| e == "rs")
                    && !path.ends_with("utils.rs")
                    && std::fs::read_to_string(&path).unwrap().contains("dirs::config_dir")
                {
                    found.push(path);
                }
            }
        }
        let mut found = Vec::new();
        walk(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut found);
        assert!(found.is_empty(), "utiliser utils::config_dir() : {found:?}");
    }
}
