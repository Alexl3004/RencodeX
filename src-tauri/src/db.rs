//! Couche de persistance SQLite pour RenCodeX — SeaORM.
//!
//! # Usage
//! Appeler `db::init().await` dans `main.rs` **avant** de construire le builder Tauri.
//! Toutes les commandes accèdent ensuite à la base via `crate::db::DB`.

use std::path::PathBuf;
use std::time::Duration;
use once_cell::sync::OnceCell;
use sea_orm::{
    ActiveModelTrait, ActiveValue::Set, ColumnTrait, ConnectOptions, Database, DatabaseConnection,
    EntityTrait, PaginatorTrait, QueryFilter, QueryOrder, QuerySelect,
};

use crate::entities::{
    encode_sessions, encoded_files, extract_sessions, file_records, stats,
};
use crate::models::{EncodeSession, EncodedFileRow, ExtractSession, FileRecord, MachineSummary, Stats};

// ── Handle global ─────────────────────────────────────────────────────────────

/// Handle global vers la base SeaORM. Initialisé une seule fois via `init()`.
pub static DB: OnceCell<DatabaseConnection> = OnceCell::new();

/// Raccourci pour obtenir la connexion globale (panic si init() non appelé).
pub fn conn() -> &'static DatabaseConnection {
    DB.get().expect("db::init() non appelé avant utilisation de DB")
}

/// Ferme proprement le pool SQLite (checkpoint WAL, libération du fichier).
/// Appelé avant un redémarrage de l'application. Sans effet si la base n'est pas ouverte.
pub async fn close() {
    if let Some(db) = DB.get() {
        let _ = db.clone().close().await;
    }
}

// ── Chemins ───────────────────────────────────────────────────────────────────

fn db_path() -> PathBuf {
    crate::utils::config_dir().join("data.db")
}

fn stats_json_path() -> PathBuf {
    crate::utils::stats_path()
}

/// Adresse SQLite d'un fichier (créé s'il n'existe pas).
/// Pas de `//` après `sqlite:` : `url` ≥ 2.5.9 prend alors `C:` pour un nom de serveur et refuse l'adresse.
/// `%` est échappé car sqlx décode le chemin (`%20` deviendrait une espace).
pub fn sqlite_url(path: &std::path::Path) -> String {
    format!("sqlite:{}?mode=rwc", path.display().to_string().replace('%', "%25"))
}

/// Message d'un échec d'ouverture. Le conseil « autre instance, lecture seule » n'est donné que si SQLite a vraiment
/// buté sur le fichier : ailleurs, il enverrait sur une fausse piste.
pub fn open_error(path: &std::path::Path, error: &str) -> String {
    let low = error.to_lowercase();
    let file_problem = ["unable to open", "locked", "busy", "readonly", "read-only", "access is denied", "accès refusé"]
        .iter()
        .any(|m| low.contains(m));
    let advice = if file_problem {
        "Vérifiez qu'aucune autre instance de RenCodeX n'est ouverte et que le fichier n'est pas en lecture seule."
    } else {
        "Cette version de RenCodeX n'arrive pas à lire la base. Ne supprimez pas ce fichier : il contient votre historique."
    };
    format!("Impossible d'ouvrir la base de données « {} » : {error}\n\n{advice}", path.display())
}

// ── Initialisation ────────────────────────────────────────────────────────────

