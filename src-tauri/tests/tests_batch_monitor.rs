//! Tests — récap de la machine pendant un lot : totaux, pauses, valeurs illisibles, champ Discord et mise à jour des
//! listes de champs enregistrées. Capteurs simulés.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use rencodex::models::{EncodeSummary, MachineSummary};
use rencodex::services::batch_monitor::{BatchMonitor, Totals};
use rencodex::services::discord_embed::{average_speed, build_summary};
use rencodex::services::discord_fields::{upgrade, CATALOG_VERSION};
use rencodex::services::machine_sensors::MachineSample;

fn sample(cpu_temp: Option<u32>, encoder: Option<u32>) -> MachineSample {
    MachineSample { cpu_temp_c: cpu_temp, encoder_load_pct: encoder, ..MachineSample::default() }
}

#[test]
fn totals_average_and_max_ignore_unreadable_values() {
    let mut t = Totals::default();
    assert_eq!(t.summary(), MachineSummary::default());
    for s in [sample(Some(60), Some(0)), sample(None, Some(90)), sample(Some(71), Some(91))] {
        t.add(&s);
    }
    let r = t.summary();
    assert_eq!((r.cpu_temp_avg_c, r.cpu_temp_max_c), (Some(66), Some(71)));
    assert_eq!(r.encoder_load_avg_pct, Some(60));
    assert_eq!((r.gpu_temp_avg_c, r.gpu_temp_max_c, r.gpu_load_avg_pct), (None, None, None));
}

#[tokio::test]
async fn monitor_skips_pauses() {
    let paused = Arc::new(AtomicBool::new(false));
    let (for_read, for_pause) = (Arc::clone(&paused), Arc::clone(&paused));
    // En pause, la machine lirait 10 : cette valeur ne doit jamais entrer dans les totaux.
    let m = BatchMonitor::start_with(
        Duration::from_millis(5),
        move || sample(Some(if for_read.load(Ordering::SeqCst) { 10 } else { 70 }), None),
        move || for_pause.load(Ordering::SeqCst),
    );
    tokio::time::sleep(Duration::from_millis(80)).await;
    paused.store(true, Ordering::SeqCst);
    tokio::time::sleep(Duration::from_millis(80)).await;
    let r = m.finish().await;
    assert_eq!((r.cpu_temp_avg_c, r.cpu_temp_max_c), (Some(70), Some(70)));
}

#[tokio::test]
async fn short_batch_still_gets_one_sample() {
    let n = Arc::new(AtomicU32::new(0));
    let reads = Arc::clone(&n);
    let m = BatchMonitor::start_with(Duration::from_secs(60), move || sample(Some(50 + reads.fetch_add(1, Ordering::SeqCst)), None), || false);
    let r = m.finish().await;
    // Le premier relevé (50) n'est que le point de départ.
    assert_eq!(r.cpu_temp_avg_c, Some(51));
    assert_eq!(n.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn blocked_sensor_does_not_hold_the_batch() {
    let m = BatchMonitor::start_with(Duration::from_millis(1), || { std::thread::sleep(Duration::from_millis(1500)); MachineSample::default() }, || false);
    let start = std::time::Instant::now();
    assert_eq!(m.finish().await, MachineSummary::default());
    assert!(start.elapsed() < Duration::from_millis(1400));
}

fn summary(machine: serde_json::Value) -> EncodeSummary {
    let file = |status: &str, duration: f64, encode: f64| serde_json::json!({
        "job_id": status, "path": "a.mkv", "name": "a.mkv", "status": status, "original_mb": 100.0, "encoded_mb": 40.0,
        "duration_secs": duration, "encode_secs": encode, "error_msg": null,
    });
    let mut v = serde_json::json!({
        "files": [file("ok", 100.0, 10.0), file("ok", 50.0, 20.0), file("error", 900.0, 1.0)],
        "total_original_mb": 200.0, "total_encoded_mb": 80.0, "total_secs": 31.0,
    });
    if !machine.is_null() {
        v["machine"] = machine;
    }
    serde_json::from_value(v).unwrap()
}

fn field_value(s: &EncodeSummary, name: &str) -> Option<String> {
    let on: Vec<String> = ["speed", "machine"].map(String::from).to_vec();
    let p = build_summary(s, &on, "");
    let fields = p["embeds"][0]["fields"].as_array().unwrap();
    fields.iter().find(|f| f["name"] == name).map(|f| f["value"].as_str().unwrap().replace('`', ""))
}

#[test]
fn discord_summary_names_unreadable_values() {
    let s = summary(serde_json::json!({ "cpu_load_avg_pct": 42, "gpu_temp_avg_c": 61, "gpu_temp_max_c": 67, "gpu_load_avg_pct": 27 }));
    assert_eq!(field_value(&s, "Machine (moyennes)").unwrap(),
        "Processeur : température indisponible · 42 %\nCarte graphique : 61 °C (max 67 °C) · 27 %\nEncodeur : indisponible");
    assert_eq!(average_speed(&s.files), Some(5.0));
    assert_eq!(field_value(&s, "Vitesse moyenne").unwrap(), "5,0×");
}

#[test]
fn summary_saved_before_this_feature_has_no_machine_field() {
    assert_eq!(field_value(&summary(serde_json::Value::Null), "Machine (moyennes)"), None);
}

#[test]
fn new_fields_are_enabled_once() {
    let list = |ids: &[&str]| HashMap::from([("summary".to_string(), ids.iter().map(|s| (*s).to_string()).collect::<Vec<_>>())]);
    let mut old = list(&["files", "detail"]);
    upgrade(&mut old, 0);
    assert_eq!(old["summary"], ["files", "detail", "speed", "machine"]);
    // Décochés ensuite : la version enregistrée empêche de les remettre.
    let mut current = list(&["files"]);
    upgrade(&mut current, CATALOG_VERSION);
    assert_eq!(current["summary"], ["files"]);
    // « Aucun champ » reste « aucun champ ».
    let mut none = list(&[]);
    upgrade(&mut none, 0);
    assert!(none["summary"].is_empty());
    // Ancien fichier : la version absente vaut 0, pas la version courante.
    let cfg: rencodex::models::AppConfig = serde_json::from_str("{}").unwrap();
    assert_eq!(cfg.discord_fields_version, 0);
}
