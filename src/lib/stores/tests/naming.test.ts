import { describe, it, expect } from "vitest";
import {
  sortedLangs,
  formatDuration,
  formatMb,
  joinPath,
  langName,
  codecDefault,
  formatSeasonEpisode,
  formatEpisodeOnly,
  computeAudioTag,
  computeVideoCodecTag,
  buildTagValues,
  buildOutputName,
  findUnknownVariables,
  isAnimeFile,
  detectMediaKind,
  buildOutputNameFromTemplate,
  applySeFormat,
  DEFAULT_TAG_ORDER,
} from "../naming";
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
  it("trie selon l'ordre de priorité fourni", () => {
    expect(sortedLangs(["eng", "fre", "jpn"], ["fre", "eng", "jpn"])).toEqual([
      "fre",
      "eng",
      "jpn",
    ]);
  });

  it("place les langues absentes de l'ordre à la fin, triées alphabétiquement", () => {
    expect(sortedLangs(["zzz", "fre", "aaa"], ["fre"])).toEqual([
      "fre",
      "aaa",
      "zzz",
    ]);
  });

  it("ne modifie pas le tableau d'origine", () => {
    const input = ["eng", "fre"];
    sortedLangs(input, ["fre", "eng"]);
    expect(input).toEqual(["eng", "fre"]);
  });

  it("utilise l'ordre par défaut si aucun n'est fourni", () => {
    expect(sortedLangs(["eng", "fre"])).toEqual(["fre", "eng"]);
  });
});

// ─── formatDuration / formatMb / joinPath ────────────────────────────────────

describe("formatDuration", () => {
  it("retourne une chaîne vide pour 0 ou une valeur négative", () => {
    expect(formatDuration(0)).toBe("");
    expect(formatDuration(-5)).toBe("");
  });

  it("formate secondes/minutes/heures", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(125)).toBe("2m 05s");
    expect(formatDuration(3661)).toBe("1h 01m 01s");
  });
});

describe("formatMb", () => {
  it("formate en MB (arrondi) sous 1024", () => {
    expect(formatMb(512.6)).toBe("513 MB");
  });
  it("bascule en GB au-delà de 1024", () => {
    expect(formatMb(2048)).toBe("2.00 GB");
  });
});

describe("joinPath", () => {
  it("joint un dossier et un nom de fichier avec un antislash", () => {
    expect(joinPath("C:\\videos", "film.mkv")).toBe("C:\\videos\\film.mkv");
  });
  it("retire les séparateurs de fin en trop", () => {
    expect(joinPath("C:\\videos\\\\", "film.mkv")).toBe("C:\\videos\\film.mkv");
    expect(joinPath("/home/user/", "film.mkv")).toBe("/home/user\\film.mkv");
  });
});

// ─── langName / codecDefault ──────────────────────────────────────────────────

describe("langName", () => {
  it("retourne le nom connu pour un code ISO", () => {
    expect(langName("fre")).toBe("Français");
    expect(langName("jpn")).toBe("Japonais");
  });
  it("retourne le code en majuscules si inconnu", () => {
    expect(langName("xxx")).toBe("XXX");
  });
});

describe("codecDefault", () => {
  it("retourne 'copy' pour les codecs de la liste (insensible à la casse)", () => {
    expect(codecDefault("AAC")).toBe("copy");
    expect(codecDefault("opus")).toBe("copy");
    expect(codecDefault("Ac3")).toBe("copy");
  });
  it("retourne 'aac' pour un codec non listé", () => {
    expect(codecDefault("dts")).toBe("aac");
    expect(codecDefault("truehd")).toBe("aac");
  });
});

// ─── formatSeasonEpisode ──────────────────────────────────────────────────────

