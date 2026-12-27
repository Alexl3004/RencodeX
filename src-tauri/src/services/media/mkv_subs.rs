//! Lecture DIRECTE d'une piste de sous-titres texte dans un MKV, par son index (`Cues`).
//!
//! # Pourquoi
//! `ffmpeg -i film.mkv -map 0:s:0` lit le fichier entier pour en tirer quelques dizaines de Ko de texte : ~25 s pour un
//! film de 6 Go. L'index du MKV donne la position exacte de chaque réplique : on ne lit que ces blocs (< 1 s).
//!
//! # Prudence
//! Le résultat doit être le même que celui de ffmpeg. Au moindre doute on rend `None` et l'appelant garde ffmpeg :
//! pas d'index ou positions relatives absentes, piste chiffrée, bloc inattendu, codec non texte, et surtout index dont
//! rien ne prouve qu'il est COMPLET. Preuve acceptée : le nombre de répliques annoncé par le fichier
//! (`NUMBER_OF_FRAMES`, écrit par mkvmerge), ou un fichier écrit par ffmpeg (il indexe chaque réplique).

use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

/// Début du fichier lu d'un coup : en-tête, `SeekHead`, `Info` et `Tracks` y tiennent presque toujours.
const HEAD_BYTES: usize = 512 * 1024;
/// Taille maximale acceptée pour un élément lu en mémoire (index, étiquettes, réplique).
const MAX_ELEMENT: u64 = 64 * 1024 * 1024;
/// Première lecture d'un bloc : une réplique y tient presque toujours en entier.
const BLOCK_BYTES: usize = 2048;
const READERS: usize = 8;

mod id {
    pub const SEGMENT: u32 = 0x1853_8067;
    pub const SEEK_HEAD: u32 = 0x114D_9B74;
    pub const SEEK: u32 = 0x4DBB;
    pub const SEEK_ID: u32 = 0x53AB;
    pub const SEEK_POSITION: u32 = 0x53AC;
    pub const INFO: u32 = 0x1549_A966;
    pub const TIMESTAMP_SCALE: u32 = 0x2A_D7B1;
    pub const MUXING_APP: u32 = 0x4D80;
    pub const TRACKS: u32 = 0x1654_AE6B;
    pub const TRACK_ENTRY: u32 = 0xAE;
    pub const TRACK_NUMBER: u32 = 0xD7;
    pub const TRACK_UID: u32 = 0x73C5;
    pub const TRACK_TYPE: u32 = 0x83;
    pub const CODEC_ID: u32 = 0x86;
    pub const CODEC_PRIVATE: u32 = 0x63A2;
    pub const CONTENT_ENCODINGS: u32 = 0x6D80;
    pub const CONTENT_ENCODING: u32 = 0x6240;
    pub const ENCODING_SCOPE: u32 = 0x5032;
    pub const ENCODING_TYPE: u32 = 0x5033;
    pub const COMPRESSION: u32 = 0x5034;
    pub const COMP_ALGO: u32 = 0x4254;
    pub const COMP_SETTINGS: u32 = 0x4255;
    pub const CUES: u32 = 0x1C53_BB6B;
    pub const CUE_POINT: u32 = 0xBB;
    pub const CUE_TIME: u32 = 0xB3;
    pub const CUE_TRACK_POSITIONS: u32 = 0xB7;
    pub const CUE_TRACK: u32 = 0xF7;
    pub const CUE_CLUSTER: u32 = 0xF1;
    pub const CUE_RELATIVE: u32 = 0xF0;
    pub const CLUSTER: u32 = 0x1F43_B675;
    pub const BLOCK_GROUP: u32 = 0xA0;
    pub const BLOCK: u32 = 0xA1;
    pub const SIMPLE_BLOCK: u32 = 0xA3;
    pub const BLOCK_DURATION: u32 = 0x9B;
    pub const TAGS: u32 = 0x1254_C367;
    pub const TAG: u32 = 0x7373;
    pub const TARGETS: u32 = 0x63C0;
    pub const TAG_TRACK_UID: u32 = 0x63C5;
    pub const SIMPLE_TAG: u32 = 0x67C8;
    pub const TAG_NAME: u32 = 0x45A3;
    pub const TAG_STRING: u32 = 0x4487;
}

