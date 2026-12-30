import { describe, it, expect } from "vitest";
import {
  audioCodecLabel,
  containerLabel,
  langSummaryLabel,
  monogram,
  resolutionCell,
  shortDuration,
  splitNameForEpisode,
  sublineParts,
  sublineSplit,
  sublineText,
  type SublineInput,
} from "../rowModel";
import { langChips } from "../rowSignals";
import type { StreamInfo } from "../../stores/types";

const video = (codec_name: string, width = 1920, height = 1080): StreamInfo => ({
  index: 0, codec_type: "video", codec_name, language: "", width, height,
});
const audio = (codec_name: string, language = "fre", index = 1): StreamInfo => ({
  index, codec_type: "audio", codec_name, language,
});

const episode = (over: Partial<SublineInput> = {}): SublineInput => ({
  filename: "Show.S01E03.1080p.mkv",
  container: "matroska,webm",
  duration_secs: 42 * 60 + 10,
  streams: [video("hevc"), audio("eac3"), audio("aac", "eng", 2)],
  cleaned: { season_episode: "S01E03", resolution: "1080p" } as SublineInput["cleaned"],
  ...over,
});

describe("shortDuration", () => {
  it("shortDuration", () => {
    // secondes, minutes, heures
    {
      expect(shortDuration(42)).toBe("42s");
      expect(shortDuration(4 * 60 + 12)).toBe("4m\u00a012s");
      expect(shortDuration(3600 + 5 * 60)).toBe("1h\u00a005m");
      expect(shortDuration(2 * 3600)).toBe("2h\u00a000m");
    }
    // tronque les fractions et borne les négatifs à 0
    {
      expect(shortDuration(59.9)).toBe("59s");
      expect(shortDuration(-5)).toBe("0s");
    }
  });
});

describe("containerLabel", () => {
  it("containerLabel", () => {
    // normalise les listes ffprobe
    {
      expect(containerLabel({ container: "matroska,webm", filename: "a.mkv" })).toBe("MKV");
      expect(containerLabel({ container: "mov,mp4,m4a,3gp,3g2,mj2", filename: "a.mp4" })).toBe("MP4");
      expect(containerLabel({ container: "avi", filename: "a.avi" })).toBe("AVI");
    }
    // format inconnu : nom brut en majuscules
    {
      expect(containerLabel({ container: "wtv", filename: "a.wtv" })).toBe("WTV");
    }
    // repli sur l'extension, puis chaîne vide
    {
      expect(containerLabel({ container: undefined, filename: "Film.MKV" })).toBe("MKV");
      expect(containerLabel({ container: "", filename: "Film.m2ts" })).toBe("M2TS");
      expect(containerLabel({ container: undefined, filename: "sans_extension" })).toBe("");
    }
  });
});

describe("audioCodecLabel", () => {
  it("audioCodecLabel", () => {
    // codec de la première piste audio, libellé usuel
    {
      expect(audioCodecLabel({ streams: [video("hevc"), audio("eac3"), audio("aac", "eng", 2)] })).toBe("E-AC3");
      expect(audioCodecLabel({ streams: [audio("ac-3")] })).toBe("AC3");
      expect(audioCodecLabel({ streams: [audio("pcm_s16le")] })).toBe("PCM");
    }
    // codec inconnu : majuscules ; sans audio : chaîne vide
    {
      expect(audioCodecLabel({ streams: [audio("wmav2")] })).toBe("WMAV2");
      expect(audioCodecLabel({ streams: [video("hevc")] })).toBe("");
      expect(audioCodecLabel({ streams: [] })).toBe("");
    }
  });
});

describe("sublineText / sublineParts", () => {
  it("sublineText / sublineParts", () => {
    // ordre : type · SxxExx · résolution · codec vidéo · durée · conteneur · codec audio
    {
      expect(sublineText(episode(), "series")).toBe("Série · S01E03 · 1080p · HEVC · 42m\u00a010s · MKV · E-AC3");
      expect(sublineParts(episode(), "series")).toHaveLength(7);
    }
    // film : pas de SxxExx, le reste est conservé dans l'ordre
    {
      const f = episode({ cleaned: { season_episode: "", resolution: "2160p" } as SublineInput["cleaned"] });
      // La vidéo mesurée (1920×1080) dément le nom (ALE-156).
      expect(sublineText(f, "movie")).toBe("Film · 1080p · HEVC · 42m\u00a010s · MKV · E-AC3");
    }
    // fichier non analysé : segments inconnus omis (pas de « — »)
    {
      const f = episode({ streams: [], duration_secs: 0, container: undefined, cleaned: undefined, filename: "x" });
      expect(sublineText(f, "anime")).toBe("Animé");
    }
    // codec vidéo inconnu : nom brut ; durée nulle omise
    {
      const f = episode({ streams: [video("vc1")], duration_secs: 0 });
      expect(sublineText(f, "series")).toBe("Série · S01E03 · 1080p · VC1 · MKV");
    }
    // nom affiché qui contient déjà l'épisode : la ligne 2 ne le répète pas
    {
      expect(sublineText(episode(), "series", { omitEpisode: true })).toBe("Série · 1080p · HEVC · 42m 10s · MKV · E-AC3");
    }
    // libellés courts du type de média (mediaKindBadge)
    {
      expect(sublineParts(episode(), "animation_series")[0]).toBe("Série anim.");
      expect(sublineParts(episode(), "animation_movie")[0]).toBe("Film anim.");
    }
  });
});

