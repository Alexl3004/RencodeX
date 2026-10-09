import { describe, it, expect } from "vitest";
import {
  ENCODING_INDEX, RENAMING_INDEX, searchEncoding, searchRenaming,
  type EncodingSectionId, type RenamingSectionId,
} from "../prefs/sectionsIndex";

const ENCODING_TABS: EncodingSectionId[] = [
  "presets", "video", "audio", "container", "subtitles", "languages", "defaultAudio", "defaultSubs",
];
const RENAMING_TABS: RenamingSectionId[] = [
  "tags", "langtags", "template", "format", "team", "groups", "preview",
];

describe("index Encodage", () => {
  it("couvre chaque onglet et n'en référence aucun d'inconnu", () => {
    for (const t of ENCODING_TABS) expect(ENCODING_INDEX.some((e) => e.tab === t)).toBe(true);
    for (const e of ENCODING_INDEX) expect(ENCODING_TABS).toContain(e.tab);
  });
  it("trouve un réglage sans tenir compte des accents", () => {
    expect(searchEncoding("quantification")[0].tab).toBe("presets");
    expect(searchEncoding("dolby")[0].tab).toBe("video");
    expect(searchEncoding("mkv")[0].tab).toBe("container");
  });
  it("renvoie [] pour une requête vide", () => {
    expect(searchEncoding("  ")).toEqual([]);
  });
});

describe("index Renommage", () => {
  it("couvre chaque onglet et n'en référence aucun d'inconnu", () => {
    for (const t of RENAMING_TABS) expect(RENAMING_INDEX.some((e) => e.tab === t)).toBe(true);
    for (const e of RENAMING_INDEX) expect(RENAMING_TABS).toContain(e.tab);
  });
  it("trouve un réglage via libellé ou mot-clé", () => {
    expect(searchRenaming("template")[0].tab).toBe("template");
    expect(searchRenaming("vostfr")[0].tab).toBe("langtags");
    expect(searchRenaming("exclusions")[0].tab).toBe("groups");
  });
});
