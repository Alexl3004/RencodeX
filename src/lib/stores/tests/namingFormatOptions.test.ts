import { describe, it, expect } from "vitest";
import {
  buildOutputName, buildOutputNameFromTemplate, buildTagValues, formatAudioCodecTag, smallWordsTitleCase, stripAccents,
} from "../naming";
import type { CleanedName, TagId } from "../types";

function makeCleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Mon Film", year: "2020", season_episode: "", edition: "", resolution: "1080p", source: "BluRay",
    hdr: "", provider: "", audio_tags: "", suggested: "", ...overrides,
  };
}

const ORDER: TagId[] = ["title", "year", "audio", "resolution", "codec", "bitdepth", "audioCodec"];

describe("casse « Titre (petits mots) »", () => {
  it("casse « Titre (petits mots) »", () => {
    // petits mots en minuscules sauf en début de titre
    {
      expect(smallWordsTitleCase("le seigneur DES anneaux")).toBe("Le Seigneur des Anneaux");
      expect(smallWordsTitleCase("the lord of the rings")).toBe("The Lord of the Rings");
      expect(smallWordsTitleCase("l'été à paris")).toBe("L'Été à Paris");
    }
    // appliquée au titre du nom
    {
      const v = buildTagValues(makeCleaned({ title: "la belle et la bête" }), "VF", "S01E01", "AAC", "", { titleCase: "title_small" });
      expect(v.title).toBe("La Belle et la Bête");
    }
  });
});

describe("année entre crochets", () => {
  it("[2020], et l'année en double en fin de titre est retirée", () => {
    const v = buildTagValues(makeCleaned({ title: "Mon Film [2020]" }), "VF", "S01E01", "AAC", "", { yearFormat: "brackets" });
    expect(v.year).toBe("[2020]");
    expect(v.title).toBe("Mon Film");
  });
});

describe("séparateur tiret", () => {
  it("séparateur tiret", () => {
    // les espaces deviennent des tirets, sans tiret en double
    {
      expect(buildOutputName(makeCleaned(), "VF", "S01E01", "AAC", ORDER, "", { tagSeparator: "-", yearFormat: "plain" }))
        .toBe("Mon-Film-2020-VF-1080P-H265-10bit-AAC");
    }
    // gabarit : même règle
    {
      expect(buildOutputNameFromTemplate("{title} {year} {team}", makeCleaned(), "VF", "S01E01", "AAC", "", { tagSeparator: "-", yearFormat: "plain" }))
        .toBe("Mon-Film-2020");
    }
  });
});

describe("format du tag de profondeur", () => {
  it("10bit par défaut, 10-bit ou 10Bit au choix ; jamais en copie", () => {
    expect(buildTagValues(makeCleaned(), "VF").bitdepth).toBe("10bit");
    expect(buildTagValues(makeCleaned(), "VF", "S01E01", "AAC", "", { bitDepthFormat: "10-bit" }).bitdepth).toBe("10-bit");
    expect(buildTagValues(makeCleaned(), "VF", "S01E01", "AAC", "", { bitDepthFormat: "10Bit", videoMode: "copy" }).bitdepth).toBe("");
  });
});

describe("codecs audio Dolby", () => {
  it("codecs audio Dolby", () => {
    // style Dolby : AC3 → DD, EAC3 → DDP ; les autres codecs ne bougent pas
    {
      expect(formatAudioCodecTag("AC3", "dolby")).toBe("DD");
      expect(formatAudioCodecTag("AAC-EAC3", "dolby")).toBe("AAC-DDP");
      expect(formatAudioCodecTag("TrueHD", "dolby")).toBe("TrueHD");
      expect(formatAudioCodecTag("DDP", "codec")).toBe("EAC3");
    }
    // appliqué au tag du nom
    {
      expect(buildTagValues(makeCleaned(), "VF", "S01E01", "EAC3", "", { audioCodecStyle: "dolby" }).audioCodec).toBe("DDP");
    }
  });
});

describe("retirer les accents", () => {
  it("retirer les accents", () => {
    // lettres accentuées et ligatures
    {
      expect(stripAccents("Pokémon : L'Œuvre à Noël")).toBe("Pokemon : L'OEuvre a Noel");
    }
    // appliqué au nom final (tags et gabarit), seulement si activé
    {
      const c = makeCleaned({ title: "Amélie" });
      expect(buildOutputName(c, "VF", "S01E01", "AAC", ["title", "year"], "", { stripAccents: true, yearFormat: "plain" })).toBe("Amelie 2020");
      expect(buildOutputName(c, "VF", "S01E01", "AAC", ["title"], "", {})).toBe("Amélie");
      expect(buildOutputNameFromTemplate("{title}", c, "VF", "S01E01", "AAC", "", { stripAccents: true })).toBe("Amelie");
    }
  });
});
