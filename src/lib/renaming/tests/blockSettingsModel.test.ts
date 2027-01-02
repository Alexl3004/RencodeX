import { describe, it, expect } from "vitest";
import { BLOCKS, GLOBAL_OPTIONS, blockDef, blockRows, optionsFor } from "../blockSettingsModel";
import { DEFAULT_TAG_ORDER, TEMPLATE_EXTRA_VARIABLES } from "#lib/stores/naming";

// Nommage › Nom de sortie : les réglages de l'ancienne page « Mise en forme » rangés par bloc du nom.

describe("blocs connus", () => {
  it("un bloc par tag et par variable du gabarit, sans doublon", () => {
    const ids = BLOCKS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of DEFAULT_TAG_ORDER) expect(blockDef(id), id).toBeDefined();
    for (const v of TEMPLATE_EXTRA_VARIABLES) expect(blockDef(v.id), v.id).toBeDefined();
  });

  it("chaque réglage de l'ancienne page « Mise en forme » a exactement une place", () => {
    const all = [...BLOCKS.flatMap((b) => b.options), ...GLOBAL_OPTIONS].map((o) => o.id);
    expect(new Set(all).size).toBe(all.length);
    for (const id of ["titleCase", "seasonEpisodeFormat", "episodeFormat", "yearFormat", "keepJapaneseVer", "resolutionCase",
      "codecFormat", "bitDepthFormat", "audioCodecStyle", "webSourceFormat", "dcpSourceFormat", "sourceCase", "providerCase", "tagSeparator",
      "stripAccents", "team", "tmdbYearFallback", "titleSource", "tmdbIdInName"] as const) {
      expect(all, id).toContain(id);
    }
  });

  it("les réglages vont sur le bloc qu'ils mettent en forme", () => {
    expect(blockDef("resolution")!.options.map((o) => o.id)).toEqual(["resolutionCase"]);
    expect(blockDef("year")!.options.map((o) => o.id)).toEqual(["yearFormat", "tmdbYearFallback"]);
    expect(blockDef("japver")!.options.map((o) => o.id)).toEqual(["keepJapaneseVer"]);
    expect(GLOBAL_OPTIONS.map((o) => o.id)).toEqual(["tagSeparator", "stripAccents"]);
  });
});

describe("optionsFor", () => {
  const ids = (source: string) => optionsFor(blockDef("source")!, source).map((o) => o.id);
  it("ne garde que l'écriture qui concerne la source lue", () => {
    expect([ids("WEB-DL"), ids("WEBRip"), ids("DCP"), ids("BluRay"), ids("WEB-HR")]).toEqual(
      [["webSourceFormat"], ["webSourceFormat"], ["dcpSourceFormat"], ["sourceCase"], ["sourceCase"]]);
  });
  it("sans source, ou pour un autre bloc, tout reste proposé", () => {
    expect(ids("")).toHaveLength(3);
    expect(optionsFor(blockDef("title")!, "DCP")).toHaveLength(2);
  });
});

describe("blockRows", () => {
  it("blocs du nom d'abord, dans leur ordre, puis les absents", () => {
    const rows = blockRows(["title", "se", "resolution", "title"]);
    expect(rows.slice(0, 3).map((r) => [r.def.id, r.inName])).toEqual([["title", true], ["se", true], ["resolution", true]]);
    expect(rows.slice(3).every((r) => !r.inName)).toBe(true);
    expect(rows.map((r) => r.def.id)).toContain("channels");
    expect(rows).toHaveLength(BLOCKS.length);
  });

  it("l'ID TMDB a son interrupteur (ajout / retrait dans les trois gabarits)", () => {
    expect(blockRows(["tmdbid"])[0].options.map((o) => o.id)).toEqual(["tmdbIdInName"]);
  });

  it("ignore les variables inconnues", () => {
    expect(blockRows(["titel", "year"])[0].def.id).toBe("year");
  });
});
