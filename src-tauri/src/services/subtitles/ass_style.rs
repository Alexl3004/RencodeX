//! Style des sous-titres à l'encodage (Paramètres › Sous-titres) : FFmpeg ne sait pas appliquer un style en
//! convertissant un SRT en ASS, donc le backend écrit lui-même l'ASS stylé juste avant l'encodage.
//!
//! - `srt_to_styled_ass` : conversion pure (testée) ; balises `<i>`, `<b>`, `<u>`, `<s>`, `<font color>` → ASS.
//! - `prepare` : pour un job dont le style est actif (sortie MKV), extrait chaque piste SRT interne retenue
//!   (`styleable_internal_subs`, cache `extract_embedded_subtitle`), convertit aussi les SRT externes, et renvoie le
//!   job modifié (`styled_subs`, externes basculés en ASS) avec un garde qui supprime les fichiers à la fin.
//!   Une piste qui échoue garde sa forme d'origine (avertissement), l'encodage n'est jamais bloqué.

use std::path::PathBuf;

use crate::models::{EncodeJob, SubtitleStyle};

/// Fichiers ASS temporaires d'un job : dossier supprimé quand le garde est libéré (fin de l'itération).
pub struct StyledFiles(Option<PathBuf>);

impl Drop for StyledFiles {
    fn drop(&mut self) {
        if let Some(dir) = self.0.take() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// Décode un SRT : UTF-8 (BOM retiré), sinon Windows-1252.
pub fn decode_subtitle(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        Err(_) => bytes.iter().map(|&b| cp1252(b)).collect(),
    }
}

fn cp1252(b: u8) -> char {
    const HIGH: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}',
        '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
    ];
    if (0x80..0xA0).contains(&b) { HIGH[(b - 0x80) as usize] } else { b as char }
}

/// `[HH:]MM:SS,mmm` → ms.
fn srt_time(s: &str) -> Option<i64> {
    let s = s.trim();
    let (hms, frac) = s.split_once([',', '.'])?;
    let parts: Vec<&str> = hms.split(':').collect();
    let (h, m, sec) = match parts.as_slice() {
        [h, m, s] => (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?, s.parse::<i64>().ok()?),
        [m, s] => (0, m.parse::<i64>().ok()?, s.parse::<i64>().ok()?),
        _ => return None,
    };
    let digits: String = frac.chars().take_while(|c| c.is_ascii_digit()).collect();
    let ms = format!("{:0<3}", &digits[..digits.len().min(3)]).parse::<i64>().ok()?;
    Some(((h * 60 + m) * 60 + sec) * 1000 + ms)
}

/// ms → `H:MM:SS.cc`.
fn ass_time(ms: i64) -> String {
    let cs = (ms.max(0) + 5) / 10;
    format!("{}:{:02}:{:02}.{:02}", cs / 360_000, (cs % 360_000) / 6000, (cs % 6000) / 100, cs % 100)
}

/// Texte SRT → texte ASS : balises courantes converties, autres balises `<…>` retirées, sauts de ligne → `\N`.
fn srt_text_to_ass(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(open) = rest.find('<') {
        out.push_str(&rest[..open]);
        let Some(close) = rest[open..].find('>') else {
            out.push_str(&rest[open..]);
            rest = "";
            break;
        };
        let tag = rest[open + 1..open + close].trim().to_lowercase();
        rest = &rest[open + close + 1..];
        let (closing, name) = match tag.strip_prefix('/') {
            Some(n) => (true, n.trim().to_string()),
            None => (false, tag.clone()),
        };
        match name.as_str() {
            "i" | "b" | "u" | "s" => out.push_str(&format!("{{\\{}{}}}", name, if closing { 0 } else { 1 })),
            "font" if closing => out.push_str("{\\c}"),
            n if n.starts_with("font") && !closing => {
                if let Some(c) = font_colour(&tag) {
                    out.push_str(&format!("{{\\c{}&}}", c));
                }
            }
            _ => {}
        }
    }
    out.push_str(rest);
    out.lines().map(str::trim_end).collect::<Vec<_>>().join("\\N")
}

/// `<font color="#rrggbb">` → `&HBBGGRR`.
fn font_colour(tag: &str) -> Option<String> {
    let k = tag.find("color")?;
    let v: String = tag[k + 5..].chars().skip_while(|c| *c == '=' || *c == '"' || *c == '\'' || c.is_whitespace() || *c == '#')
        .take_while(|c| c.is_ascii_hexdigit()).collect();
    (v.len() == 6).then(|| format!("&H{}{}{}", &v[4..6], &v[2..4], &v[0..2]).to_uppercase())
}

fn num(v: f64) -> String {
    if v.fract() == 0.0 { format!("{}", v as i64) } else { format!("{:.2}", v).trim_end_matches('0').trim_end_matches('.').to_string() }
}

