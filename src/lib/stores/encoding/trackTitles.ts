// trackTitles.ts
// Titre qu'une piste aura DANS LA SORTIE, d'après les réglages effectifs du fichier (préréglage
// compris) : conservé, effacé ou normalisé, avec le codec cité mis à jour si la piste est
// ré-encodée / convertie. Pur (aucune dépendance Svelte / Tauri) → testable seul.
//
// ⚠ Pendant Rust : `refresh_codec_in_title`, `normalized_audio_title` et `audio_title_args`
//   (`services/media/metadata_args.rs`). Même sémantique des deux côtés.

import type { AudioCodecRule, StreamInfo, SubtitleCodecRule, TrackTitleMode } from "../types";

/** Disposition « usuelle » d'un nombre de canaux (6 → « 5.1 »). */
export const CHANNELS: Readonly<Record<number, string>> = {
  1: "1.0", 2: "2.0", 3: "2.1", 4: "4.0", 5: "5.0", 6: "5.1", 7: "6.1", 8: "7.1",
};

// Mêmes langues que `lang_display_name` côté Rust : hors de cette liste, pas de titre normalisé.
const NORMALIZE_NAMES: Readonly<Record<string, string>> = {
  fre: "Français", eng: "Anglais", jpn: "Japonais", ger: "Allemand", spa: "Espagnol",
  kor: "Coréen", ita: "Italien", por: "Portugais", rus: "Russe", chi: "Chinois",
  ara: "Arabe", dut: "Néerlandais", pol: "Polonais",
};

// Variantes régionales nommées (même table que `regional_display_name` côté Rust). Une autre
// région (FR, US…) garde le nom de la langue seul.
const REGIONAL_NAMES: Readonly<Record<string, string>> = {
  "fre-CA": "Français canadien", "fre-BE": "Français belge", "fre-CH": "Français suisse",
};

/**
 * « Français 5.1 », « Français canadien 5.1 » (région CA), « Anglais 2.0 »… ;
 * `null` si la langue est inconnue (titre d'origine gardé).
 */
export function normalizedAudioTitle(lang: string, channels?: number, region?: string): string | null {
  const base = NORMALIZE_NAMES[lang];
  if (!base) return null;
  const r = (region ?? "").trim().toUpperCase();
  const name = (r && REGIONAL_NAMES[`${lang}-${r}`]) || base;
  if (!name) return null;
  const layout = channels ? CHANNELS[channels] : undefined;
  return layout ? `${name} ${layout}` : name;
}

/** « 1080p » : la LARGEUR prime (1920×800 reste du 1080p) ; `null` si les dimensions sont inconnues. */
export function videoResolutionLabel(width?: number, height?: number): string | null {
  const w = width ?? 0;
  let h: number;
  if (w >= 3200) h = 2160;
  else if (w >= 2400) h = 1440;
  else if (w >= 1700) h = 1080;
  else if (w >= 1100) h = 720;
  else if (w >= 700) h = (height ?? 0) > 500 ? 576 : 480;
  else if (height && height > 0) h = height;
  else return null;
  return `${h}p`;
}

const VIDEO_CODEC_LABELS: Readonly<Record<string, string>> = {
  hevc: "HEVC", h265: "HEVC", h264: "H.264", avc: "H.264", av1: "AV1", vp9: "VP9",
  vc1: "VC-1", mpeg2video: "MPEG-2", mpeg4: "MPEG-4",
};

/**
 * « 1080p HEVC » : résolution + codec de la SORTIE (celui de la source en copie, HEVC si la vidéo
 * est ré-encodée). `null` si les dimensions sont inconnues (titre d'origine gardé).
 */
export function normalizedVideoTitle(s: StreamInfo, videoMode?: string, videoCodec?: string): string | null {
  const res = videoResolutionLabel(s.width, s.height);
  if (!res) return null;
  const codec = videoMode === "copy" ? s.codec_name.toLowerCase() : videoCodec === "h264" ? "h264" : "hevc";
  return `${res} ${VIDEO_CODEC_LABELS[codec] ?? codec.toUpperCase()}`;
}

