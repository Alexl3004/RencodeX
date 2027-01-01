//! Ouverture de la base sur un vrai fichier. Les autres suites utilisent `sqlite::memory:` et n'ont pas vu
//! la 2.5.0 échouer au démarrage : `url` 2.5.9 refusait l'adresse `sqlite://C:\…`.

use rencodex::db::{apply_migrations, open_error, sqlite_url};
use sea_orm::Database;

#[tokio::test]
async fn ouvre_et_rouvre_la_base_sur_un_chemin_reel() {
    let root = tempfile::tempdir().unwrap();
    for name in ["simple", "Élo dï espace", "a%20b 100%", "a#b"] {
        let dir = root.path().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("data.db");

        // Deux passages : création, puis réouverture d'une base existante.
        for _ in 0..2 {
            let db = Database::connect(sqlite_url(&path))
                .await
                .unwrap_or_else(|e| panic!("ouverture impossible dans « {name} » : {e}"));
            apply_migrations(&db).await.unwrap();
            db.close().await.unwrap();
            assert!(path.is_file(), "base créée ailleurs que dans « {name} »");
        }
    }
}

#[test]
fn le_conseil_suit_la_cause() {
    let path = std::path::Path::new("data.db");
    for e in ["(code: 14) unable to open database file", "(code: 5) database is locked", "attempt to write a readonly database"] {
        assert!(open_error(path, e).contains("lecture seule"), "{e}");
    }
    // Panne de la 2.5.0 : le fichier n'y était pour rien.
    let parse = open_error(path, "Connection Error: The connection string 'sqlite://C:\\data.db?mode=rwc' cannot be parsed.");
    assert!(!parse.contains("lecture seule") && parse.contains("Ne supprimez pas ce fichier"), "{parse}");
}
