import { describe, expect, it } from "vitest";
import {
  boxStats, codecSplit, cumulative, dayDetail, dayKeyAt, deltaPct, fitLine, gainHistogram, heatmap, lowGainFiles, meanGainAtCrf, predictScore,
  qualityBand, quantile, scatterPoints, settingsGroups, splitPeriod, summarize, topSaved, vmafBoxes, weeklySeries,
  type Row,
} from "#lib/stores/app/dashboardModel";

// Heure locale (pas UTC) : les clés de jour du calendrier sont locales, le test ne dépend pas du fuseau.
const NOW = new Date(2026, 10, 5, 12, 0, 0).getTime();
const daysAgo = (d: number) => new Date(2026, 10, 5 - d, 12, 0, 0).toISOString();

function row(over: Partial<Row> = {}): Row {
  return {
    name: "a.mkv", original_mb: 1000, encoded_mb: 500, ratio_pct: 50, duration_s: 3600, encode_secs: 1800,
    encoded_at: daysAgo(1), crf: 22, preset: "p6", video_mode: "encode", video_codec: "hevc",
    quality_metric: "vmaf", quality_score: 95, ...over,
  };
}

describe("quantile / boxStats", () => {
  it("quantile / boxStats", () => {
    // interpole entre deux valeurs
    {
      expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
      expect(quantile([10], 0.9)).toBe(10);
      expect(quantile([], 0.5)).toBeNull();
    }
    // résume une liste en boîte
    {
      expect(boxStats([4, 1, 3, 2, 5])).toEqual({ min: 1, q1: 2, median: 3, q3: 4, max: 5, count: 5 });
      expect(boxStats([])).toBeNull();
    }
  });
});

describe("deltaPct", () => {
  it("deltaPct", () => {
    // compare à la période précédente
    {
      expect(deltaPct(120, 100)).toBeCloseTo(20);
      expect(deltaPct(50, 100)).toBeCloseTo(-50);
    }
    // n'invente rien sans période précédente
    {
      expect(deltaPct(10, 0)).toBeNull();
    }
  });
});

describe("splitPeriod", () => {
  it("sépare la période courante de la précédente et ignore le reste", () => {
    const rows = [row({ encoded_at: daysAgo(2) }), row({ encoded_at: daysAgo(10) }), row({ encoded_at: daysAgo(40) }), row({ encoded_at: daysAgo(-3) })];
    const { current, previous } = splitPeriod(rows, NOW, 7);
    expect(current).toHaveLength(1);
    expect(previous).toHaveLength(1); // 10 j : dans [14 j, 7 j[ ; 40 j hors fenêtre ; date future ignorée
  });
});

describe("summarize", () => {
  it("summarize", () => {
    // agrège les fichiers encodés et laisse les copies de côté
    {
      const s = summarize([row(), row({ ratio_pct: 30, original_mb: 2000, encoded_mb: 1400, quality_score: 91 }), row({ video_mode: "copy", ratio_pct: 0 })]);
      expect(s.files).toBe(2);
      expect(s.copies).toBe(1);
      expect(s.savedMb).toBe(1100);
      expect(s.avgGain).toBe(40);
      expect(s.avgVmaf).toBe(93);
      expect(s.minVmaf).toBe(91);
      expect(s.avgSpeed).toBe(2);
    }
    // renvoie null (pas 0) sans données de qualité ni de vitesse
    {
      const s = summarize([row({ quality_metric: null, quality_score: null, encode_secs: 0 })]);
      expect(s.avgVmaf).toBeNull();
      expect(s.avgSpeed).toBeNull();
      expect(s.avgSecs).toBeNull();
    }
    // traite les anciennes lignes (video_mode vide) comme encodées
    {
      expect(summarize([row({ video_mode: "" })]).files).toBe(1);
    }
    // ignore le SSIM dans la moyenne VMAF
    {
      expect(summarize([row({ quality_metric: "ssim", quality_score: 0.97 })]).avgVmaf).toBeNull();
    }
  });
});

