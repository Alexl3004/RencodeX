import { describe, it, expect } from "vitest";
import { sortedLangs, formatMb, codecDefault, formatSeasonEpisode, computeAudioTag, computeVideoCodecTag, buildTagValues, buildOutputName, findUnknownVariables, isAnimeFile, detectMediaKind, buildOutputNameFromTemplate, applySeFormat, DEFAULT_TAG_ORDER } from "../naming";
import type {
  CleanedName,
  StreamInfo,
  AudioCodecRules,
  AppFile,
  TagId,
} from "../types";

// ─── Helpers de test ──────────────────────────────────────────────────────────

function makeCleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Mon Film",
    year: "2020",
    season_episode: "",
    edition: "",
    resolution: "1080p",
    source: "BluRay",
    hdr: "",
    provider: "NF",
    audio_tags: "",
    suggested: "",
    ...overrides,
  };
}

function audioStream(overrides: Partial<StreamInfo> = {}): StreamInfo {
  return {
    index: 0,
    codec_type: "audio",
    codec_name: "dts",
    language: "fre",
    ...overrides,
  };
}

function makeAppFile(overrides: Partial<AppFile> = {}): AppFile {
  return {
    path: "C:\\videos\\film.mkv",
    filename: "film.mkv",
    size_mb: 1000,
    duration_secs: 3600,
    fps: 24,
    audio_langs: ["fre"],
    sub_langs: [],
    streams: [],
    status: "ready",
    output_name: "film.mkv",
    output_ext: "mkv",
    sub_extract_status: "none",
    external_subs: [],
    ...overrides,
  };
}

// ─── sortedLangs ──────────────────────────────────────────────────────────────

describe("sortedLangs", () => {
  it("sortedLangs", () => {
    // trie selon l'ordre de priorité fourni
    {
      expect(sortedLangs(["eng", "fre", "jpn"], ["fre", "eng", "jpn"])).toEqual([
        "fre",
        "eng",
        "jpn",
      ]);
    }
    // place les langues absentes de l'ordre à la fin, triées alphabétiquement
    {
      expect(sortedLangs(["zzz", "fre", "aaa"], ["fre"])).toEqual([
        "fre",
        "aaa",
        "zzz",
      ]);
    }
  });

});

// ─── formatDuration / formatMb / joinPath ────────────────────────────────────




// ─── langName / codecDefault ──────────────────────────────────────────────────


describe("codecDefault", () => {
  it("codecDefault", () => {
    // retourne 'copy' pour les codecs de la liste (insensible à la casse)
    {
      expect(codecDefault("AAC")).toBe("copy");
      expect(codecDefault("opus")).toBe("copy");
      expect(codecDefault("Ac3")).toBe("copy");
    }
    // retourne 'aac' pour un codec non listé
    {
      expect(codecDefault("dts")).toBe("aac");
      expect(codecDefault("truehd")).toBe("aac");
    }
  });
});

// ─── formatSeasonEpisode ──────────────────────────────────────────────────────

describe("formatSeasonEpisode", () => {
  it("formatSeasonEpisode", () => {
    // laisse tel quel au format S01E01 (identité)
    {
      expect(formatSeasonEpisode("S01E01", "S01E01")).toBe("S01E01");
    }
    // ne touche pas aux épisodes sans saison ('E1180') quel que soit le format S/E
    {
      // "One Piece EP1180 …" → backend produit "E1180" (pas de "S…"), donc
      // SE_RANGE_RE ne matche jamais : le format S/E classique reste sans effet,
      // c'est `episodeFormat` (par défaut "EP1180") qui s'applique.
      expect(formatSeasonEpisode("E1180", "S01E01")).toBe("EP1180");
      expect(formatSeasonEpisode("E1180", "S1E01")).toBe("EP1180");
      expect(formatSeasonEpisode("E1180", "S1 E01")).toBe("EP1180");
      expect(formatSeasonEpisode("E1180", "1x01")).toBe("EP1180");
    }
  });

});

// ─── formatEpisodeOnly ─────────────────────────────────────────────────────────


// ─── computeAudioTag ──────────────────────────────────────────────────────────

