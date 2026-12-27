//! Forme d'onde des pistes audio pour la frise du Studio (calage des sous-titres et de l'audio).
//!
//! # Principe
//! Le coût est surtout la LECTURE du fichier (un film de 6 Go sur disque dur : ~45 s). On lit donc le fichier une
//! seule fois pour TOUTES ses pistes audio : chacune est ramenée en mono 8 kHz, puis fusionnée en un flux PCM 16 bits
//! à N canaux sur stdout (canal i = piste i) :
//!
//! ```text
//! ffmpeg … -i <src> -filter_complex "[0:a:0]aresample=8000,aformat=sample_fmts=s16:channel_layouts=mono[a0];…;
//!        [a0][a1]amerge=inputs=2[out]" -map "[out]" -f s16le -
//! ```
//!
//! On garde le pic (valeur absolue) de chaque tranche de 10 ms, ramené sur 0..=255 : 100 octets par seconde et par
//! piste. Les pics sont publiés au fil du calcul (la frise se remplit de gauche à droite), puis mis en cache sur
//! disque, piste par piste (clé : chemin, taille, date, piste) : la deuxième ouverture est immédiate.
//!
//! `build_args`, `MultiPeaks` et `cache_file` sont purs (testés) ; `run_pass` lance ffmpeg.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use tokio::io::AsyncReadExt;
use tokio_util::sync::CancellationToken;

/// Fréquence de décodage (Hz) : assez pour voir la parole, très léger à décoder.
pub const SAMPLE_RATE: u32 = 8_000;
/// Pics par seconde dans le résultat (une tranche = 10 ms).
pub const PEAKS_PER_SEC: u32 = 100;
const SAMPLES_PER_PEAK: u32 = SAMPLE_RATE / PEAKS_PER_SEC;
/// Version du format en cache : à incrémenter si le calcul change.
const CACHE_VERSION: u32 = 1;

/// Commande ffmpeg : pistes audio de rangs `ranks` (parmi les pistes audio, base 0), en PCM à `ranks.len()` canaux.
pub fn build_args(src: &str, ranks: &[u32]) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-nostdin", "-nostats", "-v", "error", "-i", src, "-vn", "-sn", "-dn"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    let chain = |r: u32, i: usize| format!("[0:a:{r}]aresample={SAMPLE_RATE},aformat=sample_fmts=s16:channel_layouts=mono[a{i}]");
    let mut graph: Vec<String> = ranks.iter().enumerate().map(|(i, &r)| chain(r, i)).collect();
    if ranks.len() > 1 {
        let ins: String = (0..ranks.len()).map(|i| format!("[a{i}]")).collect();
        graph.push(format!("{ins}amerge=inputs={}[out]", ranks.len()));
    } else {
        // Une seule piste : la chaîne sort directement en [out].
        graph[0] = graph[0].replace("[a0]", "[out]");
    }
    args.extend(["-filter_complex".into(), graph.join(";"), "-map".into(), "[out]".into(), "-f".into(), "s16le".into(), "-".into()]);
    args
}

/// Commande ffmpeg d'une FENÊTRE d'une seule piste : `-ss` / `-t` avant `-i`, seule cette partie du fichier est lue.
pub fn build_window_args(src: &str, rank: u32, start_ms: u64, duration_ms: u64) -> Vec<String> {
    let secs = |ms: u64| format!("{}.{:03}", ms / 1000, ms % 1000);
    let mut args = build_args(src, &[rank]);
    let at = args.iter().position(|a| a == "-i").unwrap_or(0);
    args.splice(at..at, ["-ss".to_string(), secs(start_ms), "-t".to_string(), secs(duration_ms)]);
    args
}

/// Réduit un flux PCM s16le à `n` canaux entrelacés en pics 0..=255 par canal (un par tranche de 10 ms).
#[derive(Debug)]
pub struct MultiPeaks {
    n: usize,
    peaks: Vec<Vec<u8>>,
    cur_max: Vec<u16>,
    count: u32,
    chan: usize,
    /// Octet impair resté en attente entre deux lectures.
    carry: Option<u8>,
}

impl MultiPeaks {
    pub fn new(n: usize) -> Self {
        let n = n.max(1);
        Self { n, peaks: vec![Vec::new(); n], cur_max: vec![0; n], count: 0, chan: 0, carry: None }
    }

    pub fn push_bytes(&mut self, bytes: &[u8]) {
        let mut i = 0;
        if let Some(lo) = self.carry.take() {
            match bytes.first() {
                Some(&hi) => { self.push_sample(i16::from_le_bytes([lo, hi])); i = 1; }
                None => { self.carry = Some(lo); return; }
            }
        }
        while i + 1 < bytes.len() {
            self.push_sample(i16::from_le_bytes([bytes[i], bytes[i + 1]]));
            i += 2;
        }
        if i < bytes.len() {
            self.carry = Some(bytes[i]);
        }
    }

