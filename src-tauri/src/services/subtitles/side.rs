//! Sous-titres posés À CÔTÉ des vidéos : même dossier, ou sous-dossier `Subs` / `Subtitles`.
//!
//! Lecture seule : rien n'est ajouté ni ouvert ici, l'interface propose et l'utilisateur coche. Seuls les formats que
//! l'encodage sait intégrer sont cherchés (`.srt`, `.ass`, `.ssa`).
//!
//! Un sous-titre va avec une vidéo, du plus sûr au moins sûr (voir `SideLink`) : il porte son nom, le même titre et le même
//! épisode (`[KH] Show - 01 - Titre.mkv` et `Show_E01.fre.ass`), le même épisode seulement, ou la vidéo est seule dans son dossier.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::naming::clean_filename;

const SUB_EXTENSIONS: [&str; 3] = ["srt", "ass", "ssa"];
const SUB_FOLDERS: [&str; 2] = ["subs", "subtitles"];

/// Mots de fin d'un sous-titre (langue, rôle), retirés avant de lire titre et épisode : `Show - 01.fr.forced`.
const TAIL_WORDS: [&str; 57] = [
    "fre", "fra", "fr", "french", "francais", "français", "vf", "vff", "vfq", "vostfr", "eng", "en", "english", "jpn", "jap", "ja",
    "jp", "japanese", "ger", "deu", "de", "german", "deutsch", "spa", "es", "spanish", "espanol", "español", "kor", "ko", "korean",
    "ita", "it", "italian", "italiano", "por", "pt", "portuguese", "rus", "ru", "russian", "chi", "zho", "zh", "chs", "cht",
    "chinese", "und", "forced", "forcé", "forces", "sdh", "cc", "hi", "full", "default", "sub",
];

/// Ce qui rapproche un sous-titre de sa vidéo.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum SideLink {
    /// Il porte le nom de la vidéo.
    Name,
    /// Même titre, et même épisode (série) ou même année (film).
    Title,
    /// Même numéro d'épisode, titre différent ou absent : à vérifier.
    Episode,
    /// Nom sans rapport, mais la vidéo est seule dans son dossier : à vérifier.
    Alone,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SideSubtitle {
    pub path: String,
    /// Chemin affiché, depuis le dossier de la vidéo (`Subs\2_French.srt`).
    pub name: String,
    pub link: SideLink,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct VideoSideSubtitles {
    pub video: String,
    pub subs: Vec<SideSubtitle>,
}

fn has_ext(p: &Path, exts: &[impl AsRef<str>]) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| exts.iter().any(|x| x.as_ref().eq_ignore_ascii_case(e)))
}

