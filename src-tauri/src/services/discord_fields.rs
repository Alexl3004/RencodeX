//! Catalogue des champs Discord disponibles par type de notification.
//!
//! Source de vérité unique : les identifiants ci-dessous sont EXACTEMENT ceux que
//! `discord_embed` teste pour construire chaque embed. Le frontend (puces de
//! l'onglet Discord › Notifications) et le backend lisent donc la même liste.
//!
//! Historique : d'anciennes versions du catalogue utilisaient d'autres identifiants
//! (`size_before`, `message`, `percent`…) que l'embed ne reconnaissait pas, si bien
//! que le nom du fichier, le message d'erreur ou la barre de progression pouvaient
//! ne jamais s'afficher. `normalize_fields` migre ces anciennes valeurs au chargement.

use std::collections::HashMap;
use serde::Serialize;

#[derive(Serialize, Clone, Copy, Debug)]
pub struct FieldDef {
    pub id:      &'static str,
    pub label:   &'static str,
    /// Activé par défaut quand l'utilisateur n'a encore rien configuré pour ce type.
    pub default: bool,
}

const fn def(id: &'static str, label: &'static str, default: bool) -> FieldDef {
    FieldDef { id, label, default }
}

/// Types de notification configurables, dans l'ordre d'affichage.
pub const NOTIF_TYPES: [&str; 5] = ["start", "file_done", "progress", "summary", "error"];

const SUMMARY: &[FieldDef] = &[
    def("files",    "Fichiers traités",   true),
    def("gain",     "Gain total (%)",     true),
    def("duration", "Durée totale",       true),
    def("saved",    "Espace libéré",      true),
    def("speed",    "Vitesse moyenne",    true),
    def("quality",  "Qualité moyenne",    true),
    def("machine",  "Machine (températures, utilisation)", true),
    def("detail",   "Détail par fichier", true),
];

const START: &[FieldDef] = &[
    def("files",  "Nombre de fichiers", true),
    def("size",   "Taille totale",      true),
    def("crf",    "CRF",                true),
    def("preset", "Preset",             true),
    def("audio",  "Audio",              true),
    def("codec",  "Codec",              false),
];

const FILE_DONE: &[FieldDef] = &[
    def("file",     "Nom du fichier",    true),
    def("size",     "Taille avant → après", true),
    def("gain",     "Gain (%)",          true),
    def("duration", "Durée d'encodage",  true),
    def("crf",      "CRF",               false),
    def("preset",   "Preset",            false),
    def("codec",    "Codec vidéo",       false),
];

const ERROR: &[FieldDef] = &[
    def("file",  "Fichier",          true),
    def("error", "Message d'erreur", true),
];

const PROGRESS: &[FieldDef] = &[
    def("file",      "Fichier en cours (position dans la file)", true),
    def("bar",       "Barre de progression",                     true),
    def("speed",     "Vitesse (x)",                              true),
    def("remaining", "Temps restant",                            true),
    def("started",   "Début du fichier",                         false),
];

/// Champs d'un type de notification (vide si le type est inconnu).
pub fn defs_for(notif_type: &str) -> &'static [FieldDef] {
    match notif_type {
        "summary"   => SUMMARY,
        "start"     => START,
        "file_done" => FILE_DONE,
        "error"     => ERROR,
        "progress"  => PROGRESS,
        _           => &[],
    }
}

/// Retourne le catalogue sous forme de HashMap<notifType, Vec<FieldDef>>
/// pour que le frontend puisse faire catalog["summary"], catalog["start"], etc.
pub fn full_catalog() -> HashMap<&'static str, Vec<FieldDef>> {
    NOTIF_TYPES.iter().map(|t| (*t, defs_for(t).to_vec())).collect()
}

/// Retourne les champs activés par défaut pour un type de notification donné.
pub fn default_fields(notif_type: &str) -> Vec<String> {
    defs_for(notif_type)
        .iter()
        .filter(|d| d.default)
        .map(|d| d.id.to_string())
        .collect()
}

/// Anciens identifiants → identifiants actuels (pour un type donné).
fn legacy_ids(notif_type: &str, id: &str) -> &'static [&'static str] {
    match (notif_type, id) {
        ("file_done", "size_before" | "size_after") => &["size"],
        ("error",     "message")                    => &["error"],
        ("progress",  "percent")                    => &["bar"],
        // La position dans la file est désormais affichée avec le nom du fichier.
        ("progress",  "index")                      => &["file"],
        ("progress",  "elapsed")                    => &["started"],
        _ => &[],
    }
}

fn push_unique(out: &mut Vec<String>, id: &str) {
    if !out.iter().any(|x| x == id) {
        out.push(id.to_string());
    }
}

/// Ramène une liste de champs enregistrée au catalogue actuel : migre les anciens
/// identifiants, retire les doublons et les identifiants inconnus, remet l'ordre du
/// catalogue. Une liste vide reste vide (= l'utilisateur a choisi « aucun champ »).
/// Un type inconnu est laissé tel quel.
pub fn normalize_fields(notif_type: &str, ids: &[String]) -> Vec<String> {
    let defs = defs_for(notif_type);
    if defs.is_empty() {
        return ids.to_vec();
    }

    let mut out: Vec<String> = Vec::new();
    let mut migrated = false;
    for id in ids {
        let mapped = legacy_ids(notif_type, id);
        if !mapped.is_empty() {
            migrated = true;
            for m in mapped { push_unique(&mut out, m); }
        } else if defs.iter().any(|d| d.id == id) {
            push_unique(&mut out, id);
        }
    }

    // L'ancien catalogue n'a jamais permis d'afficher le nom du fichier dans la
    // notification « fichier terminé » : on ne peut pas l'avoir désactivé volontairement.
    if migrated && notif_type == "file_done" {
        push_unique(&mut out, "file");
    }

    out.sort_by_key(|id| defs.iter().position(|d| d.id == id).unwrap_or(usize::MAX));
    out
}

/// Version du catalogue : à augmenter avec `ADDED` quand un champ activé par défaut est ajouté.
pub const CATALOG_VERSION: u32 = 1;

/// Champs ajoutés après coup : (version, type de notification, identifiant).
const ADDED: &[(u32, &str, &str)] = &[
    (1, "summary", "speed"),
    (1, "summary", "machine"),
];

/// Active, une seule fois, les champs ajoutés depuis la version `from` de la configuration : une liste enregistrée ne
/// peut pas les contenir. Une liste vide (« aucun champ ») le reste ; un type absent suit déjà les défauts.
pub fn upgrade(map: &mut HashMap<String, Vec<String>>, from: u32) {
    for (version, notif_type, id) in ADDED {
        if *version > from {
            if let Some(ids) = map.get_mut(*notif_type).filter(|ids| !ids.is_empty()) {
                push_unique(ids, id);
            }
        }
    }
}

/// Normalise toute la table `discord_fields` d'une configuration.
pub fn normalize_all(map: &mut HashMap<String, Vec<String>>) {
    for (notif_type, ids) in map.iter_mut() {
        *ids = normalize_fields(notif_type, ids);
    }
}
