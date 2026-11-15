import { describe, it, expect } from "vitest";
import { scoreAnimation, detectAnimationAuto, detectContentKindAuto, type KindInput } from "../files/mediaKind";
import { detectProfileKey } from "../encoding/contentProfiles";
import { isKnownAnimationTitle, isJapaneseAnimationTitle, normalizeTitle } from "../files/animationTitles";

const MIN = 60;
const f = (extra: Partial<KindInput>): KindInput => ({ audio_langs: ["fre"], ...extra });

describe("animation — dossier parent", () => {
  it("animation — dossier parent", () => {
    for (const path of [
    "/Films/Animation Disney/x.mkv",
    "/Films/Films d'animation (1080p)/x.mkv",
    "/Films/Animation - Films/x.mkv",
    "D:\\Séries TV animées\\Serie\\x.mkv",
    "/Dessins animés/x.mkv",
    "/Cartoons/x.mkv",
  ]) {
      expect(detectAnimationAuto(f({ path, filename: "x.mkv" }))).toBe(true);
    }
    // le nom du fichier lui-même n'est pas un dossier
    {
      expect(scoreAnimation(f({ path: "/Films/Animation.mkv", filename: "x.mkv" })).score).toBe(0);
    }
    // dossiers ordinaires → pas d'animation
    {
      expect(detectAnimationAuto(f({ path: "/Films/Action/x.mkv", filename: "x.mkv" }))).toBe(false);
      expect(detectAnimationAuto(f({ path: "/Films/Animal Kingdom/x.mkv", filename: "x.mkv" }))).toBe(false);
    }
  });
});

describe("animation — mots-clés du nom", () => {
  it("animation — mots-clés du nom", () => {
    // « animée » / « animated » / « toon »
    {
      expect(detectAnimationAuto(f({ filename: "Serie.animee.S01E01.mkv" }))).toBe(true);
      expect(detectAnimationAuto(f({ filename: "Show.Animated.S01E01.mkv" }))).toBe(true);
    }
    // pas de faux positif sur « animal », « animaux »
    {
      expect(detectAnimationAuto(f({ filename: "Animal.Kingdom.2010.mkv" }))).toBe(false);
      expect(detectAnimationAuto(f({ filename: "Les.Animaux.Fantastiques.2016.mkv" }))).toBe(false);
    }
  });
});

describe("animation — tags du conteneur", () => {
  it("animation — tags du conteneur", () => {
    // genre = Animation → animation
    {
      expect(detectAnimationAuto(f({ format_tags: { genre: "Animation, Famille" } }))).toBe(true);
      expect(detectAnimationAuto(f({ format_tags: { GENRE: "Animation" } }))).toBe(true);
    }
    // simple mention dans la description : insuffisant seul
    {
      expect(detectAnimationAuto(f({ format_tags: { description: "Un film d'animation" } }))).toBe(false);
    }
    // genre sans rapport → rien
    {
      expect(detectAnimationAuto(f({ format_tags: { genre: "Drame" } }))).toBe(false);
    }
  });
});

describe("animation — titres connus", () => {
  const c = (title: string, year = "") => ({ title, year, season_episode: "" });
  it("animation — titres connus", () => {
    // titre nettoyé
    {
      expect(detectAnimationAuto(f({ cleaned: c("Le Roi Lion", "1994") }))).toBe(true);
      expect(detectAnimationAuto(f({ cleaned: c("Toy Story", "1995") }))).toBe(true);
      expect(detectAnimationAuto(f({ cleaned: c("roi lion") }))).toBe(true); // article ignoré
      expect(detectAnimationAuto(f({ cleaned: c("Vice Versa") }))).toBe(true); // « Vice-Versa » : ponctuation ignorée
    }
    // dossier parent « Bluey/Season 1 »
    {
      expect(detectAnimationAuto(f({ path: "/series/Bluey/Season 1/x.mkv", cleaned: c("Episode") }))).toBe(true);
    }
    // titre ambigu : l'année est exigée
    {
      expect(isKnownAnimationTitle("Soul", "2020")).toBe(true);
      expect(isKnownAnimationTitle("Soul", "1973")).toBe(false);
      expect(isKnownAnimationTitle("Soul", "")).toBe(false);
      expect(isKnownAnimationTitle("Up", "2009")).toBe(true);
      expect(isKnownAnimationTitle("Up", "")).toBe(false);
    }
    // normalisation (accents, casse, ponctuation)
    {
      expect(normalizeTitle("L'Âge de glace")).toBe("l age de glace");
      expect(isKnownAnimationTitle("L'AGE DE GLACE")).toBe(true);
    }
  });
});

