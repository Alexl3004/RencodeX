import { describe, it, expect } from "vitest";
import type { SubtitleTrack } from "../subtitleModel";
import {
  appLangFromOpenSubtitles,
  buildSyncState,
  canAddToFile,
  computeBeforeAfter,
  cueLine,
  filterCues,
  formatTimestamp,
  isDirty,
  normalizeLangCode,
  parseTimeInput,
  readTwoPointDrafts,
  thumbTimestamp,
  validateOffset,
  validateScale,
} from "../syncModel";

/** 5 répliques : `[startMs, endMs, text]`. */
function track5(): SubtitleTrack {
  const rows: [number, number, string][] = [
    [1000, 2000, "Un"],
    [5000, 7000, "Deux <i>élan</i>"],
    [10000, 12000, "Trois\nlignes"],
    [20000, 22000, "Quatre"],
    [30000, 31000, "Cinq"],
  ];
  return { format: "srt", encoding: "utf-8", cues: rows.map(([startMs, endMs, text], i) => ({ index: i + 1, startMs, endMs, text })) };
}

describe("formatTimestamp", () => {
  it("formatTimestamp", () => {
    // formate en HH:MM:SS,mmm
    {
      expect(formatTimestamp(0)).toBe("00:00:00,000");
      expect(formatTimestamp(1)).toBe("00:00:00,001");
      expect(formatTimestamp(999)).toBe("00:00:00,999");
      expect(formatTimestamp(60000)).toBe("00:01:00,000");
      expect(formatTimestamp(3661001)).toBe("01:01:01,001");
    }
    // ramène les valeurs négatives ou non finies à 0
    {
      expect(formatTimestamp(-5)).toBe("00:00:00,000");
      expect(formatTimestamp(NaN)).toBe("00:00:00,000");
    }
  });
});

describe("parseTimeInput / thumbTimestamp", () => {
  it("parseTimeInput / thumbTimestamp", () => {
    // lit HH:MM:SS.mmm, MM:SS et les secondes
    {
      expect(parseTimeInput("00:05:00.000")).toBe(300000);
      expect(parseTimeInput("01:01:01,001")).toBe(3661001);
      expect(parseTimeInput("02:30")).toBe(150000);
      expect(parseTimeInput("90.5")).toBe(90500);
    }
    // refuse les saisies illisibles
    {
      expect(parseTimeInput("")).toBeNull();
      expect(parseTimeInput("abc")).toBeNull();
      expect(parseTimeInput("1:2:3:4")).toBeNull();
      expect(parseTimeInput("-5")).toBeNull();
    }
    // tronque à la seconde pour generate_thumbnail
    {
      expect(thumbTimestamp(0)).toBe("00:00:00");
      expect(thumbTimestamp(61999)).toBe("00:01:01");
      expect(thumbTimestamp(3661001)).toBe("01:01:01");
    }
  });
});

describe("computeBeforeAfter", () => {
  const cue = { startMs: 1000, endMs: 2000 };
  it("computeBeforeAfter", () => {
    // offset seul
    {
      expect(computeBeforeAfter(cue, 500, 1)).toEqual({ beforeStart: 1000, afterStart: 1500, beforeEnd: 2000, afterEnd: 2500 });
    }
    // échelle seule
    {
      expect(computeBeforeAfter(cue, 0, 1.1)).toEqual({ beforeStart: 1000, afterStart: 1100, beforeEnd: 2000, afterEnd: 2200 });
    }
    // échelle et offset
    {
      expect(computeBeforeAfter(cue, 500, 1.1)).toEqual({ beforeStart: 1000, afterStart: 1600, beforeEnd: 2000, afterEnd: 2700 });
    }
    // ne passe jamais sous 0
    {
      const r = computeBeforeAfter(cue, -5000, 1);
      expect(r.afterStart).toBe(0);
      expect(r.afterEnd).toBe(0);
    }
  });
});

describe("validateOffset / validateScale", () => {
  it("validateOffset / validateScale", () => {
    // offset : ±10 min
    {
      expect(validateOffset(0).ok).toBe(true);
      expect(validateOffset(10000).ok).toBe(true);
      expect(validateOffset(-10000).ok).toBe(true);
      expect(validateOffset(600000).ok).toBe(true);
      expect(validateOffset(1000000).ok).toBe(false);
      expect(validateOffset(-1000000).ok).toBe(false);
      expect(validateOffset(NaN).ok).toBe(false);
    }
    // échelle : 0,9–1,1
    {
      expect(validateScale(0.9).ok).toBe(true);
      expect(validateScale(1).ok).toBe(true);
      expect(validateScale(1.1).ok).toBe(true);
      expect(validateScale(0.85).ok).toBe(false);
      expect(validateScale(1.15).ok).toBe(false);
    }
  });
});

