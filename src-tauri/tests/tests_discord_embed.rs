//! Tests — embeds Discord (`services::discord_embed`) et catalogue de champs
//! (`services::discord_fields`).
//!
//! Fonctions pures, sans réseau ni état global : suite regroupée dans `isolated.rs`.
//!
//! Le test le plus important est `every_catalog_field_is_rendered` : il garantit que chaque
//! champ proposé dans l'interface produit réellement quelque chose dans l'embed. (Avant,
//! le catalogue et l'embed utilisaient des identifiants différents : nom du fichier,
//! message d'erreur et barre de progression n'apparaissaient jamais.)

use rencodex::models::EncodeSummary;
use rencodex::services::discord_embed::*;
use rencodex::services::discord_fields::*;
use serde_json::{json, Value};

fn ids(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn embed_of(payload: &Value) -> &Value {
    &payload["embeds"][0]
}

fn fields_of(payload: &Value) -> &Vec<Value> {
    embed_of(payload)["fields"].as_array().expect("fields")
}

fn field_named<'a>(payload: &'a Value, name: &str) -> Option<&'a Value> {
    fields_of(payload).iter().find(|f| f["name"] == name)
}

fn summary(files: Vec<Value>, original: f64, encoded: f64) -> EncodeSummary {
    serde_json::from_value(json!({
        "files": files,
        "total_original_mb": original,
        "total_encoded_mb": encoded,
        "total_secs": 3725.0,
    }))
    .expect("EncodeSummary")
}

fn file(name: &str, status: &str, original: f64, encoded: f64, error: Option<&str>) -> Value {
    json!({
        "job_id": name, "path": name, "name": name, "status": status,
        "original_mb": original, "encoded_mb": encoded,
        "duration_secs": 100.0, "encode_secs": 50.0, "error_msg": error,
    })
}

/// Vérifie les limites de l'API Discord sur un message complet.
fn assert_discord_limits(payload: &Value) {
    let embed = embed_of(payload);
    let fields = fields_of(payload);
    assert!(fields.len() <= 25, "25 champs maximum");
    assert!(embed["title"].as_str().unwrap().chars().count() <= 256);
    let mut total = embed["title"].as_str().unwrap().chars().count()
        + embed["footer"]["text"].as_str().unwrap().chars().count();
    for f in fields {
        let name = f["name"].as_str().unwrap();
        let value = f["value"].as_str().unwrap();
        assert!(!name.is_empty() && name.chars().count() <= 256, "nom de champ : {name}");
        assert!(!value.trim().is_empty(), "valeur vide pour « {name} » (rejetée par Discord)");
        assert!(value.chars().count() <= 1024, "valeur de « {name} » trop longue");
        total += name.chars().count() + value.chars().count();
    }
    assert!(total <= 6000, "embed trop gros : {total}");
}

// ── Catalogue ↔ embeds ──────────────────────────────────────────────────────

#[test]
fn every_catalog_field_is_rendered() {
    for notif_type in NOTIF_TYPES {
        for def in defs_for(notif_type) {
            // `quality` n'apparaît que si la session a une note de qualité : testé à part.
            if def.id == "quality" { continue; }
            let payload = sample_payload(notif_type, &ids(&[def.id]), "").expect("type connu");
            assert!(
                !fields_of(&payload).is_empty(),
                "champ « {} » du type « {notif_type} » proposé mais jamais affiché",
                def.id
            );
        }
    }
}

#[test]
fn quality_field_needs_a_score() {
    let with = summary(vec![file("a.mkv", "ok", 100.0, 40.0, None)], 100.0, 40.0);
    let mut with = with;
    with.quality_metric = Some("vmaf".into());
    with.quality_score = Some(95.34);
    let p = build_summary(&with, &ids(&["quality"]), "");
    assert_eq!(field_named(&p, "Qualité moyenne").unwrap()["value"], "`VMAF 95.3`");

    with.quality_metric = Some("ssim".into());
    with.quality_score = Some(0.98765);
    let p = build_summary(&with, &ids(&["quality"]), "");
    assert_eq!(field_named(&p, "Qualité moyenne").unwrap()["value"], "`SSIM 0.988`");

    let without = summary(vec![], 0.0, 0.0);
    assert!(fields_of(&build_summary(&without, &ids(&["quality"]), "")).is_empty());
}

