//! Tests P1 — logique de fusion à l'import de config
//!
//! Couvre merge_custom_groups, merge_tech_tags, merge_providers, merge_sources.
//!
//! Ces fonctions manipulent des globals (`static ... RwLock<...>`) partagés
//! entre TOUS les tests d'un même module. `cargo test` exécute les tests en
//! parallèle par défaut : sans synchronisation explicite, deux tests du même
//! module s'entrelacent et se marchent dessus (l'un fait `reset()` pendant
//! que l'autre vient d'écrire, etc.), d'où des échecs non déterministes.
//!
//! Chaque module ci-dessous a son propre `Mutex<()>` de sérialisation : le
//! guard est acquis en toute première ligne de chaque `#[test]` et reste en
//! vie jusqu'à la fin de la fonction (portée du test), ce qui garantit
//! qu'un seul test à la fois touche l'état global de ce module — même sous
//! `cargo test` par défaut (multi-thread), pas seulement avec
//! `--test-threads=1`.

/// Isole TOUS les tests de ce fichier dans un dossier temporaire : `save_to_disk`
/// (groupes, tags techniques, providers, sources) écrit via `config_path()`, qui lit
/// `RENCODEX_CONFIG_DIR`. Sans cela, `cargo test` polluait la vraie config de l'utilisateur
/// (« ExistingGroup », « NewGroup » dans « Vos groupes »).
/// À appeler en première ligne de chaque test (idempotent ; le dossier vit jusqu'à la fin du processus).
#[cfg(test)]
fn isolate_config_dir() {
    use std::sync::OnceLock;
    static DIR: OnceLock<tempfile::TempDir> = OnceLock::new();
    DIR.get_or_init(|| {
        let dir = tempfile::tempdir().expect("dossier temporaire");
        std::env::set_var("RENCODEX_CONFIG_DIR", dir.path());
        dir
    });
}

#[cfg(test)]
mod merge_groups {
    use rencodex::naming::regex::{custom_group_names, set_custom_groups};
    use rencodex::commands::groups::merge_custom_groups;
    use std::sync::Mutex;

    static LOCK: Mutex<()> = Mutex::new(());

    fn reset() { set_custom_groups(&[]); }

    #[test]
    fn merge_adds_new_groups() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        merge_custom_groups(&["GroupeA".to_string(), "GroupeB".to_string()])
            .expect("merge groupes échoué");
        let names = custom_group_names();
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("GroupeA")),
            "GroupeA manquant : {names:?}");
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("GroupeB")),
            "GroupeB manquant : {names:?}");
        reset();
    }

    #[test]
    fn merge_preserves_existing_groups() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        set_custom_groups(&["ExistingGroup".to_string()]);
        merge_custom_groups(&["NewGroup".to_string()]).expect("merge échoué");
        let names = custom_group_names();
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("ExistingGroup")),
            "ExistingGroup perdu : {names:?}");
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("NewGroup")),
            "NewGroup manquant : {names:?}");
        reset();
    }

    #[test]
    fn merge_empty_list_is_noop() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        set_custom_groups(&["StableGroup".to_string()]);
        let before = custom_group_names().len();
        merge_custom_groups(&[]).expect("merge vide échoué");
        assert_eq!(custom_group_names().len(), before,
            "merge vide ne doit pas modifier la liste");
        reset();
    }

}

// ─────────────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod merge_tech_tags {
    use rencodex::naming::regex::{
        custom_tech_tag_names, 
        set_custom_tech_tags, set_disabled_tech_tags,
    };
    use rencodex::commands::tech_tags::merge_tech_tags;
    use std::sync::Mutex;

    static LOCK: Mutex<()> = Mutex::new(());

    fn reset() {
        set_custom_tech_tags(&[]);
        set_disabled_tech_tags(&[]);
    }

    #[test]
    fn merge_adds_custom_tags() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        merge_tech_tags(&["MYTAG".to_string()], &[]).expect("merge échoué");
        let names = custom_tech_tag_names();
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("MYTAG")),
            "MYTAG manquant : {names:?}");
        reset();
    }

    #[test]
    fn merge_preserves_existing_custom_tags() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        set_custom_tech_tags(&["OldTag".to_string()]);
        merge_tech_tags(&["NewTag".to_string()], &[]).expect("merge échoué");
        let names = custom_tech_tag_names();
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("OldTag")),
            "OldTag perdu : {names:?}");
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("NewTag")),
            "NewTag manquant : {names:?}");
        reset();
    }

}

// ─────────────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod merge_providers {
    use rencodex::naming::regex::{
        custom_provider_names, 
        set_custom_providers, set_disabled_providers,
    };
    use rencodex::commands::providers::merge_providers;
    use std::sync::Mutex;

    static LOCK: Mutex<()> = Mutex::new(());

    fn reset() {
        set_custom_providers(&[]);
        set_disabled_providers(&[]);
    }

    #[test]
    fn merge_adds_custom_providers() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        merge_providers(&["MYPROVIDER".to_string()], &[]).expect("merge échoué");
        let names = custom_provider_names();
        assert!(names.iter().any(|n| n.eq_ignore_ascii_case("MYPROVIDER")),
            "MYPROVIDER manquant : {names:?}");
        reset();
    }

}

// ─────────────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod merge_sources {
    use std::collections::BTreeMap;
    use std::sync::Mutex;
    use rencodex::naming::regex::{
        SourceDef, custom_source_defs, 
        set_custom_sources, set_disabled_sources,
    };
    use rencodex::commands::sources::merge_sources;

    static LOCK: Mutex<()> = Mutex::new(());

    fn reset() {
        set_custom_sources(&[]);
        set_disabled_sources(&[]);
    }

    fn src(label: &str, aliases: &[&str]) -> SourceDef {
        SourceDef {
            label: label.to_string(),
            aliases: aliases.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn merge_adds_new_custom_source() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        merge_sources(&[src("WebDL-Custom", &["wdlc"])], &[], &BTreeMap::new())
            .expect("merge sources échoué");
        let defs = custom_source_defs();
        assert!(defs.iter().any(|d| d.label.eq_ignore_ascii_case("WebDL-Custom")),
            "WebDL-Custom manquant : {:?}", defs.iter().map(|d| &d.label).collect::<Vec<_>>());
        reset();
    }

    #[test]
    fn merge_preserves_existing_custom_sources() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        set_custom_sources(&[src("OldSource", &["old"])]);
        merge_sources(&[src("NewSource", &["new"])], &[], &BTreeMap::new())
            .expect("merge sources échoué");
        let defs = custom_source_defs();
        let labels: Vec<_> = defs.iter().map(|d| d.label.as_str()).collect();
        assert!(labels.iter().any(|l| l.eq_ignore_ascii_case("OldSource")),
            "OldSource perdu : {labels:?}");
        assert!(labels.iter().any(|l| l.eq_ignore_ascii_case("NewSource")),
            "NewSource manquant : {labels:?}");
        reset();
    }

    #[test]
    fn merge_all_empty_is_noop() {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::isolate_config_dir();
        reset();
        set_custom_sources(&[src("Stable", &["stable"])]);
        let before = custom_source_defs().len();
        merge_sources(&[], &[], &BTreeMap::new()).expect("merge tout vide échoué");
        assert_eq!(custom_source_defs().len(), before,
            "Stable perdu après merge tout vide");
        reset();
    }
}