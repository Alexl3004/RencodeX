import { describe, expect, it } from "vitest";
import { liveDiskJobs, liveDiskView } from "../liveDisk";
import type { AppFile, EncodeJob } from "#lib/stores/types";
import type { DiskCheckReport, DiskLevel, VolumeReport } from "#lib/stores/encoding/diskSpace";

const GB = 1024 ** 3;
const vol = (volume: string, free: number | null, level: DiskLevel): VolumeReport =>
  ({ volume, dir: `${volume}\\Out`, free_bytes: free, jobs: 2, source_bytes: 4 * GB, expected_bytes: 2 * GB, worst_bytes: 3 * GB, level });
const report = (volumes: VolumeReport[]): DiskCheckReport =>
  ({ level: "ok", volumes, ratio: null, margin_bytes: 0, unreadable_inputs: 0 });

describe("liveDiskView", () => {
  it("rapport indisponible ou sans disque lisible : rien", () => {
    expect(liveDiskView(null)).toBeNull();
    expect(liveDiskView(report([vol("D:", null, "unknown")]))).toBeNull();
  });

  it("un disque par élément, sans alerte quand tout va bien", () => {
    const v = liveDiskView(report([vol("C:", 40 * GB, "ok"), vol("D:", 120 * GB, "ok")]))!;
    expect(v.volumes.map((x) => x.name)).toEqual(["C:", "D:"]);
    expect(v.volumes[0]).toMatchObject({ usedPct: null, tone: "ok" });
    expect(v.volumes[0].text).toMatch(/libres$/);
    expect(v.title.split("\n")).toHaveLength(2);
    expect(v.title).toContain("C: (C:\\Out)");
    expect(v).toMatchObject({ tone: "ok", alert: null });
  });

  it("part occupée quand la capacité est connue, et couleur propre à chaque disque", () => {
    const v = liveDiskView(report([{ ...vol("C:", 25 * GB, "ok"), total_bytes: 100 * GB }, { ...vol("D:", 1 * GB, "insufficient"), total_bytes: 100 * GB }]))!;
    expect(v.volumes.map((x) => x.usedPct)).toEqual([75, 99]);
    expect(v.volumes.map((x) => x.tone)).toEqual(["ok", "err"]);
    expect(v.volumes[0].text).toMatch(/libres sur/);
  });

  it("disque juste : avertissement ; insufficient l'emporte et nomme le disque", () => {
    expect(liveDiskView(report([vol("D:", 3 * GB, "tight")]))).toMatchObject({ tone: "warn", alert: { title: expect.stringContaining("D:") } });
    const v = liveDiskView(report([vol("C:", 1 * GB, "insufficient"), vol("D:", 3 * GB, "tight")]))!;
    expect(v.tone).toBe("err");
    expect(v.alert?.title).toContain("manquer sur C:");
  });
});

describe("liveDiskJobs", () => {
  const job = (n: string) => ({ input_path: n }) as EncodeJob;
  const jobs = ["q", "e", "d", "x", "s", "c", "hors-lot"].map(job);
  const st = new Map<string, AppFile["status"]>([
    ["q", "queued"], ["e", "encoding"], ["d", "done"], ["x", "error"], ["s", "skipped"], ["c", "cancelled"],
  ]);

  it("lot en cours : en file à 0, en cours selon sa progression, terminés à 1, sans sortie exclus", () => {
    const r = liveDiskJobs(jobs, st, 40, true);
    expect(r.jobs.map((j) => j.input_path)).toEqual(["q", "e", "d"]);
    expect(r.written.get("q")).toBeUndefined();
    expect(r.written.get("e")).toBeCloseTo(0.4);
    expect(r.written.get("d")).toBe(1);
  });

  it("lot fini : les terminés ne comptent plus", () => {
    expect(liveDiskJobs(jobs, st, null, false).jobs.map((j) => j.input_path)).toEqual(["q", "e"]);
  });

  it("progression absente ou hors bornes : bornée à 0..1", () => {
    expect(liveDiskJobs(jobs, st, null, true).written.get("e")).toBe(0);
    expect(liveDiskJobs(jobs, st, 150, true).written.get("e")).toBe(1);
    expect(liveDiskJobs(jobs, st, Number.NaN, true).written.get("e")).toBe(0);
  });
});
