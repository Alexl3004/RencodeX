import { describe, it, expect } from "vitest";
import {
  speedX, formatSpeed, settingsLabel, settingsKey, groupBySettings,
  summarize, filterRows, isLegacy, type EncodedFileRow,
} from "../files/encodedFiles";

function row(o: Partial<EncodedFileRow> = {}): EncodedFileRow {
  return {
    name: "a.mkv", original_mb: 1000, encoded_mb: 400, ratio_pct: 60,
    duration_s: 3600, encode_secs: 1800, encoded_at: "2026-10-08T10:00:00Z",
    crf: 28, preset: "slow", video_mode: "encode", ...o,
  };
}

describe("speedX / formatSpeed", () => {
  it("rapporte la durée source au temps d'encodage", () => {
    expect(speedX(row())).toBe(2);
  });
  it("renvoie null si une durée est inconnue (anciennes lignes)", () => {
    expect(speedX(row({ encode_secs: 0 }))).toBeNull();
    expect(speedX(row({ duration_s: 0 }))).toBeNull();
  });
  it("formate proprement", () => {
    expect(formatSpeed(2)).toBe("2×");
    expect(formatSpeed(0.85)).toBe("0.85×");
    expect(formatSpeed(12.4)).toBe("12×");
    expect(formatSpeed(null)).toBe("—");
  });
});

describe("settingsLabel / settingsKey", () => {
  it("décrit encodage, copie et anciennes lignes", () => {
    expect(settingsLabel(row())).toBe("CRF 28 · SLOW");
    expect(settingsLabel(row({ video_mode: "copy" }))).toBe("Copie");
    expect(settingsLabel(row({ video_mode: "", crf: 0, preset: "" }))).toBe("Non enregistré");
    expect(isLegacy(row({ video_mode: "" }))).toBe(true);
  });
  it("ignore crf/preset en mode copie", () => {
    expect(settingsKey(row({ video_mode: "copy", crf: 20 }))).toBe(settingsKey(row({ video_mode: "copy", crf: 30 })));
  });
});

describe("groupBySettings", () => {
  const rows = [
    row({ ratio_pct: 60 }),
    row({ ratio_pct: 40, duration_s: 1800, encode_secs: 1800 }),
    row({ crf: 22, preset: "fast", ratio_pct: 30 }),
    row({ video_mode: "copy", crf: 0, preset: "", ratio_pct: 1, encode_secs: 10 }),
  ];
  const g = groupBySettings(rows);

  it("regroupe les réglages identiques et trie par nombre de fichiers", () => {
    expect(g[0].label).toBe("CRF 28 · SLOW");
    expect(g[0].count).toBe(2);
    expect(g.map((x) => x.count)).toEqual([2, 1, 1]);
  });
  it("calcule le gain moyen et la vitesse pondérée", () => {
    expect(g[0].avgRatioPct).toBe(50);
    // (3600 + 1800) / (1800 + 1800)
    expect(g[0].speedX).toBeCloseTo(1.5);
  });
  it("calcule l'espace économisé", () => {
    expect(g[0].savedMb).toBe(1200);
  });
});

describe("summarize", () => {
  it("exclut la copie de la vitesse moyenne", () => {
    const s = summarize([row(), row({ video_mode: "copy", encode_secs: 1 })]);
    expect(s.avgSpeedX).toBe(2);
  });
  it("ne propose un meilleur réglage qu'à partir de 2 fichiers", () => {
    expect(summarize([row()]).bestGroup).toBeNull();
    const s = summarize([row({ ratio_pct: 50 }), row({ ratio_pct: 70 }), row({ crf: 18, ratio_pct: 99 })]);
    expect(s.bestGroup?.label).toBe("CRF 28 · SLOW");
  });
  it("compte les anciennes lignes", () => {
    const s = summarize([row(), row({ video_mode: "" })]);
    expect(s.legacyCount).toBe(1);
  });
});

describe("filterRows", () => {
  const rows = [row({ name: "Show S01E01.mkv" }), row({ name: "Film.mkv", video_mode: "copy" })];
  it("filtre par mode et par nom (insensible à la casse)", () => {
    expect(filterRows(rows, "copy", "")).toHaveLength(1);
    expect(filterRows(rows, "all", "show")).toHaveLength(1);
    expect(filterRows(rows, "encode", "film")).toHaveLength(0);
  });
});
