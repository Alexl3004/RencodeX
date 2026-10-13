import { describe, it, expect } from "vitest";
import {
  ANIMATION_THRESHOLD,
  detectAnimationAuto,
  isAnimationContent,
  looksLikeEpisode,
  scoreAnimation,
  type KindInput,
} from "../files/mediaKind";
import {
  PROFILE_KEYS,
  detectProfileKey,
  pickContentProfile,
  pickPreset,
  sanitizeContentProfiles,
} from "../encoding/contentProfiles";
import { defaultAutoRules } from "../encoding/autoPreset";
import type { StreamInfo } from "../types";

const MIN = 60;
const f = (extra: Partial<KindInput> = {}): KindInput => ({ audio_langs: ["fre", "eng"], ...extra });
const se = (season_episode: string) => ({ season_episode });

describe("scoreAnimation — indices", () => {
  it("aucun indice → 0", () => {
    expect(scoreAnimation(f({ filename: "Inception.2010.1080p.mkv" })).score).toBe(0);
  });
  it("dossier « Animation » (Windows et POSIX) → animation", () => {
    expect(detectAnimationAuto(f({ path: "D:\\Films\\Animation\\Coco.mkv" }))).toBe(true);
    expect(detectAnimationAuto(f({ path: "/media/Dessins animés/Coco.mkv" }))).toBe(true);
    expect(detectAnimationAuto(f({ path: "E:\\Films d'animation\\Coco.mkv" }))).toBe(true);
    expect(detectAnimationAuto(f({ path: "E:\\Séries animation\\Show\\S01E01.mkv" }))).toBe(true);
  });
  it("le nom du fichier lui-même n'est pas un dossier", () => {
    expect(detectAnimationAuto(f({ path: "D:\\Films\\Animation.mkv" }))).toBe(false);
  });
  it("un dossier qui contient seulement le mot (« Animations de Noël 2019 ») ne compte pas", () => {
    expect(detectAnimationAuto(f({ path: "D:\\Animations de Noël 2019\\x.mkv" }))).toBe(false);
  });
  it("mot-clé dans le nom : animation, animated, cartoon, dessin animé", () => {
    for (const filename of [
      "Show.Animation.S01E01.mkv",
      "Movie.Animated.2019.mkv",
      "Cartoon Show - S02E03.mkv",
      "Un.Dessin.Anime.Culte.2001.mkv",
    ]) {
      expect(detectAnimationAuto(f({ filename })), filename).toBe(true);
    }
  });
  it("pas de faux positif sur un mot qui contient « animation » (« Reanimation »)", () => {
    expect(detectAnimationAuto(f({ filename: "Reanimation.2018.mkv" }))).toBe(false);
  });
  it("un studio seul ne suffit pas, avec un autre indice si", () => {
    const studio = f({ filename: "Pixar.Short.Collection.mkv" });
    expect(scoreAnimation(studio).score).toBeLessThan(ANIMATION_THRESHOLD);
    expect(detectAnimationAuto({ ...studio, path: "D:\\Cartoons\\Pixar.Short.Collection.mkv" })).toBe(true);
  });
  it("la correction manuelle l'emporte dans les deux sens", () => {
    expect(isAnimationContent(f({ filename: "x.mkv", animation_override: true }))).toBe(true);
    expect(isAnimationContent(f({ path: "D:\\Animation\\x.mkv", animation_override: false }))).toBe(false);
  });
});

describe("looksLikeEpisode — repli film / série", () => {
  it("marqueur d'épisode → oui", () => {
    expect(looksLikeEpisode(f({ cleaned: se("S01E02") }))).toBe(true);
  });
  it("durée d'épisode sans année → oui", () => {
    expect(looksLikeEpisode(f({ filename: "Mon episode.mkv", duration_secs: 22 * MIN }))).toBe(true);
  });
  it("court-métrage ou long-métrage → non", () => {
    expect(looksLikeEpisode(f({ filename: "Short.mkv", duration_secs: 7 * MIN }))).toBe(false);
    expect(looksLikeEpisode(f({ filename: "Film.mkv", duration_secs: 95 * MIN }))).toBe(false);
  });
  it("année dans le nom → film, mais « 1920x1080 » n'est pas une année", () => {
    expect(looksLikeEpisode(f({ filename: "Truc (2019).mkv", duration_secs: 22 * MIN }))).toBe(false);
    expect(looksLikeEpisode(f({ filename: "Truc.1920x1080.mkv", duration_secs: 22 * MIN }))).toBe(true);
  });
});

