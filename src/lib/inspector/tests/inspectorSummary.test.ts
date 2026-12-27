import { describe, expect, it } from "vitest";
import {
  excludedSummary, fileFacts, infoBlock, keptAside, langCounts, summarySections, summaryTracks, trackFlags,
  type SummaryInput,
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
const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  kind: "Série", detection: "Corrigé à la main", tracks: views, outputName: "Show.S01E01.mkv", outputDir: "D:\\Séries",
  preset: "Équilibré", verify: null, ...over,
});
const settings = (o: Partial<SummaryInput> = {}) => summarySections(input(o)).find((s) => s.id === "settings")!;

describe("summarySections", () => {
  it("deux sections : Réglages puis Pistes conservées", () => {
    expect(summarySections(input()).map((s) => s.id)).toEqual(["settings", "tracks"]);
    expect(summarySections(input({ tracks: null })).map((s) => s.id)).toEqual(["settings"]);
  });

  it("Réglages : valeurs modifiables d'abord, origine atténuée, vérification si terminé", () => {
    expect(settings().rows.map((r) => r.label)).toEqual(["Type", "Origine", "Préréglage", "Nom de sortie", "Dossier"]);
    expect(settings().rows[1]).toMatchObject({ value: "Corrigé à la main", muted: true });
    expect(settings({ detection: null }).rows.map((r) => r.label)).toEqual(["Type", "Préréglage", "Nom de sortie", "Dossier"]);
    expect(settings({ verify: "OK" }).rows.at(-1)).toMatchObject({ label: "Vérification", value: "OK" });
  });

  it("destination : bibliothèque si le tri range le fichier, sinon dossier de sortie (avec indicateur)", () => {
    const dest = (o: Partial<SummaryInput>) => settings(o).rows.filter((r) => r.label === "Dossier" || r.label === "Bibliothèque");
    expect(dest({})).toEqual([{ label: "Dossier", value: "D:\\Séries", muted: false, dir: true }]);
    expect(dest({ libraryDir: "E:\\Séries\\Show\\Saison 01" })).toEqual([{ label: "Bibliothèque", value: "E:\\Séries\\Show\\Saison 01", muted: false, dir: true }]);
    expect(dest({ libraryNote: "Non trié : titre introuvable" })).toEqual([
      { label: "Dossier", value: "D:\\Séries", muted: false, dir: true },
      { label: "Bibliothèque", value: "Non trié : titre introuvable", muted: true },
    ]);
    expect(dest({ outputDir: null })[0]).toMatchObject({ value: "—", dir: false });
  });

  it("remplace une valeur absente par « — » atténué", () => {
    expect(settings({ outputName: null }).rows.find((r) => r.label === "Nom de sortie")).toEqual({ label: "Nom de sortie", value: "—", muted: true });
  });

  it("marque les valeurs modifiables sur place", () => {
    const edits = (o: Partial<SummaryInput>) => summarySections(input(o)).flatMap((s) => s.rows.filter((r) => r.edit).map((r) => r.edit));
    expect(edits({ outputEditable: true })).toEqual(["kind", "preset", "output"]);
    expect(edits({})).toEqual(["kind", "preset"]);
  });

  it("pistes : une ligne par type conservé, exclues en atténué", () => {
    const t = summarySections(input()).find((s) => s.id === "tracks");
    expect(t?.aside).toBe("2 audio · 1 sous-titre");
    expect(t?.tracks?.map((x) => [x.kind, x.lang, x.flags])).toEqual([
      ["Audio", "fre, eng", "Défaut, VO, +120 ms"], ["ST", "fre (CA)", "Forcé"],
    ]);
    expect(t?.rows).toEqual([{ label: "Exclues", value: "1 audio (ita) · 1 ST (eng)", muted: true }]);
  });

  it("multi-sélection : langues agrégées", () => {
    const t = summarySections(input({ tracks: null, tracksAggregate: { audio: "fre ×2", subs: "" } })).find((s) => s.id === "tracks");
    expect(t?.rows.map((r) => [r.label, r.value])).toEqual([["Audio", "fre ×2"], ["Sous-titres", "Aucun"]]);
  });
});

describe("aides du résumé", () => {
  it("trackFlags, summaryTracks, excludedSummary, keptAside", () => {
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
    expect(keptAside([view({})])).toBe("1 audio");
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

describe("summarySections · fichier terminé", () => {
  it("section Sortie courte, en lecture seule : préréglage, nom et dossier réels", () => {
    const s = settings({ finished: { outputPath: "E:/Biblio/Show/Show S01E01.mkv" }, verify: "OK" });
    expect(s.title).toBe("Sortie");
    expect(s.rows.map((r) => [r.label, r.value])).toEqual([
      ["Préréglage", "Équilibré"], ["Nom de sortie", "Show S01E01.mkv"], ["Dossier", "E:/Biblio/Show"],
    ]);
    expect(s.rows.some((r) => r.edit)).toBe(false);
  });
  it("sans chemin connu (ancienne session) : nom et dossier prévus", () => {
    const s = settings({ finished: { outputPath: null }, outputDir: "D:/Series" });
    expect(s.rows.map((r) => r.value)).toEqual(["Équilibré", "Show.S01E01.mkv", "D:/Series"]);
  });
});