#[test]
fn default_fields_all_exist_and_render() {
    for notif_type in NOTIF_TYPES {
        let defaults = default_fields(notif_type);
        assert!(!defaults.is_empty(), "{notif_type} : aucun champ par défaut");
        for id in &defaults {
            assert!(defs_for(notif_type).iter().any(|d| d.id == id), "{notif_type}/{id} inconnu du catalogue");
        }
        let payload = sample_payload(notif_type, &defaults, "").unwrap();
        assert!(!fields_of(&payload).is_empty());
        assert_discord_limits(&payload);
    }
}

#[test]
fn catalog_has_unique_ids_and_covers_every_type() {
    let catalog = full_catalog();
    assert_eq!(catalog.len(), NOTIF_TYPES.len());
    for notif_type in NOTIF_TYPES {
        let defs = &catalog[notif_type];
        let mut seen = std::collections::HashSet::new();
        for d in defs {
            assert!(seen.insert(d.id), "{notif_type} : id « {} » en double", d.id);
            assert!(!d.label.is_empty());
        }
    }
}

#[test]
fn empty_selection_means_no_field_not_all_fields() {
    for notif_type in NOTIF_TYPES {
        let payload = sample_payload(notif_type, &[], "").unwrap();
        assert!(fields_of(&payload).is_empty(), "{notif_type} : « aucun champ » doit donner un embed sans champ");
    }
}

#[test]
fn unknown_type_has_no_sample() {
    assert!(sample_payload("nope", &[], "").is_none());
    assert!(defs_for("nope").is_empty());
    assert!(default_fields("nope").is_empty());
}

// ── Migration des anciens identifiants ──────────────────────────────────────

#[test]
fn legacy_ids_are_migrated() {
    // file_done : l'ancien catalogue n'a jamais pu afficher le nom du fichier → ajouté.
    assert_eq!(
        normalize_fields("file_done", &ids(&["size_before", "size_after", "gain", "duration"])),
        ids(&["file", "size", "gain", "duration"])
    );
    assert_eq!(normalize_fields("error", &ids(&["file", "message"])), ids(&["file", "error"]));
    assert_eq!(
        normalize_fields("progress", &ids(&["file", "index", "percent", "speed", "remaining"])),
        ids(&["file", "bar", "speed", "remaining"])
    );
    assert_eq!(normalize_fields("progress", &ids(&["elapsed"])), ids(&["started"]));
}

#[test]
fn normalize_is_idempotent_and_keeps_user_choices() {
    // Un utilisateur qui a volontairement retiré « file » d'une config DÉJÀ à jour le garde retiré.
    let current = ids(&["gain", "duration"]);
    assert_eq!(normalize_fields("file_done", &current), current);

    let legacy = ids(&["size_before", "gain"]);
    let once = normalize_fields("file_done", &legacy);
    assert_eq!(normalize_fields("file_done", &once), once);
}

#[test]
fn normalize_drops_unknown_and_duplicate_and_keeps_catalog_order() {
    assert_eq!(
        normalize_fields("summary", &ids(&["detail", "bogus", "files", "files"])),
        ids(&["files", "detail"])
    );
    // « aucun champ » reste « aucun champ »
    assert!(normalize_fields("summary", &[]).is_empty());
    // type inconnu : intact
    assert_eq!(normalize_fields("whatever", &ids(&["x"])), ids(&["x"]));
}

#[test]
fn normalize_all_updates_the_whole_map() {
    let mut map = std::collections::HashMap::new();
    map.insert("error".to_string(), ids(&["message"]));
    map.insert("summary".to_string(), ids(&["files"]));
    normalize_all(&mut map);
    assert_eq!(map["error"], ids(&["error"]));
    assert_eq!(map["summary"], ids(&["files"]));
}

// ── Helpers de mise en forme ────────────────────────────────────────────────