describe("detectProfileKey — bout en bout", () => {
  const c = (title: string, year: string, se = "") => ({ title, year, season_episode: se });
  it("detectProfileKey — bout en bout", () => {
    // film d'animation sans mot-clé
    {
      expect(detectProfileKey(f({ filename: "Shrek.2001.mkv", cleaned: c("Shrek", "2001"), duration_secs: 90 * MIN }))).toBe("animation_movie");
    }
    // série d'animation sans mot-clé
    {
      expect(detectProfileKey(f({ filename: "Les.Simpson.S12E03.mkv", cleaned: c("Les Simpson", "", "S12E03"), duration_secs: 22 * MIN }))).toBe("animation_series");
    }
    // film live ordinaire reste « movie »
    {
      expect(detectProfileKey(f({ filename: "Heat.1995.mkv", cleaned: c("Heat", "1995"), duration_secs: 170 * MIN }))).toBe("movie");
    }
    // correction manuelle prioritaire
    {
      expect(detectProfileKey(f({ cleaned: c("Shrek", "2001"), animation_override: false }))).toBe("movie");
    }
  });
});

describe("titres japonais (origin: jp) — non-régression lot 0", () => {
  const c = (title: string, year = "", se = "") => ({ title, year, season_episode: se });
  const GHIBLI: [string, string][] = [
    ["Le Voyage de Chihiro", "2001"], ["Spirited Away", "2001"], ["Princesse Mononoké", "1997"],
    ["Mon voisin Totoro", "1988"], ["Ponyo sur la falaise", "2008"],
  ];

  it("titres japonais (origin: jp) — non-régression lot 0", () => {
    for (const [title, year] of GHIBLI) {
      expect(isJapaneseAnimationTitle(title, year)).toBe(true);
      expect(isKnownAnimationTitle(title, year)).toBe(true);
    }
    // les titres occidentaux ne sont pas marqués japonais
    {
      for (const t of ["Le Roi Lion", "Toy Story", "Shrek", "Bluey", "Persepolis", "Arcane"]) {
        expect(isJapaneseAnimationTitle(t)).toBe(false);
      }
      expect(isJapaneseAnimationTitle("Soul", "2020")).toBe(false);
    }
    // article et ponctuation ignorés comme pour la liste générale
    {
      expect(isJapaneseAnimationTitle("princesse mononoke")).toBe(true);
      expect(isJapaneseAnimationTitle("VOYAGE DE CHIHIRO")).toBe(true);
    }
    for (const [title, year] of GHIBLI) {
      const file = f({ audio_langs: ["fre"], filename: `${title}.${year}.MULTi.1080p.mkv`, cleaned: c(title, year), duration_secs: 120 * MIN });
      expect(detectContentKindAuto(file)).not.toBe("anime");
      expect(detectProfileKey(file)).toBe("animation_movie");
    }
    // Ghibli avec piste japonaise → kind anime (inchangé), préréglage « animation_movie »
    {
      const file = f({ audio_langs: ["jpn", "fre"], filename: "Le.Voyage.de.Chihiro.2001.mkv", cleaned: c("Le Voyage de Chihiro", "2001"), duration_secs: 125 * MIN });
      expect(detectContentKindAuto(file)).toBe("anime");
      expect(detectProfileKey(file)).toBe("animation_movie");
    }
  });
});