/// Point d'entrée appelé depuis `main.rs`.
/// Ouvre la base, applique les migrations DDL, puis migre depuis stats.json si besoin.
/// Retourne un message lisible en cas d'échec (affiché à l'utilisateur par `main.rs`).
pub async fn init() -> Result<(), String> {
    let path = db_path();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| {
            format!("Impossible de créer le dossier de données « {} » : {e}", dir.display())
        })?;
    }

    let url = sqlite_url(&path);

    // Pool minimal : SQLite supporte le WAL donc plusieurs lecteurs simultanés
    // sont possibles, mais les écritures restent sérialisées par le moteur.
    // 1 writer + quelques readers suffisent pour une app desktop Tauri.
    let mut opt = ConnectOptions::new(url);
    opt.max_connections(4)          // ≤ 4 connexions simultanées
       .min_connections(1)          // garde 1 connexion chaude au repos
       .acquire_timeout(Duration::from_secs(5))   // erreur si aucune dispo en 5 s
       .idle_timeout(Duration::from_secs(60))      // ferme les connexions inactives
       .sqlx_logging(false);        // silence les logs sqlx en release

    // Après un redémarrage (import / réinitialisation), l'ancien processus peut
    // encore tenir la base quelques instants : on réessaie avant d'abandonner.
    let mut attempt = 0u32;
    let db = loop {
        match Database::connect(opt.clone()).await {
            Ok(db) => break db,
            Err(e) if attempt < 10 => {
                attempt += 1;
                eprintln!("[db] Ouverture impossible ({e}), nouvelle tentative {attempt}/10…");
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            Err(e) => {
                return Err(open_error(&path, &e.to_string()));
            }
        }
    };

    apply_migrations(&db).await?;

    DB.set(db).map_err(|_| "Base de données déjà initialisée".to_string())?;

    migrate_from_json().await;
    Ok(())
}

/// Migrations DDL embarquées, appliquées dans l'ordre à chaque démarrage.
/// Toutes sont idempotentes (`CREATE … IF NOT EXISTS`, `ALTER … ADD COLUMN` ignoré si présent).
const MIGRATIONS: &[&str] = &[
    include_str!("migrations/m20240101_000001_init.sql"),
    include_str!("migrations/m20240101_000002_quality_metric.sql"),
    include_str!("migrations/m20240101_000003_video_codec.sql"),
    include_str!("migrations/m20240101_000004_session_video_codec.sql"),
    include_str!("migrations/m20240101_000005_metadata_cache.sql"),
    include_str!("migrations/m20240101_000006_subtitle_cache.sql"),
    include_str!("migrations/m20240101_000007_session_machine.sql"),
    include_str!("migrations/m20240101_000008_source_compact.sql"),
];

/// Applique `MIGRATIONS` sur `db` (publique : les tests l'appliquent sur une base en mémoire).
pub async fn apply_migrations(db: &DatabaseConnection) -> Result<(), String> {
    for sql in MIGRATIONS {
        // Les lignes de commentaire sont retirées AVANT le découpage sur `;` : un `;` dans un
        // commentaire casserait sinon l'instruction.
        let cleaned: String = sql
            .lines()
            .filter(|l| !l.trim_start().starts_with("--"))
            .collect::<Vec<_>>()
            .join("\n");
        for statement in cleaned.split(';').map(str::trim).filter(|s: &&str| !s.is_empty()) {
            let is_alter_col = statement.contains("ALTER TABLE") && statement.contains("ADD COLUMN");
            let result = sea_orm::ConnectionTrait::execute_unprepared(db, statement).await;
            if let Err(e) = result {
                // ALTER TABLE échoue si la colonne existe déjà (base déjà migrée) :
                // on ignore cette erreur précise, on échoue sur tout le reste.
                if is_alter_col && e.to_string().contains("duplicate column") {
                    continue;
                }
                return Err(format!("Erreur lors de la migration de la base de données : {e}"));
            }
        }
    }
    Ok(())
}

// ── Migration JSON → SQLite ───────────────────────────────────────────────────