describe("computeAudioTag", () => {
  it("computeAudioTag", () => {
    // copie le codec source affiché en majuscule quand la règle est 'copy'
    {
      const streams = [audioStream({ codec_name: "dts", language: "fre" })];
      const rules: AudioCodecRules = {
        dts: { action: "copy", targetCodec: "aac" },
      };
      expect(computeAudioTag(streams, new Set(["fre"]), rules)).toBe("DTS");
    }
    // utilise la règle __default__ si le codec source n'est pas listé
    {
      const streams = [audioStream({ codec_name: "flac", language: "fre" })];
      const rules: AudioCodecRules = {
        __default__: { action: "reencode", targetCodec: "ac3" },
      };
      expect(computeAudioTag(streams, new Set(["fre"]), rules)).toBe("AC3");
    }
    // retombe sur AAC si aucune règle et pas de __default__
    {
      const streams = [audioStream({ codec_name: "flac", language: "fre" })];
      expect(computeAudioTag(streams, new Set(["fre"]), {})).toBe("AAC");
    }
    // prend tous les streams audio si aucun ne correspond aux langues sélectionnées
    {
      const streams = [audioStream({ codec_name: "dts", language: "fre" })];
      const rules: AudioCodecRules = { dts: { action: "copy", targetCodec: "aac" } };
      expect(computeAudioTag(streams, new Set(["eng"]), rules)).toBe("DTS");
    }
    // ignore les streams non audio
    {
      const streams = [
        audioStream({ codec_name: "aac", language: "fre" }),
        { ...audioStream({ language: "fre" }), codec_type: "video", codec_name: "hevc" },
      ];
      expect(computeAudioTag(streams, new Set(["fre"]), {})).toBe("AAC");
    }
  });
});

// ─── computeVideoCodecTag ─────────────────────────────────────────────────────

describe("computeVideoCodecTag", () => {
  it("détecte et normalise le codec source si videoMode === 'copy'", () => {
    const streams = [{ index: 0, codec_type: "video", codec_name: "hevc" }] as StreamInfo[];
    expect(computeVideoCodecTag(streams, "copy", "H265")).toBe("H265");

    const streamsAv1 = [{ index: 0, codec_type: "video", codec_name: "av1" }] as StreamInfo[];
    expect(computeVideoCodecTag(streamsAv1, "copy", "H265")).toBe("AV1");
  });

});

// ─── buildTagValues / buildOutputName ─────────────────────────────────────────

describe("buildTagValues", () => {
  it("buildTagValues", () => {
    // applique les valeurs par défaut sur un CleanedName simple
    {
      const values = buildTagValues(makeCleaned(), "VF");
      expect(values.title).toBe("Mon Film");
      expect(values.year).toBe("(2020)");
      expect(values.audio).toBe("VF");
      expect(values.resolution).toBe("1080P");
      expect(values.codec).toBe("H265");
      expect(values.bitdepth).toBe("10bit");
      expect(values.audioCodec).toBe("AAC");
      expect(values.japver).toBe("");
    }
    // retire l'année dupliquée à la fin du titre
    {
      const cleaned = makeCleaned({ title: "Mon Film (2020)", year: "2020" });
      expect(buildTagValues(cleaned, "VF").title).toBe("Mon Film");
    }
    // laisse bitdepth vide en mode 'copy'
    {
      const values = buildTagValues(makeCleaned(), "VF", "S01E01", "AAC", "", {
        videoMode: "copy",
      });
      expect(values.bitdepth).toBe("");
    }
    // normalise la source WEB-DL selon webSourceFormat
    {
      const cleaned = makeCleaned({ source: "WEB-DL" });
      expect(
        buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { webSourceFormat: "WEBDL" }).source,
      ).toBe("WEBDL");
      expect(
        buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { webSourceFormat: "Web-DL" }).source,
      ).toBe("Web-DL");
    }
    // écrit la source DCP selon dcpSourceFormat, sans toucher aux autres sources
    {
      const src = (source: string, o: object) => buildTagValues(makeCleaned({ source }), "VF", "S01E01", "AAC", "", o).source;
      expect(src("DCP", {})).toBe("DCP");
      for (const f of ["DCP", "dcp", "DCPRip", "DCP-Rip"]) expect(src("DCP", { dcpSourceFormat: f })).toBe(f);
      expect(src("DCP", { dcpSourceFormat: "DCPRip", sourceCase: "lower" })).toBe("DCPRip");
      expect(src("BluRay", { dcpSourceFormat: "DCPRip" })).toBe("BluRay");
    }
    // utilise hdrOverride en priorité sur cleaned.hdr
    {
      const cleaned = makeCleaned({ hdr: "HDR10" });
      expect(buildTagValues(cleaned, "VF", "S01E01", "AAC", "", {}, "DV").hdr).toBe("DV");
    }
  });
});

describe("buildOutputName", () => {
  it("buildOutputName", () => {
    // construit un nom complet dans l'ordre par défaut
    {
      const name = buildOutputName(makeCleaned(), "VF");
      expect(name).toBe("Mon Film (2020) VF 1080P NF BluRay H265 10bit AAC");
    }
    // saute les tags vides (edition, team, japver absents)
    {
      const name = buildOutputName(makeCleaned(), "VF");
      expect(name).not.toMatch(/\s{2,}/); // pas d'espaces doublés
    }
    // respecte les tags désactivés
    {
      const name = buildOutputName(makeCleaned(), "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "", {
        disabledTags: new Set<TagId>(["provider", "source"]),
      });
      expect(name).not.toContain("NF");
      expect(name).not.toContain("BluRay");
    }
    // film sans épisode n'affiche jamais EP
    {
    const cleaned = makeCleaned({
      title: "100 METERS",
      year: "2025",
      season_episode: "",
      resolution: "1080p",
      source: "WEB",
      provider: "NF",
    });
    const out = buildOutputName(cleaned, "MULTI");
    expect(out).not.toMatch(/\bEP\d/);
    expect(out).toBe("100 METERS (2025) MULTI 1080P NF WEB H265 10bit AAC");
    }
    // un épisode absolu sans saison reste formaté EPxx (non-régression)
    {
      const cleaned = makeCleaned({ title: "One Piece", year: "", season_episode: "E1180" });
      expect(buildOutputName(cleaned, "VOSTFR")).toContain("EP1180");
    }
  });
});

