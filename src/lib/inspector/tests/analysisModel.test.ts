import { describe, it, expect } from "vitest";
import { containerTags, lookupOrigin, nameBreakdown } from "../analysisModel";
import type { CleanedName } from "#lib/stores/types";

const cleaned = (o: Partial<CleanedName>): CleanedName => ({
  title: "", year: "", season_episode: "", edition: "", resolution: "", source: "", hdr: "", provider: "", audio_tags: "", suggested: "", ...o,
});

describe("nameBreakdown", () => {
  it("retrouve chaque valeur dans le nom, séparateurs et casse indifférents", () => {
    const b = nameBreakdown(
      "Kannagi.Crazy.Shrine.Maidens.S01E01.1080p.BluRay.x265-GRP.mkv",
      cleaned({ title: "Kannagi Crazy Shrine Maidens", season_episode: "S01E01", resolution: "1080P", source: "BluRay" }),
    );
    expect(b.stem).toBe("Kannagi.Crazy.Shrine.Maidens.S01E01.1080p.BluRay.x265-GRP");
    const fields = b.segments.filter((s) => s.kind === "field").map((s) => [s.text, s.kind === "field" ? s.field : ""]);
    expect(fields).toEqual([
      ["Kannagi.Crazy.Shrine.Maidens", "title"], ["S01E01", "season_episode"], ["1080p", "resolution"], ["BluRay", "source"],
    ]);
    expect(b.ignored).toEqual(["x265", "GRP"]);
    expect(b.segments.map((s) => s.text).join("")).toBe(b.stem);
  });

  it("une valeur normalisée absente du nom : ligne présente, non localisée", () => {
    const b = nameBreakdown("Show S01E03.mkv", cleaned({ title: "Show", season_episode: "S01E03", year: "2019" }));
    const year = b.rows.find((r) => r.field === "year")!;
    expect(year.value).toBe("2019");
    expect(year.located).toBe(false);
  });

  it("tags audio multiples cherchés un par un", () => {
    const b = nameBreakdown("Film.2020.MULTI.VOSTFR.mkv", cleaned({ title: "Film", year: "2020", audio_tags: "VOSTFR MULTI" }));
    expect(b.segments.filter((s) => s.kind === "field" && s.field === "audio_tags").map((s) => s.text)).toEqual(["MULTI", "VOSTFR"]);
    expect(b.ignored).toEqual([]);
  });

  it("ne prend pas un morceau de mot (« 2020 » dans « 20201 »)", () => {
    const b = nameBreakdown("Film 20201 2020.mkv", cleaned({ title: "Film", year: "2020" }));
    const seg = b.segments.find((s) => s.kind === "field" && s.field === "year")!;
    expect(b.stem.indexOf(seg.text, 10)).toBe(11);
  });
});

describe("lookupOrigin", () => {
  it("titre du nom, sinon dossier parent", () => {
    expect(lookupOrigin({ path: "C:\\TV\\Show\\Show.S01E03.mkv", cleaned: cleaned({ title: "Show" }) }).origin).toMatch(/nom du fichier/);
    expect(lookupOrigin({ path: "C:\\TV\\Bluey\\01.mkv", cleaned: cleaned({ title: "" }) })).toMatchObject({ title: "Bluey" });
  });
});

describe("containerTags", () => {
  it("trie, met les clés en minuscules et retire les vides", () => {
    expect(containerTags({ TITLE: "X", encoder: "lavf", empty: " " })).toEqual([
      { key: "encoder", value: "lavf" }, { key: "title", value: "X" },
    ]);
  });
});
