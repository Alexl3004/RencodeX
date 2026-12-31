import { describe, it, expect } from "vitest";
import { machineRows, machineSummaryRows, shortModel, type MachineSample } from "#lib/encoding/machineView";

const SAMPLE: MachineSample = {
  cpu_temp_c: 62, cpu_load_pct: 45, gpu_temp_c: 58, gpu_load_pct: 27, encoder_load_pct: 88,
  ram_used_mb: 11674, ram_total_mb: 15770, vram_used_mb: 1517, vram_total_mb: 4096,
};
const values = (s: MachineSample | null | undefined) =>
  Object.fromEntries(machineRows(s).map((r) => [r.id, r.value.replaceAll("\u00a0", " ")]));

describe("machineRows", () => {
  it("toutes les valeurs lues", () => {
    expect(values(SAMPLE)).toEqual({
      cpu: "62 °C · 45 %", gpu: "58 °C · 27 %", encoder: "88 %", ram: "11,4 / 15,4 Go", vram: "1,5 / 4,0 Go",
    });
    expect(machineRows(SAMPLE).some((r) => r.unavailable)).toBe(false);
  });

  it("titres : modèle du matériel, sinon titre générique", () => {
    const labels = (hw: Parameters<typeof machineRows>[1]) => machineRows(SAMPLE, hw).slice(0, 3).map((r) => r.label);
    expect(labels({ cpu_name: "AMD Ryzen 5 4600H", measured_gpu: "NVIDIA GeForce GTX 1650 Ti" })).toEqual(["Ryzen 5 4600H", "GTX 1650 Ti", "Encodeur"]);
    expect(machineRows(SAMPLE, { cpu_name: "AMD Ryzen 5 4600H", measured_gpu: null })[0].title)
      .toBe("AMD Ryzen 5 4600H : température et utilisation du processeur");
    expect(labels({ cpu_name: "", measured_gpu: null })).toEqual(["Processeur", "Carte graphique", "Encodeur"]);
    expect(labels(null)).toEqual(["Processeur", "Carte graphique", "Encodeur"]);
    expect(["Intel Core i7-9700K", "NVIDIA RTX A2000", "NVIDIA"].map(shortModel)).toEqual(["Core i7-9700K", "RTX A2000", "NVIDIA"]);
  });

  it("zéro est une valeur, pas une absence", () => {
    const v = values({ ...SAMPLE, encoder_load_pct: 0, gpu_load_pct: 0 });
    expect([v.encoder, v.gpu]).toEqual(["0 %", "58 °C · 0 %"]);
  });

  it("une valeur illisible est nommée sans masquer les autres", () => {
    const v = values({ ...SAMPLE, cpu_temp_c: null, gpu_load_pct: null });
    expect(v.cpu).toBe("temp. indisponible · 45 %");
    expect(v.gpu).toBe("58 °C · charge indisponible");
    expect(v.ram).toBe("11,4 / 15,4 Go");
  });

  it("machine sans carte NVIDIA : ses trois lignes sont indisponibles", () => {
    const rows = machineRows({ ...SAMPLE, gpu_temp_c: null, gpu_load_pct: null, encoder_load_pct: null, vram_used_mb: null, vram_total_mb: null });
    expect(rows.filter((r) => r.unavailable).map((r) => r.id)).toEqual(["gpu", "encoder", "vram"]);
  });

  it("avant le premier relevé « — », relevé impossible « indisponible »", () => {
    expect(new Set(Object.values(values(undefined)))).toEqual(new Set(["—"]));
    expect(machineRows(null).every((r) => r.unavailable)).toBe(true);
  });
});

describe("machineSummaryRows", () => {
  const FULL = {
    cpu_temp_avg_c: 68, cpu_temp_max_c: 81, cpu_load_avg_pct: 42,
    gpu_temp_avg_c: 61, gpu_temp_max_c: 67, gpu_load_avg_pct: 0, encoder_load_avg_pct: 88,
  };
  const text = (m: typeof FULL | { [K in keyof typeof FULL]: number | null }) =>
    machineSummaryRows(m).map((r) => r.value.replaceAll("\u00a0", " "));

  it("moyennes, et maximum des températures", () => {
    expect(text(FULL)).toEqual(["68 °C · max 81 °C", "61 °C · max 67 °C", "42 %", "0 %", "88 %"]);
  });

  it("une valeur illisible est « indisponible » sans masquer les autres", () => {
    const rows = machineSummaryRows({ ...FULL, cpu_temp_avg_c: null, cpu_temp_max_c: null });
    expect(rows.filter((r) => r.unavailable).map((r) => [r.id, r.value])).toEqual([["cpu-temp", "indisponible"]]);
  });
});