describe("weeklySeries", () => {
  it("place chaque ligne dans sa semaine, la plus récente en dernier", () => {
    const rows = [row({ encoded_at: daysAgo(1) }), row({ encoded_at: daysAgo(2) }), row({ encoded_at: daysAgo(9) })];
    expect(weeklySeries(rows, NOW, 3, (w) => w.length)).toEqual([0, 1, 2]);
  });
});

describe("heatmap", () => {
  it("heatmap", () => {
    // compte les jours actifs, le meilleur jour et la plus longue série
    {
      const rows = [
        row({ encoded_at: daysAgo(0) }), row({ encoded_at: daysAgo(1), original_mb: 4000, encoded_mb: 1000 }),
        row({ encoded_at: daysAgo(2) }), row({ encoded_at: daysAgo(5) }),
      ];
      const h = heatmap(rows, NOW, 4);
      expect(h.activeDays).toBe(4);
      expect(h.longestStreak).toBe(3);
      expect(h.best?.savedMb).toBe(3000);
      expect(h.best?.date).toBe("2026-11-04");
      expect(h.cells.every((c) => c.row >= 0 && c.row < 7 && c.col < 4)).toBe(true);
    }
    // n'affiche pas de case dans le futur et reste vide sans données
    {
      const h = heatmap([], NOW, 2);
      expect(h.activeDays).toBe(0);
      expect(h.best).toBeNull();
      expect(h.cells.at(-1)?.date).toBe("2026-11-05");
      expect(h.cells.every((c) => c.level === 0)).toBe(true);
      expect(h.cells.every((c) => c.files === 0)).toBe(true);
    }
    // noms de mois jamais sur deux colonnes voisines : un mois réduit à une semaine au bord cède la place au suivant
    {
      for (let d = 0; d < 60; d++) {
        const { months } = heatmap([], NOW + d * 86_400_000);
        expect(months.slice(1).every((m, i) => m.col - months[i].col >= 2)).toBe(true);
        expect(months.length).toBeGreaterThanOrEqual(4);
      }
    }
    // compte les fichiers du jour, copies comprises (infobulle de la case)
    {
      const rows = [
        row({ encoded_at: daysAgo(0) }), row({ encoded_at: daysAgo(0), name: "b.mkv" }),
        row({ encoded_at: daysAgo(0), video_mode: "copy", encoded_mb: 1000, ratio_pct: 0 }),
        row({ encoded_at: daysAgo(3), video_mode: "copy", encoded_mb: 1000, ratio_pct: 0 }),
      ];
      const h = heatmap(rows, NOW, 2);
      expect(h.cells.find((c) => c.date === "2026-11-05")?.files).toBe(3);
      const copyDay = h.cells.find((c) => c.date === "2026-11-02");
      expect(copyDay?.files).toBe(1);
      expect(copyDay?.level).toBe(0);
      expect(h.cells.find((c) => c.date === "2026-11-04")?.files).toBe(0);
    }
  });
});

describe("dayKeyAt", () => {
  it("dayKeyAt", () => {
    // convertit un décalage de la courbe en jour du calendrier (clic sur la courbe)
    expect(dayKeyAt(NOW, 0)).toBe("2026-11-05");
    expect(dayKeyAt(NOW, -5)).toBe("2026-10-31");
    // aller-retour avec le détail du jour, jusqu'au bout de la fenêtre de 90 jours
    expect(dayDetail([], dayKeyAt(NOW, -89), NOW).day).toBe(-89);
  });
});

