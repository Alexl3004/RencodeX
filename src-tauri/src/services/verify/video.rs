//! Critères vidéo : codec et profil, espace pixel, résolution, images par seconde, HDR, Dolby Vision, débit.

use super::*;

pub(super) fn is_copy(job: &EncodeJob) -> bool {
    job.video_copied()
}

/// Encodage H.264 (`h264_nvenc`) demandé ? Sans objet en copie (aucun encodeur lancé : la valeur de
/// `video_codec` est alors ignorée). Toute autre valeur que « h264 » = HEVC, comme `build_ffmpeg_args`.
pub(super) fn encodes_h264(job: &EncodeJob) -> bool {
    !is_copy(job) && job.video_codec.trim().eq_ignore_ascii_case("h264")
}

pub(super) fn source_video(job: &EncodeJob) -> Option<&crate::models::StreamInfo> {
    job.streams.iter().find(|s| s.codec_type == "video")
}

pub(super) fn video_codec_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    let actual_codec = if v.codec_name.is_empty() { "inconnu" } else { v.codec_name.as_str() };
    if is_copy(job) {
        let src = source_video(job)?.codec_name.to_lowercase();
        if src.is_empty() {
            return None;
        }
        let (status, message) = if v.codec_name.eq_ignore_ascii_case(&src) {
            (VerifyStatus::Ok, format!("Copie : codec {src} conservé"))
        } else {
            (
                VerifyStatus::Failed,
                format!("Codec {actual_codec} au lieu de {src} : la vidéo n'a pas été copiée telle quelle"),
            )
        };
        return Some(check("video_codec", status, src, actual_codec.to_string(), message));
    }

    let profile = v.profile.trim();
    let actual = if profile.is_empty() { actual_codec.to_string() } else { format!("{actual_codec} · {profile}") };
    if encodes_h264(job) {
        // `-profile:v high` : ffprobe indique exactement « High » (« High 10 », « Main »… = échec).
        let (status, message) = if !v.codec_name.eq_ignore_ascii_case("h264") {
            (
                VerifyStatus::Failed,
                format!("Codec {actual_codec} au lieu de H.264 : repli silencieux ou copie involontaire ?"),
            )
        } else if profile.is_empty() {
            (VerifyStatus::Warning, "H.264, mais ffprobe n'indique pas le profil (High attendu)".into())
        } else if profile.eq_ignore_ascii_case("high") {
            (VerifyStatus::Ok, "H.264 High, comme demandé".into())
        } else {
            (VerifyStatus::Failed, format!("Profil H.264 « {profile} » au lieu de High"))
        };
        return Some(check("video_codec", status, "h264 · High".into(), actual, message));
    }
    let (status, message) = if !v.codec_name.eq_ignore_ascii_case("hevc") {
        (
            VerifyStatus::Failed,
            format!("Codec {actual_codec} au lieu de HEVC : repli silencieux ou copie involontaire ?"),
        )
    } else if profile.is_empty() {
        (VerifyStatus::Warning, "HEVC, mais ffprobe n'indique pas le profil (Main 10 attendu)".into())
    } else if profile.to_lowercase().replace(' ', "").contains("main10") {
        (VerifyStatus::Ok, "HEVC Main 10, comme demandé".into())
    } else {
        (VerifyStatus::Failed, format!("Profil HEVC « {profile} » au lieu de Main 10"))
    };
    Some(check("video_codec", status, "hevc · Main 10".into(), actual, message))
}

/// Espace pixel : en encodage NVENC la sortie doit être en 4:2:0 10 bits (HEVC, `-pix_fmt p010le`)
/// ou en 4:2:0 8 bits `yuv420p` (H.264, NVENC ne fait pas de 10 bits).
/// En copie, le job ne connaît pas le `pix_fmt` de la source : rien à comparer.
pub(super) fn video_pixfmt_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    if is_copy(job) {
        return None;
    }
    if encodes_h264(job) {
        let (status, message) = if v.pix_fmt.is_empty() {
            (VerifyStatus::Warning, "ffprobe n'indique pas l'espace pixel".to_string())
        } else if v.pix_fmt == "yuv420p" {
            (VerifyStatus::Ok, "Espace pixel yuv420p (4:2:0 8 bits)".to_string())
        } else {
            (VerifyStatus::Failed, format!("Espace pixel {} au lieu de 4:2:0 8 bits (yuv420p)", v.pix_fmt))
        };
        return Some(check("video_pixfmt", status, "yuv420p".into(), v.pix_fmt.clone(), message));
    }
    let (status, message) = if v.pix_fmt.is_empty() {
        (VerifyStatus::Warning, "ffprobe n'indique pas l'espace pixel".to_string())
    } else if v.pix_fmt.starts_with("yuv420p10") {
        (VerifyStatus::Ok, format!("Espace pixel {} (4:2:0 10 bits)", v.pix_fmt))
    } else {
        (VerifyStatus::Failed, format!("Espace pixel {} au lieu de 4:2:0 10 bits (yuv420p10le)", v.pix_fmt))
    };
    Some(check("video_pixfmt", status, "yuv420p10le".into(), v.pix_fmt.clone(), message))
}

