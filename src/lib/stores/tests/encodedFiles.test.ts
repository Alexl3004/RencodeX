import { describe, it, expect } from "vitest";
import {
  speedX, formatSpeed, settingsLabel, settingsKey, groupBySettings,
  summarize, filterRows, filterByCodec, isLegacy, type EncodedFileRow,
} from "../files/encodedFiles";

function row(o: Partial<EncodedFileRow> = {}): EncodedFileRow {
  return {
    name: "a.mkv", original_mb: 1000, encoded_mb: 400, ratio_pct: 60,
    duration_s: 3600, encode_secs: 1800, encoded_at: "2026-10-08T10:00:00Z",
    crf: 28, preset: "slow", video_mode: "encode", ...o,
  };
}

describe("speedX / formatSpeed", () => {
  it("speedX / formatSpeed", () => {
    // rapporte la durée source au temps d'encodage
    {
      expect(speedX(row())).toBe(2);
    }
    // renvoie null si une durée est inconnue (anciennes lignes)
    {
      expect(speedX(row({ encode_secs: 0 }))).toBeNull();
      expect(speedX(row({ duration_s: 0 }))).toBeNull();
    }
    // formate proprement
    {
      expect(formatSpeed(2)).toBe("2×");
      expect(formatSpeed(0.85)).toBe("0,85×");
      expect(formatSpeed(12.4)).toBe("12×");
      expect(formatSpeed(null)).toBe("—");
    }
  });
});