async fn migrate_from_json() {
    let json_path = stats_json_path();

    // Si le .bak existe, la migration a déjà été tentée (même si total_files = 0).
    let bak = json_path.with_extension("json.bak");
    if bak.exists() {
        return;
    }

    if !json_path.exists() {
        return;
    }

    let data = match std::fs::read_to_string(&json_path) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("[db] Impossible de lire stats.json : {}", e);
            return;
        }
    };

    let s: crate::models::Stats = match serde_json::from_str(&data) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("[db] Erreur parsing stats.json : {}", e);
            return;
        }
    };

    // Insertion ou mise à jour des compteurs globaux.
    // On vérifie d'abord si la ligne id=1 existe déjà, car .update() échoue
    // silencieusement sur une table vide (aucune ligne à mettre à jour).
    let row_exists = stats::Entity::find_by_id(1)
        .one(conn())
        .await
        .unwrap_or(None)
        .is_some();

    let active = stats::ActiveModel {
        id: Set(1_i32),
        total_files: Set(s.total_files as i32),
        total_launched: Set(s.total_launched as i32),
        total_original_mb: Set(s.total_original_mb),
        total_encoded_mb: Set(s.total_encoded_mb),
        sum_ratio_pct: Set(s.sum_ratio_pct),
        total_secs: Set(s.total_secs),
        total_extracted_files: Set(s.total_extracted_files as i32),
        total_extract_launched: Set(s.total_extract_launched as i32),
        total_tracks_extracted: Set(s.total_tracks_extracted as i32),
        last_updated: Set(s.last_updated.clone()),
    };

    let result = if row_exists {
        active.update(conn()).await.map(|_| ())
    } else {
        active.insert(conn()).await.map(|_| ())
    };

    if let Err(e) = result {
        eprintln!("[db] Erreur migration compteurs : {}", e);
        return;
    }

    // Sessions d'encodage (ordre chronologique).
    for session in s.encode_sessions.iter().rev() {
        let _ = session_to_row(session).insert(conn()).await;
    }

    // Sessions d'extraction.
    for session in s.extract_sessions.iter().rev() {
        let _ = extract_sessions::ActiveModel {
            date: Set(session.date.clone()),
            files: Set(session.files as i32),
            tracks: Set(session.tracks as i32),
            ..Default::default()
        }
        .insert(conn())
        .await;
    }

    // Records.
    if let Some(r) = &s.record_heaviest {
        let _ = upsert_record("heaviest", r).await;
    }
    if let Some(r) = &s.record_best_ratio {
        let _ = upsert_record("best_ratio", r).await;
    }

    // Renommer stats.json en .bak pour marquer la migration comme effectuée.
    match std::fs::rename(&json_path, &bak) {
        Ok(_) => eprintln!("[db] Migration stats.json → SQLite réussie. Sauvegarde : {:?}", bak),
        Err(e) => eprintln!("[db] Impossible de renommer stats.json : {}", e),
    }
}

// ── Helpers publics ───────────────────────────────────────────────────────────

/// Codec à écrire dans `encode_sessions.video_codec` : valeur vide (session construite sans codec)
/// → "hevc", comme la valeur par défaut de la colonne.
fn session_codec(raw: &str) -> String {
    if raw.trim().is_empty() { "hevc".to_string() } else { raw.to_string() }
}

/// Ligne `encode_sessions` à insérer pour un lot.
pub fn session_to_row(s: &EncodeSession) -> encode_sessions::ActiveModel {
    let m = s.machine.clone().unwrap_or_default();
    let int = |v: Option<u32>| Set(v.map(|v| v as i32));
    encode_sessions::ActiveModel {
        date: Set(s.date.clone()),
        files: Set(s.files as i32),
        ratio_pct: Set(s.ratio_pct),
        saved_mb: Set(s.saved_mb),
        encode_secs: Set(s.encode_secs),
        video_codec: Set(session_codec(&s.video_codec)),
        quality_metric: Set(s.quality_metric.clone()),
        quality_score: Set(s.quality_score),
        cpu_temp_avg_c: int(m.cpu_temp_avg_c),
        cpu_temp_max_c: int(m.cpu_temp_max_c),
        cpu_load_avg_pct: int(m.cpu_load_avg_pct),
        gpu_temp_avg_c: int(m.gpu_temp_avg_c),
        gpu_temp_max_c: int(m.gpu_temp_max_c),
        gpu_load_avg_pct: int(m.gpu_load_avg_pct),
        encoder_load_avg_pct: int(m.encoder_load_avg_pct),
        ..Default::default()
    }
}

