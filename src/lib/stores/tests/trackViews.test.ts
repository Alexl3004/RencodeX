import { describe, it, expect } from "vitest";
import {
  audioOutputFormat,
  dolbyVisionLine,
  sourceOverview,
  sourceStreamSummary,
  streamCounts,
  videoOutputLines,
} from "../encoding/trackViews";
import type { EncodeSettings } from "../encoding/filePreset";
import type { StreamInfo } from "../types";

const st = (index: number, codec_type: string, codec_name: string, language = "eng"): StreamInfo => ({
  index, codec_type, codec_name, language,
});

const settings = {
  crf: 23, preset: "p5", videoMode: "encode",
  audioCodecRules: { __default__: { action: "reencode", targetCodec: "aac" } },
  audioBitrate: 192, spatialAq: true, temporalAq: false, aqStrength: 8, multipass: "qres",
  preserveDv: true, container: "mkv", trackTitleMode: "keep",
} as unknown as EncodeSettings;

describe("streamCounts", () => {
  it("compte par type et omet les types absents", () => {
    const s = [st(0, "video", "hevc"), st(1, "audio", "ac3"), st(2, "audio", "ac3"), st(3, "subtitle", "subrip")];
    expect(streamCounts(s)).toBe("1 vidéo · 2 audio · 1 sous-titre");
    expect(streamCounts([st(0, "video", "hevc")])).toBe("1 vidéo");
  });
});

describe("dolbyVisionLine", () => {
  it("vide hors Dolby Vision, détaillé sinon", () => {
    expect(dolbyVisionLine(null)).toBe("");
    expect(dolbyVisionLine({ profile: 8, bl_compat_id: 1, level: 6, rpu_present: true })).toBe(
      "Profil 8.1 · niveau 6 · RPU",
    );
    expect(dolbyVisionLine({})).toBe("Détecté");
  });
});

describe("sourceOverview", () => {
  it("n'affiche que les valeurs connues", () => {
    const lines = sourceOverview({
      container: "matroska,webm", size_mb: 2048, duration_secs: 3725, bit_rate: 4_500_000,
      fps: 23.976, hdr_format: undefined, dolby_vision: null, chapters: [], streams: [st(0, "video", "hevc")],
    });
    const m = Object.fromEntries(lines.map((l) => [l.label, l.value]));
    expect(m["Conteneur"]).toBe("matroska,webm");
    expect(m["Taille"]).toBe("2.00 GB");
    expect(m["Durée"]).toBe("1h 02m 05s");
    expect(m["Débit global"]).toBe("4,5 Mb/s");
    expect(m["Images/s"]).toBe("23,976");
    expect(m["Pistes"]).toBe("1 vidéo");
    expect(m["HDR"]).toBeUndefined();
    expect(m["Chapitres"]).toBeUndefined();
  });
  it("fichier sans analyse : aucune ligne inventée", () => {
    expect(sourceOverview({ size_mb: 0, duration_secs: 0, fps: 0, streams: [] })).toEqual([]);
  });
});

describe("sourceStreamSummary", () => {
  it("vidéo : codec, profil, résolution, profondeur, débit", () => {
    const v = { ...st(0, "video", "hevc"), width: 1920, height: 1080 };
    expect(sourceStreamSummary(v, { index: 0, profile: "Main 10", bit_depth: 10, bit_rate: 3_500_000 })).toBe(
      "HEVC Main 10 · 1920×1080 · 10 bits · 3,5 Mb/s",
    );
  });
  it("audio : canaux, fréquence, débit", () => {
    const a = { ...st(1, "audio", "eac3"), channels: 6 };
    expect(sourceStreamSummary(a, { index: 1, sample_rate: 48000, bit_rate: 640_000 })).toBe(
      "EAC3 · 5.1 · 48 kHz · 640 kb/s",
    );
  });
  it("sans détails d'analyse : le codec seul", () => {
    expect(sourceStreamSummary(st(4, "subtitle", "subrip"), undefined)).toBe("SUBRIP");
  });
});

describe("videoOutputLines", () => {
  it("encodage : réglages vidéo + conteneur, sans les lignes audio / titres", () => {
    const labels = videoOutputLines(settings).map((l) => l.label);
    expect(labels).toEqual(["Vidéo", "Vitesse", "AQ", "Multipass", "Dolby Vision", "Conteneur"]);
  });
  it("copie : vidéo + conteneur seulement", () => {
    const labels = videoOutputLines({ ...settings, videoMode: "copy" } as EncodeSettings).map((l) => l.label);
    expect(labels).toEqual(["Vidéo", "Conteneur"]);
  });
  it("CRF propre au fichier : il prime sur celui du préréglage", () => {
    expect(videoOutputLines(settings, 19)[0].value).toContain("CRF 19");
  });
});

describe("audioOutputFormat", () => {
  const label = (c: string) => c.toUpperCase();
  it("copie : codec source conservé", () => {
    expect(audioOutputFormat(st(1, "audio", "eac3"), { action: "copy", targetCodec: "aac" }, 192, label)).toBe("Copie · EAC3");
  });
  it("ré-encodage : codec cible et débit", () => {
    expect(audioOutputFormat(st(1, "audio", "eac3"), { action: "reencode", targetCodec: "aac" }, 192, label)).toBe("AAC 192 kb/s");
  });
});
