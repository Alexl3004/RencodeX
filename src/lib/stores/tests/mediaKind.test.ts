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
  it("aucune piste → 0", () => {
    expect(scoreAnime(f([])).score).toBe(0);
  });
  it("japonais en première piste → animé", () => {
    expect(isAnimeContent(f(["jpn", "fre"]))).toBe(true);
  });
  it("français avant japonais, sans anglais → animé", () => {
    expect(isAnimeContent(f(["fre", "jpn"]))).toBe(true);
  });
  it("japonais pas en premier, avec anglais → pas animé", () => {
    expect(isAnimeContent(f(["fre", "eng", "jpn"]))).toBe(false);
    expect(isAnimeContent(f(["eng", "jpn"]))).toBe(false);
  });
  it("japonais en premier, avec anglais → animé", () => {
    expect(isAnimeContent(f(["jpn", "eng", "fre"]))).toBe(true);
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
  it("OVA / ONA / OAD dans le nettoyage du nom → animé", () => {
    for (const tag of ["OVA 01", "ONA", "OAD 02"]) {
      expect(isAnimeContent(f(["fre"], { cleaned: se(tag) }))).toBe(true);
    }
  });
  it("« SPECIAL » seul n'est pas un indice (séries occidentales aussi)", () => {
    expect(isAnimeContent(f(["eng"], { cleaned: se("SPECIAL 01") }))).toBe(false);
  });
  it("mot-clé anime / OVA dans le nom du fichier → animé", () => {
    expect(isAnimeContent(f(["fre"], { filename: "Show.OVA.1080p.mkv" }))).toBe(true);
    expect(isAnimeContent(f(["fre"], { filename: "Show (Anime) 1080p.mkv" }))).toBe(true);
  });
  it("ne matche pas un mot qui contient « ova » (Nova, Casanova…)", () => {
    expect(isAnimeContent(f(["fre"], { filename: "Nova.2020.1080p.mkv" }))).toBe(false);
    expect(isAnimeContent(f(["fre"], { filename: "Casanova.S01E01.mkv" }))).toBe(false);
  });
});

describe("scoreAnime — nom du fichier source", () => {
  it("groupe de fansub en tête de nom", () => {
    const r = scoreAnime(f(["fre"], { filename: "[SubsPlease] Show - 12 (1080p).mkv" }));
    expect(r.score).toBe(2);
  });
  it("groupe de fansub + épisode sans saison → animé", () => {
    expect(
      isAnimeContent(f(["eng"], { filename: "[Erai-raws] Show - 12.mkv", cleaned: se("E12") })),
    ).toBe(true);
  });
  it("crochets au milieu du nom → ignorés", () => {
    expect(scoreAnime(f(["fre"], { filename: "Show S01E01 [1080p].mkv" })).score).toBe(0);
  });
  it("release scene occidentale → pas animé", () => {
    expect(
      isAnimeContent(f(["eng"], { filename: "Show.S01E03.1080p.WEB-DL.mkv", cleaned: se("S01E03") })),
    ).toBe(false);
  });
});

describe("scoreAnime — durée", () => {
  it("durée d'épisode d'animé ajoute 1 point", () => {
    const base = scoreAnime(f(["jpn"], { cleaned: se("S01E01") })).score;
    const withDur = scoreAnime(f(["jpn"], { cleaned: se("S01E01"), duration_secs: 24 * MIN })).score;
    expect(withDur - base).toBe(1);
  });
  it("épisode long retire 2 points : drama japonais → série", () => {
    expect(isAnimeContent(f(["jpn", "fre"], { cleaned: se("S01E03") }))).toBe(true);
    expect(
      isAnimeContent(f(["jpn", "fre"], { cleaned: se("S01E03"), duration_secs: 48 * MIN })),
    ).toBe(false);
  });
  it("épisode long mais indices forts (fansub + E12) → reste animé", () => {
    expect(
      isAnimeContent(
        f(["jpn"], { filename: "[Group] Show - 12.mkv", cleaned: se("E12"), duration_secs: 45 * MIN }),
      ),
    ).toBe(true);
  });
  it("la durée est ignorée sans saison/épisode (film)", () => {
    expect(scoreAnime(f(["fre"], { duration_secs: 24 * MIN })).score).toBe(0);
    expect(scoreAnime(f(["jpn", "fre"], { duration_secs: 120 * MIN })).score).toBe(4);
  });
  it("durée absente ou nulle → ignorée", () => {
    const a = scoreAnime(f(["jpn"], { cleaned: se("S01E01") })).score;
    expect(scoreAnime(f(["jpn"], { cleaned: se("S01E01"), duration_secs: 0 })).score).toBe(a);
  });
});

