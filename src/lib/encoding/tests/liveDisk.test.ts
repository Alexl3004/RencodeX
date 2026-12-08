import { describe, expect, it } from "vitest";
import { liveDiskView } from "../liveDisk";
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
    expect(v.text).toMatch(/^C: .+ · D: .+$/);
    expect(v.title.split("\n")).toHaveLength(2);
    expect(v.title).toContain("C: (C:\\Out)");
    expect(v).toMatchObject({ tone: "ok", alert: null });
  });

  it("disque juste : avertissement ; insufficient l'emporte et nomme le disque", () => {
    expect(liveDiskView(report([vol("D:", 3 * GB, "tight")]))).toMatchObject({ tone: "warn", alert: { title: expect.stringContaining("D:") } });
    const v = liveDiskView(report([vol("C:", 1 * GB, "insufficient"), vol("D:", 3 * GB, "tight")]))!;
    expect(v.tone).toBe("err");
    expect(v.alert?.title).toContain("manquer sur C:");
  });
});
