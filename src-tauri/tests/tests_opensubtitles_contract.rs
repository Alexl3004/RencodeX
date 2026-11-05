//! Tests — contrat front ↔ back d'un résultat de recherche OpenSubtitles (phase 1, partie 1b).
//!
//! `shared/opensubtitles_result_contract.json` est lu des deux côtés :
//!   - ici : chaque exemple doit se désérialiser en `SearchResult` (champs inconnus refusés) ET se
//!     re-sérialiser à l'identique, clés `null` comprises ; la table `fields` doit décrire exactement
//!     les clés et types réellement sérialisés ;
//!   - côté TS (`opensubtitlesContract.test.ts`) : forme de la fixture et rejet des champs inconnus.
//!
//! Fonctions pures : aucun état global, aucun réseau.

use rencodex::services::subtitles::opensubtitles::SearchResult;
use serde_json::Value;

const FIXTURE: &str = include_str!("../../shared/opensubtitles_result_contract.json");

fn fixture() -> Value {
    serde_json::from_str(FIXTURE).expect("shared/opensubtitles_result_contract.json : JSON invalide")
}

fn examples() -> Vec<(String, Value)> {
    fixture()["results"].as_object().expect("`results` absent").iter().map(|(k, v)| (k.clone(), v.clone())).collect()
}

#[test]
fn every_example_roundtrips_exactly() {
    for (name, v) in examples() {
        let parsed: SearchResult = serde_json::from_value(v.clone()).unwrap_or_else(|e| panic!("{name} : {e}"));
        assert_eq!(serde_json::to_value(&parsed).unwrap(), v, "{name} : roundtrip différent");
    }
}

#[test]
fn unknown_fields_are_rejected() {
    let mut v = examples().remove(0).1;
    v["champ_inconnu"] = Value::Bool(true);
    assert!(serde_json::from_value::<SearchResult>(v).is_err());
}

#[test]
fn missing_field_is_rejected() {
    let mut v = examples().remove(0).1;
    v.as_object_mut().unwrap().remove("file_id");
    assert!(serde_json::from_value::<SearchResult>(v).is_err());
}

#[test]
fn fields_table_matches_serialized_keys_and_types() {
    let f = fixture();
    let table = f["fields"].as_object().expect("`fields` absent");
    for (name, v) in examples() {
        let obj = v.as_object().unwrap();
        let mut a: Vec<&String> = obj.keys().collect();
        let mut b: Vec<&String> = table.keys().collect();
        a.sort();
        b.sort();
        assert_eq!(a, b, "{name} : clés différentes de `fields`");
        for (k, val) in obj {
            let kind = match val {
                Value::Null => "null",
                Value::Bool(_) => "boolean",
                Value::Number(_) => "number",
                Value::String(_) => "string",
                _ => "other",
            };
            let allowed = table[k].as_str().unwrap();
            assert!(allowed.split('|').any(|t| t == kind), "{name}.{k} : {kind} hors de `{allowed}`");
            if kind == "null" {
                assert!(allowed.contains("null"), "{name}.{k} null non autorisé");
            }
        }
    }
}

#[test]
fn file_id_is_distinct_from_subtitle_id() {
    for (name, v) in examples() {
        assert_ne!(v["file_id"].to_string().trim_matches('"'), v["subtitle_id"].as_str().unwrap(), "{name}");
    }
}
