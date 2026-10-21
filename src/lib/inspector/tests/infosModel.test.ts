import { describe, it, expect } from "vitest";
import {
  aggregateDistinctRows, aggregateHeadline, summarizeDistinct, warningsText,
  aggregateInfos, aggregateRows, copyWarningMessage, fileInfoToPlainText, formatBitrate, formatFileInfo,
  formatFps, infosToPlainText, videoCodecLabel, type InfoContext,
} from "$lib/inspector/infosModel";
import type { AppFile } from "$lib/stores/types";

const file = (over: Partial<AppFile> = {}): AppFile => ({
  path: "D:\\Films\\Dune.mkv", filename: "Dune.mkv", size_mb: 2048, duration_secs: 3725, fps: 23.976,
  audio_langs: [], sub_langs: [],
  streams: [{ index: 0, codec_type: "video", codec_name: "hevc", language: "und", width: 3840, height: 2160 }],
  status: "ready", output_name: "", output_ext: "mkv", sub_extract_status: "none", external_subs: [],
  container: "matroska", bit_rate: 12_500_000, ...over,
});
const ctx = (over: Partial<InfoContext> = {}): InfoContext => ({
  kindBadge: "Film", kindLabel: "Film", presetLabel: "Qualité", warning: null, ...over,
});

describe("formateurs partagés", () => {
  it("videoCodecLabel", () => {
    expect(videoCodecLabel("hevc")).toBe("HEVC (H.265)");
    expect(videoCodecLabel("H264")).toBe("AVC (H.264)");
    expect(videoCodecLabel("prores")).toBe("PRORES");
    expect(videoCodecLabel(undefined)).toBe("?");
  });
  it("formatBitrate", () => {
    expect(formatBitrate(3_520_000)).toBe("3,52 Mb/s");
    expect(formatBitrate(640_000)).toBe("640 kb/s");
    expect(formatBitrate(0)).toBe("");
    expect(formatBitrate(null)).toBe("");
  });
  it("formatFps", () => {
    expect(formatFps(23.976)).toBe("23,976 fps");
    expect(formatFps(24)).toBe("24 fps");
    expect(formatFps(0)).toBe("");
  });
});

describe("formatFileInfo", () => {
  it("fichier complet : lignes dans l'ordre, vidéo = codec · résolution · fps", () => {
    const v = formatFileInfo(file(), ctx());
    expect(v.rows.map((r) => r.key)).toEqual(["path", "size", "duration", "container", "video", "bitrate"]);
    expect(v.rows.find((r) => r.key === "video")!.value).toBe("HEVC (H.265) · 3840×2160 · 23,976 fps");
    expect(v.rows.find((r) => r.key === "bitrate")!.value).toBe("12,50 Mb/s");
    expect(v.videoCodec).toBe("HEVC (H.265)");
    expect(v.videoStreamIndex).toBe(0);
  });
  it("données manquantes : lignes vides écartées, pas de piste vidéo", () => {
    const v = formatFileInfo(file({ streams: [], container: undefined, bit_rate: null, fps: 0, duration_secs: 0 }), ctx());
    expect(v.rows.map((r) => r.key)).toEqual(["path", "size"]);
    expect(v.videoStreamIndex).toBeNull();
    expect(v.videoCodec).toBe("");
  });
  it("le contexte (type, préréglage, avertissement) est recopié", () => {
    const v = formatFileInfo(file(), ctx({ kindLabel: "Animé", presetLabel: "Archive", warning: "x" }));
    expect([v.kindLabel, v.presetLabel, v.warning]).toEqual(["Animé", "Archive", "x"]);
  });
});

describe("aggregateInfos", () => {
  const a = formatFileInfo(file(), ctx());
  const b = formatFileInfo(
    file({ path: "b", filename: "b.mkv", size_mb: 1024, duration_secs: 100,
      streams: [{ index: 2, codec_type: "video", codec_name: "h264", language: "und" }] }),
    ctx({ kindLabel: "Série", presetLabel: "Archive", warning: "copie" }),
  );
  const c = formatFileInfo(file({ path: "c", filename: "c.mkv", size_mb: 1024 }), ctx());

  it("totaux, distincts (ordre d'apparition) et warnings", () => {
    const g = aggregateInfos([a, b, c]);
    expect(g.count).toBe(3);
    expect(g.totalSizeMb).toBe(4096);
    expect(g.totalSize).toBe("4.00 GB");
    expect(g.totalDurationSecs).toBe(3725 + 100 + 3725);
    expect(g.codecs).toEqual(["HEVC (H.265)", "AVC (H.264)"]);
    expect(g.kinds).toEqual(["Film", "Série"]);
    expect(g.presets).toEqual(["Qualité", "Archive"]);
    expect(g.warningCount).toBe(1);
  });
  it("aggregateRows : avertissements masqués à 0", () => {
    expect(aggregateRows(aggregateInfos([a, c])).map((r) => r.key)).not.toContain("warnings");
    expect(aggregateRows(aggregateInfos([a, b])).map((r) => r.key)).toContain("warnings");
  });
  it("liste vide : zéros, pas d'exception", () => {
    const g = aggregateInfos([]);
    expect([g.count, g.totalSizeMb, g.warningCount]).toEqual([0, 0, 0]);
  });
});

