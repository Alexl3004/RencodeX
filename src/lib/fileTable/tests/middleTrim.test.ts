import { describe, expect, it } from "vitest";
import { episodeIndex, splitFromEpisode, splitMiddle } from "../middleTrim";

describe("splitMiddle", () => {
  it("coupe avant l'épisode", () => {
    expect(splitMiddle("Kannagi Crazy Shrine Maidens S01E03 VOSTFR H265 OPUS.mkv", "S01E03"))
      .toEqual({ head: "Kannagi Crazy Shrine Maidens ", tail: "S01E03 VOSTFR H265 OPUS.mkv" });
  });
  it("sans épisode : garde la fin du nom", () => {
    const r = splitMiddle("Un tres long titre de film sans episode 2160p.mkv");
    expect(r.head + r.tail).toBe("Un tres long titre de film sans episode 2160p.mkv");
    expect(r.tail).toBe(" episode 2160p.mkv");
  });
  it("nom court : rien à couper", () => {
    expect(splitMiddle("Film.mkv")).toEqual({ head: "Film.mkv", tail: "" });
  });
});

describe("episodeIndex", () => {
  const name = "Shomin Sample EP01 VOSTFR 1080P H265 10bit AAC.mkv";
  it("trouve l'épisode écrit autrement que la valeur détectée", () => {
    expect(episodeIndex(name, "S01E01")).toBe(name.indexOf("EP01"));
    expect(episodeIndex("Show E07 1080p.mkv", "S01E07")).toBe(5);
    expect(episodeIndex("Show 1x07 1080p.mkv", "S01E07")).toBe(5);
    expect(episodeIndex("[Grp] Show - 12v2 [1080p].mkv", "S01E12")).toBe(13);
  });
  it("ne prend pas les tags techniques", () => {
    expect(episodeIndex("Show VOSTFR 1080P H265 10bit E-AC3.mkv", "S01E01")).toBe(-1);
  });
  it("sans épisode détecté (film) : ne devine rien", () => {
    expect(episodeIndex("Film - 2019 EP1.mkv", null)).toBe(-1);
  });
  it("coupe les cartes sur l'épisode trouvé", () => {
    expect(splitMiddle(name, "S01E01")).toEqual({ head: "Shomin Sample ", tail: "EP01 VOSTFR 1080P H265 10bit AAC.mkv" });
    expect(splitFromEpisode(name, "S01E01")).toEqual({ head: "EP01 VOSTFR 1080P H265 10bit AAC", tail: ".mkv" });
  });
});
