//! Mots de version courants : lus, retirés du titre, et sans abîmer les titres qui les contiennent.

use rencodex::models::CleanedName;
use rencodex::naming::filename::clean_filename;

fn read(name: &str) -> CleanedName {
    clean_filename(name.to_string(), vec![], vec![])
}

/// Mot placé après l'année : le titre et l'année doivent rester propres.
fn after_year(word: &str) -> CleanedName {
    let c = read(&format!("Test.Movie.2024.{word}.1080p.x265-GRP.mkv"));
    assert_eq!((c.title.as_str(), c.year.as_str()), ("Test Movie", "2024"), "titre abîmé par : {word}");
    c
}

#[test]
fn sources() {
    for (word, expected) in [
        ("WEB-DLRip", "WEBRip"), ("BDRemux", "Remux"), ("BD.Remux", "Remux"), ("UHDRip", "UHDRip"),
        ("TVRip", "TVRip"), ("HDTVRip", "HDTV"), ("PDTV", "PDTV"), ("SATRip", "SATRip"), ("VODRip", "VODRip"),
        ("BDMV", "BluRay"), ("BD50", "BluRay"), ("COMPLETE.BLURAY", "BluRay"), ("HDDVD", "HDDVD"),
        ("LaserDisc", "LaserDisc"), ("VHSRip", "VHSRip"), ("CAMRip", "CAMRip"), ("HDCAM", "CAMRip"),
        ("HDTS", "Telesync"), ("TELESYNC", "Telesync"), ("HDTC", "Telecine"), ("DVDSCR", "Screener"),
        ("SCREENER", "Screener"), ("DVD", "DVD"), ("DVD5", "DVD"), ("DVD9", "DVD"),
        ("DVD-Rip", "DVDRip"), ("DVD.Rip", "DVDRip"), ("DVD.Remux", "Remux"), ("WEBLight", "WEB"),
    ] {
        assert_eq!(after_year(word).source, expected, "sur : {word}");
    }
}

#[test]
fn editions() {
    for (word, expected) in [
        ("Director's.Cut", "Director's Cut"), ("Directors.Cut", "Directors Cut"), ("Extended.Edition", "Extended Edition"),
        ("Theatrical.Cut", "Theatrical Cut"), ("IMAX.Enhanced", "IMAX Enhanced"), ("Uncut", "Uncut"),
        ("Final.Cut", "Final Cut"), ("Ultimate.Edition", "Ultimate Edition"), ("Special.Edition", "Special Edition"),
        ("Collector's.Edition", "Collector's Edition"), ("Deluxe.Edition", "Deluxe Edition"), ("Open.Matte", "Open Matte"),
        ("Version.Longue", "Version Longue"), ("Restored", "Restored"), ("Redux", "Redux"), ("Uncensored", "Uncensored"),
        ("Non.Censuré", "Non Censuré"), ("3D", "3D"), ("3D.Half-SBS", "3D"), ("3D.HOU", "3D"), ("Extended.Uncut", "Extended Uncut"),
    ] {
        assert_eq!(after_year(word).edition, expected, "sur : {word}");
    }
}

#[test]
fn providers() {
    for word in ["HBO", "NETFLIX", "CRUNCHYROLL", "DISNEY+", "PARAMOUNT", "PARAMOUNT+", "CANAL+", "MYCANAL", "OCS", "TF1", "6PLAY", "MUBI", "BBC", "U-NEXT"] {
        assert_eq!(after_year(word).provider, word, "sur : {word}");
        let serie = read(&format!("Show.S01E02.1080p.{word}.WEB-DL.x265-GRP.mkv"));
        assert_eq!((serie.title.as_str(), serie.provider.as_str()), ("Show", word));
    }
}

#[test]
fn hdr() {
    for (word, expected) in [("HDR10Plus", "HDR10+"), ("HDR10P", "HDR10+"), ("DV.HDR10+", "DV HDR10+"), ("DV.HDR10Plus", "DV HDR10+"), ("Dolby.Vision", "DV"), ("SDR", "SDR")] {
        assert_eq!(after_year(word).hdr, expected, "sur : {word}");
    }
}

