import { describe, it, expect } from "vitest";
import {
  ANIME_THRESHOLD,
  detectContentKind,
  detectContentKindAuto,
  isAnimeContent,
  scoreAnime,
  type KindInput,
} from "../files/mediaKind";

const MIN = 60;
const f = (audio_langs: string[], extra: Partial<KindInput> = {}): KindInput => ({ audio_langs, ...extra });
const se = (season_episode: string) => ({ season_episode });

describe("scoreAnime — langue des pistes", () => {
  it("japonais en première piste → animé", () => {
    expect(isAnimeContent(f(["jpn", "fre"]))).toBe(true);
  });
  it("japonais pas en premier, avec anglais → pas animé", () => {
    expect(isAnimeContent(f(["fre", "eng", "jpn"]))).toBe(false);
    expect(isAnimeContent(f(["eng", "jpn"]))).toBe(false);
  });
  it("sans japonais → jamais animé sur la seule langue", () => {
    expect(isAnimeContent(f(["fre", "eng"]))).toBe(false);
    expect(isAnimeContent(f(["kor"]))).toBe(false);
  });
});

describe("scoreAnime — numérotation des épisodes", () => {
  it("épisode sans saison (E12) → animé, même sans piste japonaise", () => {
    expect(isAnimeContent(f(["fre", "eng"], { cleaned: se("E12") }))).toBe(true);
  });
  it("S01E03 seul ne suffit pas", () => {
    expect(isAnimeContent(f(["fre", "eng"], { cleaned: se("S01E03") }))).toBe(false);
  });
  it("« SPECIAL » seul n'est pas un indice (séries occidentales aussi)", () => {
    expect(isAnimeContent(f(["eng"], { cleaned: se("SPECIAL 01") }))).toBe(false);
  });
});

describe("scoreAnime — nom du fichier source", () => {
  it("release scene occidentale → pas animé", () => {
    expect(
      isAnimeContent(f(["eng"], { filename: "Show.S01E03.1080p.WEB-DL.mkv", cleaned: se("S01E03") })),
    ).toBe(false);
  });
});

describe("scoreAnime — durée", () => {
  it("épisode long retire 2 points : drama japonais → série", () => {
    expect(isAnimeContent(f(["jpn", "fre"], { cleaned: se("S01E03") }))).toBe(true);
    expect(
      isAnimeContent(f(["jpn", "fre"], { cleaned: se("S01E03"), duration_secs: 48 * MIN })),
    ).toBe(false);
  });
});


describe("detectContentKind", () => {
  it("série : saison/épisode sans indice animé", () => {
    expect(detectContentKind(f(["fre", "eng"], { cleaned: se("S01E01") }))).toBe("series");
  });
  it("film : ni saison/épisode ni indice animé", () => {
    expect(detectContentKind(f(["fre", "eng"]))).toBe("movie");
    expect(detectContentKind(f(["fre", "eng"], { cleaned: se("") }))).toBe("movie");
    expect(detectContentKind(f([]))).toBe("movie");
  });
});

describe("correction manuelle du type (content_kind_override)", () => {
  const animeLike = f(["jpn", "fre"], { cleaned: se("S01E01") }); // détecté « anime »
  const seriesLike = f(["fre", "eng"], { cleaned: se("S01E01") }); // détecté « série »

  it("une correction l'emporte sur la détection", () => {
    expect(detectContentKind({ ...animeLike, content_kind_override: "series" })).toBe("series");
    expect(detectContentKind({ ...seriesLike, content_kind_override: "anime" })).toBe("anime");
    expect(detectContentKind({ ...seriesLike, content_kind_override: "movie" })).toBe("movie");
  });
});