pub(super) fn video_resolution_check(job: &EncodeJob, v: &VideoProbe) -> VerifyCheck {
    let src = source_video(job).and_then(|s| Some((s.width.filter(|w| *w > 0)?, s.height.filter(|h| *h > 0)?)));
    let actual = format!("{}×{}", v.width, v.height);
    let Some((w, h)) = src else {
        return check(
            "video_resolution",
            VerifyStatus::Warning,
            "—".into(),
            actual,
            "Résolution source inconnue : comparaison impossible".into(),
        );
    };
    let expected = format!("{w}×{h}");
    let (status, message) = if (v.width, v.height) == (w, h) {
        (VerifyStatus::Ok, format!("Résolution {expected}, identique à la source"))
    } else {
        (VerifyStatus::Failed, format!("Résolution {actual} au lieu de {expected} (source)"))
    };
    check("video_resolution", status, expected, actual, message)
}

pub(super) fn fmt_fps(f: f64) -> String {
    format!("{f:.3} fps")
}

/// Écart de fréquence d'images toléré (relatif) : absorbe 23,976 vs 24000/1001 et les sources VFR.
pub(super) const FPS_TOLERANCE: f64 = 0.01;

pub(super) fn video_fps_check(job: &EncodeJob, v: &VideoProbe) -> VerifyCheck {
    let src = job.fps;
    let actual = v.fps.map(fmt_fps).unwrap_or_else(|| "illisible".into());
    if !(src.is_finite() && src > 0.0) {
        return check(
            "video_fps",
            VerifyStatus::Warning,
            "—".into(),
            actual,
            "Fréquence d'images source inconnue : comparaison impossible".into(),
        );
    }
    let expected = fmt_fps(src);
    let Some(out) = v.fps else {
        return check(
            "video_fps",
            VerifyStatus::Warning,
            expected,
            actual,
            "ffprobe n'indique pas la fréquence d'images du fichier produit".into(),
        );
    };
    let (status, message) = if (out - src).abs() / src <= FPS_TOLERANCE {
        (VerifyStatus::Ok, format!("{actual}, identique à la source"))
    } else {
        (VerifyStatus::Failed, format!("{actual} au lieu de {expected} (source)"))
    };
    check("video_fps", status, expected, actual, message)
}

/// La source est-elle HDR ? Le tag HDR du job, ou des métadonnées de couleur HDR (BT.2020, PQ, HLG).
pub(super) fn is_hdr(job: &EncodeJob) -> bool {
    let t = job.color_transfer.to_lowercase();
    !job.hdr_tag.trim().is_empty()
        || t == "smpte2084"
        || t == "arib-std-b67"
        || job.color_primaries.eq_ignore_ascii_case("bt2020")
}

pub(super) fn hdr_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    if !is_hdr(job) {
        return None;
    }
    // Seules les métadonnées que le job porte sont comparées (une source sans l'une d'elles n'en exige pas).
    let fields = [
        ("color_primaries", &job.color_primaries, &v.color_primaries),
        ("color_transfer", &job.color_transfer, &v.color_transfer),
        ("color_space", &job.color_space, &v.color_space),
    ];
    let wanted: Vec<_> = fields.iter().filter(|(_, e, _)| !e.trim().is_empty()).collect();
    if wanted.is_empty() {
        return None;
    }
    let shown = |s: &str| if s.is_empty() { "absent".to_string() } else { s.to_string() };
    let bad: Vec<String> = wanted
        .iter()
        .filter(|(_, e, a)| !e.trim().eq_ignore_ascii_case(a.trim()))
        .map(|(name, e, a)| format!("{name} : {e} attendu, {} constaté", shown(a)))
        .collect();
    let expected = wanted.iter().map(|(_, e, _)| e.as_str()).collect::<Vec<_>>().join(" / ");
    let actual = wanted.iter().map(|(_, _, a)| shown(a)).collect::<Vec<_>>().join(" / ");
    let (status, message) = if bad.is_empty() {
        (VerifyStatus::Ok, "Métadonnées HDR conservées (primaires, transfert, espace)".to_string())
    } else {
        (VerifyStatus::Failed, format!("Métadonnées HDR perdues ou modifiées — {}", bad.join(" ; ")))
    };
    Some(check("hdr", status, expected, actual, message))
}