    fn push_sample(&mut self, s: i16) {
        let c = self.chan;
        self.cur_max[c] = self.cur_max[c].max(s.unsigned_abs());
        self.chan += 1;
        if self.chan == self.n {
            self.chan = 0;
            self.count += 1;
            if self.count == SAMPLES_PER_PEAK {
                self.flush();
            }
        }
    }

    fn flush(&mut self) {
        for c in 0..self.n {
            // 32768 → 255 (arrondi bas) ; `unsigned_abs(i16::MIN)` = 32768.
            self.peaks[c].push(((self.cur_max[c] as u32 * 255) / 32_768) as u8);
            self.cur_max[c] = 0;
        }
        self.count = 0;
    }

    /// Pics déjà calculés du canal `c` (tranche en cours exclue).
    pub fn channel(&self, c: usize) -> &[u8] {
        &self.peaks[c]
    }

    /// Termine (dernière tranche partielle comprise) et rend les pics de chaque canal.
    pub fn finish(mut self) -> Vec<Vec<u8>> {
        if self.count > 0 {
            self.flush();
        }
        self.peaks
    }
}

pub fn cache_root() -> PathBuf {
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join("RenCodeX").join("waveform_cache")
}

/// Fichier de cache d'une piste (même clé que le proxy de lecture, plus la version du format).
pub fn cache_file(root: &Path, key: &str) -> PathBuf {
    root.join(format!("{key}-v{CACHE_VERSION}.peaks"))
}

/// Pics en cache de la piste `rank` du fichier, s'il y en a.
pub async fn cached_peaks(src: &Path, rank: u32) -> Option<Vec<u8>> {
    let file = cache_file(&cache_root(), &super::proxy::cache_key(src, rank));
    tokio::fs::read(&file).await.ok().filter(|b| !b.is_empty())
}

#[derive(Debug)]
pub enum WaveformError {
    NotFound,
    Spawn(String),
    Read(String),
    Ffmpeg(String),
    Cancelled,
}

impl std::fmt::Display for WaveformError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound => write!(f, "Fichier introuvable."),
            Self::Spawn(e) => write!(f, "Impossible de lancer ffmpeg : {e}"),
            Self::Read(e) => write!(f, "Lecture de l'audio impossible : {e}"),
            Self::Ffmpeg(e) => write!(f, "ffmpeg a échoué : {e}"),
            Self::Cancelled => write!(f, "Calcul annulé."),
        }
    }
}

/// Priorité Windows du parcours complet : il ne doit gêner ni la lecture ni le reste du PC.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Priority {
    /// Studio ouvert : juste sous la normale, l'aperçu vidéo passe devant.
    BelowNormal,
    /// Préparation à l'avance : seulement quand le processeur n'a rien d'autre à faire.
    Idle,
}

/// Une passe ffmpeg sur les pistes `ranks` : `on_progress` reçoit l'accumulateur après chaque lecture (pics partiels),
/// le résultat est mis en cache piste par piste. Annulable par `token` (ffmpeg est tué).
pub async fn run_pass(
    ffmpeg: &str,
    src: &Path,
    ranks: &[u32],
    priority: Priority,
    token: CancellationToken,
    mut on_progress: impl FnMut(&MultiPeaks),
) -> Result<Vec<Vec<u8>>, WaveformError> {
    if !src.is_file() {
        return Err(WaveformError::NotFound);
    }
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(build_args(&src.to_string_lossy(), ranks))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // CREATE_NO_WINDOW, plus la classe de priorité.
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000 | match priority { Priority::BelowNormal => 0x4000, Priority::Idle => 0x40 });
    #[cfg(not(target_os = "windows"))]
    let _ = priority;
    let mut child = cmd.spawn().map_err(|e| WaveformError::Spawn(e.to_string()))?;

    let mut stderr = child.stderr.take();
    let err_task = tokio::spawn(async move {
        let mut s = String::new();
        if let Some(e) = stderr.as_mut() {
            let _ = e.read_to_string(&mut s).await;
        }
        s
    });

    let mut stdout = child.stdout.take().ok_or_else(|| WaveformError::Read("stdout absent".into()))?;
    let mut acc = MultiPeaks::new(ranks.len());
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = tokio::select! {
            _ = token.cancelled() => {
                let _ = child.kill().await;
                return Err(WaveformError::Cancelled);
            }
            r = stdout.read(&mut buf) => r.map_err(|e| WaveformError::Read(e.to_string()))?,
        };
        if n == 0 {
            break;
        }
        acc.push_bytes(&buf[..n]);
        on_progress(&acc);
    }
    let status = child.wait().await.map_err(|e| WaveformError::Read(e.to_string()))?;
    let err = err_task.await.unwrap_or_default();
    let peaks = acc.finish();
    if !status.success() || peaks.iter().all(|p| p.is_empty()) {
        let tail: String = err.lines().rev().take(3).collect::<Vec<_>>().join(" / ");
        return Err(WaveformError::Ffmpeg(if tail.is_empty() { "aucune donnée audio".into() } else { tail }));
    }

    let root = cache_root();
    if tokio::fs::create_dir_all(&root).await.is_ok() {
        for (i, &r) in ranks.iter().enumerate() {
            let file = cache_file(&root, &super::proxy::cache_key(src, r));
            let _ = tokio::fs::write(&file, &peaks[i]).await;
        }
    }
    Ok(peaks)
}