describe("cumulative", () => {
  it("cumulative", () => {
    // cumule les Go économisés et projette au rythme des 30 derniers jours
    {
      const rows = [row({ encoded_at: daysAgo(80), original_mb: 2048, encoded_mb: 0 }), row({ encoded_at: daysAgo(10), original_mb: 3072, encoded_mb: 0 })];
      const c = cumulative(rows, NOW, 90, 30);
      expect(c.points).toHaveLength(90);
      expect(c.points[0].day).toBe(-89);
      expect(c.points.at(-1)?.day).toBe(0);
      expect(c.totalGb).toBeCloseTo(5);
      expect(c.paceGbPerDay).toBeCloseTo(0.1); // 3 Go sur 30 jours
      expect(c.projectedGb).toBeCloseTo(8);
      expect(c.projectedLowGb).toBeLessThan(c.projectedGb);
      expect(c.projectedHighGb).toBeGreaterThan(c.projectedGb);
    }
    // ne projette rien sans activité récente
    {
      const c = cumulative([row({ encoded_at: daysAgo(80) })], NOW);
      expect(c.paceGbPerDay).toBe(0);
      expect(c.projectedGb).toBe(c.totalGb);
    }
  });
});

describe("nuage CQ ↔ VMAF", () => {
  const rows = [18, 20, 22, 24, 26].map((crf, i) => row({ crf, quality_score: 99 - i * 2 }));
  it("nuage CQ ↔ VMAF", () => {
    // ne garde que les fichiers encodés, avec CQ et VMAF
    {
      const bad = [row({ crf: 0 }), row({ quality_metric: "ssim", quality_score: 0.9 }), row({ video_mode: "copy" }), row({ quality_score: null })];
      expect(scatterPoints([...rows, ...bad])).toHaveLength(5);
    }
    // ajuste une droite et prédit un score
    {
      const fit = fitLine(scatterPoints(rows))!;
      expect(fit.slope).toBeCloseTo(-1);
      expect(predictScore(fit, 22)).toBeCloseTo(95);
    }
    // refuse d'ajuster sous 3 points ou sans variation de CQ
    {
      expect(fitLine(scatterPoints(rows.slice(0, 2)))).toBeNull();
      expect(fitLine(scatterPoints([row(), row(), row()]))).toBeNull();
    }
    // donne le gain moyen à un CQ, ou null
    {
      expect(meanGainAtCrf([row({ ratio_pct: 40 }), row({ ratio_pct: 60 })], 22)).toBe(50);
      expect(meanGainAtCrf(rows, 30)).toBeNull();
    }
  });
});

describe("gainHistogram", () => {
  it("gainHistogram", () => {
    // répartit en tranches de 10 et borne la dernière
    {
      const h = gainHistogram([row({ ratio_pct: 5 }), row({ ratio_pct: 55 }), row({ ratio_pct: 58 }), row({ ratio_pct: 95 })]);
      expect(h.bins).toHaveLength(9);
      expect(h.bins[0].count).toBe(1);
      expect(h.bins[5].count).toBe(2);
      expect(h.bins[8].count).toBe(1);
      expect(h.count).toBe(4);
      expect(h.median).toBeCloseTo(56.5);
    }
    // reste valide sans fichier
    {
      const h = gainHistogram([]);
      expect(h.count).toBe(0);
      expect(h.median).toBeNull();
      expect(h.mean).toBeNull();
    }
  });
});

describe("vmafBoxes", () => {
  it("groupe par préréglage et par codec et omet les groupes vides", () => {
    const b = vmafBoxes([row({ preset: "p5", quality_score: 96 }), row({ preset: "p5", quality_score: 94 }), row({ preset: "p7", video_codec: "h264", quality_score: 92 })]);
    expect(b.byPreset.map((x) => x.label)).toEqual(["p5", "p7"]);
    expect(b.byPreset[0].stats.median).toBe(95);
    expect(b.byCodec.map((x) => x.label)).toEqual(["H.265", "H.264"]);
    expect(vmafBoxes([row({ quality_metric: null, quality_score: null })]).byCodec).toEqual([]);
  });
});