const TRACK_TYPE_SUBTITLE: u64 = 0x11;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextFormat {
    Ass,
    Srt,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Cue {
    start_ms: i64,
    duration_ms: i64,
    data: Vec<u8>,
}

/// Piste lue : fichier de sous-titre complet (`.ass` ou `.srt`), prêt à être écrit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SubtitleText {
    pub format: TextFormat,
    pub bytes: Vec<u8>,
}

// ── EBML ────────────────────────────────────────────────────────────────────

/// Identifiant d'élément (marqueur de longueur conservé) et sa longueur en octets.
fn read_id(b: &[u8]) -> Option<(u32, usize)> {
    let n = b.first()?.leading_zeros() as usize + 1;
    if n > 4 || b.len() < n {
        return None;
    }
    Some((b[..n].iter().fold(0u32, |v, &x| (v << 8) | x as u32), n))
}

/// Entier à longueur variable (taille, numéro de piste) ; valeur `None` = taille inconnue.
fn read_vint(b: &[u8]) -> Option<(Option<u64>, usize)> {
    let n = b.first()?.leading_zeros() as usize + 1;
    if n > 8 || b.len() < n {
        return None;
    }
    let raw = b[..n].iter().fold(0u64, |v, &x| (v << 8) | x as u64);
    let mask = (1u64 << (7 * n)) - 1;
    let v = raw & mask;
    Some((if v == mask { None } else { Some(v) }, n))
}

/// En-tête d'élément : identifiant, taille, longueur de l'en-tête.
fn read_header(b: &[u8]) -> Option<(u32, Option<u64>, usize)> {
    let (id, n) = read_id(b)?;
    let (size, m) = read_vint(&b[n..])?;
    Some((id, size, n + m))
}

/// Éléments enfants entièrement présents dans `b` (s'arrête au premier incomplet ou de taille inconnue).
fn children(b: &[u8]) -> impl Iterator<Item = (u32, &[u8])> {
    let mut pos = 0usize;
    std::iter::from_fn(move || {
        let (id, size, h) = read_header(b.get(pos..)?)?;
        let start = pos + h;
        let end = start.checked_add(usize::try_from(size?).ok()?)?;
        let data = b.get(start..end)?;
        pos = end;
        Some((id, data))
    })
}

fn child(b: &[u8], want: u32) -> Option<&[u8]> {
    children(b).find(|(i, _)| *i == want).map(|(_, d)| d)
}

fn uint(b: &[u8]) -> u64 {
    b.iter().fold(0u64, |v, &x| (v << 8) | x as u64)
}

fn text(b: &[u8]) -> String {
    String::from_utf8_lossy(b).trim_end_matches('\0').to_string()
}

// ── Accès au fichier ────────────────────────────────────────────────────────

/// Lecture à une position, sans déplacer de curseur (utilisable depuis plusieurs fils).
fn read_at(f: &File, buf: &mut [u8], at: u64) -> io::Result<usize> {
    #[cfg(windows)]
    let once = |b: &mut [u8], o: u64| std::os::windows::fs::FileExt::seek_read(f, b, o);
    #[cfg(unix)]
    let once = |b: &mut [u8], o: u64| std::os::unix::fs::FileExt::read_at(f, b, o);
    let mut done = 0;
    while done < buf.len() {
        match once(&mut buf[done..], at + done as u64)? {
            0 => break,
            n => done += n,
        }
    }
    Ok(done)
}

fn read_vec(f: &File, at: u64, len: usize) -> Option<Vec<u8>> {
    let mut b = vec![0u8; len];
    let n = read_at(f, &mut b, at).ok()?;
    b.truncate(n);
    Some(b)
}

/// Contenu de l'élément `want` placé à `at`.
fn read_element(f: &File, at: u64, want: u32) -> Option<Vec<u8>> {
    let head = read_vec(f, at, 16)?;
    let (id, size, h) = read_header(&head)?;
    let size = size.filter(|s| *s <= MAX_ELEMENT)?;
    if id != want {
        return None;
    }
    let data = read_vec(f, at + h as u64, size as usize)?;
    (data.len() as u64 == size).then_some(data)
}