/// Lot relu depuis `encode_sessions`. Aucune mesure machine sur la ligne → `machine: None`.
pub fn session_from_row(s: encode_sessions::Model) -> EncodeSession {
    let int = |v: Option<i32>| v.and_then(|v| u32::try_from(v).ok());
    let machine = MachineSummary {
        cpu_temp_avg_c: int(s.cpu_temp_avg_c),
        cpu_temp_max_c: int(s.cpu_temp_max_c),
        cpu_load_avg_pct: int(s.cpu_load_avg_pct),
        gpu_temp_avg_c: int(s.gpu_temp_avg_c),
        gpu_temp_max_c: int(s.gpu_temp_max_c),
        gpu_load_avg_pct: int(s.gpu_load_avg_pct),
        encoder_load_avg_pct: int(s.encoder_load_avg_pct),
    };
    EncodeSession {
        date: s.date,
        files: s.files as u32,
        ratio_pct: s.ratio_pct,
        saved_mb: s.saved_mb,
        encode_secs: s.encode_secs,
        video_codec: s.video_codec,
        quality_metric: s.quality_metric,
        quality_score: s.quality_score,
        machine: (machine != MachineSummary::default()).then_some(machine),
    }
}

/// Charge les statistiques globales depuis SQLite.
pub async fn load_stats_from_db() -> Result<Stats, sea_orm::DbErr> {
    // Compteurs globaux.
   let row: stats::Model = match stats::Entity::find_by_id(1).one(conn()).await? {
        Some(r) => r,
        None => {
            stats::ActiveModel {
                id: Set(1_i32),
                total_files: Set(0),
                total_launched: Set(0),
                total_original_mb: Set(0.0),
                total_encoded_mb: Set(0.0),
                sum_ratio_pct: Set(0.0),
                total_secs: Set(0.0),
                total_extracted_files: Set(0),
                total_extract_launched: Set(0),
                total_tracks_extracted: Set(0),
                last_updated: Set(None),
            }
            .insert(conn())
            .await?
        }
    };

    // Toutes les sessions d'encodage (pas de filtre temporel).
    let encode_rows: Vec<encode_sessions::Model> = encode_sessions::Entity::find()
        .order_by_desc(encode_sessions::Column::Id)
        .all(conn())
        .await?;

    // Toutes les sessions d'extraction.
    let extract_rows: Vec<extract_sessions::Model> = extract_sessions::Entity::find()
        .order_by_desc(extract_sessions::Column::Id)
        .all(conn())
        .await?;

    // Records.
    let record_heaviest   = load_record("heaviest").await?;
    let record_best_ratio = load_record("best_ratio").await?;

    Ok(Stats {
        total_files:            row.total_files as u32,
        total_launched:         row.total_launched as u32,
        total_original_mb:      row.total_original_mb,
        total_encoded_mb:       row.total_encoded_mb,
        sum_ratio_pct:          row.sum_ratio_pct,
        total_secs:             row.total_secs,
        total_extracted_files:  row.total_extracted_files as u32,
        total_extract_launched: row.total_extract_launched as u32,
        total_tracks_extracted: row.total_tracks_extracted as u32,
        last_updated:           row.last_updated,
        encode_sessions: encode_rows
            .into_iter()
            .map(session_from_row)
            .collect(),
        extract_sessions: extract_rows
            .into_iter()
            .map(|s| ExtractSession {
                date:   s.date,
                files:  s.files as u32,
                tracks: s.tracks as u32,
            })
            .collect(),
        record_heaviest,
        record_best_ratio,
    })
}

