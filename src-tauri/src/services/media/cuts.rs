//! Coupes (Studio › Couper) : passages RETIRÉS de la vidéo, en ms sur la ligne de temps de la source.
//!
//! - Vidéo et audio : filtres par flux (`select` + `setpts`, `aselect` + `asetpts`). Les images retirées sont
//!   jetées et les horodatages suivants avancés d'autant : précis à l'image près, quel que soit l'espacement des
//!   images clés, et sans toucher au mappage des pistes. Oblige à ré-encoder la vidéo et l'audio.
//! - Sous-titres texte : recalés par le backend avant FFmpeg (`prepare`) — extraits, chaque réplique passée par
//!   `map_ms`, réécrits dans un fichier temporaire. Un sous-titre image (PGS, VobSub) ne peut pas être recalé : il est
//!   retiré de la sortie (avertissement).
//! - Chapitres : recalés par le front (chapitres édités envoyés au job).
//!
//! Les fonctions de calcul sont pures (testées) ; seul `prepare` touche au disque.

use std::path::PathBuf;

use crate::models::{CutRange, EncodeJob};

/// Passages triés, fusionnés, bornés à 0 ; les passages vides ou inversés sont ignorés.
pub fn normalized(cuts: &[CutRange]) -> Vec<(i64, i64)> {
    let mut v: Vec<(i64, i64)> = cuts
        .iter()
        .map(|c| (c.start_ms.max(0), c.end_ms))
        .filter(|(s, e)| e > s)
        .collect();
    v.sort_unstable();
    let mut out: Vec<(i64, i64)> = Vec::with_capacity(v.len());
    for (s, e) in v {
        match out.last_mut() {
            Some(last) if s <= last.1 => last.1 = last.1.max(e),
            _ => out.push((s, e)),
        }
    }
    out
}

/// Durée totale retirée (ms).
#[cfg(test)]
pub fn removed_ms(cuts: &[CutRange]) -> i64 {
    normalized(cuts).iter().map(|(s, e)| e - s).sum()
}

/// Position d'un instant de la source dans la sortie coupée. Un instant situé dans un passage retiré tombe sur le
/// point de raccord (début du passage, une fois recalé). Monotone (jamais décroissante).
pub fn map_ms(t: i64, cuts: &[(i64, i64)]) -> i64 {
    t - cuts.iter().map(|&(s, e)| (t - s).clamp(0, e - s)).sum::<i64>()
}

/// ms → secondes avec 3 décimales (`60000` → `60.000`), forme acceptée par les expressions FFmpeg.
fn secs(ms: i64) -> String {
    let sign = if ms < 0 { "-" } else { "" };
    let a = ms.unsigned_abs();
    format!("{sign}{}.{:03}", a / 1000, a % 1000)
}

/// `gte(t,a)*lt(t,b)+…` : vrai dans un passage retiré. `var` = `t` (select) ou `T` (setpts).
fn inside_expr(cuts: &[(i64, i64)]) -> String {
    cuts.iter()
        .map(|&(s, e)| format!("gte(t,{})*lt(t,{})", secs(s), secs(e)))
        .collect::<Vec<_>>()
        .join("+")
}

/// `PTS-(gte(T,b1)*len1+…)/TB` : avance chaque image gardée de la durée retirée avant elle.
fn shift_expr(cuts: &[(i64, i64)]) -> String {
    let parts = cuts
        .iter()
        .map(|&(s, e)| format!("gte(T,{})*{}", secs(e), secs(e - s)))
        .collect::<Vec<_>>()
        .join("+");
    format!("PTS-({parts})/TB")
}

/// Filtre vidéo de la coupe (`-filter:v`), ou `None` sans coupe. Les expressions sont entre apostrophes : leurs
/// virgules ne séparent pas les filtres.
pub fn video_filter(cuts: &[CutRange]) -> Option<String> {
    let n = normalized(cuts);
    if n.is_empty() { return None; }
    Some(format!("select='not({})',setpts='{}'", inside_expr(&n), shift_expr(&n)))
}

/// Durée d'une image (« 1001/24000 ») pour une cadence en images par seconde.
pub fn tick_of_fps(fps: f64) -> String {
    let fps = if fps.is_finite() && fps > 0.0 { fps } else { 25.0 };
    let whole = fps.round().max(1.0);
    if (fps - whole).abs() < 0.001 { return format!("1/{whole}"); }
    let ntsc = (fps * 1.001).round();
    if (fps - ntsc / 1.001).abs() < 0.002 { return format!("1001/{}", ntsc * 1000.0); }
    format!("1000/{}", (fps * 1000.0).round())
}

