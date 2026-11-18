import { describe, expect, it } from "vitest";
import { batchTimeline, etaByPath, gainLabel, shortLabel, ticks, type TimelineFile } from "../batchTimeline";

const f = (n: number, status: TimelineFile["status"], extra: Partial<TimelineFile> = {}): TimelineFile => ({
  path: `/v/e${n}.mkv`, status, duration_secs: 1440, output_name: `Show S01E${String(n).padStart(2, "0")}`,
  cleaned: { season_episode: `S01E${String(n).padStart(2, "0")}` }, ...extra,
});
const NOW = new Date(2026, 10, 18, 23, 9, 0).getTime();

describe("batchTimeline", () => {
  it("place terminés, en cours et suivants sur l'horloge", () => {
    const t = batchTimeline({
      files: [
        f(1, "done", { result: { original_mb: 270, encoded_mb: 238, encode_secs: 240 } }),
        f(2, "encoding"),
        f(3, "ready"),
        f(4, "ready"),
      ],
      currentPath: "/v/e2.mkv", percent: 50, remainingFile: 120, remainingTotal: 600, nowMs: NOW,
    });
    expect(t.timed).toBe(true);
    expect(t.blocks.map((b) => b.state)).toEqual(["done", "run", "next", "next"]);
    expect(t.blocks[0].gain).toBe("−12 %");
    // 240 s terminés + 240 s pour le fichier en cours (120 écoulées, 120 restantes) + 480 s pour les deux suivants.
    expect(t.endMs).toBe(NOW + 600_000);
    expect(t.startMs).toBe(NOW + 600_000 - 960_000);
    expect(t.nowFrac).toBeCloseTo(360 / 960, 3);
    const eta = etaByPath(t);
    expect(eta.get("/v/e3.mkv")).toBe(NOW + 120_000);
    expect(eta.get("/v/e4.mkv")).toBe(NOW + 360_000);
  });

  it("sans restant connu : largeurs au prorata des durées, pas d'heures", () => {
    const t = batchTimeline({ files: [f(1, "encoding"), f(2, "ready", { duration_secs: 2880 })], currentPath: "/v/e1.mkv", percent: 1, remainingFile: 0, remainingTotal: 0, nowMs: NOW });
    expect(t.timed).toBe(false);
    expect(t.blocks[1].frac).toBeCloseTo(2 / 3, 2);
    expect(t.ticks).toEqual([]);
    expect(etaByPath(t).size).toBe(0);
  });

  it("étiquettes, gain et graduations", () => {
    expect(shortLabel(f(3, "ready"))).toBe("E03");
    expect(shortLabel({ output_name: "Un film très long à nommer", cleaned: null })).toBe("Un film très …");
    expect(gainLabel({ original_mb: 100, encoded_mb: 110, encode_secs: 1 })).toBe("+10 %");
    expect(gainLabel(null)).toBeNull();
    const start = new Date(2026, 10, 18, 23, 1).getTime();
    const end = new Date(2026, 10, 18, 23, 42).getTime();
    expect(ticks(start, end).map((x) => x.label)).toEqual(["23:10", "23:20", "23:30", "23:40"]);
  });
});