/// Dolby Vision : si l'on a demandé de préserver le RPU d'une source DV, il doit exister dans la sortie.
/// Sans objet en encodage H.264 (`preserve_dv` ignoré à l'encodage) : aucun contrôle, aucune erreur.
pub(super) fn dolby_vision_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    if encodes_h264(job) {
        return None;
    }
    let tag = job.hdr_tag.to_lowercase();
    if !job.preserve_dv || !(tag.contains("dv") || tag.contains("dolby")) {
        return None;
    }
    let (status, message) = if v.has_dovi {
        (VerifyStatus::Ok, "Dolby Vision (RPU) conservé".to_string())
    } else {
        (
            VerifyStatus::Warning,
            "Dolby Vision demandé mais aucun RPU dans la sortie : seule la couche HDR10 subsiste".into(),
        )
    };
    Some(check(
        "dolby_vision",
        status,
        "RPU présent".into(),
        if v.has_dovi { "RPU présent" } else { "absent" }.into(),
        message,
    ))
}

// Débit vidéo « plausible » : bits par pixel et par image attendus à CRF 19, divisés par deux tous
// les 6 points de CRF (règle usuelle des encodeurs HEVC). Heuristique volontairement LARGE : le
// débit réel dépend énormément du contenu (grain, animation…) ; on ne veut détecter que l'aberrant
// (vidéo quasi vide, ou débit sans rapport avec le CRF).
pub(super) const BPP_AT_CRF19: f64 = 0.10;
pub(super) const BITRATE_LOW_FACTOR: f64 = 1.0 / 8.0;
pub(super) const BITRATE_HIGH_FACTOR: f64 = 6.0;

pub(super) fn fmt_mbps(bps: f64) -> String {
    format!("{:.1} Mb/s", bps / 1e6)
}

pub(super) fn video_bitrate_check(job: &EncodeJob, p: &ProbeData, v: &VideoProbe) -> Option<VerifyCheck> {
    if is_copy(job) || v.width == 0 || v.height == 0 {
        return None;
    }
    let fps = v.fps.or(Some(job.fps)).filter(|f| f.is_finite() && *f > 0.0)?;
    // Débit du flux ; à défaut, débit global moins celui des pistes audio connues (estimation).
    let (bps, estimated) = match v.bit_rate {
        Some(b) => (b as f64, false),
        None => {
            let audio: u64 = p.audio_streams.iter().filter_map(|a| a.bit_rate).sum();
            let total = p.format_bit_rate?;
            (total.saturating_sub(audio) as f64, true)
        }
    };
    let nominal = BPP_AT_CRF19
        * 2f64.powf((19.0 - job.crf as f64) / 6.0)
        * (v.width as f64 * v.height as f64 * fps);
    let (low, high) = (nominal * BITRATE_LOW_FACTOR, nominal * BITRATE_HIGH_FACTOR);
    let expected = format!("{} – {} (CRF {})", fmt_mbps(low), fmt_mbps(high), job.crf);
    let actual = format!("{}{}", fmt_mbps(bps), if estimated { " (estimé)" } else { "" });
    let (status, message) = if bps < low {
        (VerifyStatus::Warning, format!("Débit vidéo très bas pour le CRF {} : {actual}", job.crf))
    } else if bps > high {
        (VerifyStatus::Warning, format!("Débit vidéo très haut pour le CRF {} : {actual}", job.crf))
    } else {
        (VerifyStatus::Ok, format!("Débit vidéo {actual}, cohérent avec le CRF {}", job.crf))
    };
    Some(check("video_bitrate", status, expected, actual, message))
}
