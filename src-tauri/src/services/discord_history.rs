//! Derniers messages d'encodage envoyés sur Discord (ou refusés), pour la page Bot Discord. Le calendrier a son propre
//! historique, tenu par le Worker. Jamais bloquant : un fichier illisible ou en échec d'écriture est ignoré.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;

const MAX: usize = 20;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Sent {
    /// Millisecondes Unix.
    pub at: i64,
    /// Type de message : « start », « file_done », « summary »…
    pub kind: String,
    /// Fichier concerné ou nombre de fichiers.
    pub text: String,
    pub channel: String,
    /// Raison du refus ; absent : message envoyé.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

static LOCK: Mutex<()> = Mutex::new(());

fn path() -> std::path::PathBuf {
    crate::utils::config_dir().join("discord_history.json")
}

fn parse(raw: &str) -> Vec<Sent> {
    serde_json::from_str(raw).unwrap_or_default()
}

/// Plus récent en tête. Les messages d'avancement se suivent : seul le dernier d'une série est gardé.
fn push(mut list: Vec<Sent>, sent: Sent) -> Vec<Sent> {
    if sent.kind == "progress" && list.first().is_some_and(|l| l.kind == "progress" && l.error.is_none() == sent.error.is_none()) {
        list.remove(0);
    }
    list.insert(0, sent);
    list.truncate(MAX);
    list
}

pub fn list() -> Vec<Sent> {
    std::fs::read_to_string(path()).map(|s| parse(&s)).unwrap_or_default()
}

pub fn record(kind: &str, text: String, channel: &str, error: Option<String>) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let at = chrono::Utc::now().timestamp_millis();
    let next = push(list(), Sent { at, kind: kind.into(), text, channel: channel.into(), error });
    let written = serde_json::to_string(&next).map_err(|e| e.to_string())
        .and_then(|json| std::fs::write(path(), json).map_err(|e| e.to_string()));
    if let Err(e) = written {
        eprintln!("[Discord] Historique non enregistré : {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sent(at: i64, kind: &str, error: Option<&str>) -> Sent {
        Sent { at, kind: kind.into(), text: String::new(), channel: "1".into(), error: error.map(Into::into) }
    }

    #[test]
    fn keeps_the_latest_and_folds_progress() {
        let mut list = Vec::new();
        for (at, kind, error) in [(1, "start", None), (2, "progress", None), (3, "progress", None), (4, "progress", Some("403")), (5, "summary", None)] {
            list = push(list, sent(at, kind, error));
        }
        assert_eq!(list.iter().map(|s| s.at).collect::<Vec<_>>(), [5, 4, 3, 1]);
        for at in 10..40 { list = push(list, sent(at, "file_done", None)); }
        assert_eq!((list.len(), list[0].at), (MAX, 39));
    }

    #[test]
    fn unreadable_file_is_empty() {
        assert!(parse("{").is_empty());
        let one = vec![sent(1, "start", None)];
        assert_eq!(parse(&serde_json::to_string(&one).unwrap()), one);
    }
}
