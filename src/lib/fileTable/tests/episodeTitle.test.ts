import { describe, it, expect } from "vitest";
import { episodeTitleOf } from "../rowModel";
import type { CleanedName } from "#lib/stores/types";

const cn = (o: Partial<CleanedName>): CleanedName => ({
  title: "", year: "", season_episode: "", edition: "", resolution: "", source: "", hdr: "", provider: "", audio_tags: "", suggested: "", ...o,
});

describe("episodeTitleOf", () => {
  it("lit le titre après le numéro d'épisode", () => {
    expect(episodeTitleOf("Kannagi Crazy Shrine Maidens - S01E03 - The School's Goddess.mkv",
      cn({ title: "Kannagi Crazy Shrine Maidens", season_episode: "S01E03" }))).toBe("The School's Goddess");
  });

  it("s'arrête au champ reconnu suivant et remplace les points", () => {
    expect(episodeTitleOf("Show.Name.S02E05.The.Long.Night.1080p.WEB-DL.mkv",
      cn({ title: "Show Name", season_episode: "S02E05", resolution: "1080p", source: "WEB-DL" }))).toBe("The Long Night");
  });

  it("s'arrête à un crochet ou une parenthèse", () => {
    expect(episodeTitleOf("Show - S01E01 - Pilot [ABCD1234].mkv", cn({ title: "Show", season_episode: "S01E01" }))).toBe("Pilot");
  });

  it("vide sans titre après l'épisode ou sans épisode", () => {
    expect(episodeTitleOf("[KH] The Sacred Blacksmith S01E03 BluRay 1080p.mkv",
      cn({ title: "The Sacred Blacksmith", season_episode: "S01E03", source: "BluRay", resolution: "1080p" }))).toBe("");
    expect(episodeTitleOf("Dune 2021 2160p.mkv", cn({ title: "Dune", year: "2021", resolution: "2160p" }))).toBe("");
    expect(episodeTitleOf("Show S01E04 - 01.mkv", cn({ title: "Show", season_episode: "S01E04" }))).toBe("");
  });
});