#[test]
fn truncate_never_splits_a_character() {
    let s = "é".repeat(600);
    let t = truncate_chars(&s, 497);
    assert_eq!(t.chars().count(), 497);
    assert!(t.ends_with('…'));
    assert_eq!(truncate_chars("court", 10), "court");
    assert_eq!(truncate_chars(&"🎬".repeat(10), 5).chars().count(), 5);
}

#[test]
fn inline_code_and_code_block_cannot_break_out() {
    assert_eq!(inline_code("a`b\nc"), "`a'b c`");
    assert_eq!(inline_code("   "), "—");
    let block = code_block("avant ``` après", 100);
    assert_eq!(block.matches("```").count(), 2, "seuls l'ouverture et la fermeture subsistent");
}

#[test]
fn durations_and_sizes() {
    assert_eq!(fmt_duration(42), "42s");
    assert_eq!(fmt_duration(125), "2m 05s");
    assert_eq!(fmt_duration(3725), "1h 02m 05s");
    assert_eq!(fmt_size(0.0), "0.0 MB");
    assert_eq!(fmt_size(12.34), "12.3 MB");
    assert_eq!(fmt_size(512.0), "512 MB");
    assert_eq!(fmt_size(2048.0), "2.00 GB");
}

#[test]
fn note_placeholders_are_resolved_in_a_single_pass() {
    let vars = [("file", "{error}".to_string()), ("error", "boom".to_string())];
    // la valeur de {file} contient « {error} » : elle ne doit PAS être réinterprétée
    assert_eq!(resolve_note("{file} / {error}", &vars), "{error} / boom");
    assert_eq!(resolve_note("{inconnu} reste", &vars), "{inconnu} reste");
    assert_eq!(resolve_note("accolade { ouverte", &vars), "accolade { ouverte");
    assert_eq!(resolve_note("é{error}é", &vars), "éboomé");
}

// ── Contenu des embeds ──────────────────────────────────────────────────────

#[test]
fn summary_states() {
    let ok = file("ok.mkv", "ok", 100.0, 40.0, None);
    let bad = file("bad.mkv", "error", 100.0, 0.0, Some("boom"));
    let stop = file("stop.mkv", "cancelled", 100.0, 0.0, None);

    let p = build_summary(&summary(vec![ok.clone()], 100.0, 40.0), &[], "");
    assert_eq!(embed_of(&p)["title"], "✅ Encodage terminé");
    assert_eq!(embed_of(&p)["color"], color::SUCCESS);
    assert!(p.get("content").is_none());

    let p = build_summary(&summary(vec![ok.clone(), bad.clone()], 200.0, 40.0), &[], "");
    assert_eq!(embed_of(&p)["title"], "⚠️ Encodage partiel");
    assert_eq!(embed_of(&p)["color"], color::WARNING);
    assert!(p["content"].as_str().is_some());

    let p = build_summary(&summary(vec![bad], 100.0, 0.0), &[], "");
    assert_eq!(embed_of(&p)["title"], "❌ Encodage échoué");
    assert_eq!(embed_of(&p)["color"], color::DANGER);

    // Avant : un lot interrompu s'affichait « Encodage terminé » avec une barre orange.
    let p = build_summary(&summary(vec![ok, stop], 200.0, 40.0), &[], "");
    assert_eq!(embed_of(&p)["title"], "⏹️ Encodage interrompu");
    assert_eq!(embed_of(&p)["color"], color::WARNING);

    assert_eq!(outcome(0, 0, 0), Outcome::Success);
    assert_eq!(outcome(0, 0, 2), Outcome::Interrupted);
}

#[test]
fn summary_files_field_breaks_down_the_outcome() {
    let s = summary(
        vec![
            file("a.mkv", "ok", 100.0, 40.0, None),
            file("b.mkv", "error", 100.0, 0.0, Some("x")),
            file("c.mkv", "cancelled", 100.0, 0.0, None),
        ],
        300.0, 40.0,
    );
    let p = build_summary(&s, &ids(&["files"]), "");
    assert_eq!(field_named(&p, "Fichiers").unwrap()["value"], "`1/3` réussis · `1` en erreur · `1` annulé");
}

