import { describe, expect, it } from "vitest";
import { fileFacts, infoBlock, summaryRows, tracksValue, type SummaryInput } from "../inspectorSummary";
import type { AppFile } from "#lib/stores/types";

const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  kind: "Série", detection: "TMDB · fiche exacte", tracks: "eng, fre · ST fre", output: "Show.S01E01.mkv", verify: null, ...over,
});

describe("summaryRows", () => {
  it("summaryRows", () => {
    // ordonne les propriétés et associe chacune à son détail
    {
      const r = summaryRows(input());
      expect(r.map((x) => [x.id, x.tab])).toEqual([
        ["kind", null], ["detection", "detection"], ["tracks", "pistes"],
        ["output", "apercu"], ["preset", null], ["advanced", "infos"],
      ]);
    }
    // masque la détection avant l'analyse et la vérification sans fichier terminé
    {
      const r = summaryRows(input({ detection: null }));
      expect(r.some((x) => x.id === "detection")).toBe(false);
      expect(r.some((x) => x.id === "verify")).toBe(false);
      expect(summaryRows(input({ verify: "OK" })).find((x) => x.id === "verify")).toMatchObject({ value: "OK", tab: "verification" });
    }
    // remplace une valeur absente par « — » atténué
    {
      expect(summaryRows(input({ tracks: "" })).find((x) => x.id === "tracks")).toMatchObject({ value: "—", muted: true });
    }
    // réunit audio et sous-titres
    {
      expect(tracksValue("eng, fre", "fre")).toBe("eng, fre · ST fre");
      expect(tracksValue("eng", "")).toBe("eng");
      expect(tracksValue("", "")).toBe("");
    }
  });
});

describe("infoBlock", () => {
  const base = { cleanedTitle: "Breaking Bad", cleanedYear: "", seasonEpisode: "S02E04", outputName: "x", general: ["MKV · H.264 1080p · 47m", "2,3 Go", ""] };

  it("infoBlock", () => {
    // préfère le titre et l'année de TMDB, et résume la fiche
    {
      const b = infoBlock({ ...base, remote: { title: "Breaking Bad", year: 2008, media_type: "tv", original_language: "en", origin_country: ["US"], confidence: "exact" } });
      expect(b).toEqual({ title: "Breaking Bad", sub: "2008 · S02E04", general: "MKV · H.264 1080p · 47m · 2,3 Go", tmdb: "Série · VO EN · US · fiche exacte", output: "" });
      expect(infoBlock({ ...base, remote: null, outputFile: "Breaking.Bad.S02E04.mkv" }).output).toBe("Breaking.Bad.S02E04.mkv");
    }
    // sans TMDB : titre nettoyé, pas de ligne TMDB
    {
      const b = infoBlock({ ...base, remote: null, cleanedYear: "2009" });
      expect(b.title).toBe("Breaking Bad");
      expect(b.sub).toBe("2009 · S02E04");
      expect(b.tmdb).toBeNull();
    }
  });
});

describe("fileFacts", () => {
  it("fileFacts", () => {
    // liste tout ce que l'on sait du fichier et omet l'inconnu
    {
      const f = {
        filename: "x.mkv", container: "matroska,webm", duration_secs: 2826, size_mb: 2355, fps: 23.976, bit_rate: 8_400_000,
        hdr_format: "HDR10", dolby_vision: null,
        streams: [
          { index: 0, codec_type: "video", codec_name: "hevc", language: "", width: 3840, height: 2160 },
          { index: 1, codec_type: "audio", codec_name: "eac3", language: "eng", channels: 6 },
          { index: 2, codec_type: "subtitle", codec_name: "subrip", language: "fre" },
        ],
        external_subs: [{}], chapters: [{}, {}], cleaned: { source: "WEB-DL", edition: "", provider: "NF" },
      } as unknown as AppFile;
      const facts = Object.fromEntries(fileFacts(f).map((x) => [x.label, x.value]));
      expect(Object.keys(facts)).toEqual(["Durée", "Taille", "Conteneur", "Débit", "Vidéo", "HDR", "Audio", "Sous-titres", "Chapitres", "Source"]);
      expect(facts["Vidéo"]).toMatch(/3840×2160 · 23,976 fps/);
      expect(facts["Audio"]).toMatch(/^1 piste · .*5\.1$/);
      expect(facts["Sous-titres"]).toBe("1 piste + 1 externe");
      expect(facts["Source"]).toBe("WEB-DL · NF");
    }
    // omet les infos absentes
    {
      const f = { filename: "x.mkv", duration_secs: 0, size_mb: 0, fps: 0, streams: [], external_subs: [] } as unknown as AppFile;
      expect(fileFacts(f).map((x) => x.label)).toEqual(["Conteneur"]);
    }
  });
});