describe("texte brut", () => {
  const a = formatFileInfo(file(), ctx({ warning: "HEVC à faible débit — copie recommandée" }));
  it("mono : une ligne « Libellé : valeur » par info, type, préréglage, avertissement", () => {
    const t = fileInfoToPlainText(a).split("\n");
    expect(t[0]).toBe("Chemin : D:\\Films\\Dune.mkv");
    expect(t).toContain("Type : Film");
    expect(t).toContain("Préréglage : Qualité");
    expect(t.at(-1)).toBe("Avertissement : HEVC à faible débit — copie recommandée");
  });
  it("sans avertissement : pas de ligne Avertissement", () => {
    expect(fileInfoToPlainText(formatFileInfo(file(), ctx()))).not.toContain("Avertissement");
  });
  it("multi : agrégat puis un bloc titré par fichier", () => {
    const b = formatFileInfo(file({ path: "b", filename: "b.mkv" }), ctx());
    const t = infosToPlainText([a, b]);
    expect(t.startsWith("Fichiers : 2\n")).toBe(true);
    expect(t).toContain("\n\nDune.mkv\nChemin :");
    expect(t).toContain("\n\nb.mkv\nChemin : b");
  });
  it("vide → chaîne vide ; un seul → identique au bloc mono", () => {
    expect(infosToPlainText([])).toBe("");
    expect(infosToPlainText([a])).toBe(fileInfoToPlainText(a));
  });
});

describe("copyWarningMessage", () => {
  it("H.265 : faible débit ; H.264 : réencodé", () => {
    expect(copyWarningMessage("HEVC", "hevc")).toBe("HEVC à faible débit — copie recommandée");
    expect(copyWarningMessage("AV1", "h264")).toBe("AV1 réencodé en H.264 — copie recommandée");
  });
});

describe("summarizeDistinct", () => {
  it("aucune valeur → texte vide ; une seule → la valeur, sans « distincts »", () => {
    expect(summarizeDistinct([])).toEqual({ text: "" });
    expect(summarizeDistinct(["HEVC"])).toEqual({ text: "HEVC" });
  });
  it("2 à 3 valeurs : compte + liste complète, sans infobulle", () => {
    expect(summarizeDistinct(["HEVC", "H.264"])).toEqual({ text: "2 distincts (HEVC, H.264)" });
    expect(summarizeDistinct(["a", "b", "c"]).title).toBeUndefined();
  });
  it("plus de 3 : liste tronquée + infobulle complète", () => {
    const d = summarizeDistinct(["a", "b", "c", "d", "e"]);
    expect(d.text).toBe("5 distincts (a, b, c…)");
    expect(d.title).toBe("a\nb\nc\nd\ne");
  });
});

describe("agrégat affiché (multi)", () => {
  const a = formatFileInfo(file(), ctx({ presetTag: "Par défaut" }));
  const b = formatFileInfo(
    file({ path: "b", filename: "b.mkv", size_mb: 1024, duration_secs: 100,
      streams: [{ index: 2, codec_type: "video", codec_name: "h264", language: "und" }] }),
    ctx({ kindLabel: "Série", presetTag: "Personnalisé", warning: "copie" }),
  );
  it("les préréglages distincts portent leur tag", () => {
    expect(aggregateInfos([a, b]).presets).toEqual(["Qualité · Par défaut", "Qualité · Personnalisé"]);
  });
  it("sans tag : libellé seul (comportement B1)", () => {
    const c = formatFileInfo(file(), ctx());
    expect(aggregateInfos([c]).presets).toEqual(["Qualité"]);
  });
  it("en-tête : nombre, taille, durée ; pluriel ; durée inconnue omise", () => {
    expect(aggregateHeadline(aggregateInfos([a, b]))).toBe("2 fichiers · 3.00 GB · 1h 03m 45s");
    const z = formatFileInfo(file({ duration_secs: 0, size_mb: 10 }), ctx());
    expect(aggregateHeadline(aggregateInfos([z]))).toBe("1 fichier · 10.0 MB");
  });
  it("lignes distinctes : trivial = valeur seule, sinon « N distincts »", () => {
    const rows = aggregateDistinctRows(aggregateInfos([a, b]));
    expect(rows.map((r) => r.key)).toEqual(["codecs", "kinds", "presets"]);
    expect(rows[0].value).toBe("2 distincts (HEVC (H.265), AVC (H.264))");
    const same = aggregateDistinctRows(aggregateInfos([a, a]));
    expect(same.map((r) => r.value)).toEqual(["HEVC (H.265)", "Film", "Qualité · Par défaut"]);
  });
  it("avertissements : texte accordé, vide à 0", () => {
    expect(warningsText(aggregateInfos([a]))).toBe("");
    expect(warningsText(aggregateInfos([a, b]))).toBe("1 fichier avec avertissement");
    expect(warningsText({ ...aggregateInfos([a]), warningCount: 2 })).toBe("2 fichiers avec avertissements");
  });
  it("les champs de liste ont des valeurs par défaut", () => {
    expect([a.statusLabel, a.statusTone, a.codecShort]).toEqual(["", "muted", "HEVC (H.265)"]);
    const c = formatFileInfo(file({ streams: [] }), ctx());
    expect(c.codecShort).toBe("—");
  });
});