// ── Piste ───────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq)]
enum Compression {
    None,
    Zlib,
    /// Octets communs retirés du début de chaque bloc.
    Prefix(Vec<u8>),
}

struct Track {
    number: u64,
    uid: u64,
    format: TextFormat,
    private: Vec<u8>,
    compression: Compression,
}

fn inflate(b: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    flate2::read::ZlibDecoder::new(b).take(MAX_ELEMENT).read_to_end(&mut out).ok()?;
    Some(out)
}

fn unpack(c: &Compression, b: &[u8]) -> Option<Vec<u8>> {
    match c {
        Compression::None => Some(b.to_vec()),
        Compression::Zlib => inflate(b),
        Compression::Prefix(p) => Some([p.as_slice(), b].concat()),
    }
}

/// Piste de sous-titres de rang `rank` (ordre du fichier, comme `-map 0:s:N`), si elle est en texte et lisible.
fn parse_track(tracks: &[u8], rank: usize) -> Option<Track> {
    let entry = children(tracks)
        .filter(|(i, _)| *i == id::TRACK_ENTRY)
        .map(|(_, e)| e)
        .filter(|e| child(e, id::TRACK_TYPE).map(uint) == Some(TRACK_TYPE_SUBTITLE))
        .nth(rank)?;
    let format = match text(child(entry, id::CODEC_ID)?).as_str() {
        "S_TEXT/ASS" | "S_TEXT/SSA" => TextFormat::Ass,
        "S_TEXT/UTF8" | "S_TEXT/ASCII" => TextFormat::Srt,
        _ => return None,
    };
    let mut compression = Compression::None;
    let mut private = child(entry, id::CODEC_PRIVATE).unwrap_or_default().to_vec();
    if let Some(encs) = child(entry, id::CONTENT_ENCODINGS) {
        let list: Vec<&[u8]> = children(encs).filter(|(i, _)| *i == id::CONTENT_ENCODING).map(|(_, d)| d).collect();
        let [enc] = list[..] else { return None };
        // Type 0 = compression ; 1 = chiffrement (illisible ici).
        if child(enc, id::ENCODING_TYPE).map_or(0, uint) != 0 {
            return None;
        }
        let comp = child(enc, id::COMPRESSION).unwrap_or_default();
        let method = match child(comp, id::COMP_ALGO).map_or(0, uint) {
            0 => Compression::Zlib,
            3 => Compression::Prefix(child(comp, id::COMP_SETTINGS).unwrap_or_default().to_vec()),
            _ => return None,
        };
        let scope = child(enc, id::ENCODING_SCOPE).map_or(1, uint);
        if scope & 2 != 0 {
            private = unpack(&method, &private)?;
        }
        if scope & 1 != 0 {
            compression = method;
        }
    }
    Some(Track { number: uint(child(entry, id::TRACK_NUMBER)?), uid: child(entry, id::TRACK_UID).map_or(0, uint), format, private, compression })
}

/// Nombre de répliques annoncé pour la piste (`NUMBER_OF_FRAMES`, parfois suffixé par la langue).
fn announced_count(tags: &[u8], uid: u64) -> Option<usize> {
    children(tags)
        .filter(|(i, _)| *i == id::TAG)
        .filter(|(_, t)| child(t, id::TARGETS).and_then(|g| child(g, id::TAG_TRACK_UID)).map(uint) == Some(uid))
        .flat_map(|(_, t)| children(t).filter(|(i, _)| *i == id::SIMPLE_TAG))
        .find(|(_, s)| child(s, id::TAG_NAME).is_some_and(|n| text(n).starts_with("NUMBER_OF_FRAMES")))
        .and_then(|(_, s)| text(child(s, id::TAG_STRING)?).trim().parse().ok())
}

/// Emplacement d'une réplique : temps (en unités du fichier), grappe (relative au segment), bloc (relatif à la grappe).
#[derive(Debug, Clone, Copy)]
struct Spot {
    time: u64,
    cluster: u64,
    relative: u64,
}

