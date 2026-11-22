import { describe, expect, it } from "vitest";
import { episodeFirstSegments, splitNameForEpisode } from "../rowModel";
import { splitFromEpisode } from "../middleTrim";

describe("episodeFirstSegments", () => {
  it("retire le titre de la série devant l'épisode", () => {
    const segs = episodeFirstSegments(splitNameForEpisode("Kannagi Crazy Shrine Maidens S01E03 VOSTFR H265", "S01E03"));
    expect(segs.map((s) => s.text).join("")).toBe("S01E03 VOSTFR H265");
    expect(segs[0]).toEqual({ text: "S01E03", strong: true });
  });
  it("inchangé sans épisode ou s'il ouvre le nom", () => {
    expect(episodeFirstSegments(splitNameForEpisode("Firefly Wedding 2026 1080p")).map((s) => s.text).join("")).toBe("Firefly Wedding 2026 1080p");
    expect(episodeFirstSegments(splitNameForEpisode("S01E01 Pilote", "S01E01")).map((s) => s.text).join("")).toBe("S01E01 Pilote");
  });
});

describe("splitFromEpisode", () => {
  it("part de l'épisode, extension à part", () => {
    expect(splitFromEpisode("Black Clover S02E08 VOSTFR 1080P.mkv", "S02E08")).toEqual({ head: "S02E08 VOSTFR 1080P", tail: ".mkv" });
  });
  it("sans épisode : coupe au milieu classique", () => {
    expect(splitFromEpisode("Un film.mkv", null)).toEqual({ head: "Un film.mkv", tail: "" });
  });
});