describe("detectProfileKey", () => {
  const dir = { path: "D:\\Animation\\x.mkv" };
  it("live action inchangé : film / série", () => {
    expect(detectProfileKey(f({ filename: "Heat.1995.mkv" }))).toBe("movie");
    expect(detectProfileKey(f({ cleaned: se("S01E01") }))).toBe("series");
  });
  it("film d'animation : animation sans marqueur d'épisode, long", () => {
    expect(detectProfileKey(f({ ...dir, filename: "Coco.2017.mkv", duration_secs: 105 * MIN }))).toBe("animation_movie");
  });
  it("série d'animation : marqueur d'épisode", () => {
    expect(detectProfileKey(f({ ...dir, cleaned: se("S02E05") }))).toBe("animation_series");
  });
  it("série d'animation sans marqueur : durée d'épisode et pas d'année", () => {
    expect(detectProfileKey(f({ ...dir, filename: "Le grand voyage.mkv", duration_secs: 22 * MIN }))).toBe("animation_series");
  });
  it("type corrigé à la main en film : pas de repli sur la durée", () => {
    expect(
      detectProfileKey(f({ ...dir, filename: "Le grand voyage.mkv", duration_secs: 22 * MIN, content_kind_override: "movie" })),
    ).toBe("animation_movie");
  });
  it("un animé japonais garde son profil, même dans un dossier Animation", () => {
    expect(detectProfileKey(f({ ...dir, audio_langs: ["jpn"], cleaned: se("E12") }))).toBe("anime");
    expect(detectProfileKey({ audio_langs: ["jpn"], filename: "Your Name.mkv", animation_override: true })).toBe("anime");
  });
  it("animation écartée à la main → film / série", () => {
    expect(detectProfileKey(f({ ...dir, cleaned: se("S01E01"), animation_override: false }))).toBe("series");
  });
});

describe("pickContentProfile — profils d'animation et repli", () => {
  const presets = [{ id: "quality" }, { id: "fast" }, { id: "remux" }];
  it("profil d'animation défini → il est utilisé", () => {
    expect(pickContentProfile("animation_series", { series: "quality", animation_series: "fast" }, presets)).toBe("fast");
  });
  it("sans profil d'animation → celui de la série / du film", () => {
    expect(pickContentProfile("animation_series", { series: "quality" }, presets)).toBe("quality");
    expect(pickContentProfile("animation_movie", { movie: "remux" }, presets)).toBe("remux");
  });
  it("profil d'animation supprimé → repli", () => {
    expect(pickContentProfile("animation_movie", { animation_movie: "gone", movie: "quality" }, presets)).toBe("quality");
  });
  it("le repli ne croise pas film et série", () => {
    expect(pickContentProfile("animation_movie", { series: "quality" }, presets)).toBeNull();
  });
  it("animé : pas de repli", () => {
    expect(pickContentProfile("anime", { movie: "quality", series: "quality" }, presets)).toBeNull();
  });
  it("une configuration existante (film / série / animé) se comporte comme avant", () => {
    const profiles = { movie: "quality", series: "fast", anime: "remux" };
    expect(pickContentProfile("movie", profiles, presets)).toBe("quality");
    expect(pickContentProfile("series", profiles, presets)).toBe("fast");
    expect(pickContentProfile("anime", profiles, presets)).toBe("remux");
  });
});

describe("sanitizeContentProfiles — nouvelles clés", () => {
  it("accepte les profils d'animation, écarte le reste", () => {
    expect(
      sanitizeContentProfiles({ animation_movie: "a", animation_series: "b", docu: "x", animation: "y" }),
    ).toEqual({ animation_movie: "a", animation_series: "b" });
  });
  it("PROFILE_KEYS contient les cinq profils", () => {
    expect(PROFILE_KEYS).toEqual(["movie", "series", "anime", "animation_movie", "animation_series"]);
  });
});

describe("pickPreset avec un profil d'animation", () => {
  const presets = [{ id: "quality" }, { id: "fast" }, { id: "remux" }];
  const h264: StreamInfo[] = [
    { index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1920, height: 1080 },
  ];
  const base = {
    presets, rules: defaultAutoRules(), rulesEnabled: false, streams: h264,
    profiles: { series: "quality", animation_series: "fast" }, profilesEnabled: true, profilesFirst: true,
  };
  it("série d'animation → profil d'animation", () => {
    expect(pickPreset({ ...base, kind: "animation_series" })).toBe("fast");
  });
  it("série classique → profil série", () => {
    expect(pickPreset({ ...base, kind: "series" })).toBe("quality");
  });
});