describe("formatSeasonEpisode", () => {
  it("retourne la chaîne inchangée si elle ne matche pas le pattern S/E", () => {
    expect(formatSeasonEpisode("", "S1E01")).toBe("");
    expect(formatSeasonEpisode("pas un episode", "S1E01")).toBe("pas un episode");
  });

  it("laisse tel quel au format S01E01 (identité)", () => {
    expect(formatSeasonEpisode("S01E01", "S01E01")).toBe("S01E01");
  });

  it("convertit vers S1E01", () => {
    expect(formatSeasonEpisode("S01E01", "S1E01")).toBe("S1E01");
    expect(formatSeasonEpisode("S01E01-E02", "S1E01")).toBe("S1E01-E02");
  });

  it("convertit vers 'S1 E01'", () => {
    expect(formatSeasonEpisode("S01E01", "S1 E01")).toBe("S1 E01");
    expect(formatSeasonEpisode("S01E01-E02", "S1 E01")).toBe("S1 E01-E02");
  });

  it("convertit vers '1x01'", () => {
    expect(formatSeasonEpisode("S01E01", "1x01")).toBe("1x01");
    expect(formatSeasonEpisode("S01E01-E02", "1x01")).toBe("1x01-02");
  });

  it("gère les saisons à 2 chiffres", () => {
    expect(formatSeasonEpisode("S12E345", "1x01")).toBe("12x345");
  });

  it("ne touche pas aux épisodes sans saison ('E1180') quel que soit le format S/E", () => {
    // "One Piece EP1180 …" → backend produit "E1180" (pas de "S…"), donc
    // SE_RANGE_RE ne matche jamais : le format S/E classique reste sans effet,
    // c'est `episodeFormat` (par défaut "EP1180") qui s'applique.
    expect(formatSeasonEpisode("E1180", "S01E01")).toBe("EP1180");
    expect(formatSeasonEpisode("E1180", "S1E01")).toBe("EP1180");
    expect(formatSeasonEpisode("E1180", "S1 E01")).toBe("EP1180");
    expect(formatSeasonEpisode("E1180", "1x01")).toBe("EP1180");
  });

  it("applique le format d'épisode choisi (episodeFormat) sur 'E1180'", () => {
    expect(formatSeasonEpisode("E1180", "S01E01", "EP1180")).toBe("EP1180");
    expect(formatSeasonEpisode("E1180", "S01E01", "EP 1180")).toBe("EP 1180");
    expect(formatSeasonEpisode("E1180", "S01E01", "EP.1180")).toBe("EP.1180");
    expect(formatSeasonEpisode("E1180", "S01E01", "EP-1180")).toBe("EP-1180");
  });

  it("laisse les fichiers avec saison détectée inchangés par episodeFormat", () => {
    expect(formatSeasonEpisode("S01E01", "S01E01", "EP-1180")).toBe("S01E01");
    expect(formatSeasonEpisode("S01E01", "S1E01", "EP-1180")).toBe("S1E01");
  });
});

// ─── formatEpisodeOnly ─────────────────────────────────────────────────────────

describe("formatEpisodeOnly", () => {
  it("retourne la chaîne inchangée si elle ne matche pas 'E<chiffres>'", () => {
    expect(formatEpisodeOnly("", "EP1180")).toBe("");
    expect(formatEpisodeOnly("S01E01", "EP1180")).toBe("S01E01");
  });

  it("formate selon le séparateur choisi", () => {
    expect(formatEpisodeOnly("E1180", "EP1180")).toBe("EP1180");
    expect(formatEpisodeOnly("E1180", "EP 1180")).toBe("EP 1180");
    expect(formatEpisodeOnly("E1180", "EP.1180")).toBe("EP.1180");
    expect(formatEpisodeOnly("E1180", "EP-1180")).toBe("EP-1180");
  });

  it("conserve le nombre de chiffres extrait par le backend", () => {
    expect(formatEpisodeOnly("E07", "EP-1180")).toBe("EP-07");
  });
});

// ─── computeAudioTag ──────────────────────────────────────────────────────────