describe("scoreAnime — résultat", () => {
  it("expose les indices retenus", () => {
    const r = scoreAnime(f(["jpn", "fre"], { filename: "[Grp] Show - 01.mkv", cleaned: se("E01") }));
    expect(r.reasons.length).toBe(5);
    expect(r.reasons.some((x) => x.includes("fansub"))).toBe(true);
    expect(r.score).toBe(r.reasons.reduce((n, x) => n + parseInt(x, 10), 0));
  });
  it("le seuil est cohérent avec les tests ci-dessus", () => {
    expect(ANIME_THRESHOLD).toBe(3);
  });
});

describe("detectContentKind", () => {
  it("animé", () => {
    expect(detectContentKind(f(["jpn", "fre"], { cleaned: se("S01E01") }))).toBe("anime");
  });
  it("série : saison/épisode sans indice animé", () => {
    expect(detectContentKind(f(["fre", "eng"], { cleaned: se("S01E01") }))).toBe("series");
  });
  it("film : ni saison/épisode ni indice animé", () => {
    expect(detectContentKind(f(["fre", "eng"]))).toBe("movie");
    expect(detectContentKind(f(["fre", "eng"], { cleaned: se("") }))).toBe("movie");
    expect(detectContentKind(f([]))).toBe("movie");
  });
  it("film d'animation japonais → animé", () => {
    expect(detectContentKind(f(["jpn", "fre"]))).toBe("anime");
  });
  it("drama japonais long → série", () => {
    expect(
      detectContentKind(f(["jpn", "fre"], { cleaned: se("S01E05"), duration_secs: 50 * MIN })),
    ).toBe("series");
  });
  it("animé sans piste japonaise identifiée mais numéroté E12 → animé", () => {
    expect(detectContentKind(f(["fre", "eng"], { cleaned: se("E12") }))).toBe("anime");
  });
});

describe("correction manuelle du type (content_kind_override)", () => {
  const animeLike = f(["jpn", "fre"], { cleaned: se("S01E01") }); // détecté « anime »
  const seriesLike = f(["fre", "eng"], { cleaned: se("S01E01") }); // détecté « série »

  it("sans correction : détection automatique inchangée", () => {
    expect(detectContentKind(animeLike)).toBe("anime");
    expect(detectContentKind(seriesLike)).toBe("series");
  });
  it("une correction l'emporte sur la détection", () => {
    expect(detectContentKind({ ...animeLike, content_kind_override: "series" })).toBe("series");
    expect(detectContentKind({ ...seriesLike, content_kind_override: "anime" })).toBe("anime");
    expect(detectContentKind({ ...seriesLike, content_kind_override: "movie" })).toBe("movie");
  });
  it("detectContentKindAuto ignore la correction", () => {
    expect(detectContentKindAuto({ ...animeLike, content_kind_override: "movie" })).toBe("anime");
  });
  it("isAnimeContent suit la correction (nommage)", () => {
    expect(isAnimeContent({ ...seriesLike, content_kind_override: "anime" })).toBe(true);
    expect(isAnimeContent({ ...animeLike, content_kind_override: "series" })).toBe(false);
  });
  it("null / valeur inconnue → détection automatique", () => {
    expect(detectContentKind({ ...animeLike, content_kind_override: null })).toBe("anime");
    expect(detectContentKind({ ...animeLike, content_kind_override: "zzz" as never })).toBe("anime");
  });
});
