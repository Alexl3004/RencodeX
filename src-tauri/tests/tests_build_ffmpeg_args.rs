//! Tests — arguments vidéo de `build_ffmpeg_args` : HEVC (`hevc_nvenc`, inchangé) et H.264
//! (`h264_nvenc`).
//!
//! Fonctions pures : aucun état global, aucun FFmpeg (inclus dans le binaire `isolated`).
//! Le bloc est autonome (module + `use` propres) pour pouvoir être ajouté à d'autres tests de
//! `build_ffmpeg_args` sans conflit d'imports.

mod video_codec_args {
    use rencodex::models::EncodeJob;
    use rencodex::services::media::build_ffmpeg_args;

    /// La fixture partagée du contrat : 4K HDR10 + `preserve_dv`, HEVC, p6, CRF 19, AQ spatiale,
    /// multipass « qres », titres de pistes « normalize ».
    fn job() -> EncodeJob {
        serde_json::from_str(include_str!("../../shared/encode_job_contract.json"))
            .expect("fixture EncodeJob")
    }

    fn h264_job() -> EncodeJob {
        EncodeJob { video_codec: "h264".into(), ..job() }
    }

    /// Source SDR BT.709 : aucune métadonnée de couleur, pas de HDR ni de Dolby Vision.
    fn sdr(mut j: EncodeJob) -> EncodeJob {
        j.color_primaries.clear();
        j.color_transfer.clear();
        j.color_space.clear();
        j.hdr_tag.clear();
        j.preserve_dv = false;
        j
    }

    fn args(j: &EncodeJob) -> Vec<String> {
        let (a, warning) = build_ffmpeg_args(j);
        assert!(warning.is_none(), "{a:?}");
        a
    }

    /// Les `n` arguments vidéo, à partir du `-c:v` (la section vidéo est contiguë).
    fn video(a: &[String], n: usize) -> Vec<&str> {
        let pos = a.iter().position(|x| x == "-c:v").unwrap_or_else(|| panic!("-c:v absent : {a:?}"));
        a[pos..pos + n].iter().map(String::as_str).collect()
    }

    fn has(a: &[String], x: &str) -> bool {
        a.iter().any(|v| v == x)
    }

    fn has_pair(a: &[String], flag: &str, val: &str) -> bool {
        a.windows(2).any(|w| w[0] == flag && w[1] == val)
    }

    // ── MP4 : étiquette Apple et démarrage rapide ────────────────────────────

    #[test]
    fn mp4_hevc_is_tagged_hvc1_with_the_index_first() {
        let mp4 = |j: EncodeJob| args(&EncodeJob { container: "mp4".into(), ..sdr(j) });
        let encoded = mp4(job());
        assert!(has_pair(&encoded, "-tag:v", "hvc1") && has_pair(&encoded, "-movflags", "+faststart"));
        // H.264 : pas d'étiquette, l'index reste au début.
        let h264 = mp4(h264_job());
        assert!(!has(&h264, "-tag:v") && has_pair(&h264, "-movflags", "+faststart"));
        // Copie : selon le codec de la source.
        let copied = mp4(EncodeJob { video_mode: "copy".into(), ..job() });
        assert!(has_pair(&copied, "-tag:v", "hvc1"), "{copied:?}");
        // MKV : rien ne change.
        let mkv = args(&EncodeJob { container: "mkv".into(), ..sdr(job()) });
        assert!(!has(&mkv, "-tag:v") && !has(&mkv, "-movflags"));
    }

    // ── Coupe : cadence rendue à l'encodeur ──────────────────────────────────

