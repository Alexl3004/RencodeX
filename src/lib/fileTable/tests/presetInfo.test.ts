import { describe, it, expect } from "vitest";
import { computeCrfRange, describeCrfValues, formatCrfSegment, type VideoInfo } from "#lib/fileTable/presetInfo";

const h265 = (crf: number): VideoInfo => ({ videoMode: "encode", videoCodec: "hevc", crf }) as VideoInfo;
const h264 = (crf: number): VideoInfo => ({ videoMode: "encode", videoCodec: "h264", crf }) as VideoInfo;
const copy = (): VideoInfo => ({ videoMode: "copy", videoCodec: "hevc", crf: 22 }) as VideoInfo;
const fmt = (items: VideoInfo[], mode: "none" | "profiles" | "rules" = "profiles") =>
  formatCrfSegment(computeCrfRange(items, mode));

describe("computeCrfRange / formatCrfSegment", () => {
  it("liste vide → masqué", () => {
    expect(computeCrfRange([], "profiles").kind).toBe("hidden");
    expect(fmt([])).toBe("");
  });
  it("mode none : preset unique", () => {
    expect(fmt([h265(22)], "none")).toBe("H.265 · CRF 22");
    expect(fmt([h264(19)], "none")).toBe("H.264 · CRF 19");
  });
  it("mode none : copie → « Copie vidéo »", () => expect(fmt([copy()], "none")).toBe("Copie vidéo"));
  it("mode none : ne regarde que le premier élément", () => expect(fmt([h265(22), h264(30)], "none")).toBe("H.265 · CRF 22"));
  it("auto : une seule valeur → pas de fourchette", () => {
    const r = computeCrfRange([h265(22), h265(22)], "profiles");
    expect(r.kind).toBe("fixed");
    expect(formatCrfSegment(r)).toBe("H.265 · CRF 22");
  });
  it("plage courte (≤ 8)", () => expect(fmt([h265(20), h265(24), h265(22)])).toBe("H.265 · CRF 20–24"));
  it("plage exactement 8 → fourchette", () => expect(fmt([h265(16), h265(24)])).toBe("H.265 · CRF 16–24"));
  it("plage longue (> 8), même codec → CRF variable", () => expect(fmt([h265(18), h265(27)])).toBe("H.265 · CRF variable"));
  it("2 codecs, plage courte", () => expect(fmt([h265(24), h264(21)])).toBe("H.264/H.265 · CRF 21–24"));
  it("2 codecs, même CRF", () => expect(fmt([h265(22), h264(22)])).toBe("H.264/H.265 · CRF 22"));
  it("2 codecs, plage > 8 → Variable", () => expect(fmt([h265(18), h264(30)])).toBe("Variable"));
  // presetCodecBadge ne connaît que H.264 / H.265 (tout autre codec est rangé sous H.265) : « 3+ codecs » est
  // inatteignable avec de vraies données. Le garde-fou MAX_CODECS reste défensif ; on fige ici le comportement réel.
  it("codec inconnu → rangé sous H.265 (jamais 3 codecs distincts)", () => {
    const x = { videoMode: "encode", videoCodec: "av1", crf: 22 } as unknown as VideoInfo;
    expect(computeCrfRange([h265(22), h264(22), x], "profiles").codecs).toEqual(["H.264", "H.265"]);
    expect(fmt([h265(22), h264(22), x])).toBe("H.264/H.265 · CRF 22");
  });
  it("copie mélangée : ignorée dans la fourchette", () => expect(fmt([copy(), h265(20), h265(22)])).toBe("H.265 · CRF 20–22"));
  it("tout en copie (auto) → Copie vidéo", () => expect(fmt([copy(), copy()])).toBe("Copie vidéo"));
});

describe("describeCrfValues", () => {
  it("valeurs distinctes par codec", () =>
    expect(describeCrfValues([h265(24), h265(20), h265(24), h265(22), h264(23)], "profiles")).toBe("H.264 : 23 · H.265 : 20, 22, 24"));
  it("compte les copies", () => expect(describeCrfValues([copy(), copy(), h265(22)], "rules")).toBe("H.265 : 22 · Copie vidéo : 2 fichiers"));
});
