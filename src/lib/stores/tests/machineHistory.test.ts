import { describe, expect, it } from "vitest";
import { highest, hotText, machineBatches, runs, tempDomain, weightedMean } from "#lib/stores/app/machineHistory";
import type { EncodeSession } from "#lib/stores/app/stats.svelte";
import type { MachineSummary } from "#lib/stores/types";

const machine = (o: Partial<MachineSummary> = {}): MachineSummary => ({
  cpu_temp_avg_c: 60, cpu_temp_max_c: 70, cpu_load_avg_pct: 40,
  gpu_temp_avg_c: 55, gpu_temp_max_c: 60, gpu_load_avg_pct: 30, encoder_load_avg_pct: 90, ...o,
});
/** Lot du jour `day`, 10 minutes sauf indication contraire. */
const lot = (day: number, m?: Partial<MachineSummary> | null, secs = 600): EncodeSession => ({
  date: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`, files: 1, ratio_pct: 40, saved_mb: 100, encode_secs: secs,
  ...(m === null ? {} : { machine: machine(m) }),
});

describe("machineBatches", () => {
  it("ne garde que les lots mesurés, du plus ancien au plus récent", () => {
    const b = machineBatches([lot(3), lot(2, null), lot(1)]);
    expect(b.map((x) => x.session.date.slice(8, 10))).toEqual(["01", "03"]);
  });

  it("n'affiche pas de repère avant trois lots comparables", () => {
    const b = machineBatches([lot(1), lot(2), lot(3, { cpu_temp_avg_c: 90 }), lot(4)]);
    expect(b.map((x) => x.cpuUsual)).toEqual([null, null, null, 60]);
    expect(b[2].cpuHot).toBe(false);
  });

  it("signale un lot nettement plus chaud que les précédents, sans se compter lui-même", () => {
    const b = machineBatches([lot(1), lot(2), lot(3), lot(4, { cpu_temp_avg_c: 68 }), lot(5, { cpu_temp_avg_c: 67 })]);
    expect(b[3]).toMatchObject({ cpuUsual: 60, cpuHot: true, gpuHot: false });
    expect(b[4].cpuHot).toBe(false);
    expect(hotText(b[3])).toContain("processeur à 68");
    expect(hotText(b[4])).toBeNull();
  });

  it("ignore les copies et les lots très courts dans le repère", () => {
    const cold = { cpu_temp_avg_c: 40 };
    const b = machineBatches([
      lot(1), lot(2), lot(3), lot(4, cold, 20), lot(5, { ...cold, encoder_load_avg_pct: 0 }), lot(6, cold, 10), lot(7, cold, 10), lot(8),
    ]);
    expect(b[7].cpuUsual).toBe(60);
  });

  it("ne signale rien quand la température est illisible", () => {
    const b = machineBatches([lot(1), lot(2), lot(3), lot(4, { cpu_temp_avg_c: null })]);
    expect(b[3].cpuHot).toBe(false);
  });
});

describe("chiffres et courbes", () => {
  it("pondère la moyenne par la durée et ignore les valeurs illisibles", () => {
    const b = machineBatches([lot(1, { cpu_temp_avg_c: 50 }, 100), lot(2, { cpu_temp_avg_c: 70 }, 300), lot(3, { cpu_temp_avg_c: null })]);
    expect(weightedMean(b, "cpu_temp_avg_c")).toBe(65);
    expect(highest(b, "cpu_temp_max_c")).toBe(70);
    expect(weightedMean([], "cpu_temp_avg_c")).toBeNull();
    expect(highest([], "cpu_temp_max_c")).toBeNull();
  });

  it("coupe la courbe aux valeurs manquantes", () => {
    expect(runs([1, 2, null, 0, null, null, 5])).toEqual([[0, 1], [3], [6]]);
  });

  it("garde une échelle d'au moins 20 °C", () => {
    expect(tempDomain([61, 62, null])).toEqual([50, 70]);
    expect(tempDomain([48, 83])).toEqual([40, 90]);
    expect(tempDomain([null])).toEqual([30, 90]);
  });
});
