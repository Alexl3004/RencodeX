import { describe, it, expect } from "vitest";
import { isJapaneseAnimationTitle, isKnownAnimationTitle } from "../files/animationTitles";
import { scoreAnimation, scoreAnime, detectAnimationAuto, type KindInput } from "../files/mediaKind";
import { resolveDetection } from "../files/resolveDetection";
import { detectProfileKey } from "../encoding/contentProfiles";

const MIN = 60;
const c = (title: string, year = "") => ({ title, year, season_episode: "" });
const film = (filename: string, title: string, audio: string[], extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: audio, filename, path: `C:\\Films\\${filename}`, duration_secs: 100 * MIN, cleaned: c(title), ...extra,
});

/** Les quatre films mesurés : nom du fichier tel quel, titre tel que le nettoyage le produit (casse de titre, « v2 » conservé). */
const CASES: [string, string, string][] = [
  ["Black Clover - Sword of the Wizard King.mkv", "Black Clover - Sword Of The Wizard King", "Black Clover"],
  ["Blue Lock The Movie EPISODE NAGI v2.mkv", "Blue Lock The Movie Episode Nagi V2", "Blue Lock"],
  ["The Quintessential Quintuplets Movie.mp4", "The Quintessential Quintuplets Movie", "Quintuplets"],
  ["Toaru Majutsu no Index - The Miracle of Endymion.mkv", "Toaru Majutsu no Index - The Miracle Of Endymion", "Toaru"],
];

describe("films tirés d'animés — liste de titres", () => {
  it.each(CASES)("« %s » → titre connu, japonais", (_file, title) => {
    expect(isKnownAnimationTitle(title)).toBe(true);
    expect(isJapaneseAnimationTitle(title)).toBe(true);
  });

  it.each(CASES)("« %s » sans piste JPN (VF seule) → animation_movie, kind non « anime »", (filename, title) => {
    const f = film(filename, title, ["fre"]);
    expect(detectAnimationAuto(f)).toBe(true);
    expect(resolveDetection(f)).toMatchObject({ kind: "movie", animation: true, source: "heuristic" });
    expect(detectProfileKey(f)).toBe("animation_movie");
  });

  it.each(CASES)("« %s » avec piste JPN en tête → animation_movie, et l'audio suit toujours kind", (filename, title) => {
    const f = film(filename, title, ["jpn", "fre"]);
    expect(detectProfileKey(f)).toBe("animation_movie");
  });

  it("variante d'écriture anglaise de Toaru", () => {
    expect(isKnownAnimationTitle("A Certain Magical Index: The Miracle of Endymion")).toBe(true);
  });

  it("numéro de version ignoré, mais pas n'importe quelle fin de titre", () => {
    expect(isKnownAnimationTitle("Toy Story v2")).toBe(true);
    expect(isKnownAnimationTitle("Toy Story 2")).toBe(false);
    expect(isKnownAnimationTitle("Toy Story Version")).toBe(false);
  });

  it("titres ambigus avec année exigée : toujours refusés sans année (v2 ne change rien)", () => {
    expect(isKnownAnimationTitle("Soul v2", "")).toBe(false);
  });
});

describe("scoreAnimation — mot « Movie »", () => {
  const pts = (f: KindInput) => scoreAnimation(f).reasons.filter((r) => r.includes("Movie"));

  it("« Black Clover the Movie » avec piste japonaise → +2", () => {
    const f = film("Black Clover the Movie.mkv", "Black Clover The Movie", ["jpn", "fre"]);
    expect(scoreAnime(f).score).toBeGreaterThanOrEqual(2);
    expect(scoreAnimation(f).score).toBe(2);
    expect(pts(f)).toHaveLength(1);
  });

  it("« Demon Slayer Movie » avec groupe de fansub → +2", () => {
    const f = film("[SubsPlease] Demon Slayer Movie.mkv", "Demon Slayer Movie", ["fre"]);
    expect(scoreAnimation(f).score).toBe(2);
  });

  it("« Random Movie 2024 » (film live) → 0", () => {
    const f = film("Random.Movie.2024.MULTi.1080p.mkv", "Random Movie", ["eng", "fre"], { cleaned: c("Random Movie", "2024") });
    expect(scoreAnimation(f).score).toBe(0);
  });

  it("« Spider-Man Movie » sans indice animé → 0", () => {
    const f = film("Spider-Man Movie.mkv", "Spider-Man Movie", ["eng"]);
    expect(scoreAnimation(f).score).toBe(0);
  });

  it("« Movie » dans un mot ou un dossier ne compte pas", () => {
    expect(scoreAnimation(film("Moviegoer.2020.mkv", "Moviegoer", ["jpn"])).score).toBe(0);
    expect(scoreAnimation(film("Show.mkv", "Show", ["jpn"], { path: "C:\\Movie\\Show.mkv" })).score).toBe(0);
  });

  it("+2 ne franchit pas le seuil seul : « Movie » + piste jpn reste « Film »", () => {
    const f = film("Some Show Movie.mkv", "Some Show Movie", ["fre", "jpn"]);
    expect(detectAnimationAuto(f)).toBe(false);
  });

  it("+2 complète un autre indice : « Movie » + studio d'animation franchit le seuil", () => {
    const f = film("Pixar Short Movie.mkv", "Pixar Short Movie", ["jpn"]);
    expect(scoreAnimation(f).score).toBe(4);
    expect(detectAnimationAuto(f)).toBe(true);
  });
});
