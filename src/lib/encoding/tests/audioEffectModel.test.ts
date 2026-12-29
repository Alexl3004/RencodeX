import { describe, expect, it } from "vitest";
import { codecUse, countFiles, groupEffect, trackNote, type EffectFile, type EffectTrack } from "../audioEffectModel";

const flac: EffectTrack = { lang: "jpn", from: "FLAC 2.0", title: "", srcId: "flac", copy: false, to: "AAC 192 kb/s" };
const eac3: EffectTrack = { lang: "fre", from: "E-AC3 5.1", title: "", srcId: "eac3", copy: true, to: "" };
const file = (title: string, ep: string, tracks: EffectTrack[], more: Partial<EffectFile> = {}): EffectFile => ({
  path: `${title}${ep}`, filename: `${title}.${ep}.mkv`, tracks, ownPreset: null, dropped: 0,
  cleaned: { title, year: ep ? "" : "2020", season_episode: ep } as EffectFile["cleaned"], ...more,
});
const season = [1, 2, 3].map((n) => file("Monster", `S01E0${n}`, [flac, eac3]));

describe("groupEffect", () => {
  it("réunit une saison aux pistes identiques", () => {
    const g = groupEffect([...season, file("Soul", "", [eac3])]);
    expect(g.map((x) => [x.name, x.count, x.tracks.length])).toEqual([["Monster", "3 épisodes", 2], ["Soul", "1 film", 1]]);
  });
  it("sépare et nomme les épisodes qui diffèrent (pistes, préréglage, pistes écartées)", () => {
    const g = groupEffect([...season, file("Monster", "S01E04", [eac3]), file("Monster", "S01E05", [flac, eac3], { ownPreset: "Léger" })]);
    expect(g.map((x) => x.count)).toEqual(["3 épisodes : E01 à E03", "1 épisode : E04", "1 épisode : E05"]);
    expect(groupEffect([season[0], { ...season[1], dropped: 1 }])).toHaveLength(2);
  });
  it("épisode en double : le fichier à part est désigné par son nom", () => {
    const twin = { ...file("Monster", "S01E03", [eac3]), path: "twin", filename: "Monster.S01E03.v2.mkv" };
    expect(groupEffect([...season, twin]).map((x) => x.count)).toEqual(["3 épisodes", "1 épisode : Monster.S01E03.v2.mkv"]);
  });
  it("ne garde un titre de piste que s'il vaut pour tout le groupe", () => {
    const t = (title: string) => [{ ...eac3, title }];
    expect(groupEffect([file("A", "S01E01", t("Commentaire")), file("A", "S01E02", t("Commentaire"))])[0].tracks[0].title).toBe("Commentaire");
    expect(groupEffect([file("A", "S01E01", t("x")), file("A", "S01E02", t("y"))])[0].tracks[0].title).toBe("");
  });
  it("sans nom reconnu : le nom du fichier", () => {
    const g = groupEffect([{ path: "a", filename: "clip.mts", tracks: [], ownPreset: null, dropped: 0 } as unknown as EffectFile]);
    expect([g[0].name, g[0].count]).toEqual(["clip.mts", "1 fichier"]);
  });
});

it("trackNote ne répète ni la langue ni le format", () => {
  const fr = (t: string) => trackNote(t, "fre", "Français");
  expect([fr("VFF E-AC3 5.1"), fr("Français 5.1"), fr(""), fr("Commentaire du réalisateur")]).toEqual(["VFF", "", "", "Commentaire du réalisateur"]);
});

it("countFiles et codecUse comptent épisodes et films", () => {
  const all = [...season, file("Soul", "", [eac3, eac3])];
  expect(countFiles(all)).toBe("3 épisodes et 1 film");
  expect(codecUse(all).get("eac3")).toEqual({ tracks: 5, text: "5 pistes, dans 3 épisodes et 1 film" });
  expect(codecUse(all).get("dts")).toBeUndefined();
});
