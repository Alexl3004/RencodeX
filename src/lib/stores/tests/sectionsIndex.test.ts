import { describe, it, expect } from "vitest";
import {
  ENCODING_INDEX, RENAMING_INDEX, searchEncoding, searchRenaming,
  type EncodingSectionId, type RenamingSectionId,
} from "../prefs/sectionsIndex";

const ENCODING_TABS: EncodingSectionId[] = [
  "presets", "audio", "container", "subtitles", "tracks", "verify",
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
    expect(searchEncoding("dolby")[0].tab).toBe("presets");
    expect(searchEncoding("mkv")[0].tab).toBe("container");
  });
  it("renvoie [] pour une requête vide", () => {
    expect(searchEncoding("  ")).toEqual([]);
  });
  it("les réglages de pistes pointent vers le bon sous-onglet", () => {
    const tracks = ENCODING_INDEX.filter((e) => e.tab === "tracks");
    for (const e of tracks) expect(["languages", "defaultAudio", "defaultSubs"]).toContain(e.sub);
    for (const s of ["languages", "defaultAudio", "defaultSubs"]) expect(tracks.some((e) => e.sub === s)).toBe(true);
    expect(searchEncoding("lue d'office")[0].sub).toBe("defaultAudio");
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

describe("index Encodage › Vérification", () => {
  it("trouve la section par ses mots-clés (activation, tolérance)", () => {
    expect(searchEncoding("ffprobe").some((e) => e.tab === "verify")).toBe(true);
    expect(searchEncoding("tolerance duree").some((e) => e.tab === "verify")).toBe(true);
  });
  it("trouve le garde-fou de taille (poids, plus lourd…)", () => {
    expect(searchEncoding("plus lourd").some((e) => e.tab === "verify" && e.label.includes("taille"))).toBe(true);
    expect(searchEncoding("garde-fou").some((e) => e.tab === "verify")).toBe(true);
  });
});