describe("sublineSplit", () => {
  it("sublineSplit", () => {
    // lead = type, rest = le reste ; recompose exactement sublineText
    {
      const f = episode();
      const { lead, rest } = sublineSplit(f, "series");
      expect(lead).toBe("Série");
      expect(rest).toBe("S01E03 · 1080p · HEVC · 42m\u00a010s · MKV · E-AC3");
      expect(lead + (rest ? " · " + rest : "")).toBe(sublineText(f, "series"));
    }
    // rien d'autre que le type : rest vide
    {
      const f = episode({ streams: [], duration_secs: 0, container: undefined, cleaned: undefined, filename: "x" });
      expect(sublineSplit(f, "movie")).toEqual({ lead: "Film", rest: "" });
    }
  });
});

describe("langSummaryLabel", () => {
  it("langue non déclarée : en toutes lettres", () => {
    expect(langSummaryLabel(langChips(["und"], { capacity: 1 }))).toBe("inconnue");
    expect(langChips(["und", "fre"]).title).toBe("langue inconnue · FRE");
  });
  it("langSummaryLabel", () => {
    // « fre +7 » : première langue active + nombre d'autres
    {
      const langs = ["fre", "eng", "ger", "spa", "ita", "jpn", "kor", "por"];
      expect(langSummaryLabel(langChips(langs, { capacity: 1 }))).toBe("fre +7");
    }
    // les langues actives passent avant les exclues
    {
      expect(langSummaryLabel(langChips(["fre", "eng", "jpn"], { excluded: ["fre"], capacity: 1 }))).toBe("eng +1");
    }
    // une seule langue : pas de « +0 »
    {
      expect(langSummaryLabel(langChips(["fre"], { capacity: 1 }))).toBe("fre");
    }
    // sans capacité (tout tient) : même résultat
    {
      expect(langSummaryLabel(langChips(["fre", "eng", "jpn"]))).toBe("fre +2");
    }
    // aucune langue : tiret
    {
      expect(langSummaryLabel(langChips([]))).toBe("—");
    }
  });
});

describe("splitNameForEpisode", () => {
  const join = (name: string, se?: string) => splitNameForEpisode(name, se).map((s) => s.text).join("");

  it("splitNameForEpisode", () => {
    // met SxxExx en gras, le reste est intact
    {
      expect(splitNameForEpisode("Show - S01E03 - Titre")).toEqual([
        { text: "Show - ", strong: false },
        { text: "S01E03", strong: true },
        { text: " - Titre", strong: false },
      ]);
    }
    // la concaténation redonne toujours le nom d'origine
    {
      for (const n of ["Show - S01E03 - Titre", "Film 2001", "S02E10", "Show.s1e2.FRENCH", "Show 1x03 Titre", ""]) {
        expect(join(n)).toBe(n);
      }
    }
    // film : un seul segment non gras ; nom vide : aucun segment
    {
      expect(splitNameForEpisode("Le Voyage de Chihiro (2001)")).toEqual([
        { text: "Le Voyage de Chihiro (2001)", strong: false },
      ]);
      expect(splitNameForEpisode("")).toEqual([]);
    }
    // épisode au début / à la fin : pas de segment vide
    {
      expect(splitNameForEpisode("S01E03 Titre").map((s) => s.strong)).toEqual([true, false]);
      expect(splitNameForEpisode("Show S01E03").map((s) => s.strong)).toEqual([false, true]);
      expect(splitNameForEpisode("S01E03")).toEqual([{ text: "S01E03", strong: true }]);
    }
    // insensible à la casse, formats 1x03 et multi-épisodes
    {
      expect(splitNameForEpisode("show.s01e03.x")[1]).toEqual({ text: "s01e03", strong: true });
      expect(splitNameForEpisode("Show 1x03 Titre")[1]).toEqual({ text: "1x03", strong: true });
      expect(splitNameForEpisode("Show S01E01-E02 Titre")[1]).toEqual({ text: "S01E01-E02", strong: true });
    }
    // ne confond pas une résolution ou un codec avec un épisode
    {
      expect(splitNameForEpisode("Film.1920x1080.x264")).toEqual([{ text: "Film.1920x1080.x264", strong: false }]);
    }
    // seule la première occurrence est en gras
    {
      expect(splitNameForEpisode("S01E01 vs S01E02").filter((s) => s.strong)).toHaveLength(1);
    }
    // season_episode fourni : utilisé en priorité (même hors format standard)
    {
      expect(splitNameForEpisode("Show Saison 1 Ep 3", "Ep 3")[1]).toEqual({ text: "Ep 3", strong: true });
      expect(join("Show Saison 1 Ep 3", "Ep 3")).toBe("Show Saison 1 Ep 3");
    }
    // season_episode absent du nom : repli sur la détection
    {
      expect(splitNameForEpisode("Show S01E03", "S09E09")[1].text).toBe("S01E03");
    }
  });
});

describe("resolutionCell", () => {
  it("donne la famille de résolution de la source", () => {
    expect(resolutionCell({ streams: [video("hevc", 3840, 2160)] })).toBe("2160p");
    expect(resolutionCell({ streams: [video("h264", 1920, 800)] })).toBe("1080p");
    expect(resolutionCell({ streams: [audio("aac")] })).toBe("—");
  });
});

describe("monogram", () => {
  it("prend les initiales des deux premiers mots, ou deux lettres d'un mot seul", () => {
    expect(monogram("Breaking Bad")).toBe("BB");
    expect(monogram("Dune")).toBe("DU");
    expect(monogram("Élite")).toBe("EL");
    expect(monogram("  ")).toBe("?");
  });
});
