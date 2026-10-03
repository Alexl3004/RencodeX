use rencodex::models::CleanedName;
use rencodex::naming::clean_filename;

fn c(raw: &str) -> CleanedName {
    clean_filename(raw.to_string(), vec![], vec![])
}

#[test]
fn films_sans_episode_ni_residu() {
    let cases = [
        ("Django Unchained (2012) MULTi VFF 1080p 10bit HDLight BluRay x265 HE-AAC 5.1 - QTZ.mkv",
         "Django Unchained", "2012"),
        ("100 METERS (2025) MULTi 1080p WEB AV1 E-AC-3 -Tsundere-Raws (NF).mkv",
         "100 METERS", "2025"),
        ("A Silent Voice MULTI 1080p WEB ACC HEVC.mkv",
         "A Silent Voice", ""),
        ("Chainsaw Man The Movie Reze Arc (2025) MULTi 1080p WEB H.265 E-AC-3 -Tsundere-Raws (AMZN).mkv",
         "Chainsaw Man The Movie Reze Arc", "2025"),
        ("Over the Sky (2020) VOSTFR 1080p 10bits BluRay x265 AC3 5.1 -Punisher694.mkv",
         "Over the Sky", "2020"),
    ];
    for (raw, title, year) in cases {
        let r = c(raw);
        assert_eq!(r.season_episode, "", "épisode inventé pour {raw}");
        assert_eq!(r.title.to_lowercase(), title.to_lowercase(), "{raw}");
        assert_eq!(r.year, year, "{raw}");
        for bad in ["AAC", "ACC", "E-AC", "HE-", "HDLIGHT", "QTZ", " 5"] {
            assert!(!r.title.to_uppercase().contains(bad), "{bad} dans le titre de {raw}");
        }
    }
}

#[test]
fn providers_et_resolution() {
    assert_eq!(c("100 METERS (2025) MULTi 1080p WEB AV1 E-AC-3 -Tsundere-Raws (NF).mkv").provider, "NF");
    assert_eq!(c("Chainsaw Man The Movie Reze Arc (2025) MULTi 1080p WEB H.265 E-AC-3 -Tsundere-Raws (AMZN).mkv").provider, "AMZN");
    assert_eq!(c("Movie.HD.Light.1080p.BluRay.x265.mkv").resolution, "1080P");
}

#[test]
fn codecs_multi_tokens_table() {
    for tok in ["HE-AAC 5.1", "E-AC-3", "AC3 5.1", "DDP5.1", "DTS-HD MA 7.1", "ACC", "TrueHD Atmos 7.1"] {
        let r = c(&format!("Some Movie (2019) 1080p BluRay x265 {tok}.mkv"));
        assert_eq!(r.season_episode, "", "{tok}");
        assert_eq!(r.title, "Some Movie", "{tok}");
    }
}

#[test]
fn episode_legitime_conserve() {
    assert_eq!(c("[SubsPlease] Show Name - 12 (1080p) [ABC123].mkv").season_episode, "E12");
    assert_eq!(c("Show.S01E03.1080p.WEB.x265.AAC.5.1-GRP.mkv").season_episode, "S01E03");
    assert_eq!(c("One Piece EP1180 1080p.mkv").season_episode, "E1180");
}

#[test]
fn film_avec_annee_jamais_en_serie() {
    assert_eq!(c("Heroine (2024) 1080p WEB AC3 5.1.mkv").season_episode, "");
}