fn stem(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// `film.fr` va avec `film`, mais `ep10.fr` ne va pas avec `ep1`.
fn starts_with_name(sub: &str, video: &str) -> bool {
    !video.is_empty() && sub.strip_prefix(video).is_some_and(|rest| rest.chars().next().is_none_or(|c| !c.is_alphanumeric()))
}

/// Ce qu'un nom de fichier dit de l'œuvre, lu par le même code que le nettoyage des noms de l'app.
#[derive(Clone, Debug, PartialEq)]
struct Work {
    /// Lettres et chiffres du titre, en minuscules : la ponctuation ne compte pas.
    title: String,
    year: String,
    season: Option<u32>,
    /// `E01`, `E01-E02`, `OVA 02`… ; vide pour un film.
    episode: String,
}

fn work_of(stem: &str) -> Work {
    let c = clean_filename(format!("{stem}.mkv"), vec![], vec![]);
    let (season, episode) = match c.season_episode.strip_prefix('S').and_then(|r| r.split_once('E')) {
        Some((s, e)) if s.parse::<u32>().is_ok() => (s.parse().ok(), format!("E{e}")),
        _ => (None, c.season_episode.clone()),
    };
    let title: String = c.title.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect();
    // Sans tag technique derrière elle (`Soul.2020`), l'année reste dans le titre : elle est retirée pour comparer.
    let title = title.strip_suffix(c.year.as_str()).filter(|t| !t.is_empty()).map(str::to_string).unwrap_or(title);
    Work { title, year: c.year, season, episode }
}

/// Nom d'un sous-titre sans ses mots de fin ; jamais vide.
fn without_tail(stem: &str) -> &str {
    let mut s = stem;
    while let Some(i) = s.rfind(|c: char| !c.is_alphanumeric()) {
        let word = s[i..].trim_start_matches(|c: char| !c.is_alphanumeric());
        let head = s[..i].trim_end_matches(|c: char| !c.is_alphanumeric());
        if head.is_empty() || !(word.is_empty() || TAIL_WORDS.contains(&word.to_lowercase().as_str())) {
            break;
        }
        s = head;
    }
    s
}

/// Rapproche un sous-titre des vidéos du dossier par ce que disent leurs noms : une réponse par vidéo.
fn links_by_work(sub: &Work, videos: &[Work]) -> Vec<Option<SideLink>> {
    let none = vec![None; videos.len()];
    let one = |values: Vec<String>| values.windows(2).all(|w| w[0] == w[1]);
    if sub.episode.is_empty() {
        let year_ok = |v: &Work| sub.year.is_empty() || v.year.is_empty() || sub.year == v.year;
        let ok = |v: &Work| v.episode.is_empty() && !sub.title.is_empty() && v.title == sub.title && year_ok(v);
        // Deux films du même titre et d'années différentes, sans année sur le sous-titre : on ne devine pas.
        if !one(videos.iter().filter(|v| ok(v)).map(|v| v.year.clone()).collect()) {
            return none;
        }
        return videos.iter().map(|v| ok(v).then_some(SideLink::Title)).collect();
    }
    let episode_ok = |v: &Work| v.episode == sub.episode && (v.season == sub.season || v.season.is_none() || sub.season.is_none());
    let title_ok = |v: &Work| episode_ok(v) && !sub.title.is_empty() && v.title == sub.title;
    let same_title = videos.iter().any(title_ok);
    let ok = |v: &Work| if same_title { title_ok(v) } else { episode_ok(v) };
    // Le numéro seul ne suffit que si le dossier ne contient qu'une série ; et une saison absente, que s'il n'y en a qu'une.
    let one_series = one(videos.iter().filter(|v| !v.episode.is_empty()).map(|v| v.title.clone()).collect());
    if (!same_title && !one_series) || !one(videos.iter().filter(|v| ok(v)).map(|v| format!("{:?}", v.season)).collect()) {
        return none;
    }
    videos.iter().map(|v| {
        // `Show - 01.mkv` et `Show.S02E01.srt` : le nom de la vidéo ne dit pas que c'est la saison 2.
        let other_season = v.season.is_none() && sub.season.is_some_and(|s| s != 1);
        ok(v).then_some(if same_title && !other_season { SideLink::Title } else { SideLink::Episode })
    }).collect()
}

/// Vidéos d'un dossier (noms en minuscules, sans extension) et sous-titres trouvés dedans ou dans ses sous-dossiers dédiés.
struct Folder {
    videos: Vec<String>,
    /// Sous-titres, et pour chacun ce qui le lie à chaque vidéo de `videos`.
    subs: Vec<(PathBuf, Vec<Option<SideLink>>)>,
}

fn files_of(dir: &Path) -> Vec<PathBuf> {
    // Dossier illisible ou disparu : rien à proposer, ce n'est pas une erreur pour l'utilisateur.
    std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect()
}

fn read_folder(dir: &Path, video_exts: &[String]) -> Folder {
    let entries = files_of(dir);
    let is_sub = |p: &PathBuf| has_ext(p, &SUB_EXTENSIONS) && p.is_file();
    let mut subs: Vec<PathBuf> = entries.iter().filter(|p| is_sub(p)).cloned().collect();
    for sub_dir in entries.iter().filter(|p| {
        p.file_name().and_then(|n| n.to_str()).is_some_and(|n| SUB_FOLDERS.iter().any(|f| f.eq_ignore_ascii_case(n))) && p.is_dir()
    }) {
        subs.extend(files_of(sub_dir).into_iter().filter(|p| is_sub(p)));
    }
    subs.sort();
    let videos: Vec<String> = entries.iter().filter(|p| has_ext(p, video_exts)).map(|p| stem(p)).collect();
    let links = links_of(&videos, &subs.iter().map(|p| stem(p)).collect::<Vec<_>>());
    Folder { videos, subs: subs.into_iter().zip(links).collect() }
}

/// Pour chaque sous-titre, ce qui le lie à chaque vidéo (noms en minuscules, sans extension).
fn links_of(videos: &[String], subs: &[String]) -> Vec<Vec<Option<SideLink>>> {
    let mut works: Option<Vec<Work>> = None;
    subs.iter().map(|s| {
        // `Film.Extended.fr.srt` va avec `Film.Extended.mkv`, pas avec `Film.mkv` : le nom le plus long l'emporte.
        if let Some(best) = videos.iter().filter(|v| starts_with_name(s, v)).map(|v| v.len()).max() {
            return videos.iter().map(|v| (v.len() == best && starts_with_name(s, v)).then_some(SideLink::Name)).collect();
        }
        // Les noms des vidéos ne sont analysés que si un sous-titre en a besoin.
        let works = works.get_or_insert_with(|| videos.iter().map(|v| work_of(v)).collect());
        let mut links = links_by_work(&work_of(without_tail(s)), works);
        if videos.len() == 1 && links[0].is_none() {
            links[0] = Some(SideLink::Alone);
        }
        links
    }).collect()
}

/// Sous-titres à proposer pour chaque vidéo ; les vidéos sans rien à côté sont omises. Chaque dossier n'est lu qu'une fois.
pub fn find(videos: &[String], video_exts: &[String]) -> Vec<VideoSideSubtitles> {
    let mut folders: HashMap<PathBuf, Folder> = HashMap::new();
    let mut out = Vec::new();
    for video in videos {
        let path = Path::new(video);
        let Some(dir) = path.parent() else { continue };
        let folder = folders.entry(dir.to_path_buf()).or_insert_with(|| read_folder(dir, video_exts));
        let own = stem(path);
        let Some(at) = folder.videos.iter().position(|v| *v == own) else { continue };
        let subs: Vec<SideSubtitle> = folder.subs.iter().filter_map(|(p, links)| links[at].map(|link| SideSubtitle {
            path: p.to_string_lossy().to_string(),
            name: p.strip_prefix(dir).unwrap_or(p).to_string_lossy().to_string(),
            link,
        })).collect();
        if !subs.is_empty() {
            out.push(VideoSideSubtitles { video: video.clone(), subs });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(dir: &Path, video: &str) -> Vec<(String, SideLink)> {
        let v = dir.join(video).to_string_lossy().to_string();
        find(&[v], &["mkv".into(), "mp4".into()]).into_iter().flat_map(|x| x.subs).map(|s| (s.name.replace('\\', "/"), s.link)).collect()
    }
    fn touch(dir: &Path, files: &[&str]) {
        for f in files {
            let p = dir.join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, "x").unwrap();
        }
    }

    #[test]
    fn meme_nom_dossier_et_sous_dossier() {
        let d = tempfile::tempdir().unwrap();
        touch(d.path(), &["Film.mkv", "Film.fr.srt", "film.EN.ASS", "Film.sup", "Subs/Film.es.srt", "Autre/Film.de.srt"]);
        assert_eq!(names(d.path(), "Film.mkv"), [("Film.fr.srt".to_string(), SideLink::Name), ("Subs/Film.es.srt".into(), SideLink::Name), ("film.EN.ASS".into(), SideLink::Name)]);
    }

    #[test]
    fn chaque_episode_a_le_sien() {
        let d = tempfile::tempdir().unwrap();
        touch(d.path(), &["Ep1.mkv", "Ep10.mkv", "Ep1.fr.srt", "Ep10.fr.srt", "autre.srt"]);
        assert_eq!(names(d.path(), "Ep1.mkv"), [("Ep1.fr.srt".to_string(), SideLink::Name)]);
        assert_eq!(names(d.path(), "Ep10.mkv"), [("Ep10.fr.srt".to_string(), SideLink::Name)]);
    }

    #[test]
    fn le_nom_le_plus_long_l_emporte() {
        let d = tempfile::tempdir().unwrap();
        touch(d.path(), &["Film.mkv", "Film.Extended.mkv", "Film.Extended.fr.srt"]);
        assert!(names(d.path(), "Film.mkv").is_empty());
        assert_eq!(names(d.path(), "Film.Extended.mkv").len(), 1);
    }

    #[test]
    fn autre_nom_seulement_si_la_video_est_seule() {
        let d = tempfile::tempdir().unwrap();
        touch(d.path(), &["Film.mkv", "Subs/2_French.srt"]);
        assert_eq!(names(d.path(), "Film.mkv"), [("Subs/2_French.srt".to_string(), SideLink::Alone)]);
        touch(d.path(), &["Bonus.mp4"]);
        assert!(names(d.path(), "Film.mkv").is_empty());
        assert!(names(&d.path().join("absent"), "Film.mkv").is_empty());
    }

    fn link(videos: &[&str], sub: &str) -> Vec<Option<SideLink>> {
        let low = |s: &str| stem(Path::new(s));
        links_of(&videos.iter().map(|v| low(v)).collect::<Vec<_>>(), &[low(sub)]).remove(0)
    }

    #[test]
    fn saison_aux_noms_differents() {
        let videos = ["[KH] Shomin Sample - 01 - Welcome, Commoner.mkv", "[KH] Shomin Sample - 02 - Reiko Is Who You Should Marry.mkv",
            "[KH] Shomin Sample - 10 - I've Been Working Hard....mkv", "[KH] Shomin Sample - 12 - Though I Am 2 Late.mkv"];
        for (sub, at) in [("Shomin_Sample_E01.fre.ass", 0), ("Shomin_Sample_E02.fre.ass", 1), ("Shomin_Sample_E10.fre.ass", 2),
            ("Shomin_Sample_E12.fre.ass", 3), ("Shomin Sample - 02.fr.forced.srt", 1), ("Shomin.Sample.S01E10.FRENCH.srt", 2)] {
            let mut want = vec![None; 4];
            want[at] = Some(SideLink::Title);
            assert_eq!(link(&videos, sub), want, "{sub}");
        }
        assert_eq!(link(&videos, "Shomin_Sample_E03.fre.ass"), vec![None; 4]);
        // Titre différent ou absent : proposé, mais à vérifier.
        assert_eq!(link(&videos, "Ore ga Ojou-sama E02.fr.ass"), [None, Some(SideLink::Episode), None, None]);
        assert_eq!(link(&videos, "E10.fr.ass"), [None, None, Some(SideLink::Episode), None]);
    }

    #[test]
    fn plusieurs_series_ou_saisons_dans_un_dossier() {
        let two = ["Monster.S01E01.mkv", "Naruto.S01E01.mkv"];
        assert_eq!(link(&two, "Naruto_E01.fr.srt"), [None, Some(SideLink::Title)]);
        assert_eq!(link(&two, "Bleach_E01.fr.srt"), [None, None]);
        let seasons = ["Show.S01E01.mkv", "Show.S02E01.mkv"];
        assert_eq!(link(&seasons, "Show - S02E01 - fr.srt"), [None, Some(SideLink::Title)]);
        assert_eq!(link(&seasons, "Show E01.fr.srt"), [None, None]);
        assert_eq!(link(&["Show - 01.mkv", "Show - 02.mkv"], "Show.S02E01.srt"), [Some(SideLink::Episode), None]);
    }

    #[test]
    fn film_au_nom_plus_court() {
        let v = ["Soul.2020.MULTi.1080p.BluRay.x264.mkv", "Paprika.2006.1080p.mkv"];
        assert_eq!(link(&v, "Soul.2020.fr.srt"), [Some(SideLink::Title), None]);
        assert_eq!(link(&v, "Soul.fr.srt"), [Some(SideLink::Title), None]);
        assert_eq!(link(&v, "Soul.1998.fr.srt"), [None, None]);
        assert_eq!(link(&["Dune.1984.mkv", "Dune.2021.mkv"], "Dune.fr.srt"), [None, None]);
    }
}