/** Noms d'un codec source dans un titre, du plus long au plus court. */
function aliasesOf(codec: string): readonly string[] {
  const c = codec.toLowerCase();
  switch (c) {
    case "flac": return ["FLAC"];
    case "ac3": return ["Dolby Digital", "AC-3", "AC3", "DD"];
    case "eac3": return ["Dolby Digital Plus", "E-AC-3", "E-AC3", "EAC3", "DD+", "DDP"];
    case "dts": return ["DTS-HD MA", "DTS-HD.MA", "DTS-HD", "DTS-ES", "DTS"];
    case "truehd": return ["Dolby TrueHD", "TrueHD"];
    case "aac": return ["AAC"];
    case "opus": return ["Opus"];
    case "mp3": return ["MP3"];
    case "vorbis": return ["Vorbis"];
    case "subrip": case "srt": return ["SubRip", "SRT"];
    case "ass": case "ssa": return ["ASS", "SSA"];
    default: return c.startsWith("pcm") ? ["LPCM", "PCM"] : [];
  }
}

const TARGET_LABELS: Readonly<Record<string, string>> = {
  aac: "AAC", ac3: "AC3", opus: "Opus", srt: "SRT", ass: "ASS",
};

const isWordChar = (ch: string | undefined): boolean => !!ch && /[A-Za-z0-9]/.test(ch);

/**
 * « JP FLAC 2.0 » + FLAC → AAC = « JP AAC 2.0 ». `null` = rien à changer (codec absent du titre,
 * cible sans libellé usuel comme `mov_text`, ou titre déjà au bon codec). Mot entier seulement.
 */
export function refreshCodecInTitle(title: string, sourceCodec: string, targetCodec: string): string | null {
  const label = TARGET_LABELS[targetCodec.toLowerCase()];
  if (!label) return null;
  const lower = title.toLowerCase();
  for (const alias of aliasesOf(sourceCodec)) {
    const needle = alias.toLowerCase();
    let from = 0;
    for (;;) {
      const start = lower.indexOf(needle, from);
      if (start === -1) break;
      const end = start + needle.length;
      if (!isWordChar(title[start - 1]) && !isWordChar(title[end])) {
        if (title.slice(start, end) === label) return null;
        return title.slice(0, start) + label + title.slice(end);
      }
      from = start + 1;
    }
  }
  return null;
}

export interface TrackTitleContext {
  /** Langue EFFECTIVE de la piste (surcharge « und » appliquée). */
  lang: string;
  /** Région EFFECTIVE de la piste (« CA »…, correction manuelle appliquée) : nomme la variante. */
  region?: string;
  mode: TrackTitleMode;
  /** Mode vidéo du fichier (`copy` | `encode`) : donne le codec du titre vidéo normalisé. */
  videoMode?: string;
  /** Codec du réencodage (« hevc » | « h264 ») ; ignoré en copie. */
  videoCodec?: string;
  audioRule?: AudioCodecRule;
  subtitleRule?: SubtitleCodecRule;
}

/**
 * Titre de la piste dans la sortie SANS correction manuelle (celle-ci l'emporte, voir le panneau).
 * Audio : « effacer » → vide ; « normaliser » → « Langue [variante] canaux » (langue inconnue : titre source) ;
 * sinon titre source. Un titre source reporté voit son codec mis à jour si la piste est ré-encodée.
 * Vidéo : « effacer » → vide ; « normaliser » → « 1080p HEVC » ; sinon titre source.
 * Sous-titres : titre source, codec mis à jour si la piste est convertie (jamais effacé / normalisé).
 */
export function autoTrackTitle(s: StreamInfo, ctx: TrackTitleContext): string {
  const source = s.title ?? "";
  if (s.codec_type === "audio") {
    if (ctx.mode === "clear") return "";
    if (ctx.mode === "normalize") {
      const n = normalizedAudioTitle(ctx.lang, s.channels, ctx.region);
      if (n !== null) return n;
    }
    if (ctx.audioRule && ctx.audioRule.action !== "copy") {
      return refreshCodecInTitle(source, s.codec_name, ctx.audioRule.targetCodec) ?? source;
    }
    return source;
  }
  // Vidéo : « effacer » → vide ; « normaliser » → « 1080p HEVC » (dimensions inconnues : titre source).
  if (s.codec_type === "video") {
    if (ctx.mode === "clear") return "";
    if (ctx.mode === "normalize") return normalizedVideoTitle(s, ctx.videoMode, ctx.videoCodec) ?? source;
    return source;
  }
  if (s.codec_type === "subtitle" && ctx.subtitleRule && ctx.subtitleRule.action !== "copy") {
    return refreshCodecInTitle(source, s.codec_name, ctx.subtitleRule.targetCodec) ?? source;
  }
  return source;
}
