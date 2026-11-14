import { describe, it, expect } from "vitest";
import { buildOutputNameFromTemplate, findUnknownVariables, templateExtrasOf } from "../naming";
import type { CleanedName, StreamInfo } from "../types";

function makeCleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Inception", year: "2010", season_episode: "", edition: "", resolution: "1080P", source: "BluRay",
    hdr: "", provider: "", audio_tags: "", suggested: "", ...overrides,
  };
}
const render = (tpl: string, c: Partial<CleanedName> = {}, extras = {}, options = {}) =>
  buildOutputNameFromTemplate(tpl, makeCleaned(c), "MULTI", "S01E01", "AAC", "", { yearFormat: "plain", ...options }, undefined, extras);

describe("modificateurs de variable", () => {
  it("modificateurs de variable", () => {
    // casse : upper, lower, title
    {
      expect(render("{title:upper} {year}")).toBe("INCEPTION 2010");
      expect(render("{title:lower}", { title: "Le Voyage" })).toBe("le voyage");
      expect(render("{title:title}", { title: "le voyage de chihiro" })).toBe("Le Voyage De Chihiro");
    }
    // habillage () / [] seulement si la valeur existe ; sur l'année, valeur brute
    {
      expect(render("{title} {edition:[]}", { edition: "IMAX" })).toBe("Inception [IMAX]");
      expect(render("{title} {edition:[]}")).toBe("Inception");
      expect(render("{title} {year:[]}", {}, {}, { yearFormat: "parentheses" })).toBe("Inception [2010]");
      expect(render("{title} {year:()}")).toBe("Inception (2010)");
    }
    // modificateur inconnu : le jeton reste visible et il est signalé
    {
      expect(render("{title:gras}")).toBe("{title:gras}");
      expect(findUnknownVariables("{title:gras} {titel} {year:[]}")).toEqual(["title:gras", "titel"]);
    }
  });
});

describe("blocs optionnels <…>", () => {
  it("blocs optionnels <…>", () => {
    // supprimé si ses variables sont vides, gardé (sans chevrons) sinon
    {
      expect(render("{title} <- {edition}> {year}")).toBe("Inception 2010");
      expect(render("{title} <- {edition}> {year}", { edition: "IMAX" })).toBe("Inception - IMAX 2010");
    }
    // bloc sans variable : texte gardé ; plusieurs variables : gardé si l'une est remplie
    {
      expect(render("{title} <VF>")).toBe("Inception VF");
      expect(render("{title} <[{edition} {hdr}]>", { hdr: "HDR10" })).toBe("Inception [HDR10]");
    }
    // les caractères interdits du texte libre sont retirés, pas les modificateurs
    {
      expect(render("{title:upper}: {year}")).toBe("INCEPTION 2010");
    }
  });
});

describe("variables propres au gabarit", () => {
  const streams: StreamInfo[] = [
    { index: 0, codec_type: "video", codec_name: "hevc", language: "" },
    { index: 1, codec_type: "audio", codec_name: "ac3", language: "fre", channels: 2 },
    { index: 2, codec_type: "audio", codec_name: "eac3", language: "eng", channels: 6 },
  ];
  it("variables propres au gabarit", () => {
    // canaux (piste la plus riche), conteneur, type
    {
      expect(templateExtrasOf({ streams, output_ext: ".mkv" }, "movie")).toEqual({ channels: "5.1", container: "MKV", kind: "Film" });
    }
    // insérées dans le nom, vides si inconnues
    {
      expect(render("{title} {kind} {channels} {container}", {}, { channels: "5.1", container: "MP4", kind: "Film" }))
        .toBe("Inception Film 5.1 MP4");
      expect(render("{title} <[{channels}]>")).toBe("Inception");
      expect(findUnknownVariables("{channels} {container} {kind}")).toEqual([]);
    }
  });
});
