//! Tests — contrat front ↔ back du verdict de la base de métadonnées (phase 2).
//!
//! `shared/remote_kind_contract.json` est lu des deux côtés :
//!   - ici : chaque exemple doit se désérialiser en `RemoteKindResult` / `KindLookup` (énumérations
//!     strictes) ET se re-sérialiser à l'identique, clés `null` comprises. Un champ ajouté, renommé
//!     ou retiré d'un seul côté fait donc échouer ce test (serde ignorerait sinon l'écart, ou le
//!     comblerait par une valeur par défaut) ;
//!   - côté TS (`remoteKindContract.test.ts`) : listes de valeurs et garde de type.
//!
//! Fonctions pures : aucun état global, aucun réseau.

use rencodex::models::{
    DetectionSource, KindLookup, LookupState, RemoteConfidence, RemoteKindResult, RemoteMediaType,
};
use serde::Serialize;
use serde_json::Value;

const FIXTURE: &str = include_str!("../../shared/remote_kind_contract.json");

fn fixture() -> Value {
    serde_json::from_str(FIXTURE).expect("shared/remote_kind_contract.json : JSON invalide")
}

fn names<T: Serialize>(all: &[T]) -> Vec<String> {
    all.iter()
        .map(|v| serde_json::to_value(v).unwrap().as_str().expect("variante sérialisée en chaîne").to_string())
        .collect()
}

fn fixture_list(key: &str) -> Vec<String> {
    fixture()[key]
        .as_array()
        .unwrap_or_else(|| panic!("`{key}` absent de la fixture"))
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect()
}

#[test]
fn enum_values_match_the_fixture() {
    assert_eq!(names(&DetectionSource::ALL), fixture_list("detection_sources"));
    assert_eq!(names(&LookupState::ALL), fixture_list("lookup_states"));
    assert_eq!(names(&RemoteConfidence::ALL), fixture_list("confidences"));
    assert_eq!(names(&RemoteMediaType::ALL), fixture_list("media_types"));
}

#[test]
fn every_result_roundtrips_exactly() {
    let fx = fixture();
    let results = fx["results"].as_object().expect("`results` attendu");
    // Une entrée par confiance + « stale ».
    let mut got: Vec<_> = results.keys().cloned().collect();
    got.sort();
    let mut want = fixture_list("confidences");
    want.push("stale".into());
    want.sort();
    assert_eq!(got, want);

    for (name, raw) in results {
        let parsed: RemoteKindResult = serde_json::from_value(raw.clone())
            .unwrap_or_else(|e| panic!("« {name} » ne se désérialise pas en RemoteKindResult : {e}"));
        let back = serde_json::to_value(&parsed).unwrap();
        assert_eq!(&back, raw, "« {name} » : Rust ne re-sérialise pas la fixture à l'identique (contrat rompu)");
    }
}

#[test]
fn confidence_examples_carry_their_confidence() {
    let fx = fixture();
    for c in RemoteConfidence::ALL {
        let key = names(&[c]).remove(0);
        let r: RemoteKindResult = serde_json::from_value(fx["results"][&key].clone()).unwrap();
        assert_eq!(r.confidence, c, "exemple « {key} »");
    }
    let stale: RemoteKindResult = serde_json::from_value(fx["results"]["stale"].clone()).unwrap();
    assert!(stale.stale && stale.from_cache);
}

#[test]
fn no_match_example_has_no_verdict_fields() {
    let none: RemoteKindResult = serde_json::from_value(fixture()["results"]["none"].clone()).unwrap();
    assert_eq!(none.confidence, RemoteConfidence::NoMatch);
    assert!(none.provider_id.is_none() && none.media_type.is_none() && none.year.is_none());
    assert!(none.title.is_empty() && none.origin_country.is_empty() && !none.is_animation);
}

#[test]
fn every_lookup_state_has_an_example_and_roundtrips() {
    let fx = fixture();
    let lookups = fx["lookups"].as_object().expect("`lookups` attendu");
    for st in LookupState::ALL {
        let key = names(&[st]).remove(0);
        let raw = lookups.get(&key).unwrap_or_else(|| panic!("exemple « {key} » manquant"));
        let parsed: KindLookup = serde_json::from_value(raw.clone()).unwrap();
        assert_eq!(parsed.state, st);
        // Seul « resolved » porte un verdict.
        assert_eq!(parsed.remote.is_some(), st == LookupState::Resolved, "état « {key} »");
        assert_eq!(&serde_json::to_value(&parsed).unwrap(), raw, "état « {key} » : round-trip");
    }
    assert_eq!(lookups.len(), LookupState::ALL.len());
}

#[test]
fn unknown_enum_values_are_rejected() {
    let mut bad = fixture()["results"]["exact"].clone();
    bad["confidence"] = Value::String("certain".into());
    assert!(serde_json::from_value::<RemoteKindResult>(bad).is_err());

    let mut bad = fixture()["results"]["exact"].clone();
    bad["media_type"] = Value::String("show".into());
    assert!(serde_json::from_value::<RemoteKindResult>(bad).is_err());

    assert!(serde_json::from_str::<LookupState>("\"waiting\"").is_err());
}