/// Ligne `Style: Default,…` (format V4+) d'un `SubtitleStyle`.
pub fn style_line(s: &SubtitleStyle) -> String {
    let font = s.font.replace(',', " ");
    let font = if font.trim().is_empty() { "Arial".to_string() } else { font.trim().to_string() };
    let flag = |b: bool| if b { "-1" } else { "0" };
    let align = if (1..=9).contains(&s.alignment) { s.alignment } else { 2 };
    format!(
        "Style: Default,{},{},{},&H000000FF,{},{},{},{},0,0,100,100,0,0,{},{},{},{},60,60,{},1",
        font, num(s.size.clamp(4.0, 400.0)), s.primary_colour, s.outline_colour,
        if s.opaque_box { &s.outline_colour } else { "&H80000000" },
        flag(s.bold), flag(s.italic),
        if s.opaque_box { 3 } else { 1 }, num(s.outline.clamp(0.0, 40.0)), num(if s.opaque_box { 0.0 } else { s.shadow.clamp(0.0, 40.0) }),
        align, num(s.margin_v.clamp(0.0, 1000.0)),
    )
}

/// SRT → ASS complet (1080p) avec le style `Default`. Les blocs illisibles sont ignorés.
pub fn srt_to_styled_ass(srt: &str, style: &SubtitleStyle) -> String {
    let mut out = String::from(
        "[Script Info]\nTitle: RenCodeX\nScriptType: v4.00+\nWrapStyle: 0\nScaledBorderAndShadow: yes\nPlayResX: 1920\nPlayResY: 1080\nYCbCr Matrix: None\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n",
    );
    out.push_str(&style_line(style));
    out.push_str("\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n");

    let text = srt.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        let Some((a, b)) = lines[i].split_once("-->") else { i += 1; continue };
        let (Some(start), Some(end)) = (srt_time(a), srt_time(b.split_whitespace().next().unwrap_or(""))) else { i += 1; continue };
        i += 1;
        let mut body: Vec<&str> = Vec::new();
        while i < lines.len() && !lines[i].trim().is_empty() {
            // Bloc suivant collé sans ligne vide : numéro puis minutage.
            if lines[i].contains("-->") { break; }
            if i + 1 < lines.len() && lines[i].trim().chars().all(|c| c.is_ascii_digit()) && lines[i + 1].contains("-->") { break; }
            body.push(lines[i]);
            i += 1;
        }
        let t = srt_text_to_ass(&body.join("\n"));
        if !t.trim().is_empty() {
            out.push_str(&format!("Dialogue: 0,{},{},Default,,0,0,0,,{}\n", ass_time(start), ass_time(end.max(start)), t));
        }
    }
    out
}

/// Dossier temporaire du job (nom dérivé de `job_id`).
fn job_dir(job: &EncodeJob) -> PathBuf {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (&job.job_id, &job.input_path).hash(&mut h);
    std::env::temp_dir().join("rencodex-styled-subs").join(format!("{:016x}", h.finish()))
}

/// Prépare les pistes stylées d'un job. `None` = rien à styler (job inchangé). Les erreurs par piste sont renvoyées
/// en avertissements : la piste concernée reste telle quelle.
pub async fn prepare(job: &EncodeJob) -> (StyledFiles, Option<EncodeJob>, Vec<String>) {
    let mut warnings = Vec::new();
    let Some(style) = job.subtitle_style.as_ref().filter(|s| s.enabled) else {
        return (StyledFiles(None), None, warnings);
    };
    if job.container == "mp4" {
        return (StyledFiles(None), None, warnings);
    }
    let internal = crate::services::media::styleable_internal_subs(job);
    let externals: Vec<usize> = job.external_subs.iter().enumerate()
        .filter(|(_, e)| e.codec != "ass" && !e.path.to_lowercase().ends_with(".ass") && !e.path.to_lowercase().ends_with(".ssa"))
        .map(|(i, _)| i)
        .collect();
    if internal.is_empty() && externals.is_empty() {
        return (StyledFiles(None), None, warnings);
    }
    let dir = job_dir(job);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        warnings.push(format!("Style des sous-titres non appliqué (dossier temporaire : {e})."));
        return (StyledFiles(None), None, warnings);
    }
    let guard = StyledFiles(Some(dir.clone()));
    let mut out = job.clone();

    for (index, rank) in internal {
        let srt = match crate::commands::files::extract_embedded_subtitle(job.input_path.clone(), rank as u32, None).await {
            Ok(p) => std::fs::read(&p).map_err(|e| e.to_string()),
            Err(e) => Err(e),
        };
        match srt {
            Ok(bytes) => {
                let path = dir.join(format!("int-{index}.ass"));
                match std::fs::write(&path, srt_to_styled_ass(&decode_subtitle(&bytes), style)) {
                    Ok(()) => { out.styled_subs.insert(index.to_string(), path.to_string_lossy().to_string()); }
                    Err(e) => warnings.push(format!("Piste de sous-titres {index} : style non appliqué ({e}).")),
                }
            }
            Err(e) => warnings.push(format!("Piste de sous-titres {index} : style non appliqué ({e}).")),
        }
    }
    for i in externals {
        let ext = &job.external_subs[i];
        let res = std::fs::read(&ext.path).map_err(|e| e.to_string()).and_then(|bytes| {
            let path = dir.join(format!("ext-{i}.ass"));
            std::fs::write(&path, srt_to_styled_ass(&decode_subtitle(&bytes), style)).map_err(|e| e.to_string()).map(|_| path)
        });
        match res {
            Ok(path) => {
                out.external_subs[i].path = path.to_string_lossy().to_string();
                out.external_subs[i].codec = "ass".into();
            }
            Err(e) => warnings.push(format!("Sous-titre externe « {} » : style non appliqué ({e}).", crate::utils::filename_of(&ext.path))),
        }
    }
    (guard, Some(out), warnings)
}
