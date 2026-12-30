//! Collisions de fichiers de sortie : détection avant encodage, politique « si le fichier
//! existe », numérotation `nom (N).ext` et nettoyage des sorties partielles.
//!
//! Fonctions pures : le disque est injecté (`exists`, `taken`) pour rester testable.

use crate::models::EncodeJob;

/// Collision détectée pour un job avant de lancer FFmpeg (qui tourne avec `-y`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutputCollision {
    pub job_id: String,
    /// Un job précédent de la même file vise déjà ce `output_path`.
    pub duplicate: bool,
    /// Le fichier de sortie existe déjà (run précédent, fichier source, etc.).
    pub already_exists: bool,
}

/// Détecte, avant tout encodage, les jobs dont la sortie en écraserait une autre.
///
/// Fonction pure : `exists` est injecté pour ne pas dépendre du disque.
/// - `duplicate` : le job n'est pas le premier de la file à viser ce `output_path`
///   (le premier est conservé, les suivants sont refusés). Comparaison à la manière de Windows :
///   casse et séparateurs (`/` / `\`) ignorés, comme `same_path`.
/// - `already_exists` : `exists(output_path)` — couvre aussi le cas où la sortie
///   est le fichier source lui-même.
///
/// Ne retourne que les jobs en collision, dans l'ordre de la file.
pub fn find_collisions(jobs: &[EncodeJob], exists: impl Fn(&str) -> bool) -> Vec<OutputCollision> {
    find_path_collisions(
        jobs.iter().map(|j| (j.job_id.as_str(), j.output_path.as_str())),
        exists,
    )
}

/// Cœur de `find_collisions`, sur de simples couples `(job_id, output_path)` : permet de prévenir
/// l'utilisateur AVANT le lancement (aperçu « contrôles »), sans construire de `EncodeJob`.
/// Mêmes règles, même ordre de file.
pub fn find_path_collisions<'a, I>(items: I, exists: impl Fn(&str) -> bool) -> Vec<OutputCollision>
where
    I: IntoIterator<Item = (&'a str, &'a str)>,
{
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut out = Vec::new();
    for (job_id, output_path) in items {
        let duplicate = !seen.insert(normalize_path_for_compare(output_path));
        let already_exists = exists(output_path);
        if duplicate || already_exists {
            out.push(OutputCollision { job_id: job_id.to_string(), duplicate, already_exists });
        }
    }
    out
}

/// Politique appliquée quand le fichier de sortie existe déjà.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OnExists {
    /// Le job est ignoré, rien n'est écrasé (défaut).
    Skip,
    /// FFmpeg écrase la sortie existante (sauf si c'est le fichier source).
    Overwrite,
    /// La sortie est écrite sous « nom (1).ext », « nom (2).ext »…
    Number,
}

impl OnExists {
    /// Valeur inconnue ou absente → `Skip` : on ne perd jamais de données par défaut.
    pub fn parse(s: Option<&str>) -> Self {
        match s.map(str::trim) {
            Some("overwrite") => OnExists::Overwrite,
            Some("number") => OnExists::Number,
            _ => OnExists::Skip,
        }
    }
}

pub(super) fn normalize_path_for_compare(p: &str) -> String {
    p.replace('/', "\\").to_lowercase()
}

/// Deux chemins désignent-ils le même fichier (séparateurs et casse ignorés) ?
pub fn same_path(a: &str, b: &str) -> bool {
    normalize_path_for_compare(a) == normalize_path_for_compare(b)
}

/// Premier chemin libre de la forme `dossier/nom (N).ext` (N à partir de 1).
///
/// Un nom déjà numéroté dont l'original est présent garde la même série : à côté de « clip », « clip (1) » donne
/// « clip (2) », pas « clip (1) (1) ». Seul, « Partie (1) » est un vrai nom : on n'y touche pas.
///
/// Fonction pure : `taken` est injecté. Le séparateur d'origine est conservé.
/// `None` si aucun numéro n'est libre (jamais en pratique) : l'appelant ne doit
/// alors surtout pas retomber sur le chemin d'origine pour l'écraser.
pub fn numbered_output_path(path: &str, taken: impl Fn(&str) -> bool) -> Option<String> {
    let cut = path.rfind(['\\', '/']).map(|i| i + 1).unwrap_or(0);
    let (dir, file) = path.split_at(cut);
    let (stem, ext) = match file.rfind('.') {
        Some(i) if i > 0 => file.split_at(i),
        _ => (file, ""),
    };
    let (stem, first) = numbered_stem(stem)
        .filter(|(plain, _)| taken(&format!("{dir}{plain}{ext}")))
        .map_or((stem, 1), |(plain, n)| (plain, n + 1));
    (first..10_000u32)
        .map(|n| format!("{dir}{stem} ({n}){ext}"))
        .find(|candidate| !taken(candidate))
}

/// « clip (2) » → (« clip », 2). Trois chiffres au plus : « Film (2009) » porte une année.
fn numbered_stem(stem: &str) -> Option<(&str, u32)> {
    let (plain, n) = stem.strip_suffix(')')?.rsplit_once(" (")?;
    let digits = (1..=3).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit());
    (digits && !plain.is_empty()).then(|| n.parse().ok().map(|n| (plain, n))).flatten()
}

/// Collision réellement bloquante pour un job, selon la politique choisie.
///
/// - `Skip` : toute collision détectée bloque (ignoré ou erreur).
/// - `Number` : rien ne bloque, les doublons sont numérotés à la volée.
/// - `Overwrite` : écraser une sortie existante est permis, mais deux jobs du
///   même lot visant le même fichier restent refusés, et une sortie identique
///   au fichier source l'est aussi (FFmpeg lirait et écrirait le même fichier).
pub fn effective_collision(
    policy: OnExists,
    found: Option<&OutputCollision>,
    output_is_source: bool,
) -> Option<OutputCollision> {
    let c = found?;
    match policy {
        OnExists::Skip => Some(c.clone()),
        OnExists::Number => None,
        OnExists::Overwrite => (c.duplicate || output_is_source).then(|| c.clone()),
    }
}

/// Faut-il supprimer le fichier de sortie après la fin d'un job ?
///
/// Oui pour un échec ou un « skip » ; jamais pour un succès, ni pour une
/// annulation (gérée par le nettoyage différé de `cancel_encoding_and_cleanup`).
/// `skipped` implique `!ok` par construction (voir `ok` dans `start_encoding`).
pub fn should_delete_partial(ok: bool, cancelled: bool, _skipped: bool) -> bool {
    !ok && !cancelled
}