/// Pics d'une fenêtre d'une piste, sans cache : la frise montre l'onde autour de la tête de lecture sans attendre que
/// la passe complète (`run_pass`) y arrive.
pub async fn window_peaks(ffmpeg: &str, src: &Path, rank: u32, start_ms: u64, duration_ms: u64) -> Result<Vec<u8>, WaveformError> {
    if !src.is_file() {
        return Err(WaveformError::NotFound);
    }
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(build_window_args(&src.to_string_lossy(), rank, start_ms, duration_ms)).stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let out = cmd.output().await.map_err(|e| WaveformError::Spawn(e.to_string()))?;
    if !out.status.success() {
        return Err(WaveformError::Ffmpeg(String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("").to_string()));
    }
    let mut acc = MultiPeaks::new(1);
    acc.push_bytes(&out.stdout);
    Ok(acc.finish().swap_remove(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pcm(samples: &[i16]) -> Vec<u8> {
        samples.iter().flat_map(|s| s.to_le_bytes()).collect()
    }

    #[test]
    fn single_track_graph_outputs_directly() {
        let a = build_args("C:\\v\\a.mkv", &[2]);
        let g = &a[a.iter().position(|x| x == "-filter_complex").unwrap() + 1];
        assert_eq!(g, "[0:a:2]aresample=8000,aformat=sample_fmts=s16:channel_layouts=mono[out]");
        assert_eq!(a.last().map(String::as_str), Some("-"));
    }

    #[test]
    fn window_seeks_before_the_input() {
        let a = build_window_args("x.mkv", 1, 61_500, 40_000);
        let i = a.iter().position(|x| x == "-i").unwrap();
        assert_eq!(a[i - 4..i], ["-ss", "61.500", "-t", "40.000"]);
        assert!(a.iter().any(|x| x.starts_with("[0:a:1]") && x.ends_with("[out]")));
    }

    #[test]
    fn multi_track_graph_merges() {
        let a = build_args("x.mkv", &[0, 1, 2]);
        let g = &a[a.iter().position(|x| x == "-filter_complex").unwrap() + 1];
        assert!(g.ends_with("[a0][a1][a2]amerge=inputs=3[out]"), "{g}");
        assert!(g.contains("[0:a:1]aresample=8000"));
    }

    #[test]
    fn one_peak_per_slice_with_partial_tail() {
        let mut s = vec![0i16; SAMPLES_PER_PEAK as usize];
        s[3] = -32768;
        s.extend(std::iter::repeat_n(16384, 10));
        let mut acc = MultiPeaks::new(1);
        acc.push_bytes(&pcm(&s));
        assert_eq!(acc.finish(), vec![vec![255, 127]]);
    }

    #[test]
    fn interleaved_channels_and_odd_split() {
        // 2 canaux : canal 0 à 1000, canal 1 à -32768, une tranche complète.
        let mut s = Vec::new();
        for _ in 0..SAMPLES_PER_PEAK { s.push(1000); s.push(-32768); }
        let bytes = pcm(&s);
        let mut acc = MultiPeaks::new(2);
        acc.push_bytes(&bytes[..3]);
        acc.push_bytes(&bytes[3..]);
        assert_eq!(acc.channel(1), &[255]);
        assert_eq!(acc.finish(), vec![vec![((1000u32 * 255) / 32768) as u8], vec![255]]);
    }

    #[test]
    fn cache_file_carries_the_version() {
        let f = cache_file(Path::new("C:\\c"), "abc");
        assert!(f.to_string_lossy().ends_with("abc-v1.peaks"));
    }
}