/// Persiste les statistiques globales dans SQLite.
pub async fn save_stats_to_db(s: &Stats) -> Result<(), sea_orm::DbErr> {
    let exists = stats::Entity::find_by_id(1).one(conn()).await?.is_some();

    let active = stats::ActiveModel {
        id: Set(1_i32),
        total_files: Set(s.total_files as i32),
        total_launched: Set(s.total_launched as i32),
        total_original_mb: Set(s.total_original_mb),
        total_encoded_mb: Set(s.total_encoded_mb),
        sum_ratio_pct: Set(s.sum_ratio_pct),
        total_secs: Set(s.total_secs),
        total_extracted_files: Set(s.total_extracted_files as i32),
        total_extract_launched: Set(s.total_extract_launched as i32),
        total_tracks_extracted: Set(s.total_tracks_extracted as i32),
        last_updated: Set(s.last_updated.clone()),
    };

    if exists {
        active.update(conn()).await?;
    } else {
        active.insert(conn()).await?;
    }

    // Insérer la session d'encodage la plus récente si nouvelle.
    if let Some(session) = s.encode_sessions.first() {
        let exists = encode_sessions::Entity::find()
            .filter(encode_sessions::Column::Date.eq(&session.date))
            .filter(encode_sessions::Column::Files.eq(session.files as i32))
            .filter(encode_sessions::Column::SavedMb.eq(session.saved_mb))
            .count(conn())
            .await?;

        if exists == 0 {
            session_to_row(session).insert(conn()).await?;
        }
    }

    // Insérer la session d'extraction la plus récente si nouvelle.
    if let Some(session) = s.extract_sessions.first() {
        let exists = extract_sessions::Entity::find()
            .filter(extract_sessions::Column::Date.eq(&session.date))
            .filter(extract_sessions::Column::Files.eq(session.files as i32))
            .filter(extract_sessions::Column::Tracks.eq(session.tracks as i32))
            .count(conn())
            .await?;

        if exists == 0 {
            extract_sessions::ActiveModel {
                date: Set(session.date.clone()),
                files: Set(session.files as i32),
                tracks: Set(session.tracks as i32),
                ..Default::default()
            }
            .insert(conn())
            .await?;
        }
    }

    // Upsert des records.
    if let Some(r) = &s.record_heaviest {
        upsert_record("heaviest", r).await?;
    }
    if let Some(r) = &s.record_best_ratio {
        upsert_record("best_ratio", r).await?;
    }

    Ok(())
}


/// Réinitialise complètement les statistiques.
///
/// BUG-03 : `save_stats_to_db` ne fait qu'insérer/mettre à jour la ligne de
/// compteurs (`stats`, id=1) — les sessions d'encodage/extraction et les
/// records restaient donc dans SQLite même après un "reset" côté UI (qui se
/// contentait d'appeler `save_stats` avec des tableaux vides), et
/// réapparaissaient au prochain `load_stats_from_db` puisque celui-ci charge
/// systématiquement *toutes* les lignes des tables `encode_sessions`,
/// `extract_sessions` et `file_records`, sans tenir compte des compteurs.
///
/// Cette fonction vide réellement ces trois tables et remet la ligne de
/// compteurs à zéro, dans une transaction pour rester atomique.
pub async fn reset_stats_in_db() -> Result<(), sea_orm::DbErr> {
    use sea_orm::TransactionTrait;

    let txn = conn().begin().await?;

    encoded_files::Entity::delete_many().exec(&txn).await?;
    encode_sessions::Entity::delete_many().exec(&txn).await?;
    extract_sessions::Entity::delete_many().exec(&txn).await?;
    file_records::Entity::delete_many().exec(&txn).await?;

    let exists = stats::Entity::find_by_id(1).one(&txn).await?.is_some();
    let active = stats::ActiveModel {
        id: Set(1_i32),
        total_files: Set(0),
        total_launched: Set(0),
        total_original_mb: Set(0.0),
        total_encoded_mb: Set(0.0),
        sum_ratio_pct: Set(0.0),
        total_secs: Set(0.0),
        total_extracted_files: Set(0),
        total_extract_launched: Set(0),
        total_tracks_extracted: Set(0),
        last_updated: Set(None),
    };
    if exists {
        active.update(&txn).await?;
    } else {
        active.insert(&txn).await?;
    }

    txn.commit().await
}

/// Supprime des sessions d'encodage de l'historique, identifiées par (date, nombre de fichiers).
/// Les compteurs globaux, les records et l'historique par fichier ne changent pas (les lignes
/// `encoded_files` ne sont pas rattachées à une session : `session_id` est toujours `NULL`).
/// Renvoie le nombre de lignes supprimées.
pub async fn delete_encode_sessions_in_db(keys: &[(String, u32)]) -> Result<u64, sea_orm::DbErr> {
    use sea_orm::TransactionTrait;
    let txn = conn().begin().await?;
    let mut n = 0;
    for (date, files) in keys {
        n += encode_sessions::Entity::delete_many()
            .filter(encode_sessions::Column::Date.eq(date))
            .filter(encode_sessions::Column::Files.eq(*files as i32))
            .exec(&txn)
            .await?
            .rows_affected;
    }
    txn.commit().await?;
    Ok(n)
}