describe("computeAudioTag", () => {
  it("copie le codec source affiché en majuscule quand la règle est 'copy'", () => {
    const streams = [audioStream({ codec_name: "dts", language: "fre" })];
    const rules: AudioCodecRules = {
      dts: { action: "copy", targetCodec: "aac" },
    };
    expect(computeAudioTag(streams, new Set(["fre"]), rules)).toBe("DTS");
  });

  it("affiche le codec cible quand la règle est 'reencode'", () => {
    const streams = [audioStream({ codec_name: "dts", language: "fre" })];
    const rules: AudioCodecRules = {
      dts: { action: "reencode", targetCodec: "opus" },
    };
    expect(computeAudioTag(streams, new Set(["fre"]), rules)).toBe("OPUS");
  });

  it("utilise la règle __default__ si le codec source n'est pas listé", () => {
    const streams = [audioStream({ codec_name: "flac", language: "fre" })];
    const rules: AudioCodecRules = {
      __default__: { action: "reencode", targetCodec: "ac3" },
    };
    expect(computeAudioTag(streams, new Set(["fre"]), rules)).toBe("AC3");
  });

  it("retombe sur AAC si aucune règle et pas de __default__", () => {
    const streams = [audioStream({ codec_name: "flac", language: "fre" })];
    expect(computeAudioTag(streams, new Set(["fre"]), {})).toBe("AAC");
  });

  it("prend tous les streams audio si aucun ne correspond aux langues sélectionnées", () => {
    const streams = [audioStream({ codec_name: "dts", language: "fre" })];
    const rules: AudioCodecRules = { dts: { action: "copy", targetCodec: "aac" } };
    expect(computeAudioTag(streams, new Set(["eng"]), rules)).toBe("DTS");
  });

  it("combine plusieurs codecs distincts triés alphabétiquement", () => {
    const streams = [
      audioStream({ codec_name: "dts", language: "fre" }),
      audioStream({ index: 1, codec_name: "ac3", language: "eng" }),
    ];
    const rules: AudioCodecRules = {
      dts: { action: "copy", targetCodec: "aac" },
      ac3: { action: "copy", targetCodec: "aac" },
    };
    expect(computeAudioTag(streams, new Set(["fre", "eng"]), rules)).toBe("AC3-DTS");
  });

  it("ignore les streams non audio", () => {
    const streams = [
      audioStream({ codec_name: "aac", language: "fre" }),
      { ...audioStream({ language: "fre" }), codec_type: "video", codec_name: "hevc" },
    ];
    expect(computeAudioTag(streams, new Set(["fre"]), {})).toBe("AAC");
  });
});

// ─── computeVideoCodecTag ─────────────────────────────────────────────────────

describe("computeVideoCodecTag", () => {
  it("retourne le format demandé si videoMode === 'encode'", () => {
    const streams = [{ index: 0, codec_type: "video", codec_name: "h264" }] as StreamInfo[];
    expect(computeVideoCodecTag(streams, "encode", "H265")).toBe("H265");
  });

  it("détecte et normalise le codec source si videoMode === 'copy'", () => {
    const streams = [{ index: 0, codec_type: "video", codec_name: "hevc" }] as StreamInfo[];
    expect(computeVideoCodecTag(streams, "copy", "H265")).toBe("H265");

    const streamsAv1 = [{ index: 0, codec_type: "video", codec_name: "av1" }] as StreamInfo[];
    expect(computeVideoCodecTag(streamsAv1, "copy", "H265")).toBe("AV1");
  });

  it("retourne le format par défaut si aucun stream vidéo n'est trouvé", () => {
    expect(computeVideoCodecTag([], "copy", "H265")).toBe("H265");
  });

  it("retourne le nom du codec en majuscules s'il est inconnu de la table", () => {
    const streams = [{ index: 0, codec_type: "video", codec_name: "prores" }] as StreamInfo[];
    expect(computeVideoCodecTag(streams, "copy", "H265")).toBe("PRORES");
  });
});

// ─── buildTagValues / buildOutputName ─────────────────────────────────────────