    #[test]
    fn a_cut_video_keeps_its_frame_rate_for_the_encoder() {
        for base in [job(), h264_job()] {
            let mut cut = EncodeJob { fps: 23.976, ..sdr(base.clone()) };
            assert!(!has(&args(&cut), "-enc_time_base:v"), "sans coupe : rien ne change");
            cut.cuts = serde_json::from_str(r#"[{"start_ms":4000,"end_ms":6000}]"#).unwrap();
            assert!(has_pair(&args(&cut), "-enc_time_base:v", "1001/24000"));
            // Cadence relevée sur la source : elle passe avant la moyenne connue du fichier.
            cut.cut_tick = Some("1/60".into());
            let a = args(&cut);
            assert!(has_pair(&a, "-enc_time_base:v", "1/60"));
            // `-r` ferait tomber des images d'une vidéo à cadence variable.
            assert!(!has(&a, "-r"));
        }
    }

    // ── HEVC : strictement inchangé ──────────────────────────────────────────

    #[test]
    fn hevc_video_args_are_unchanged() {
        // 4K HDR10 + preserve_dv : tags de couleur, color_range tv, AQ, `-strict experimental`.
        let a = args(&job());
        assert_eq!(
            video(&a, 28),
            [
                "-c:v", "hevc_nvenc", "-profile:v", "main10", "-pix_fmt", "p010le",
                "-preset", "p6", "-cq", "19",
                "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc",
                "-color_range", "tv",
                "-spatial-aq", "1", "-temporal-aq", "0", "-aq-strength", "8",
                "-strict", "experimental",
                "-multipass", "qres",
            ]
        );
    }

    #[test]
    fn hevc_sdr_video_args_are_unchanged() {
        let mut j = sdr(job());
        j.spatial_aq = false; // aucune AQ : pas de -aq-strength
        let a = args(&j);
        assert_eq!(
            video(&a, 14),
            [
                "-c:v", "hevc_nvenc", "-profile:v", "main10", "-pix_fmt", "p010le",
                "-preset", "p6", "-cq", "19",
                "-spatial-aq", "0", "-temporal-aq", "0",
            ]
        );
        assert!(has_pair(&a, "-multipass", "qres"));
        assert!(!has(&a, "-aq-strength") && !has(&a, "-strict") && !has(&a, "-color_range"));
    }

    #[test]
    fn missing_or_unknown_video_codec_falls_back_to_hevc() {
        for codec in ["hevc", "", "av1"] {
            let j = EncodeJob { video_codec: codec.into(), ..job() };
            assert_eq!(args(&j), args(&job()), "video_codec = {codec:?}");
        }
    }

    // ── H.264 ────────────────────────────────────────────────────────────────

    #[test]
    fn h264_sdr_video_args_are_exact() {
        let a = args(&sdr(h264_job()));
        assert_eq!(
            video(&a, 18),
            [
                "-c:v", "h264_nvenc", "-profile:v", "high", "-pix_fmt", "yuv420p",
                "-preset", "p6", "-cq", "19",
                "-spatial-aq", "1", "-temporal-aq", "0", "-aq-strength", "8",
                "-multipass", "qres",
            ]
        );
        // Ni 10 bits, ni HEVC, ni Dolby Vision, ni -color_range sur une source SDR.
        for forbidden in ["hevc_nvenc", "main10", "p010le", "-strict", "experimental", "-color_range", "-color_primaries"] {
            assert!(!has(&a, forbidden), "« {forbidden} » ne doit pas figurer en H.264 SDR : {a:?}");
        }
    }

    #[test]
    fn h264_keeps_preset_cq_aq_and_multipass() {
        let mut j = sdr(h264_job());
        j.preset = "p4".into();
        j.crf = 23;
        j.spatial_aq = false;
        j.temporal_aq = true;
        j.aq_strength = 12;
        j.multipass = "fullres".into();
        let a = args(&j);
        assert!(has_pair(&a, "-preset", "p4"));
        assert!(has_pair(&a, "-cq", "23"));
        assert!(has_pair(&a, "-spatial-aq", "0"));
        assert!(has_pair(&a, "-temporal-aq", "1"));
        assert!(has_pair(&a, "-aq-strength", "12"));
        assert!(has_pair(&a, "-multipass", "fullres"));

        // multipass inconnu → désactivé, comme en HEVC ; sans AQ : pas de -aq-strength
        j.multipass = "n'importe quoi".into();
        j.temporal_aq = false;
        let a = args(&j);
        assert!(has_pair(&a, "-multipass", "disabled"));
        assert!(!has(&a, "-aq-strength"));
    }

    #[test]
    fn h264_ignores_preserve_dv_and_never_adds_strict_experimental() {
        let mut j = h264_job();
        assert!(j.preserve_dv, "la fixture active preserve_dv");
        j.hdr_tag = "DV HDR10".into();
        let a = args(&j);
        assert!(!has(&a, "-strict") && !has(&a, "experimental"), "{a:?}");

        // preserve_dv n'a AUCUN effet en H.264 : la commande est identique avec ou sans.
        j.preserve_dv = false;
        assert_eq!(args(&j), a);

        // En HEVC, le même job garde `-strict experimental` (non-régression).
        let hevc = EncodeJob { video_codec: "hevc".into(), ..j.clone() };
        assert!(!has_pair(&args(&hevc), "-strict", "experimental"), "preserve_dv désactivé");
        let hevc_dv = EncodeJob { preserve_dv: true, ..hevc };
        assert!(has_pair(&args(&hevc_dv), "-strict", "experimental"));
    }

    #[test]
    fn h264_forwards_hdr_tags_without_tone_mapping() {
        // Source HDR10 + h264 : pas de tone-mapping silencieux ; les tags de la source sont
        // reportés tels quels (l'avertissement utilisateur est géré par le front).
        let a = args(&h264_job());
        assert_eq!(
            video(&a, 26),
            [
                "-c:v", "h264_nvenc", "-profile:v", "high", "-pix_fmt", "yuv420p",
                "-preset", "p6", "-cq", "19",
                "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc",
                "-color_range", "tv",
                "-spatial-aq", "1", "-temporal-aq", "0", "-aq-strength", "8",
                "-multipass", "qres",
            ]
        );
        for filter in ["-vf", "-filter:v", "tonemap", "zscale"] {
            assert!(!a.iter().any(|x| x.contains(filter)), "aucun filtre vidéo attendu ({filter}) : {a:?}");
        }
    }

    #[test]
    fn h264_codec_name_is_case_insensitive() {
        for codec in ["H264", " h264 "] {
            let j = EncodeJob { video_codec: codec.into(), ..job() };
            assert!(has_pair(&args(&j), "-c:v", "h264_nvenc"), "video_codec = {codec:?}");
        }
    }

    #[test]
    fn copy_mode_ignores_video_codec() {
        for codec in ["hevc", "h264"] {
            let j = EncodeJob { video_mode: "copy".into(), video_codec: codec.into(), ..job() };
            let a = args(&j);
            assert_eq!(video(&a, 2), ["-c:v", "copy"]);
            for forbidden in ["hevc_nvenc", "h264_nvenc", "-pix_fmt", "-profile:v", "-strict"] {
                assert!(!has(&a, forbidden), "{forbidden} en copie : {a:?}");
            }
        }
    }

    // ── Titre de piste normalisé : vrai codec de sortie ─────────────────────

    #[test]
    fn normalized_video_title_uses_the_real_output_codec() {
        assert!(has_pair(&args(&job()), "-metadata:s:v:0", "title=2160p HEVC"));
        assert!(has_pair(&args(&h264_job()), "-metadata:s:v:0", "title=2160p H.264"));
        assert!(!has_pair(&args(&h264_job()), "-metadata:s:v:0", "title=2160p HEVC"));
    }

    #[test]
    fn normalized_video_title_in_copy_mode_follows_the_source_codec() {
        // En copie, le codec de sortie est celui de la source (hevc dans la fixture), quel que
        // soit `video_codec`.
        let j = EncodeJob { video_mode: "copy".into(), video_codec: "h264".into(), ..job() };
        assert!(has_pair(&args(&j), "-metadata:s:v:0", "title=2160p HEVC"));
    }
}

/// Sous-titres ajoutés : étoile, drapeau et format selon le conteneur.
mod external_sub_args {
    use rencodex::models::EncodeJob;
    use rencodex::services::media::build_ffmpeg_args;

