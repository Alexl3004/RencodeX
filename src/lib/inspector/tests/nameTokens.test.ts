import { describe, expect, it } from "vitest";
import { nameTokens } from "../nameTokens";

describe("nameTokens", () => {
  it("découpe un nom de série et classe chaque bloc", () => {
    const t = nameTokens("The Exiled Heavy Knight S01E22 VOSTFR 1080P CR WEB-DL H265 10bit AAC", { seasonEpisode: "S01E22", titleFromTmdb: true });
    expect(t.map((x) => [x.label, x.origin])).toEqual([
      ["Titre", "TMDB"], ["S01E22", "nom"], ["VOSTFR", "pistes"], ["1080P", "vidéo"], ["CR", "nom"], ["WEB-DL", "nom"],
      ["H265", "préréglage"], ["10bit", "préréglage"], ["AAC", "pistes"],
    ]);
    expect(t[0].text).toBe("The Exiled Heavy Knight");
    expect(t.map((x) => x.role)).toEqual(["Titre, de TMDB", "Épisode", "Langues", "Résolution", "Du fichier", "Du fichier", "Codec", "Couleurs", "Audio"]);
  });

  it("repère le suffixe de collision et le titre venu du fichier", () => {
    const t = nameTokens("Film 2024 1080P (1)", { titleFromTmdb: false });
    expect(t.map((x) => [x.label, x.origin])).toEqual([["Titre", "nom"], ["2024", "nom"], ["1080P", "vidéo"], ["(1)", "suffixe"]]);
  });

  it("reconnaît plusieurs codecs audio à la suite", () => {
    expect(nameTokens("Film 1080P AAC-EAC3 DTS-HD", { titleFromTmdb: false }).slice(2).map((x) => x.role)).toEqual(["Audio", "Audio"]);
  });

  it("gère un séparateur autre que l'espace et un nom vide", () => {
    expect(nameTokens("Show.S01E01.1080P", { titleFromTmdb: false, separator: "." }).map((x) => x.label)).toEqual(["Titre", "S01E01", "1080P"]);
    expect(nameTokens("", { titleFromTmdb: false })).toEqual([]);
  });
});