describe("settingsLabel / settingsKey", () => {
  it("settingsLabel / settingsKey", () => {
    // décrit encodage, copie et anciennes lignes
    {
      expect(settingsLabel(row())).toBe("HEVC · CRF 28 · SLOW");
      expect(settingsLabel(row({ video_codec: "h264" }))).toBe("H.264 · CRF 28 · SLOW");
      expect(settingsLabel(row({ video_mode: "copy" }))).toBe("Copie");
      expect(settingsLabel(row({ video_mode: "", crf: 0, preset: "" }))).toBe("Non enregistré");
      expect(isLegacy(row({ video_mode: "" }))).toBe(true);
    }
    // ignore crf/preset en mode copie
    {
      expect(settingsKey(row({ video_mode: "copy", crf: 20 }))).toBe(settingsKey(row({ video_mode: "copy", crf: 30 })));
      expect(settingsKey(row({ video_mode: "copy", video_codec: "h264" }))).toBe(settingsKey(row({ video_mode: "copy" })));
    }
    // sépare H.264 et HEVC au même CRF / preset ; une ligne sans codec vaut HEVC
    {
      expect(settingsKey(row({ video_codec: "h264" }))).not.toBe(settingsKey(row({ video_codec: "hevc" })));
      expect(settingsKey(row())).toBe(settingsKey(row({ video_codec: "hevc" })));
      expect(settingsKey(row({ video_codec: "" }))).toBe(settingsKey(row({ video_codec: "hevc" })));
      const groups = groupBySettings([row({ video_codec: "h264" }), row({ video_codec: "hevc" }), row()]);
      expect(groups).toHaveLength(2);
      expect(groups.map((g) => g.label).sort()).toEqual(["H.264 · CRF 28 · SLOW", "HEVC · CRF 28 · SLOW"]);
    }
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

  it("groupBySettings", () => {
    // regroupe les réglages identiques et trie par nombre de fichiers
    {
      expect(g[0].label).toBe("HEVC · CRF 28 · SLOW");
      expect(g[0].count).toBe(2);
      expect(g.map((x) => x.count)).toEqual([2, 1, 1]);
    }
    // calcule le gain moyen et la vitesse pondérée
    {
      expect(g[0].avgRatioPct).toBe(50);
      // (3600 + 1800) / (1800 + 1800)
      expect(g[0].speedX).toBeCloseTo(1.5);
    }
    // calcule l'espace économisé
    {
      expect(g[0].savedMb).toBe(1200);
    }
  });
});

describe("summarize", () => {
  it("summarize", () => {
    // exclut la copie de la vitesse moyenne
    {
      const s = summarize([row(), row({ video_mode: "copy", encode_secs: 1 })]);
      expect(s.avgSpeedX).toBe(2);
    }
    // ne propose un meilleur réglage qu'à partir de 2 fichiers
    {
      expect(summarize([row()]).bestGroup).toBeNull();
      const s = summarize([row({ ratio_pct: 50 }), row({ ratio_pct: 70 }), row({ crf: 18, ratio_pct: 99 })]);
      expect(s.bestGroup?.label).toBe("HEVC · CRF 28 · SLOW");
    }
    // compte les anciennes lignes
    {
      const s = summarize([row(), row({ video_mode: "" })]);
      expect(s.legacyCount).toBe(1);
    }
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

// ─── Sous-titre configurable ────────────────────────────────────────────────
import {
  buildSubline, sanitizeSublineFields, DEFAULT_SUBLINE_FIELDS, qualityLabel,
} from "../files/encodedFiles";

describe("sous-titre configurable", () => {
  const sub: EncodedFileRow = {
    name: "a.mkv", original_mb: 4000, encoded_mb: 1500, ratio_pct: 62.5, duration_s: 6000, encode_secs: 3000,
    encoded_at: "2026-10-17T18:43:00Z", crf: 28, preset: "slow", video_mode: "encode",
    quality_metric: "vmaf", quality_score: 96.44,
  };
  const fmt = {
    shortDate: () => "17/10 18:43", duration: (s: number) => `${s}s`,
    size: (mb: number) => `${mb}MB`, gain: (r: number) => `-${r}%`,
  };

  it("sous-titre configurable", () => {
    // défaut = ancien sous-titre (réglage · date · temps · vitesse)
    {
      expect(buildSubline(sub, DEFAULT_SUBLINE_FIELDS, fmt)).toBe("HEVC · CRF 28 · SLOW · 17/10 18:43 · 3000s · 2×");
    }
    // respecte l'ordre canonique, pas l'ordre de sélection
    {
      expect(buildSubline(sub, ["quality", "size", "settings"], fmt)).toBe("HEVC · CRF 28 · SLOW · 4000MB → 1500MB · VMAF 96.4");
    }
    // omet les informations indisponibles
    {
      const legacy = { ...sub, encode_secs: 0, quality_metric: null, quality_score: null };
      expect(buildSubline(legacy, ["encode_time", "speed", "quality", "date"], fmt)).toBe("17/10 18:43");
    }
    // aucun champ → chaîne vide
    {
      expect(buildSubline(sub, [], fmt)).toBe("");
    }
    // sanitize : ids inconnus / doublons écartés, entrée invalide → défaut
    {
      expect(sanitizeSublineFields(["gain", "gain", "nope", 3, "date"])).toEqual(["date", "gain"]);
      expect(sanitizeSublineFields("x")).toEqual([...DEFAULT_SUBLINE_FIELDS]);
      expect(sanitizeSublineFields([])).toEqual([]);
    }
    // qualityLabel : SSIM à 3 décimales
    {
      expect(qualityLabel({ quality_metric: "ssim", quality_score: 0.98213 })).toBe("SSIM 0.982");
      expect(qualityLabel({ quality_metric: null, quality_score: null })).toBeNull();
    }
  });
});

describe("filterByCodec", () => {
  const rows = [
    row({ name: "old.mkv" }),                                  // pas de codec → hevc
    row({ name: "h265.mkv", video_codec: "hevc" }),
    row({ name: "h264.mkv", video_codec: "h264" }),
    row({ name: "copy.mkv", video_mode: "copy" }),
  ];
  it("filterByCodec", () => {
    // « all » garde tout
    {
      expect(filterByCodec(rows, "all")).toHaveLength(4);
    }
    // sépare H.265 (y compris lignes sans codec) et H.264, sans les copies
    {
      expect(filterByCodec(rows, "hevc").map((r) => r.name)).toEqual(["old.mkv", "h265.mkv"]);
      expect(filterByCodec(rows, "h264").map((r) => r.name)).toEqual(["h264.mkv"]);
    }
  });
});