    /// Deux sous-titres ajoutés (anglais, allemand), sans règle de sous-titre par défaut ni piste interne.
    fn job() -> EncodeJob {
        let mut j: EncodeJob = serde_json::from_str(include_str!("../../shared/encode_job_contract.json")).expect("fixture EncodeJob");
        j.streams.retain(|s| s.codec_type != "subtitle");
        j.default_sub_lang.clear();
        j
    }

    fn value(j: &EncodeJob, flag: &str) -> Option<String> {
        let (a, _) = build_ffmpeg_args(j);
        a.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
    }

    #[test]
    fn star_and_flag_are_written() {
        let mut j = job();
        assert_eq!(value(&j, "-disposition:s:0"), None);
        j.external_subs[1].default = Some(true);
        j.external_subs[1].forced = Some(true);
        assert_eq!(value(&j, "-disposition:s:0").as_deref(), Some("-default"));
        assert_eq!(value(&j, "-disposition:s:1").as_deref(), Some("+default+forced"));
    }

    /// Réglages recopiés d'un autre fichier : une piste de la source garde son étoile, mais une seule piste est écrite par défaut.
    #[test]
    fn star_on_added_subtitle_wins_over_the_source() {
        let mut j: EncodeJob = serde_json::from_str(include_str!("../../shared/encode_job_contract.json")).expect("fixture EncodeJob");
        j.streams.retain(|s| s.codec_type != "subtitle");
        let mut sub = j.streams[0].clone();
        (sub.index, sub.codec_type, sub.codec_name, sub.language) = (90, "subtitle".into(), "subrip".into(), "fre".into());
        j.streams.push(sub);
        j.track_edits = serde_json::from_str(r#"{"90":{"included":true,"default":true}}"#).unwrap();
        j.sub_order.clear();
        assert_eq!(value(&j, "-disposition:s:0").as_deref(), Some("+default"));
        j.external_subs[0].default = Some(true);
        let flags: Vec<_> = (0..3).map(|i| value(&j, &format!("-disposition:s:{i}"))).collect();
        assert_eq!(flags.iter().map(|f| f.as_deref().unwrap_or("")).collect::<Vec<_>>(), ["-default", "+default", "-default"]);
    }

    #[test]
    fn mp4_gets_mov_text() {
        let mut j = job();
        assert_eq!(value(&j, "-c:s:0").as_deref(), Some("ass"));
        assert_eq!(value(&j, "-c:s:1").as_deref(), Some("subrip"));
        j.container = "mp4".into();
        assert_eq!(value(&j, "-c:s:0").as_deref(), Some("mov_text"));
        assert_eq!(value(&j, "-c:s:1").as_deref(), Some("mov_text"));
    }

    /// ALE-143 : la règle « copier » d'un sous-titre texte ne s'applique qu'en MKV ; en MP4 il finit en `mov_text`.
    #[test]
    fn internal_text_subtitles_are_converted_for_mp4_only() {
        let rule = |codec: &str, action: &str, target: &str, container: &str| {
            let mut j: EncodeJob = serde_json::from_str(include_str!("../../shared/encode_job_contract.json")).expect("fixture EncodeJob");
            j.external_subs.clear();
            j.sub_order.clear();
            j.streams.retain(|s| s.codec_type != "subtitle");
            let mut sub = j.streams[0].clone();
            (sub.index, sub.codec_type, sub.codec_name) = (90, "subtitle".into(), codec.into());
            j.streams.push(sub);
            j.track_edits = serde_json::from_str(r#"{"90":{"included":true}}"#).unwrap();
            j.stream_subtitle_rules = serde_json::from_str(&format!(r#"{{"90":{{"action":"{action}","targetCodec":"{target}"}}}}"#)).unwrap();
            j.container = container.into();
            value(&j, "-c:s:0").unwrap()
        };
        for codec in ["subrip", "ass", "ssa", "webvtt"] {
            for (action, target) in [("copy", "srt"), ("convert", "srt"), ("convert", "ass")] {
                assert_eq!(rule(codec, action, target, "mp4"), "mov_text", "{codec} {action} {target}");
            }
            assert_eq!(rule(codec, "copy", "srt", "mkv"), "copy", "{codec} en MKV");
        }
        assert_eq!(rule("ass", "convert", "srt", "mkv"), "subrip");
        assert_eq!(rule("mov_text", "convert", "srt", "mp4"), "copy");
        assert_eq!(rule("mov_text", "convert", "srt", "mkv"), "subrip");
        // Image : rien à convertir, la revue prévient.
        assert_eq!(rule("hdmv_pgs_subtitle", "copy", "srt", "mp4"), "copy");
    }

    #[test]
    fn front_keys_are_read() {
        let t: rencodex::models::ExternalSubtitleTrack = serde_json::from_str(
            r#"{"path":"a.srt","language":"fre","codec":"subrip","default":false,"forced":true}"#,
        ).unwrap();
        assert_eq!((t.default, t.forced), (Some(false), Some(true)));
    }
}