fn spots(cues: &[u8], track: u64) -> Option<Vec<Spot>> {
    let mut out = Vec::new();
    for (_, point) in children(cues).filter(|(i, _)| *i == id::CUE_POINT) {
        let time = uint(child(point, id::CUE_TIME)?);
        for (_, p) in children(point).filter(|(i, _)| *i == id::CUE_TRACK_POSITIONS) {
            if child(p, id::CUE_TRACK).map(uint) != Some(track) {
                continue;
            }
            out.push(Spot { time, cluster: uint(child(p, id::CUE_CLUSTER)?), relative: uint(child(p, id::CUE_RELATIVE)?) });
        }
    }
    Some(out)
}

/// Lit une réplique. `None` = pas ce qu'on attendait (l'appelant renonce à toute la lecture directe).
fn read_cue(f: &File, seg: u64, spot: &Spot, track: &Track, scale: u64) -> Option<Cue> {
    let head = read_vec(f, seg + spot.cluster, 16)?;
    let (cid, _, ch) = read_header(&head)?;
    if cid != id::CLUSTER {
        return None;
    }
    let at = seg + spot.cluster + ch as u64 + spot.relative;
    let mut b = read_vec(f, at, BLOCK_BYTES)?;
    let (bid, size, h) = read_header(&b)?;
    if bid != id::BLOCK_GROUP && bid != id::SIMPLE_BLOCK {
        return None;
    }
    let end = h + usize::try_from(size.filter(|s| *s <= MAX_ELEMENT)?).ok()?;
    if b.len() < end {
        b = read_vec(f, at, end)?;
    }
    let body = b.get(h..end)?;
    // Réplique de durée nulle (certains fichiers écrits par ffmpeg) : durée absente, parfois un `SimpleBlock`.
    let (block, duration) = if bid == id::SIMPLE_BLOCK {
        (body, 0)
    } else {
        (child(body, id::BLOCK)?, child(body, id::BLOCK_DURATION).map_or(0, uint))
    };
    let (num, n) = read_vint(block)?;
    // Numéro de piste, puis temps relatif (2 octets) et drapeaux : pas de blocs multiples (« lacing »).
    if num != Some(track.number) || block.get(n + 2)? & 0x06 != 0 {
        return None;
    }
    let ms = |v: u64| i64::try_from((v as u128 * scale as u128 + 500_000) / 1_000_000).ok();
    Some(Cue {
        start_ms: ms(spot.time)?,
        duration_ms: ms(duration)?,
        data: unpack(&track.compression, block.get(n + 3..)?)?,
    })
}

// ── Mise en forme (identique à celle de ffmpeg) ─────────────────────────────

/// ms → centièmes, arrondi au plus proche.
fn centis(ms: i64) -> i64 {
    (ms.max(0) + 5) / 10
}

fn ass_time(cs: i64) -> String {
    format!("{}:{:02}:{:02}.{:02}", cs / 360_000, cs / 6000 % 60, cs / 100 % 60, cs % 100)
}