describe("qualityBand", () => {
  it("découpe en trois bandes autour du seuil", () => {
    expect(qualityBand(88)).toBe("low");
    expect(qualityBand(91)).toBe("warn");
    expect(qualityBand(93)).toBe("ok");
    expect(qualityBand(94, 95)).toBe("warn");
  });
});

describe("settingsGroups", () => {
  it("settingsGroups", () => {
    // regroupe par codec · CQ · preset, les plus fréquents d'abord
    {
      const rows = [row(), row(), row({ crf: 24, ratio_pct: 60 }), row({ crf: 0, preset: "" }), row({ video_mode: "copy" })];
      const g = settingsGroups(rows);
      expect(g).toHaveLength(2);
      expect(g[0]).toMatchObject({ codec: "hevc", crf: 22, preset: "p6", files: 2, avgGain: 50, savedMb: 1000 });
      expect(g[1].crf).toBe(24);
    }
    // respecte la limite
    {
      expect(settingsGroups([row(), row({ crf: 24 }), row({ crf: 26 })], 2)).toHaveLength(2);
    }
  });
});

describe("topSaved / lowGainFiles / codecSplit", () => {
  it("topSaved / lowGainFiles / codecSplit", () => {
    // classe par espace économisé
    {
      const t = topSaved([row({ name: "petit" }), row({ name: "gros", original_mb: 9000, encoded_mb: 3000 })], 1);
      expect(t.map((r) => r.name)).toEqual(["gros"]);
    }
    // repère les fichiers au gain faible et le temps qu'ils ont coûté
    {
      const l = lowGainFiles([row({ ratio_pct: 8, encode_secs: 3600 }), row({ ratio_pct: 12, encode_secs: 7200, original_mb: 5000 }), row({ ratio_pct: 40 })]);
      expect(l.count).toBe(2);
      expect(l.files[0].original_mb).toBe(5000);
      expect(l.encodeHours).toBe(3);
    }
    // répartit HEVC / H.264 / copie
    {
      expect(codecSplit([row(), row({ video_codec: "h264" }), row({ video_mode: "copy" }), row({ video_codec: undefined })])).toEqual({ hevc: 2, h264: 1, copy: 1, total: 4 });
    }
  });
});

describe("dayDetail", () => {
  const key = (d: number) => {
    const x = new Date(2026, 10, 5 - d, 12);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  };
  it("dayDetail", () => {
    // liste les fichiers du jour (gain décroissant) et donne le cumul à cette date
    {
      const rows = [
        row({ name: "petit.mkv", original_mb: 1024, encoded_mb: 824, encoded_at: daysAgo(2) }),
        row({ name: "gros.mkv", original_mb: 4096, encoded_mb: 1024, encoded_at: daysAgo(2) }),
        row({ name: "copie.mkv", video_mode: "copy", encoded_at: daysAgo(2) }),
        row({ name: "hier.mkv", original_mb: 2048, encoded_mb: 1024, encoded_at: daysAgo(1) }),
      ];
      const d = dayDetail(rows, key(2), NOW);
      expect(d.day).toBe(-2);
      expect(d.files.map((f) => f.name)).toEqual(["gros.mkv", "petit.mkv"]);
      expect(d.savedMb).toBe(3072 + 200);
      expect(d.copyCount).toBe(1);
      expect(d.cumulativeGb).toBeCloseTo((3072 + 200) / 1024, 5);
      // Le lendemain, le cumul inclut aussi « hier.mkv ».
      expect(dayDetail(rows, key(1), NOW).cumulativeGb).toBeCloseTo((3072 + 200 + 1024) / 1024, 5);
    }
    // jour sans activité, ou hors de la fenêtre du graphique
    {
      const d = dayDetail([row()], key(5), NOW);
      expect(d.files).toEqual([]);
      expect(d.savedMb).toBe(0);
      expect(dayDetail([row()], key(120), NOW).cumulativeGb).toBeNull();
    }
  });
});