/// Supprime des sessions d'extraction, identifiées par (date, nombre de fichiers). Compteurs inchangés.
pub async fn delete_extract_sessions_in_db(keys: &[(String, u32)]) -> Result<u64, sea_orm::DbErr> {
    use sea_orm::TransactionTrait;
    let txn = conn().begin().await?;
    let mut n = 0;
    for (date, files) in keys {
        n += extract_sessions::Entity::delete_many()
            .filter(extract_sessions::Column::Date.eq(date))
            .filter(extract_sessions::Column::Files.eq(*files as i32))
            .exec(&txn)
            .await?
            .rows_affected;
    }
    txn.commit().await?;
    Ok(n)
}

/// Supprime des lignes de l'historique par fichier, identifiées par (nom, horodatage `encoded_at`).
/// Ces lignes alimentent aussi l'estimation de taille « à réglages identiques ».
pub async fn delete_encoded_files_in_db(keys: &[(String, String)]) -> Result<u64, sea_orm::DbErr> {
    use sea_orm::TransactionTrait;
    let txn = conn().begin().await?;
    let mut n = 0;
    for (name, encoded_at) in keys {
        n += encoded_files::Entity::delete_many()
            .filter(encoded_files::Column::Name.eq(name))
            .filter(encoded_files::Column::EncodedAt.eq(encoded_at))
            .exec(&txn)
            .await?
            .rows_affected;
    }
    txn.commit().await?;
    Ok(n)
}

/// Enregistre un fichier encodé avec les réglages qui l'ont produit.
///
/// Appelée dès qu'un fichier est terminé avec succès (pas en fin de lot) :
/// un crash ou une annulation ultérieure ne fait pas perdre l'historique.
/// Alimente l'estimation de taille « à réglages identiques » (`commands::disk`).
/// Sans effet si la base n'est pas initialisée ou si les tailles sont inexploitables.
#[allow(dead_code)]
#[allow(clippy::too_many_arguments)]
pub async fn record_encoded_file(
    name: &str,
    original_mb: f64,
    encoded_mb: f64,
    duration_s: f64,
    encode_secs: f64,
    crf: u32,
    preset: &str,
    video_mode: &str,
    video_codec: &str,
) -> Result<(), sea_orm::DbErr> {
    let Some(db) = DB.get() else { return Ok(()) };
    insert_encoded_file(db, name, original_mb, encoded_mb, duration_s, encode_secs, crf, preset, video_mode, video_codec, None, None, None).await
}

/// Variante avec score de qualité (`metric` : `"vmaf"` | `"ssim"`, `score` : valeur obtenue).
/// Un score sans métrique valide, ou non fini, est ignoré (jamais de valeur incohérente en base).
#[allow(clippy::too_many_arguments)]
pub async fn record_encoded_file_with_quality(
    name: &str,
    original_mb: f64,
    encoded_mb: f64,
    duration_s: f64,
    encode_secs: f64,
    crf: u32,
    preset: &str,
    video_mode: &str,
    video_codec: &str,
    metric: Option<&str>,
    score: Option<f32>,
    source_compact: Option<bool>,
) -> Result<(), sea_orm::DbErr> {
    let Some(db) = DB.get() else { return Ok(()) };
    insert_encoded_file(db, name, original_mb, encoded_mb, duration_s, encode_secs, crf, preset, video_mode, video_codec, metric, score, source_compact).await
}