/// Durée d'image à donner à l'encodeur, d'après le flux vidéo lu par ffprobe : celle de la grille de la source, comme
/// sans coupe. Pas `-r`, qui perd ou double des images quand la cadence varie. Téléphone : la grille annoncée est
/// parfois absurde (300 ou 90000 pour 30 images par seconde), on prend alors 60, ou la cadence moyenne au-delà.
fn source_tick(video: &serde_json::Value) -> Option<String> {
    let rate = |k: &str| video[k].as_str().and_then(|s| crate::services::probe::parse_rational(s).map(|v| (s, v)));
    let grid = rate("r_frame_rate");
    let avg = rate("avg_frame_rate").map(|(_, v)| v);
    match (grid, avg) {
        (Some((_, g)), Some(a)) if g > a * 2.5 => Some(tick_of_fps(a.max(60.0).min(g))),
        (Some((s, g)), _) if g <= 240.0 => {
            let (num, den) = s.split_once('/').unwrap_or((s, "1"));
            Some(format!("{den}/{num}"))
        }
        (_, Some(a)) => Some(tick_of_fps(a)),
        _ => None,
    }
}

async fn probe_tick(path: &str) -> Option<String> {
    let mut cmd = tokio::process::Command::new(crate::utils::ffprobe_path());
    cmd.args(["-v", "error", "-print_format", "json", "-show_streams", "-select_streams", "v", path]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let json: serde_json::Value = serde_json::from_slice(&cmd.output().await.ok()?.stdout).ok()?;
    source_tick(crate::services::probe::main_video_stream(&json)?)
}

/// Filtre audio de la coupe (`-filter:a:N`), ou `None` sans coupe.
pub fn audio_filter(cuts: &[CutRange]) -> Option<String> {
    let n = normalized(cuts);
    if n.is_empty() { return None; }
    Some(format!("aselect='not({})',asetpts='{}'", inside_expr(&n), shift_expr(&n)))
}

/// Recale une réplique `[a, b]` (ms, décalage de la piste déjà ajouté) : `None` si elle tombe entièrement dans
/// un passage retiré.
fn cue(a: i64, b: i64, cuts: &[(i64, i64)]) -> Option<(i64, i64)> {
    let (ma, mb) = (map_ms(a, cuts), map_ms(b, cuts));
    (mb > ma).then_some((ma.max(0), mb.max(0)))
}

// ── SRT ─────────────────────────────────────────────────────────────────────

/// `[HH:]MM:SS,mmm` → ms.
fn srt_time(s: &str) -> Option<i64> {
    let (hms, frac) = s.trim().split_once([',', '.'])?;
    let parts: Vec<i64> = hms.split(':').map(|p| p.trim().parse().ok()).collect::<Option<_>>()?;
    let (h, m, sec) = match parts.as_slice() {
        [h, m, s] => (*h, *m, *s),
        [m, s] => (0, *m, *s),
        _ => return None,
    };
    let digits: String = frac.chars().take_while(|c| c.is_ascii_digit()).take(3).collect();
    let ms: i64 = format!("{digits:0<3}").parse().ok()?;
    Some(((h * 60 + m) * 60 + sec) * 1000 + ms)
}

fn srt_fmt(ms: i64) -> String {
    let ms = ms.max(0);
    format!("{:02}:{:02}:{:02},{:03}", ms / 3_600_000, (ms / 60_000) % 60, (ms / 1000) % 60, ms % 1000)
}

/// SRT recalé : répliques retirées supprimées, numérotation refaite. `shift_ms` = décalage de la piste.
pub fn cut_srt(text: &str, cuts: &[CutRange], shift_ms: i64) -> String {
    let n = normalized(cuts);
    let text = text.replace("\r\n", "\n");
    let mut out = String::new();
    let mut num = 0usize;
    for block in text.split("\n\n") {
        let lines: Vec<&str> = block.trim_matches('\n').lines().collect();
        let Some(pos) = lines.iter().position(|l| l.contains("-->")) else { continue };
        let Some((a, b)) = lines[pos].split_once("-->") else { continue };
        // Les coordonnées éventuelles après l'heure de fin (`X1:…`) sont ignorées.
        let b = b.split_whitespace().next().unwrap_or("");
        let (Some(a), Some(b)) = (srt_time(a), srt_time(b)) else { continue };
        let Some((ma, mb)) = cue(a + shift_ms, b + shift_ms, &n) else { continue };
        num += 1;
        out.push_str(&format!("{num}\n{} --> {}\n", srt_fmt(ma), srt_fmt(mb)));
        for l in &lines[pos + 1..] {
            out.push_str(l);
            out.push('\n');
        }
        out.push('\n');
    }
    out
}

// ── ASS / SSA ───────────────────────────────────────────────────────────────

/// `H:MM:SS.cc` → ms.
fn ass_time(s: &str) -> Option<i64> {
    let (hms, cs) = s.trim().split_once('.')?;
    let parts: Vec<i64> = hms.split(':').map(|p| p.trim().parse().ok()).collect::<Option<_>>()?;
    let [h, m, sec] = parts.as_slice() else { return None };
    let digits: String = cs.chars().take_while(|c| c.is_ascii_digit()).take(2).collect();
    let cs: i64 = format!("{digits:0<2}").parse().ok()?;
    Some(((h * 60 + m) * 60 + sec) * 1000 + cs * 10)
}

fn ass_fmt(ms: i64) -> String {
    let cs = (ms.max(0) + 5) / 10;
    format!("{}:{:02}:{:02}.{:02}", cs / 360_000, (cs % 360_000) / 6000, (cs % 6000) / 100, cs % 100)
}

/// ASS recalé : seules les lignes `Dialogue:` / `Comment:` de `[Events]` changent (styles, polices et en-têtes
/// conservés). Les colonnes Start / End sont lues sur la ligne `Format:` (défaut : 2e et 3e).
pub fn cut_ass(text: &str, cuts: &[CutRange], shift_ms: i64) -> String {
    let n = normalized(cuts);
    let (mut start_col, mut end_col) = (1usize, 2usize);
    let mut in_events = false;
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with('[') {
            in_events = trimmed.eq_ignore_ascii_case("[events]");
        }
        if in_events {
            if let Some(fmt) = trimmed.strip_prefix("Format:") {
                let cols: Vec<String> = fmt.split(',').map(|c| c.trim().to_ascii_lowercase()).collect();
                start_col = cols.iter().position(|c| c == "start").unwrap_or(1);
                end_col = cols.iter().position(|c| c == "end").unwrap_or(2);
            } else if let Some((kind, rest)) = ["Dialogue:", "Comment:"].iter().find_map(|k| trimmed.strip_prefix(k).map(|r| (*k, r))) {
                let ncols = start_col.max(end_col) + 2;
                let mut fields: Vec<&str> = rest.splitn(ncols, ',').collect();
                if fields.len() >= ncols {
                    if let (Some(a), Some(b)) = (ass_time(fields[start_col]), ass_time(fields[end_col])) {
                        match cue(a + shift_ms, b + shift_ms, &n) {
                            None => continue,
                            Some((ma, mb)) => {
                                let (sa, sb) = (ass_fmt(ma), ass_fmt(mb));
                                fields[start_col] = &sa;
                                fields[end_col] = &sb;
                                // Le premier champ garde son espace d'origine (`Dialogue: 0,…`).
                                out.push_str(kind);
                                out.push_str(&fields.join(","));
                                out.push('\n');
                                continue;
                            }
                        }
                    }
                }
            }
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

/// Sous-titre au format ASS/SSA (sinon SRT) d'après son codec ou son extension.
fn is_ass(codec: &str, path: &str) -> bool {
    let p = path.to_lowercase();
    matches!(codec.to_lowercase().as_str(), "ass" | "ssa") || p.ends_with(".ass") || p.ends_with(".ssa")
}

/// Sous-titre TEXTE (recalable) ? Les sous-titres image (PGS, VobSub, DVB) ne le sont pas.
fn is_text_codec(codec: &str) -> bool {
    matches!(codec.to_lowercase().as_str(), "subrip" | "srt" | "ass" | "ssa" | "webvtt" | "mov_text" | "text")
}

// ── Préparation avant FFmpeg ────────────────────────────────────────────────

/// Fichiers temporaires des sous-titres recalés : dossier supprimé quand le garde est libéré.
pub struct CutFiles(Option<PathBuf>);

impl Drop for CutFiles {
    fn drop(&mut self) {
        if let Some(dir) = self.0.take() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

fn job_dir(job: &EncodeJob) -> PathBuf {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (&job.job_id, &job.input_path).hash(&mut h);
    std::env::temp_dir().join("rencodex-cut-subs").join(format!("{:016x}", h.finish()))
}

fn read_text(path: &str) -> Result<String, String> {
    std::fs::read(path)
        .map(|b| crate::services::subtitles::ass_style::decode_subtitle(&b))
        .map_err(|e| e.to_string())
}

/// Recale les sous-titres d'un job coupé et relève la cadence de sa source. `None` = aucune coupe (job inchangé). À appeler APRÈS le style des
/// sous-titres (`ass_style::prepare`) : un ASS stylé est recalé à son tour. Le décalage de chaque piste est intégré
/// au recalage (puis remis à 0) pour couper au bon endroit.
pub async fn prepare(job: &EncodeJob) -> (CutFiles, Option<EncodeJob>, Vec<String>) {
    let mut warnings = Vec::new();
    if normalized(&job.cuts).is_empty() {
        return (CutFiles(None), None, warnings);
    }
    let mut out = job.clone();
    out.cut_tick = probe_tick(&job.input_path).await;
    let internal = crate::services::media::included_internal_subs(job);
    if internal.is_empty() && job.external_subs.is_empty() {
        return (CutFiles(None), Some(out), warnings);
    }
    let dir = job_dir(job);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        warnings.push(format!("Coupe : sous-titres non recalés (dossier temporaire : {e})."));
        return (CutFiles(None), Some(out), warnings);
    }
    let guard = CutFiles(Some(dir.clone()));

    for (index, rank, codec) in internal {
        let key = index.to_string();
        let delay = job.track_edits.get(&key).and_then(|e| e.sub_delay_ms).unwrap_or(0);
        // Piste stylée : son ASS remplace déjà la piste, on le recale à sa place.
        if let Some(styled) = job.styled_subs.get(&key) {
            let path = dir.join(format!("int-{index}.ass"));
            match read_text(styled).and_then(|t| std::fs::write(&path, cut_ass(&t, &job.cuts, delay)).map_err(|e| e.to_string())) {
                Ok(()) => {
                    out.styled_subs.insert(key.clone(), path.to_string_lossy().to_string());
                    out.track_edits.entry(key).or_default().sub_delay_ms = None;
                }
                Err(e) => warnings.push(format!("Piste de sous-titres {index} : non recalée sur les coupes ({e}).")),
            }
            continue;
        }
        if !is_text_codec(&codec) {
            // Sous-titre image : impossible à recaler, on le retire plutôt que de le laisser décalé.
            out.track_edits.entry(key).or_default().included = Some(false);
            warnings.push(format!("Piste de sous-titres {index} ({codec}) retirée : un sous-titre image ne peut pas être coupé."));
            continue;
        }
        let keep_ass = is_ass(&codec, "");
        let res = crate::commands::files::extract_embedded_subtitle(job.input_path.clone(), rank as u32, Some(keep_ass))
            .await
            .and_then(|p| read_text(&p))
            .and_then(|t| {
                let (body, ext) = if keep_ass { (cut_ass(&t, &job.cuts, delay), "ass") } else { (cut_srt(&t, &job.cuts, delay), "srt") };
                let path = dir.join(format!("int-{index}.{ext}"));
                std::fs::write(&path, body).map_err(|e| e.to_string()).map(|_| path)
            });
        match res {
            Ok(path) => {
                out.cut_subs.insert(key.clone(), path.to_string_lossy().to_string());
                out.track_edits.entry(key).or_default().sub_delay_ms = None;
            }
            Err(e) => {
                out.track_edits.entry(key).or_default().included = Some(false);
                warnings.push(format!("Piste de sous-titres {index} retirée : recalage sur les coupes impossible ({e})."));
            }
        }
    }

    for (i, ext) in job.external_subs.iter().enumerate() {
        let ass = is_ass(&ext.codec, &ext.path);
        let res = read_text(&ext.path).and_then(|t| {
            let (body, suffix) = if ass { (cut_ass(&t, &job.cuts, ext.offset_ms), "ass") } else { (cut_srt(&t, &job.cuts, ext.offset_ms), "srt") };
            let path = dir.join(format!("ext-{i}.{suffix}"));
            std::fs::write(&path, body).map_err(|e| e.to_string()).map(|_| path)
        });
        match res {
            Ok(path) => {
                out.external_subs[i].path = path.to_string_lossy().to_string();
                out.external_subs[i].offset_ms = 0;
            }
            Err(e) => warnings.push(format!(
                "Sous-titre externe « {} » : non recalé sur les coupes ({e}).",
                crate::utils::filename_of(&ext.path)
            )),
        }
    }
    (guard, Some(out), warnings)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(s: i64, e: i64) -> CutRange { CutRange { start_ms: s, end_ms: e } }

    #[test]
    fn normalizes_sorts_and_merges() {
        assert_eq!(normalized(&[c(5000, 6000), c(1000, 2000), c(1500, 3000), c(-10, 0), c(9, 9)]), vec![(1000, 3000), (5000, 6000)]);
        assert_eq!(removed_ms(&[c(0, 1000), c(500, 2000)]), 2000);
    }

    #[test]
    fn maps_instants_onto_the_cut_timeline() {
        let n = [(10_000, 20_000), (30_000, 35_000)];
        assert_eq!(map_ms(5_000, &n), 5_000);
        assert_eq!(map_ms(15_000, &n), 10_000); // dans un passage retiré → point de raccord
        assert_eq!(map_ms(25_000, &n), 15_000);
        assert_eq!(map_ms(40_000, &n), 25_000);
    }

    #[test]
    fn builds_frame_accurate_filters() {
        assert_eq!(video_filter(&[]), None);
        assert_eq!(
            video_filter(&[c(60_000, 100_000)]).unwrap(),
            "select='not(gte(t,60.000)*lt(t,100.000))',setpts='PTS-(gte(T,100.000)*40.000)/TB'"
        );
        assert_eq!(
            audio_filter(&[c(1_500, 2_250), c(10_000, 11_000)]).unwrap(),
            "aselect='not(gte(t,1.500)*lt(t,2.250)+gte(t,10.000)*lt(t,11.000))',asetpts='PTS-(gte(T,2.250)*0.750+gte(T,11.000)*1.000)/TB'"
        );
    }

    #[test]
    fn encoder_tick_follows_the_source_grid() {
        let tick = |r: &str, avg: &str| source_tick(&serde_json::json!({ "r_frame_rate": r, "avg_frame_rate": avg }));
        assert_eq!(tick("30/1", "30/1").as_deref(), Some("1/30"));
        assert_eq!(tick("24000/1001", "24000/1001").as_deref(), Some("1001/24000"));
        // Cadence variable : la grille de la source, pas la moyenne (qui ferait tomber des images).
        assert_eq!(tick("60/1", "39/1").as_deref(), Some("1/60"));
        assert_eq!(tick("90000/1", "30/1").as_deref(), Some("1/60"));
        assert_eq!(tick("300/1", "108000/3593").as_deref(), Some("1/60"));
        assert_eq!(tick("0/0", "25/1").as_deref(), Some("1/25"));
        assert_eq!(tick("0/0", "0/0"), None);
        // Sans ffprobe (aperçu de la commande) : la cadence connue du fichier.
        assert_eq!([23.976, 29.97, 25.0, 60.0].map(tick_of_fps), ["1001/24000", "1001/30000", "1/25", "1/60"]);
    }

    #[test]
    fn srt_drops_and_shifts_cues() {
        let srt = "1\r\n00:00:01,000 --> 00:00:02,000\r\nAvant\r\n\r\n2\r\n00:00:11,000 --> 00:00:12,000\r\nCoupé\r\n\r\n3\r\n00:00:25,000 --> 00:00:26,500\r\nAprès\r\nligne 2\r\n";
        let out = cut_srt(srt, &[c(10_000, 20_000)], 0);
        assert_eq!(out, "1\n00:00:01,000 --> 00:00:02,000\nAvant\n\n2\n00:00:15,000 --> 00:00:16,500\nAprès\nligne 2\n\n");
    }

    #[test]
    fn srt_applies_the_track_delay_before_cutting() {
        let srt = "1\n00:00:08,000 --> 00:00:09,000\nX\n";
        // +3 s : la réplique tombe à 11-12 s, dans le passage retiré.
        assert_eq!(cut_srt(srt, &[c(10_000, 20_000)], 3_000), "");
        assert_eq!(cut_srt(srt, &[c(10_000, 20_000)], 0), "1\n00:00:08,000 --> 00:00:09,000\nX\n\n");
    }

    #[test]
    fn ass_rewrites_only_event_times() {
        let ass = "[Script Info]\nTitle: x\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Bonjour, toi\nDialogue: 0,0:00:12.00,0:00:13.00,Default,,0,0,0,,Coupé\nComment: 0,0:00:30.00,0:00:31.50,Default,,0,0,0,,Note\n";
        let out = cut_ass(ass, &[c(10_000, 20_000)], 0);
        assert!(out.contains("Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Bonjour, toi\n"));
        assert!(!out.contains("Coupé"));
        assert!(out.contains("Comment: 0,0:00:20.00,0:00:21.50,Default,,0,0,0,,Note\n"));
        assert!(out.starts_with("[Script Info]\nTitle: x\n"));
    }

    #[test]
    fn a_cue_spanning_a_cut_is_shortened() {
        let srt = "1\n00:00:09,000 --> 00:00:21,000\nLong\n";
        assert_eq!(cut_srt(srt, &[c(10_000, 20_000)], 0), "1\n00:00:09,000 --> 00:00:11,000\nLong\n\n");
    }
}
