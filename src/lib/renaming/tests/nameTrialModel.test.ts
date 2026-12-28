import { describe, expect, it } from "vitest";
import type { CleanedName } from "#lib/stores/types";
import { isDoubtful, missingFields, parseTrialNames, removedWords, stemOf, titleWords } from "../nameTrialModel";

const cleaned = (o: Partial<CleanedName>): CleanedName => ({
  title: "", year: "", season_episode: "", edition: "", resolution: "", source: "", hdr: "", provider: "", audio_tags: "", suggested: "", ...o,
});

describe("parseTrialNames", () => {
  it("lit un nom par ligne, sans doublon ni ligne vide", () => {
    expect(parseTrialNames("a.mkv\r\n\n  b.mkv \na.mkv")).toEqual(["a.mkv", "b.mkv"]);
  });
  it("ramène un chemin copié de l'Explorateur à son nom", () => {
    expect(parseTrialNames('"D:\\Films\\Dune (2021).mkv"\n/mnt/x/y.mkv')).toEqual(["Dune (2021).mkv", "y.mkv"]);
  });
});

describe("stemOf", () => {
  it("ne retire que les extensions vidéo", () => {
    expect(stemOf("Film.2020.mkv")).toBe("Film.2020");
    expect(stemOf("Arcane 5.1-GRP")).toBe("Arcane 5.1-GRP");
    expect(stemOf("Film.x265")).toBe("Film.x265");
  });
});

describe("removedWords", () => {
  it("fansub : groupe et empreinte", () => {
    expect(removedWords("[SubsPlease] Frieren - 12 (1080p) [ABC12345].mkv", cleaned({ title: "Frieren", season_episode: "E12", resolution: "1080P" })))
      .toEqual(["[SubsPlease]", "[ABC12345]"]);
  });
  it("nom à espaces : langue, codecs et groupe", () => {
    expect(removedWords("Arcane S02E05 MULTi 1080p NF WEB-DL x265 E-AC-3 5.1-GRP.mkv",
      cleaned({ title: "Arcane", season_episode: "S02E05", resolution: "1080P", provider: "NF", source: "WEB-DL" })))
      .toEqual(["MULTi", "x265", "E-AC-3", "5.1-GRP"]);
  });
  it("nom à points : l'épisode et la définition restent séparés, H.265 et 5.1 entiers", () => {
    expect(removedWords("Show.Name.S01E03.1080p.WEB.H.265.AAC.5.1.mkv",
      cleaned({ title: "Show Name", season_episode: "S01E03", resolution: "1080P", source: "WEB" })))
      .toEqual(["H.265", "AAC", "5.1"]);
  });
  it("groupe collé à une source reconnue", () => {
    expect(removedWords("Movie.Title.2022.1080p.BluRay-YIFY.mkv", cleaned({ title: "Movie Title", year: "2022", resolution: "1080P", source: "BluRay" })))
      .toEqual(["YIFY"]);
  });
  it("double épisode, titre à tiret et mot exclu", () => {
    expect(removedWords("My.Show.S02E03E04.1080p.BluRay.mkv", cleaned({ title: "My Show", season_episode: "S02E03-E04", resolution: "1080P", source: "BluRay" }))).toEqual([]);
    expect(removedWords("Spider-Man No Way Home (2021).mkv", cleaned({ title: "Spider-Man No Way Home", year: "2021" }))).toEqual([]);
    expect(removedWords("Frieren.Kazoku.S01E03.mkv", cleaned({ title: "Frieren", season_episode: "S01E03" }))).toEqual(["Kazoku"]);
  });
});

describe("champs", () => {
  it("nomme ce qui manque et signale un nom sans année ni épisode", () => {
    const c = cleaned({ title: "A Silent Voice", resolution: "1080P", source: "WEB" });
    expect(missingFields(c)).toEqual(["année", "épisode", "édition", "plateforme", "HDR"]);
    expect(isDoubtful(c)).toBe(true);
    expect(isDoubtful({ ...c, year: "2016" })).toBe(false);
  });
  it("découpe le titre sans sa ponctuation", () => {
    expect(titleWords("Welcome, Commoner !")).toEqual([
      { text: "Welcome,", word: "Welcome" }, { text: "Commoner", word: "Commoner" }, { text: "!", word: "" },
    ]);
  });
});
