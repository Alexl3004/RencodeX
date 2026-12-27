// Fixtures partagées des tests « pistes » (B2a). Pas de test ici.
import type { FileTrackEdits, StreamExtra, StreamInfo } from "#lib/stores/types";
import { EMPTY_TRACK_EDITS } from "#lib/stores/encoding/trackEdits";
import type { TrackContext, TrackSettings } from "#lib/inspector/tracksModel";

export const st = (index: number, codec_type: string, codec_name: string, language: string, extra: Partial<StreamInfo> = {}): StreamInfo => ({
  index, codec_type, codec_name, language, title: "", ...extra,
});

/** 0 vidéo hevc und · 1 audio ac3 jpn 5.1 · 2 audio aac fre 2.0 · 3 sous-titre fre · 4 sous-titre eng. */
export const STREAMS: StreamInfo[] = [
  st(0, "video", "hevc", "und", { width: 1920, height: 1080 }),
  st(1, "audio", "ac3", "jpn", { title: "JP AC3 5.1", channels: 6 }),
  st(2, "audio", "aac", "fre", { title: "FR AAC 2.0", channels: 2 }),
  st(3, "subtitle", "subrip", "fre", { title: "Français" }),
  st(4, "subtitle", "subrip", "eng", { title: "English" }),
];

export const EXTRAS: StreamExtra[] = [
  { index: 1, default_flag: true, forced_flag: false },
  { index: 2, default_flag: true, forced_flag: false },
  { index: 3, default_flag: false, forced_flag: true },
  { index: 4, default_flag: false, forced_flag: false },
];

export const SETTINGS: TrackSettings = {
  trackTitleMode: "keep",
  videoMode: "copy",
  videoCodec: "hevc",
  defaultAudioRules: { enabled: false } as unknown as TrackSettings["defaultAudioRules"],
  defaultSubLang: "",
};

export function ctxOf(over: Partial<TrackContext> = {}): TrackContext {
  return {
    streams: STREAMS,
    extras: EXTRAS,
    edits: EMPTY_TRACK_EDITS,
    audioLangOv: undefined,
    subLangOv: undefined,
    audioSel: new Set(["jpn", "fre"]),
    subSel: new Set(["fre"]),
    audioRules: { "1": { action: "reencode", targetCodec: "aac" }, "2": { action: "copy", targetCodec: "aac" } },
    subRules: { "3": { action: "copy", targetCodec: "srt" }, "4": { action: "convert", targetCodec: "srt" } },
    settings: SETTINGS,
    externalSubLangs: [],
    contentKind: "movie",
    langLabel: (c) => c.toUpperCase(),
    ...over,
  };
}

export const withEdits = (edits: Partial<FileTrackEdits>): FileTrackEdits => ({
  edits: {}, audio_order: [], sub_order: [], ...edits,
});