describe("buildTagValues", () => {
  it("applique les valeurs par défaut sur un CleanedName simple", () => {
    const values = buildTagValues(makeCleaned(), "VF");
    expect(values.title).toBe("Mon Film");
    expect(values.year).toBe("(2020)");
    expect(values.audio).toBe("VF");
    expect(values.resolution).toBe("1080P");
    expect(values.codec).toBe("H265");
    expect(values.bitdepth).toBe("10bit");
    expect(values.audioCodec).toBe("AAC");
    expect(values.japver).toBe("");
  });

  it("respecte yearFormat: 'plain' (pas de parenthèses)", () => {
    const values = buildTagValues(makeCleaned(), "VF", "S01E01", "AAC", "", {
      yearFormat: "plain",
    });
    expect(values.year).toBe("2020");
  });

  it("applique titleCase 'upper'/'lower'/'title'", () => {
    const cleaned = makeCleaned({ title: "mon film culte" });
    expect(buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { titleCase: "upper" }).title).toBe(
      "MON FILM CULTE",
    );
    expect(buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { titleCase: "lower" }).title).toBe(
      "mon film culte",
    );
    expect(buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { titleCase: "title" }).title).toBe(
      "Mon Film Culte",
    );
  });

  it("retire l'année dupliquée à la fin du titre", () => {
    const cleaned = makeCleaned({ title: "Mon Film (2020)", year: "2020" });
    expect(buildTagValues(cleaned, "VF").title).toBe("Mon Film");
  });

  it("laisse bitdepth vide en mode 'copy'", () => {
    const values = buildTagValues(makeCleaned(), "VF", "S01E01", "AAC", "", {
      videoMode: "copy",
    });
    expect(values.bitdepth).toBe("");
  });

  it("gère providerCase 'hidden'", () => {
    const values = buildTagValues(makeCleaned({ provider: "netflix" }), "VF", "S01E01", "AAC", "", {
      providerCase: "hidden",
    });
    expect(values.provider).toBe("");
  });

  it("normalise la source WEB-DL selon webSourceFormat", () => {
    const cleaned = makeCleaned({ source: "WEB-DL" });
    expect(
      buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { webSourceFormat: "WEBDL" }).source,
    ).toBe("WEBDL");
    expect(
      buildTagValues(cleaned, "VF", "S01E01", "AAC", "", { webSourceFormat: "Web-DL" }).source,
    ).toBe("Web-DL");
  });

  it("ajoute le suffixe japver si keepJapaneseVer est vrai", () => {
    expect(
      buildTagValues(makeCleaned(), "VF", "S01E01", "AAC", "", { keepJapaneseVer: true }).japver,
    ).toBe("(Japanese ver.)");
  });

  it("utilise hdrOverride en priorité sur cleaned.hdr", () => {
    const cleaned = makeCleaned({ hdr: "HDR10" });
    expect(buildTagValues(cleaned, "VF", "S01E01", "AAC", "", {}, "DV").hdr).toBe("DV");
  });
});

describe("buildOutputName", () => {
  it("construit un nom complet dans l'ordre par défaut", () => {
    const name = buildOutputName(makeCleaned(), "VF");
    expect(name).toBe("Mon Film (2020) VF 1080P NF BluRay H265 10bit AAC");
  });

  it("saute les tags vides (edition, team, japver absents)", () => {
    const name = buildOutputName(makeCleaned(), "VF");
    expect(name).not.toMatch(/\s{2,}/); // pas d'espaces doublés
  });

  it("respecte les tags désactivés", () => {
    const name = buildOutputName(makeCleaned(), "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "", {
      disabledTags: new Set<TagId>(["provider", "source"]),
    });
    expect(name).not.toContain("NF");
    expect(name).not.toContain("BluRay");
  });

  it("applique un séparateur personnalisé", () => {
    const name = buildOutputName(makeCleaned(), "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "", {
      tagSeparator: ".",
    });
    expect(name).toBe("Mon.Film.(2020).VF.1080P.NF.BluRay.H265.10bit.AAC");
  });

  it("inclut le nom de la team si fourni", () => {
    const name = buildOutputName(makeCleaned(), "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "MyTeam");
    expect(name).toContain("MyTeam");
  });
  it("film sans épisode n'affiche jamais EP", () => {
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
  });

  it("un épisode absolu sans saison reste formaté EPxx (non-régression)", () => {
    const cleaned = makeCleaned({ title: "One Piece", year: "", season_episode: "E1180" });
    expect(buildOutputName(cleaned, "VOSTFR")).toContain("EP1180");
  });
});

// ─── Templates libres ─────────────────────────────────────────────────────────

describe("findUnknownVariables", () => {
  it("ne retourne rien pour un template ne contenant que des variables connues", () => {
    expect(findUnknownVariables("{title} {year} {team}")).toEqual([]);
  });

  it("détecte les variables inconnues (fautes de frappe)", () => {
    expect(findUnknownVariables("{titel} {year}")).toEqual(["titel"]);
  });

  it("dédoublonne les variables inconnues répétées", () => {
    expect(findUnknownVariables("{foo} {foo} {bar}")).toEqual(["foo", "bar"]);
  });
});

describe("isAnimeFile", () => {
  it("détecte l'anime via la première langue audio japonaise", () => {
    expect(isAnimeFile({ audio_langs: ["jpn", "fre"] })).toBe(true);
  });
  it("détecte l'anime quand le japonais n'est pas en tête mais sans anglais", () => {
    expect(isAnimeFile({ audio_langs: ["fre", "jpn"] })).toBe(true);
  });
  it("retourne false sans japonais, ou avec japonais derrière de l'anglais", () => {
    expect(isAnimeFile({ audio_langs: ["eng", "jpn"] })).toBe(false);
    expect(isAnimeFile({ audio_langs: ["fre", "eng"] })).toBe(false);
    expect(isAnimeFile({ audio_langs: [] })).toBe(false);
  });
  it("utilise le nom du fichier et la durée quand ils sont fournis", () => {
    expect(isAnimeFile({ audio_langs: ["eng"], filename: "[SubsPlease] Show - 12.mkv" })).toBe(false);
    expect(
      isAnimeFile({ audio_langs: ["eng"], filename: "[SubsPlease] Show - 12.mkv", cleaned: makeCleaned({ season_episode: "E12" }) }),
    ).toBe(true);
    expect(
      isAnimeFile({ audio_langs: ["jpn"], cleaned: makeCleaned({ season_episode: "S01E01" }), duration_secs: 3000 }),
    ).toBe(false);
  });
});