#[test]
fn saved_field_hidden_when_nothing_saved() {
    let s = summary(vec![file("a.mkv", "ok", 100.0, 120.0, None)], 100.0, 120.0);
    let p = build_summary(&s, &ids(&["saved", "gain"]), "");
    assert!(field_named(&p, "Espace libéré").is_none());
    assert_eq!(field_named(&p, "Gain total").unwrap()["value"], "`-20.0%`");
}

#[test]
fn summary_detail_handles_many_long_accented_names() {
    // Avant : `&detail[..997]` pouvait paniquer au milieu d'un « é » / d'un emoji.
    let files: Vec<Value> = (0..40)
        .map(|i| file(&format!("Épisode très très long numéro {i} — été à Zürich 🎬 {}", "é".repeat(60)), "ok", 1000.0, 400.0, None))
        .collect();
    let s = summary(files, 40_000.0, 16_000.0);
    let p = build_summary(&s, &ids(&["detail"]), "");
    let detail = field_named(&p, "Détail").unwrap()["value"].as_str().unwrap().to_string();
    assert!(detail.chars().count() <= 1024);
    assert!(detail.lines().count() <= 11, "10 lignes + « … et N autres »");
    assert!(detail.contains("… et 30 autres fichiers"), "{detail}");
    assert_discord_limits(&p);
}

#[test]
fn summary_detail_shows_error_reason_and_never_splits_a_line() {
    let s = summary(
        vec![
            file("ok.mkv", "ok", 8420.0, 3150.0, None),
            file("bad.mkv", "error", 100.0, 0.0, Some("ligne 1\nConversion failed!\n\n")),
            file("stop.mkv", "cancelled", 100.0, 0.0, None),
        ],
        8620.0, 3150.0,
    );
    let p = build_summary(&s, &ids(&["detail"]), "");
    let detail = field_named(&p, "Détail").unwrap()["value"].as_str().unwrap().to_string();
    assert!(detail.contains("✅ `ok.mkv` — 8.22 GB → 3.08 GB (−62.6%)"), "{detail}");
    assert!(detail.contains("❌ `bad.mkv` — Conversion failed!"), "{detail}");
    assert!(detail.contains("⏹️ `stop.mkv` — annulé"), "{detail}");
}

#[test]
fn file_done_flags_output_larger_than_source() {
    let info = FileDoneInfo { file_name: "x.mkv", original_mb: 100.0, encoded_mb: 130.0, duration_secs: 60.0, crf: 24, preset: "p5" };
    let p = build_file_done(&info, &ids(&["gain"]), "");
    assert!(embed_of(&p)["title"].as_str().unwrap().starts_with("⚠️"));

    let info = FileDoneInfo { original_mb: 100.0, encoded_mb: 30.0, ..info };
    let p = build_file_done(&info, &ids(&["file", "size", "gain", "duration"]), "");
    assert!(embed_of(&p)["title"].as_str().unwrap().starts_with("🚀"));
    assert_eq!(field_named(&p, "Fichier").unwrap()["value"], "`x.mkv`");
    assert_eq!(field_named(&p, "Taille").unwrap()["value"], "`100 MB` → `30.0 MB`");
    assert_eq!(field_named(&p, "Gain").unwrap()["value"], "`70.0%` (`70.0 MB`)");
}

#[test]
fn error_embed_shows_the_message_and_survives_hostile_text() {
    let long = "é".repeat(800);
    let p = build_error("bad`name.mkv", &format!("avant ``` pendant {long}"), &ids(&["file", "error"]), "");
    assert_eq!(field_named(&p, "Fichier").unwrap()["value"], "`bad'name.mkv`");
    let err = field_named(&p, "Erreur").unwrap()["value"].as_str().unwrap();
    assert!(err.starts_with("```\n") && err.ends_with("\n```"));
    assert_eq!(err.matches("```").count(), 2);
    assert_discord_limits(&p);
}

