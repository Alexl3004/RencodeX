import { describe, expect, it } from "vitest";
import type { CleanedName } from "#lib/stores/types";
import { markWords, originLabel, originSpan, splitAt } from "../nameOrigin";

const cleaned = (o: Partial<CleanedName>): CleanedName => ({
  title: "", year: "", season_episode: "", edition: "", resolution: "", source: "", hdr: "", provider: "", audio_tags: "", suggested: "", ...o,
});
const RAW = "Avengers.Doomsday.2026.2160p.DCP.SDR.AC3.H265-AOC.mkv";
const FILM = cleaned({ title: "Avengers Doomsday", year: "2026", resolution: "2160P", source: "DCP" });
const read = (raw: string, id: string, c: CleanedName) => {
  const s = originSpan(raw, id, c);
  return s && raw.slice(s.start, s.end);
};

describe("originSpan", () => {
  it("retrouve chaque bloc lu dans le nom", () => {
    expect(["title", "year", "resolution", "source"].map((id) => read(RAW, id, FILM))).toEqual(["Avengers.Doomsday", "2026", "2160p", "DCP"]);
  });
  it("épisode, sous ses différentes écritures", () => {
    expect(read("Severance.S02E03.1080p.mkv", "se", cleaned({ season_episode: "S02E03" }))).toBe("S02E03");
    expect(read("Severance 2x03.mkv", "se", cleaned({ season_episode: "S02E03" }))).toBe("2x03");
    expect(read("[SubsPlease] Frieren - 12 (1080p).mkv", "se", cleaned({ season_episode: "E12" }))).toBe("12");
  });
  it("un titre qui est une année ne prend pas la place de l'année", () => {
    const c = cleaned({ title: "1917", year: "2019" });
    expect([read("1917.2019.mkv", "title", c), read("1917.2019.mkv", "year", c)]).toEqual(["1917", "2019"]);
  });
  it("nouvelles sources, HDR combiné et 8K", () => {
    expect(read("Film.2020.HDTS.mkv", "source", cleaned({ source: "Telesync" }))).toBe("HDTS");
    expect(read("Film.2020.WEB-DLRip.mkv", "source", cleaned({ source: "WEBRip" }))).toBe("WEB-DLRip");
    expect(read("Film.2020.BDRemux.mkv", "source", cleaned({ source: "Remux" }))).toBe("BDRemux");
    expect(read("Film.2020.DV.HDR10Plus.x265.mkv", "hdr", cleaned({ hdr: "DV HDR10+" }))).toBe("DV.HDR10Plus");
    expect(read("Film.2020.8K.mkv", "resolution", cleaned({ resolution: "4320P" }))).toBe("8K");
  });
  it("source écrite autrement que son libellé", () => {
    expect(read("Film.2020.Blu-Ray.mkv", "source", cleaned({ source: "BluRay" }))).toBe("Blu-Ray");
    expect(read("Film.2020.WEBDL.mkv", "source", cleaned({ source: "WEB-DL" }))).toBe("WEBDL");
  });
  it("rien pour un bloc absent ou qui ne vient pas du nom", () => {
    expect(read(RAW, "edition", FILM)).toBeNull();
    expect(read(RAW, "codec", FILM)).toBeNull();
  });
});

describe("découpe du nom", () => {
  const join = (s: { text: string }[]) => s.map((x) => x.text).join("");
  it("garde le nom entier", () => {
    expect(join(splitAt(RAW, originSpan(RAW, "source", FILM)))).toBe(RAW);
    expect(join(markWords(RAW, ["SDR", "AC3", "H265-AOC"]))).toBe(RAW);
  });
  it("barre les mots retirés, entiers seulement", () => {
    expect(markWords(RAW, ["SDR", "AC3", "H265-AOC"]).filter((s) => s.on).map((s) => s.text)).toEqual(["SDR", "AC3", "H265-AOC"]);
    expect(markWords("DUALITY.DUAL.mkv", ["DUAL"]).filter((s) => s.on)).toHaveLength(1);
    expect(markWords("[SubsPlease] Frieren.mkv", ["[SubsPlease]"])[0]).toEqual({ text: "[SubsPlease]", on: true });
    expect(markWords(RAW, [])).toEqual([{ text: RAW, on: false }]);
  });
});

describe("originLabel", () => {
  const of = (id: string, written: string, o = {}) => originLabel(id, { cleaned: FILM, tmdbTitle: false, written, ...o });
  it("dit quand la valeur ne vient pas du nom", () => {
    expect(of("title", "Avengers Doomsday")).toBe("Nom du fichier");
    expect(of("title", "Avengers - L'ère", { tmdbTitle: true })).toBe("Fiche TMDB");
    expect(of("year", "(2026)")).toBe("Nom du fichier");
    expect(of("year", "(2025)")).toBe("Fiche TMDB");
    expect(of("resolution", "1080P")).toBe("Taille mesurée de l'image");
    expect(of("edition", "")).toBe("Rien trouvé dans le nom");
  });
});