describe("detectMediaKind", () => {
  it("retourne 'series' par défaut si pas de cleaned et pas anime", () => {
    expect(detectMediaKind(undefined, false)).toBe("series");
  });
  it("retourne 'anime' si pas de cleaned mais anime détecté", () => {
    expect(detectMediaKind(undefined, true)).toBe("anime");
  });
  it("retourne 'movie' si pas de season_episode", () => {
    expect(detectMediaKind(makeCleaned({ season_episode: "" }), false)).toBe("movie");
  });
  it("retourne 'series' ou 'anime' selon isAnime si season_episode présent", () => {
    const cleaned = makeCleaned({ season_episode: "S01E01" });
    expect(detectMediaKind(cleaned, false)).toBe("series");
    expect(detectMediaKind(cleaned, true)).toBe("anime");
  });
});

describe("buildOutputNameFromTemplate", () => {
  it("remplace les variables connues par leur valeur", () => {
    const out = buildOutputNameFromTemplate("{title} {year} {team}", makeCleaned(), "VF", "S01E01", "AAC", "Team");
    expect(out).toBe("Mon Film (2020) Team");
  });

  it("retire les délimiteurs vides restants (parenthèses/crochets)", () => {
    const cleaned = makeCleaned({ edition: "" });
    const out = buildOutputNameFromTemplate("{title} ({edition})", cleaned, "VF");
    expect(out).toBe("Mon Film");
  });

  it("laisse une variable inconnue telle quelle", () => {
    const out = buildOutputNameFromTemplate("{title} {titel}", makeCleaned(), "VF");
    expect(out).toContain("{titel}");
  });

  it("force les parenthèses autour de l'année avec '({year})' écrit à la main", () => {
    const out = buildOutputNameFromTemplate("{title} ({year})", makeCleaned({ year: "2020" }), "VF");
    expect(out).toBe("Mon Film (2020)");
  });

  it("retire les caractères interdits dans un nom de fichier", () => {
    const out = buildOutputNameFromTemplate('{title}: <test>?*|', makeCleaned(), "VF");
    expect(out).not.toMatch(/[<>:"/\\|?*]/);
  });

  it("applique un séparateur personnalisé aux espaces", () => {
    const out = buildOutputNameFromTemplate("{title} {year}", makeCleaned(), "VF", "S01E01", "AAC", "", {
      tagSeparator: "_",
    });
    expect(out).toBe("Mon_Film_(2020)");
  });
});

// ─── applySeFormat ────────────────────────────────────────────────────────────

describe("applySeFormat", () => {
  it("reformate le S/E directement dans output_name si pas de cleaned", () => {
    const file = makeAppFile({ output_name: "Ma Serie S01E01 VF", cleaned: undefined });
    expect(applySeFormat(file, "1x01")).toBe("Ma Serie 1x01 VF");
  });

  it("reconstruit le nom complet via buildOutputName si cleaned est présent", () => {
    const file = makeAppFile({
      output_name: "Mon Film (2020) VF 1080P AAC",
      cleaned: makeCleaned(),
    });
    const out = applySeFormat(file, "S01E01");
    expect(out).toContain("Mon Film");
    expect(out).toContain("(2020)");
  });

  it("utilise le template libre si templateConfig.enabled est vrai", () => {
    const file = makeAppFile({
      output_name: "Mon Film (2020) VF AAC",
      cleaned: makeCleaned({ season_episode: "" }),
    });
    const out = applySeFormat(file, "S01E01", DEFAULT_TAG_ORDER, "", {}, {
      enabled: true,
      templates: {
        movie: "{title} - {year}",
        series: "{title} {se}",
        anime: "{title} {se}",
      },
    });
    expect(out).toBe("Mon Film - (2020)");
  });
});