// ─── Templates libres ─────────────────────────────────────────────────────────

describe("findUnknownVariables", () => {
  it("détecte les variables inconnues (fautes de frappe)", () => {
    expect(findUnknownVariables("{titel} {year}")).toEqual(["titel"]);
  });

});

describe("isAnimeFile", () => {
  it("isAnimeFile", () => {
    // détecte l'anime via la première langue audio japonaise
    {
      expect(isAnimeFile({ audio_langs: ["jpn", "fre"] })).toBe(true);
    }
    // retourne false sans japonais, ou avec japonais derrière de l'anglais
    {
      expect(isAnimeFile({ audio_langs: ["eng", "jpn"] })).toBe(false);
      expect(isAnimeFile({ audio_langs: ["fre", "eng"] })).toBe(false);
      expect(isAnimeFile({ audio_langs: [] })).toBe(false);
    }
  });
});

describe("detectMediaKind", () => {
  it("detectMediaKind", () => {
    // retourne 'movie' si pas de season_episode
    {
      expect(detectMediaKind(makeCleaned({ season_episode: "" }), false)).toBe("movie");
    }
    // retourne 'series' ou 'anime' selon isAnime si season_episode présent
    {
      const cleaned = makeCleaned({ season_episode: "S01E01" });
      expect(detectMediaKind(cleaned, false)).toBe("series");
      expect(detectMediaKind(cleaned, true)).toBe("anime");
    }
  });
});

describe("buildOutputNameFromTemplate", () => {
  it("buildOutputNameFromTemplate", () => {
    // remplace les variables connues par leur valeur
    {
      const out = buildOutputNameFromTemplate("{title} {year} {team}", makeCleaned(), "VF", "S01E01", "AAC", "Team");
      expect(out).toBe("Mon Film (2020) Team");
    }
    // retire les délimiteurs vides restants (parenthèses/crochets)
    {
      const cleaned = makeCleaned({ edition: "" });
      const out = buildOutputNameFromTemplate("{title} ({edition})", cleaned, "VF");
      expect(out).toBe("Mon Film");
    }
    // force les parenthèses autour de l'année avec '({year})' écrit à la main
    {
      const out = buildOutputNameFromTemplate("{title} ({year})", makeCleaned({ year: "2020" }), "VF");
      expect(out).toBe("Mon Film (2020)");
    }
    // retire les caractères interdits dans un nom de fichier
    {
      const out = buildOutputNameFromTemplate('{title}: <test>?*|', makeCleaned(), "VF");
      expect(out).not.toMatch(/[<>:"/\\|?*]/);
    }
  });

});

// ─── applySeFormat ────────────────────────────────────────────────────────────

describe("applySeFormat", () => {
  it("applySeFormat", () => {
    // reformate le S/E directement dans output_name si pas de cleaned
    {
      const file = makeAppFile({ output_name: "Ma Serie S01E01 VF", cleaned: undefined });
      expect(applySeFormat(file, "1x01")).toBe("Ma Serie 1x01 VF");
    }
    // reconstruit le nom complet via les gabarits par défaut si cleaned est présent
    {
      const file = makeAppFile({
        output_name: "Mon Film (2020) VF 1080P AAC",
        cleaned: makeCleaned(),
      });
      const out = applySeFormat(file, "S01E01");
      expect(out).toContain("Mon Film");
      expect(out).toContain("(2020)");
    }
    // utilise le gabarit du type (film ici : pas de S/E)
    {
      const file = makeAppFile({
        output_name: "Mon Film (2020) VF AAC",
        cleaned: makeCleaned({ season_episode: "" }),
      });
      const out = applySeFormat(file, "S01E01", "", {}, {
        movie: "{title} - {year}",
        series: "{title} {se}",
        anime: "{title} {se}",
      });
      expect(out).toBe("Mon Film - (2020)");
    }
  });
});
describe("formatMb / formatSize (unités françaises)", () => {
  it("Mo sans décimale pour formatMb, Go avec virgule, espace insécable", () => {
    expect(formatMb(709.6)).toBe("710\u00A0Mo");
    expect(formatMb(2079)).toBe("2,03\u00A0Go");
  });
});
