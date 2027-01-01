import { describe, expect, it } from "vitest";
import {
  excludedSummary, fileFacts, infoBlock, langCounts, summaryTracks, trackFlags,
} from "../inspectorSummary";
import type { AppFile } from "#lib/stores/types";
import type { TrackView } from "../tracksModel";

const view = (over: Partial<TrackView>): TrackView => ({
  index: 1, kind: "audio", codec: "EAC3", lang: "fre", langLabel: "Français", langOverridden: false, region: "", regionOverridden: false,
  title: "", titleEdited: false, isDefault: false, isForced: false, isCommentary: false, isOriginal: false, isSdh: false,
  isAudioDescription: false, included: true, delayMs: 0, edited: false, normalized: false,
  output: { text: "AAC · 5.1", changed: true, title: "Ré-encodé : EAC3 (source) → AAC" }, warned: false, ...over,
});
const views: TrackView[] = [
  view({ index: 0, kind: "video", codec: "H264" }),
  view({ index: 1, isDefault: true }),
  view({ index: 2, lang: "eng", isOriginal: true, delayMs: 120 }),
  view({ index: 3, lang: "ita", included: false }),
  view({ index: 4, kind: "subtitle", lang: "fre", region: "CA", isForced: true, output: { text: "SUBRIP", changed: false, title: "" } }),
  view({ index: 5, kind: "subtitle", lang: "eng", included: false }),
];

describe("aides du résumé", () => {
  it("trackFlags, summaryTracks, excludedSummary", () => {
    expect(trackFlags(view({ isSdh: true, delayMs: -40 }))).toBe("SDH, −40 ms");
    expect(summaryTracks([view({ lang: "" })])[0].lang).toBe("langue inconnue");
    expect(summaryTracks([view({ lang: "und" })])[0].lang).toBe("langue inconnue");
    // une ligne par type : langues et codecs distincts, nombre de pistes, drapeaux réunis, détail en infobulle
    const subs = [
      view({ index: 4, kind: "subtitle", isForced: true, output: { text: "ASS", changed: false, title: "" } }),
      view({ index: 5, kind: "subtitle", isDefault: true, output: { text: "ASS", changed: false, title: "" } }),
      view({ index: 6, kind: "subtitle", isSdh: true, isDefault: true, output: { text: "ASS", changed: false, title: "" } }),
    ];
    expect(summaryTracks(subs)).toEqual([{
      index: 4, kind: "ST", lang: "fre", tech: "ASS ×3", flags: "Forcé, Défaut, SDH",
      techTitle: ["fre · ASS · Forcé", "fre · ASS · Défaut", "fre · ASS · Défaut, SDH"].join("\n"),
    }]);
    expect(summaryTracks(views).map((t) => [t.kind, t.lang, t.tech])).toEqual([["Audio", "fre, eng", "AAC · 5.1 ×2"], ["ST", "fre (CA)", "SUBRIP"]]);
    expect(excludedSummary(views.filter((v) => v.included))).toBe("");
  });

  it("langCounts", () => {
    expect(langCounts([["fre", "eng"], ["fre"]])).toBe("fre ×2, eng ×1");
    expect(langCounts([["fre", "eng"]])).toBe("fre, eng");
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
      expect(Object.keys(facts)).toEqual(["Fichier", "Vidéo", "Contenu", "Source"]);
      expect(facts["Fichier"]).toMatch(/^47 min 06 s · .*Go · .*b\/s · /);
      expect(facts["Vidéo"]).toMatch(/3840×2160 · 23,976 i\/s · HDR10$/);
      expect(facts["Contenu"]).toBe("1 audio · 1 sous-titre + 1 externe · 2 chapitres");
      expect(facts["Source"]).toBe("WEB-DL · NF");
    }
    // omet les infos absentes
    {
      const f = { filename: "x.mkv", duration_secs: 0, size_mb: 0, fps: 0, streams: [], external_subs: [] } as unknown as AppFile;
      expect(fileFacts(f).map((x) => x.label)).toEqual(["Fichier"]);
    }
  });
});