/// Cœur de l'insertion, sur une connexion explicite (utilisable avec une base de test).
#[allow(clippy::too_many_arguments)]
pub async fn insert_encoded_file(
    db: &DatabaseConnection,
    name: &str,
    original_mb: f64,
    encoded_mb: f64,
    duration_s: f64,
    encode_secs: f64,
    crf: u32,
    preset: &str,
    video_mode: &str,
    video_codec: &str,
    metric: Option<&str>,
    score: Option<f32>,
    source_compact: Option<bool>,
) -> Result<(), sea_orm::DbErr> {
    // Métrique canonique ; le score n'est conservé que s'il l'accompagne et est fini.
    let metric = match crate::services::quality::QualityMetric::parse(metric) {
        crate::services::quality::QualityMetric::None => None,
        m => Some(m.as_str().to_string()),
    };
    let score = score.filter(|s| s.is_finite());
    let (metric, score) = if metric.is_some() && score.is_some() { (metric, score) } else { (metric, None) };
    if !(original_mb.is_finite() && original_mb > 0.0 && encoded_mb.is_finite() && encoded_mb > 0.0) {
        return Ok(());
    }
    encoded_files::ActiveModel {
        session_id: Set(None),
        name: Set(name.to_string()),
        original_mb: Set(original_mb),
        encoded_mb: Set(encoded_mb),
        // Même convention que `encode_sessions` : gain en % = (orig - encodé) / orig × 100.
        ratio_pct: Set(100.0 * (original_mb - encoded_mb) / original_mb),
        duration_s: Set(duration_s),
        encode_secs: Set(encode_secs),
        encoded_at: Set(chrono::Utc::now().to_rfc3339()),
        crf: Set(crf as i32),
        preset: Set(preset.to_string()),
        video_mode: Set(video_mode.to_string()),
        video_codec: Set(video_codec.to_string()),
        quality_metric: Set(metric),
        quality_score: Set(score),
        source_compact: Set(source_compact.map(i32::from)),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(())
}

/// Historique détaillé par fichier, du plus récent au plus ancien (au plus `limit` lignes).
/// Renvoie une liste vide si la base n'est pas initialisée.
pub async fn load_encoded_files_from_db(limit: u64) -> Result<Vec<EncodedFileRow>, sea_orm::DbErr> {
    let Some(db) = DB.get() else { return Ok(Vec::new()) };
    let rows = encoded_files::Entity::find()
        .order_by_desc(encoded_files::Column::Id)
        .limit(limit)
        .all(db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|r| EncodedFileRow {
            name: r.name,
            original_mb: r.original_mb,
            encoded_mb: r.encoded_mb,
            ratio_pct: r.ratio_pct,
            duration_s: r.duration_s,
            encode_secs: r.encode_secs,
            encoded_at: r.encoded_at,
            crf: r.crf,
            preset: r.preset,
            video_mode: r.video_mode,
            video_codec: r.video_codec,
            quality_metric: r.quality_metric,
            quality_score: r.quality_score,
        })
        .collect())
}

// ── Helpers privés ────────────────────────────────────────────────────────────

async fn load_record(kind: &str) -> Result<Option<FileRecord>, sea_orm::DbErr> {
    let row: Option<file_records::Model> = file_records::Entity::find()
        .filter(file_records::Column::Kind.eq(kind))
        .one(conn())
        .await?;

    Ok(row.map(|r| FileRecord {
        name:        r.name,
        original_mb: r.original_mb,
        encoded_mb:  r.encoded_mb,
        ratio_pct:   r.ratio_pct,
    }))
}

async fn upsert_record(kind: &str, r: &FileRecord) -> Result<(), sea_orm::DbErr> {
    // Cherche si le record existe déjà.
    let existing = file_records::Entity::find()
        .filter(file_records::Column::Kind.eq(kind))
        .one(conn())
        .await?;

    match existing {
        Some(row) => {
            // Mise à jour.
            file_records::ActiveModel {
                id: Set(row.id),
                kind: Set(kind.to_string()),
                name: Set(r.name.clone()),
                original_mb: Set(r.original_mb),
                encoded_mb: Set(r.encoded_mb),
                ratio_pct: Set(r.ratio_pct),
            }
            .update(conn())
            .await?;
        }
        None => {
            // Insertion.
            file_records::ActiveModel {
                kind: Set(kind.to_string()),
                name: Set(r.name.clone()),
                original_mb: Set(r.original_mb),
                encoded_mb: Set(r.encoded_mb),
                ratio_pct: Set(r.ratio_pct),
                ..Default::default()
            }
            .insert(conn())
            .await?;
        }
    }

    Ok(())
}