//! Style des sous-titres à l'encodage : conversion SRT → ASS stylé, choix des pistes, arguments FFmpeg et plan
//! de vérification avec une piste interne stylée.

use rencodex::models::{EncodeJob, SubtitleStyle};
use rencodex::services::media::{build_ffmpeg_args, styleable_internal_subs};
use rencodex::services::subtitles::ass_style::{decode_subtitle, srt_to_styled_ass, style_line};
use rencodex::services::verify::output_plan;

fn job() -> EncodeJob {
    serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../shared/encode_job_contract.json"))).expect("fixture EncodeJob")
}

fn styled(enabled: bool) -> SubtitleStyle {
    SubtitleStyle { enabled, ..SubtitleStyle::default() }
}

#[test]
fn converts_srt_to_styled_ass() {
    let srt = "1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Bonjour</i>\r\n<font color=\"#FF0000\">rouge</font>\r\n\r\n2\r\n00:01:02,045 --> 00:01:03,000\r\nFin\r\n";
    let style = SubtitleStyle { enabled: true, bold: true, alignment: 8, ..SubtitleStyle::default() };
    let ass = srt_to_styled_ass(srt, &style);
    assert!(ass.contains("PlayResY: 1080"));
    assert!(ass.contains("Style: Default,Arial,72,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,8,60,60,50,1"));
    assert!(ass.contains("Dialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\i1}Bonjour{\\i0}\\N{\\c&H0000FF&}rouge{\\c}"));
    assert!(ass.contains("Dialogue: 0,0:01:02.05,0:01:03.00,Default,,0,0,0,,Fin"));
}

#[test]
fn opaque_box_uses_outline_colour_and_no_shadow() {
    let style = SubtitleStyle { opaque_box: true, outline_colour: "&H60000000".into(), outline: 10.0, ..SubtitleStyle::default() };
    let line = style_line(&style);
    assert!(line.contains(",&H60000000,&H60000000,0,0,0,0,100,100,0,0,3,10,0,2,"), "{line}");
}

#[test]
fn decodes_windows_1252_fallback() {
    assert_eq!(decode_subtitle(&[0xEF, 0xBB, 0xBF, b'a']), "a");
    assert_eq!(decode_subtitle(&[b'D', 0xE9, b'j', 0xE0, 0x85]), "Déjà…");
}

#[test]
fn picks_only_included_copied_srt_tracks_in_mkv() {
    let mut j = job();
    assert!(styleable_internal_subs(&j).is_empty(), "style désactivé");
    j.subtitle_style = Some(styled(true));
    // Flux 3 = SRT copié (retenu) ; flux 4 = ASS (jamais restylé).
    assert_eq!(styleable_internal_subs(&j), vec![(3, 0)]);
    j.container = "mp4".into();
    assert!(styleable_internal_subs(&j).is_empty(), "MP4 : mov_text, sans style");
}

#[test]
fn styled_internal_track_is_read_from_its_ass_file() {
    let mut j = job();
    j.subtitle_style = Some(styled(true));
    j.styled_subs.insert("3".into(), "C:\\tmp\\int-3.ass".into());
    let (args, _) = build_ffmpeg_args(&j);
    let inputs: Vec<&String> = args.windows(2).filter(|w| w[0] == "-i").map(|w| &w[1]).collect();
    let k = inputs.iter().position(|p| *p == "C:\\tmp\\int-3.ass").expect("entrée ASS stylée");
    assert!(args.windows(2).any(|w| w[0] == "-map" && w[1] == format!("{k}:s:0")));
    assert!(!args.windows(2).any(|w| w[0] == "-map" && w[1] == "0:3"), "la piste SRT d'origine n'est plus mappée");
    // Plan de vérification : même nombre de sous-titres, la piste stylée garde sa langue.
    let plan = output_plan(&j);
    let base = output_plan(&job());
    assert_eq!(plan.subs.len(), base.subs.len());
    assert_eq!(plan.subs[0].lang, "fre");
}

#[test]
fn job_without_style_serializes_without_new_keys() {
    let v = serde_json::to_value(job()).unwrap();
    assert!(v.get("subtitle_style").is_none());
    assert!(v.get("styled_subs").is_none());
}