#[test]
fn resolutions() {
    for (word, expected) in [
        ("576p", "576P"), ("540p", "540P"), ("360p", "360P"), ("1440p", "1440P"), ("4320p", "4320P"), ("8K", "4320P"),
        ("1080i", "1080I"), ("576i", "576I"), ("480i", "480I"), ("720x576", "576P"), ("4KLight", "2160P"),
    ] {
        let c = read(&format!("Test.Movie.2024.{word}.x265-GRP.mkv"));
        assert_eq!((c.title.as_str(), c.year.as_str(), c.resolution.as_str()), ("Test Movie", "2024", expected), "sur : {word}");
    }
}

#[test]
fn technical_words_leave_the_title() {
    for word in [
        "VOSTA", "VOST", "FASTSUB", "SUBBED", "DUBBED", "Dual-Audio", "H266", "x266", "VVC", "MPEG2", "VC1", "12bit", "Hi10P", "PCM",
        "LPCM.2.0", "AC4", "DTS-HD.HRA", "DTS-HD.HRA.5.1", "DDPA5.1", "60fps", "HFR", "REPACK2", "PROPER2", "CUSTOM", "INTEGRALE", "COMPLETE",
        "mHD", "microHD", "HDLight",
    ] {
        after_year(word);
    }
}

#[test]
fn episodes() {
    for (name, expected) in [
        ("Test.Show.S1E5", "S01E05"), ("Test.Show.Episode.5", "E05"), ("Test.Show.Saison.2.Episode.5", "S02E05"),
        ("Test.Show.Season.2.Episode.5", "S02E05"), ("Test.Show.S01E01-03", "S01E01-E03"), ("Test.Show.S01E01-E03", "S01E01-E03"),
        ("Test.Show.S01E05", "S01E05"), ("Test.Show.S01E100", "S01E100"),
    ] {
        let c = read(&format!("{name}.1080p.WEB.x265-GRP.mkv"));
        assert_eq!((c.title.as_str(), c.season_episode.as_str()), ("Test Show", expected), "sur : {name}");
    }
    // Un tag collé à l'épisode n'est pas une plage.
    assert_eq!(read("Test.Show.S01E01-10bit.mkv").season_episode, "S01E01");
    assert_eq!(read("Test.Show.S01E01-720p.mkv").season_episode, "S01E01");
}

/// Ces mots font partie du titre tant qu'ils précèdent l'année ou la résolution.
#[test]
fn titles_keep_their_words() {
    for (name, title) in [
        ("Uncut.Gems.2019.1080p.WEB-DL.x265-GRP.mkv", "Uncut Gems"),
        ("Final.Cut.2022.1080p.BluRay.x265-GRP.mkv", "Final Cut"),
        ("The.Paramount.Story.2020.1080p.WEB.mkv", "The Paramount Story"),
        ("Step.Up.3D.2010.1080p.BluRay.mkv", "Step Up 3D"),
        ("A.Complete.Unknown.2024.1080p.WEB-DL.mkv", "A Complete Unknown"),
        ("Mad.Max.1979.1080p.BluRay.mkv", "Mad Max"),
        ("The.Screener.2018.720p.WEB.mkv", "The Screener"),
        ("Star.Wars.Episode.4.A.New.Hope.1977.1080p.BluRay.mkv", "Star Wars Episode 4 A New Hope"),
        ("BBC.Planet.Earth.2006.1080p.BluRay.mkv", "BBC Planet Earth"),
        ("1917.2019.1080p.BluRay.mkv", "1917"),
    ] {
        assert_eq!(read(name).title, title, "sur : {name}");
    }
    // Groupe de release et titre d'épisode : pas des tags.
    assert_eq!(read("Film.2020.1080p.BluRay.x264-STARZ.mkv").provider, "");
    assert_eq!(read("Show.2024.S01E01.The.Final.Cut.1080p.WEB.mkv").edition, "");
}