fn srt_time(ms: i64) -> String {
    let ms = ms.max(0);
    format!("{:02}:{:02}:{:02},{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
}

/// Un bloc ASS contient « ordre,couche,style,…,texte » : l'ordre d'origine trie, les temps viennent du conteneur.
fn build_ass(private: &[u8], cues: &[Cue]) -> Option<Vec<u8>> {
    let mut lines = Vec::with_capacity(cues.len());
    for c in cues {
        let mut parts = c.data.splitn(3, |&b| b == b',');
        let order: i64 = std::str::from_utf8(parts.next()?).ok()?.trim().parse().ok()?;
        let layer = std::str::from_utf8(parts.next()?).ok()?;
        let rest = parts.next()?;
        let start = centis(c.start_ms);
        let end = start + centis(c.duration_ms);
        let mut l = format!("Dialogue: {},{},{},", layer, ass_time(start), ass_time(end)).into_bytes();
        let trimmed = rest.iter().rposition(|b| !matches!(b, 0 | b'\r' | b'\n')).map_or(0, |i| i + 1);
        l.extend_from_slice(&rest[..trimmed]);
        l.extend_from_slice(b"\r\n");
        lines.push((order, l));
    }
    lines.sort_by_key(|(o, _)| *o);
    let head = private.iter().rposition(|b| !matches!(b, 0 | b'\r' | b'\n')).map_or(0, |i| i + 1);
    let mut out = private[..head].to_vec();
    out.extend_from_slice(b"\r\n");
    if !private.windows(8).any(|w| w.eq_ignore_ascii_case(b"[events]")) {
        out.extend_from_slice(b"\r\n[Events]\r\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\r\n");
    }
    for (_, l) in lines {
        out.extend_from_slice(&l);
    }
    Some(out)
}

fn build_srt(cues: &[Cue]) -> Vec<u8> {
    let mut out = Vec::new();
    for (i, c) in cues.iter().enumerate() {
        out.extend_from_slice(format!("{}\n{} --> {}\n", i + 1, srt_time(c.start_ms), srt_time(c.start_ms + c.duration_ms)).as_bytes());
        out.extend(c.data.iter().filter(|b| !matches!(b, 0 | b'\r')));
        out.extend_from_slice(b"\n\n");
    }
    out
}

/// Relève les emplacements d'un `SeekHead` (relatifs au segment) ; le premier annoncé l'emporte.
fn note_places(seek_head: &[u8], places: &mut HashMap<u32, u64>) {
    for (_, s) in children(seek_head).filter(|(i, _)| *i == id::SEEK) {
        if let (Some(i), Some(p)) = (child(s, id::SEEK_ID), child(s, id::SEEK_POSITION)) {
            places.entry(uint(i) as u32).or_insert(uint(p));
        }
    }
}

/// Lit la piste de sous-titres de rang `rank` par l'index du MKV. `start_offset_ms` : début du fichier selon ffprobe
/// (`format.start_time`), retranché comme le fait ffmpeg. `None` : lecture directe impossible ou non garantie.
pub fn read_track(path: &Path, rank: usize, start_offset_ms: i64) -> Option<SubtitleText> {
    let f = File::open(path).ok()?;
    let head = read_vec(&f, 0, HEAD_BYTES)?;
    // En-tête EBML, puis segment.
    let (_, ebml, h) = read_header(&head)?;
    let seg_at = h + usize::try_from(ebml?).ok()?;
    let (sid, _, sh) = read_header(head.get(seg_at..)?)?;
    if sid != id::SEGMENT {
        return None;
    }
    let seg = (seg_at + sh) as u64;
    let top = &head[seg_at + sh..];

    // Emplacements annoncés par le(s) `SeekHead`.
    let mut places: HashMap<u32, u64> = HashMap::new();
    for (_, sk) in children(top).filter(|(i, _)| *i == id::SEEK_HEAD) {
        note_places(sk, &mut places);
    }
    if let Some(second) = places.get(&id::SEEK_HEAD).copied() {
        if let Some(sk) = read_element(&f, seg + second, id::SEEK_HEAD) {
            note_places(&sk, &mut places);
        }
    }
    let element = |want: u32| -> Option<Vec<u8>> {
        child(top, want).map(<[u8]>::to_vec).or_else(|| read_element(&f, seg + places.get(&want)?, want))
    };

    let track = parse_track(&element(id::TRACKS)?, rank)?;
    let info = element(id::INFO)?;
    let scale = child(&info, id::TIMESTAMP_SCALE).map_or(1_000_000, uint);
    let by_ffmpeg = child(&info, id::MUXING_APP).is_some_and(|m| text(m).starts_with("Lavf"));
    let mut list = spots(&element(id::CUES)?, track.number)?;
    if list.is_empty() {
        return None;
    }
    if !by_ffmpeg && element(id::TAGS).and_then(|t| announced_count(&t, track.uid)) != Some(list.len()) {
        return None;
    }

    // Lectures dans l'ordre du disque, réparties sur quelques fils.
    list.sort_by_key(|s| (s.cluster, s.relative));
    let part = list.len().div_ceil(READERS).max(1);
    let mut cues: Vec<Cue> = std::thread::scope(|sc| {
        let jobs: Vec<_> = list
            .chunks(part)
            .map(|c| sc.spawn(|| c.iter().map(|s| read_cue(&f, seg, s, &track, scale)).collect::<Option<Vec<_>>>()))
            .collect();
        jobs.into_iter().map(|j| j.join().ok().flatten()).collect::<Option<Vec<_>>>()
    })?
    .concat();
    for c in &mut cues {
        c.start_ms -= start_offset_ms;
    }
    cues.sort_by_key(|c| c.start_ms);
    let bytes = match track.format {
        TextFormat::Ass => build_ass(&track.private, &cues)?,
        TextFormat::Srt => build_srt(&cues),
    };
    Some(SubtitleText { format: track.format, bytes })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// Élément EBML (taille sur 8 octets : toujours valide, quelle que soit la longueur).
    fn el(id: u32, data: &[u8]) -> Vec<u8> {
        let raw = id.to_be_bytes();
        let mut v = raw[raw.iter().position(|b| *b != 0).unwrap_or(3)..].to_vec();
        v.extend_from_slice(&(0x0100_0000_0000_0000u64 | data.len() as u64).to_be_bytes());
        v.extend_from_slice(data);
        v
    }
    fn num(id: u32, v: u64) -> Vec<u8> {
        el(id, &v.to_be_bytes())
    }

    struct Spec<'a> {
        codec: &'a str,
        private: &'a str,
        /// (début ms, durée ms, texte), dans l'ordre du fichier.
        cues: &'a [(u64, u64, &'a str)],
        announced: Option<usize>,
        app: &'a str,
        zlib: bool,
        relative: bool,
    }

    fn mkv(s: &Spec) -> tempfile::NamedTempFile {
        let pack = |b: &[u8]| {
            if !s.zlib { return b.to_vec(); }
            let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
            z.write_all(b).unwrap();
            z.finish().unwrap()
        };
        let mut entry = [num(id::TRACK_NUMBER, 3), num(id::TRACK_UID, 77), num(id::TRACK_TYPE, 0x11), el(id::CODEC_ID, s.codec.as_bytes()), el(id::CODEC_PRIVATE, s.private.as_bytes())].concat();
        if s.zlib {
            entry.extend(el(id::CONTENT_ENCODINGS, &el(id::CONTENT_ENCODING, &el(id::COMPRESSION, &num(id::COMP_ALGO, 0)))));
        }
        let video = el(id::TRACK_ENTRY, &[num(id::TRACK_NUMBER, 1), num(id::TRACK_TYPE, 1)].concat());
        let tracks = el(id::TRACKS, &[video, el(id::TRACK_ENTRY, &entry)].concat());
        let info = el(id::INFO, &[num(id::TIMESTAMP_SCALE, 1_000_000), el(id::MUXING_APP, s.app.as_bytes())].concat());

        // Une grappe unique : un bloc vidéo factice, puis les répliques.
        let mut body = el(id::SIMPLE_BLOCK, &[0x81, 0, 0, 0x80, 1, 2, 3]);
        let mut at = Vec::new();
        for (_, dur, t) in s.cues {
            at.push(body.len() as u64);
            let block = [vec![0x83, 0, 0, 0], pack(t.as_bytes())].concat();
            let mut group = el(id::BLOCK, &block);
            if *dur > 0 { group.extend(num(id::BLOCK_DURATION, *dur)); }
            body.extend(el(id::BLOCK_GROUP, &group));
        }
        let cluster = el(id::CLUSTER, &body);

        let seek = |cues: u64, tags: u64| {
            let one = |i: u32, p: u64| el(id::SEEK, &[el(id::SEEK_ID, &i.to_be_bytes()), num(id::SEEK_POSITION, p)].concat());
            el(id::SEEK_HEAD, &[one(id::CUES, cues), one(id::TAGS, tags)].concat())
        };
        let cluster_at = (seek(0, 0).len() + info.len() + tracks.len()) as u64;
        let cues: Vec<u8> = s.cues.iter().zip(&at).flat_map(|((start, _, _), rel)| {
            let mut p = [num(id::CUE_TRACK, 3), num(id::CUE_CLUSTER, cluster_at)].concat();
            if s.relative { p.extend(num(id::CUE_RELATIVE, *rel)); }
            el(id::CUE_POINT, &[num(id::CUE_TIME, *start), el(id::CUE_TRACK_POSITIONS, &p)].concat())
        }).collect();
        let cues = el(id::CUES, &cues);
        let tags = s.announced.map_or_else(Vec::new, |n| {
            let simple = el(id::SIMPLE_TAG, &[el(id::TAG_NAME, b"NUMBER_OF_FRAMES"), el(id::TAG_STRING, n.to_string().as_bytes())].concat());
            el(id::TAGS, &el(id::TAG, &[el(id::TARGETS, &num(id::TAG_TRACK_UID, 77)), simple].concat()))
        });
        let cues_at = cluster_at + cluster.len() as u64;
        let seg = [seek(cues_at, cues_at + cues.len() as u64), info, tracks, cluster, cues, tags].concat();
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&el(0x1A45_DFA3, &[0u8; 4])).unwrap();
        f.write_all(&el(id::SEGMENT, &seg)).unwrap();
        f
    }

    const ASS: Spec = Spec {
        codec: "S_TEXT/ASS",
        private: "[Script Info]\r\n\r\n[Events]\r\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\r\n",
        cues: &[(1_000, 1_500, "1,0,Default,,0,0,0,,Bonjour, toi"), (61_234, 2_000, "0,2,Titre,,0,0,0,,{\\an8}Haut")],
        announced: Some(2),
        app: "libebml v1.4.4 + libmatroska v1.7.1",
        zlib: false,
        relative: true,
    };

    #[test]
    fn ass_track_keeps_header_and_reading_order() {
        let f = mkv(&ASS);
        let t = read_track(f.path(), 0, 0).unwrap();
        assert_eq!(t.format, TextFormat::Ass);
        let s = String::from_utf8(t.bytes).unwrap();
        assert!(s.starts_with("[Script Info]"));
        let lines: Vec<&str> = s.lines().filter(|l| l.starts_with("Dialogue")).collect();
        assert_eq!(lines, [
            "Dialogue: 2,0:01:01.23,0:01:03.23,Titre,,0,0,0,,{\\an8}Haut",
            "Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,Bonjour, toi",
        ]);
    }

    #[test]
    fn srt_track_compressed_with_start_offset() {
        let f = mkv(&Spec { codec: "S_TEXT/UTF8", private: "", cues: &[(1_042, 1_000, "Un\r\ndeux")], announced: Some(1), zlib: true, ..ASS });
        let t = read_track(f.path(), 0, 42).unwrap();
        assert_eq!(t.format, TextFormat::Srt);
        assert_eq!(String::from_utf8(t.bytes).unwrap(), "1\n00:00:01,000 --> 00:00:02,000\nUn\ndeux\n\n");
    }

    #[test]
    fn long_cue_is_read_entirely() {
        let long = "x".repeat(BLOCK_BYTES * 3);
        let f = mkv(&Spec { codec: "S_TEXT/UTF8", cues: &[(0, 1_000, &long)], announced: Some(1), ..ASS });
        let t = read_track(f.path(), 0, 0).unwrap();
        assert!(String::from_utf8(t.bytes).unwrap().contains(&long));
    }

    #[test]
    fn refuses_an_index_that_may_be_incomplete() {
        // Le fichier annonce plus de répliques que l'index, ou n'annonce rien.
        assert!(read_track(mkv(&Spec { announced: Some(3), ..ASS }).path(), 0, 0).is_none());
        assert!(read_track(mkv(&Spec { announced: None, ..ASS }).path(), 0, 0).is_none());
        // Écrit par ffmpeg : chaque réplique est indexée.
        assert!(read_track(mkv(&Spec { announced: None, app: "Lavf61.7.100", ..ASS }).path(), 0, 0).is_some());
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        assert!(read_track(mkv(&Spec { relative: false, ..ASS }).path(), 0, 0).is_none());
        assert!(read_track(mkv(&Spec { codec: "S_HDMV/PGS", ..ASS }).path(), 0, 0).is_none());
        assert!(read_track(mkv(&ASS).path(), 1, 0).is_none(), "rang absent");
        let mut junk = tempfile::NamedTempFile::new().unwrap();
        junk.write_all(&[0u8; 300]).unwrap();
        assert!(read_track(junk.path(), 0, 0).is_none());
    }

    #[test]
    fn cue_without_duration_lasts_zero() {
        let f = mkv(&Spec { codec: "S_TEXT/UTF8", cues: &[(500, 0, "Bref")], announced: Some(1), ..ASS });
        let t = read_track(f.path(), 0, 0).unwrap();
        assert!(String::from_utf8(t.bytes).unwrap().contains("00:00:00,500 --> 00:00:00,500\nBref"));
    }
}