describe("buildSyncState", () => {
  it("buildSyncState", () => {
    // décale la piste et trouve la réplique active dans la piste calée
    {
      const s = buildSyncState(track5(), 1000, 1, 2500);
      expect(s.currentTrack.cues.map((c) => c.startMs)).toEqual([2000, 6000, 11000, 21000, 31000]);
      expect(s.activeCueIndex).toBe(0); // 2000–3000 contient 2500
      expect(buildSyncState(track5(), 1000, 1, 1500).activeCueIndex).toBe(-1); // ancienne place de la réplique 1
    }
    // ne modifie pas la piste d'origine
    {
      const t = track5();
      buildSyncState(t, 1000, 1, 0);
      expect(t.cues[0].startMs).toBe(1000);
    }
    // avant/après : réplique sélectionnée, à défaut l'active, à défaut null
    {
      expect(buildSyncState(track5(), 1000, 1, 0, 1).beforeAfter).toMatchObject({ beforeStart: 5000, afterStart: 6000 });
      expect(buildSyncState(track5(), 1000, 1, 2500).beforeAfter).toMatchObject({ beforeStart: 1000, afterStart: 2000 });
      expect(buildSyncState(track5(), 1000, 1, 500).beforeAfter).toBeNull();
    }
    // refuse un offset ou une échelle hors bornes
    {
      expect(() => buildSyncState(track5(), 1000000, 1)).toThrow(RangeError);
      expect(() => buildSyncState(track5(), 0, 1.5)).toThrow(RangeError);
    }
  });
});

describe("liste des répliques", () => {
  it("liste des répliques", () => {
    // cueLine retire les balises et joint les lignes
    {
      expect(cueLine("{\\an8}Deux <i>élan</i>")).toBe("Deux élan");
      expect(cueLine("Trois\nlignes")).toBe("Trois ⏎ lignes");
    }
    // filterCues : sous-chaîne, insensible à la casse et aux accents, index d'origine conservés
    {
      const t = track5();
      expect(filterCues(t.cues, "").length).toBe(5);
      expect(filterCues(t.cues, "ELAN").map((r) => r.index)).toEqual([1]);
      expect(filterCues(t.cues, "lig").map((r) => r.index)).toEqual([2]);
      expect(filterCues(t.cues, "zzz")).toEqual([]);
    }
  });
});

describe("langues, brouillons, drapeaux", () => {
  it("langues, brouillons, drapeaux", () => {
    // code OpenSubtitles → code de l'app
    {
      expect(appLangFromOpenSubtitles("fr")).toBe("fre");
      expect(appLangFromOpenSubtitles("pt-BR")).toBe("por");
      expect(appLangFromOpenSubtitles("zh-CN")).toBe("chi");
      expect(appLangFromOpenSubtitles("xx")).toBeNull();
    }
    // saisie libre : 3 lettres
    {
      expect(normalizeLangCode(" POR ")).toBe("por");
      expect(normalizeLangCode("pt")).toBeNull();
    }
    // deux points : erreurs de saisie puis valeurs
    {
      const t = track5();
      expect(readTwoPointDrafts(t, { cueIndex: null, time: "0:10" }, { cueIndex: 1, time: "0:20" })).toHaveProperty("error");
      expect(readTwoPointDrafts(t, { cueIndex: 0, time: "x" }, { cueIndex: 1, time: "0:20" })).toHaveProperty("error");
      expect(readTwoPointDrafts(t, { cueIndex: 0, time: "00:00:02.000" }, { cueIndex: 4, time: "00:00:31.000" })).toEqual({
        cue1: { startMs: 1000 }, video1Ms: 2000, cue2: { startMs: 30000 }, video2Ms: 31000,
      });
    }
    // isDirty / canAddToFile
    {
      expect(isDirty(0, 1)).toBe(false);
      expect(isDirty(100, 1)).toBe(true);
      expect(isDirty(0, 0.959)).toBe(true);
      expect(canAddToFile(1000, 1)).toBe(true);
      expect(canAddToFile(1000, 0.959)).toBe(false);
      expect(canAddToFile(1000000, 1)).toBe(false);
    }
  });
});

describe("buildSyncState — temps de la vidéo", () => {
  it("videoTimeMs prime sur timeMs pour la réplique active", async () => {
    const { buildSyncState } = await import("../syncModel");
    const track = { cues: [{ startMs: 1000, endMs: 2000, text: "a" }, { startMs: 5000, endMs: 6000, text: "b" }] } as any;
    expect(buildSyncState(track, 0, 1, 1500).activeCueIndex).toBe(0);
    expect(buildSyncState(track, 0, 1, 1500, null, 5500).activeCueIndex).toBe(1);
  });
});