#[test]
fn progress_is_robust_to_bad_numbers() {
    for (pct, speed, remaining) in [(150.0, 1.0, 10.0), (-5.0, 1.0, 10.0), (f64::NAN, f64::NAN, f64::NAN), (50.0, f64::INFINITY, f64::INFINITY)] {
        let info = ProgressInfo { file_name: "x.mkv", file_index: 0, file_total: 3, percent: pct, speed, remaining_secs: remaining, elapsed_secs: 5.0 };
        let p = build_progress(&info, &ids(&["file", "bar", "speed", "remaining", "started"]), "");
        assert_discord_limits(&p);
    }
    let info = ProgressInfo { file_name: "x.mkv", file_index: 1, file_total: 3, percent: 40.0, speed: 1.5, remaining_secs: 90.0, elapsed_secs: 5.0 };
    let p = build_progress(&info, &ids(&["file", "bar", "speed", "remaining", "started"]), "");
    assert_eq!(embed_of(&p)["title"], "📈 Encodage en cours · 40%");
    assert_eq!(field_named(&p, "Fichier").unwrap()["value"], "`x.mkv`\nFichier 2 sur 3");
    assert_eq!(field_named(&p, "Progression").unwrap()["value"], "██████░░░░░░░░░ **40.0%**");
    assert_eq!(field_named(&p, "Vitesse").unwrap()["value"], "`1.50x`");
    assert_eq!(field_named(&p, "Temps restant").unwrap()["value"], "`1m 30s`");
    assert!(field_named(&p, "Début du fichier").unwrap()["value"].as_str().unwrap().starts_with("<t:"));
}

#[test]
fn custom_note_is_appended_last_with_placeholders() {
    let info = StartInfo { total_files: 3, total_size_mb: 2048.0, crf: 22, preset: "p6", audio_label: "AAC 192k" };
    let p = build_start(&info, &ids(&["files"]), "  {files} fichiers, {size}, CRF {crf} {preset} — {audio}  ");
    let last = fields_of(&p).last().unwrap();
    assert_eq!(last["name"], "Note");
    assert_eq!(last["value"], "3 fichiers, 2.00 GB, CRF 22 P6 — AAC 192k");

    // note vide / espaces : aucun champ « Note »
    assert!(field_named(&build_start(&info, &ids(&["files"]), "   "), "Note").is_none());
}

#[test]
fn stats_embed() {
    let p = build_stats(4, 4000.0, 1500.0, 400.0);
    assert_eq!(embed_of(&p)["title"], "📊 Statistiques d'encodage");
    assert_eq!(field_named(&p, "Temps moyen / fichier").unwrap()["value"], "`1m 40s`");
    let p = build_stats(0, 0.0, 0.0, 0.0);
    assert_eq!(field_named(&p, "Temps moyen / fichier").unwrap()["value"], "`—`");
    assert_discord_limits(&p);
}

#[test]
fn every_message_follows_the_common_layout() {
    for notif_type in NOTIF_TYPES {
        let all: Vec<String> = defs_for(notif_type).iter().map(|d| d.id.to_string()).collect();
        let p = sample_payload(notif_type, &all, "Note de test").unwrap();
        let e = embed_of(&p);
        assert!(e["footer"]["text"].as_str().unwrap().starts_with("RenCodeX · "), "{notif_type}");
        assert!(e["timestamp"].as_str().is_some());
        assert!(e.get("thumbnail").is_none(), "plus d'image hébergée à l'extérieur");
        assert_eq!(p["allowed_mentions"]["parse"], json!([]), "aucune mention possible");
        assert_eq!(fields_of(&p).last().unwrap()["name"], "Note");
        assert_discord_limits(&p);
    }
}

// ── Erreurs HTTP ────────────────────────────────────────────────────────────

#[test]
fn http_errors_are_explained() {
    let m = explain_http_error(403, r#"{"message":"Missing Access","code":50001}"#);
    assert_eq!(m, "Discord HTTP 403 — Missing Access → permissions manquantes (Voir le salon / Envoyer des messages / Intégrer des liens)");
    assert!(explain_http_error(401, "").contains("token invalide"));
    assert!(explain_http_error(404, "pas du json").contains("salon introuvable"));
    assert_eq!(explain_http_error(418, ""), "Discord HTTP 418");
}
