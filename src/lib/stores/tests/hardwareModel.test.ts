import { describe, it, expect } from "vitest";
import { encoderState, hardwareReport, hardwareRows, memorySize, temporalAqNote, temporalAqWarning, volumeRows, type HardwareInfo } from "#lib/stores/app/hardwareModel";

const GB = 1024 ** 3;
const PC: HardwareInfo = {
  cpu_name: "AMD Ryzen 5 4600H", cpu_cores: 6, cpu_threads: 12,
  gpus: [
    { name: "NVIDIA GeForce GTX 1650 Ti", nvidia: true, vram_mb: 4096, driver: "616.92" },
    { name: "AMD Radeon Graphics", nvidia: false, vram_mb: 495, driver: null },
  ],
  measured_gpu: "NVIDIA GeForce GTX 1650 Ti",
  ram_installed_mb: 16384, ram_usable_mb: 15741,
  volumes: [{ name: "C:", label: "Windows", free_bytes: 250 * GB, total_bytes: 1000 * GB }],
  os_name: "Windows 11 Famille", os_version: "26H2", os_build: "26300.10251",
};
const EMPTY: HardwareInfo = {
  cpu_name: null, cpu_cores: null, cpu_threads: null, gpus: [], measured_gpu: null, ram_installed_mb: null, ram_usable_mb: null,
  volumes: [], os_name: null, os_version: null, os_build: null,
};
const flat = (s: string) => s.replaceAll("\u00a0", " ");

describe("hardwareRows", () => {
  it("toutes les valeurs lues", () => {
    expect(hardwareRows(PC).map((r) => [r.label, flat(r.value), flat(r.detail)])).toEqual([
      ["Processeur", "AMD Ryzen 5 4600H", "6 cœurs · 12 threads"],
      ["Carte graphique 1", "NVIDIA GeForce GTX 1650 Ti", "4 Go de mémoire vidéo · pilote 616.92"],
      ["Carte graphique 2", "AMD Radeon Graphics", "495 Mo de mémoire vidéo · pilote indisponible"],
      ["Mémoire", "16 Go", "15,4 Go utilisables par Windows"],
      ["Système", "Windows 11 Famille", "version 26H2 · build 26300.10251"],
    ]);
  });

  it("rien de lisible : chaque ligne reste, indisponible", () => {
    for (const h of [EMPTY, null]) {
      const rows = hardwareRows(h);
      expect(rows.map((r) => r.label)).toEqual(["Processeur", "Carte graphique", "Mémoire", "Système"]);
      expect(rows.every((r) => r.unavailable && r.value === "Indisponible" && r.detail === "")).toBe(true);
      expect(volumeRows(h)).toEqual([]);
    }
  });

  it("une valeur manquante ne masque pas les autres", () => {
    const rows = hardwareRows({ ...PC, cpu_name: null, ram_installed_mb: null });
    expect(rows[0]).toMatchObject({ value: "Indisponible", detail: "6\u00a0cœurs · 12\u00a0threads" });
    expect([flat(rows[3].value), rows[3].detail]).toEqual(["15,4 Go", ""]);
  });

  it("tailles de mémoire", () => {
    expect([495, 4096, 15741, 6144].map((m) => flat(memorySize(m)))).toEqual(["495 Mo", "4 Go", "15,4 Go", "6 Go"]);
  });
});

describe("volumeRows", () => {
  it("nom, espace et part occupée", () => {
    const [c] = volumeRows(PC);
    expect(c.label).toBe("Windows (C:)");
    expect(c.usedPct).toBe(75);
    expect(c.value).toContain("libres sur");
  });
  it("disque illisible : pas de barre", () => {
    const [d] = volumeRows({ ...PC, volumes: [{ name: "D:", label: null, free_bytes: null, total_bytes: null }] });
    expect(d).toMatchObject({ label: "D:", value: "Indisponible", usedPct: null, unavailable: true });
  });
});

describe("encoderState", () => {
  const res = { ok: false, durationMs: 1, hint: "Pilote absent", detail: "", unsupported: false };
  it("distingue utilisable, non pris en charge et en panne", () => {
    expect(encoderState({ ...res, ok: true, hint: null }, null, false, false).tone).toBe("ok");
    expect(encoderState({ ...res, unsupported: true }, null, false, false)).toEqual({ tone: "off", value: "Non pris en charge par la carte", note: "" });
    expect(encoderState(res, null, false, false)).toMatchObject({ tone: "error", note: "Pilote absent" });
  });
  it("sans résultat", () => {
    expect(encoderState(null, null, true, false).tone).toBe("busy");
    expect(encoderState(null, null, false, true).value).toBe("Test après l'encodage en cours");
    expect(encoderState(null, "FFmpeg introuvable", false, false)).toMatchObject({ value: "Indisponible", note: "FFmpeg introuvable" });
  });
});

it("texte copié : une ligne par information", () => {
  const text = hardwareReport(PC, [{ label: "H.265", value: "Utilisable" }]).split("\n");
  expect(text).toHaveLength(7);
  expect(text[0]).toBe("Processeur : AMD Ryzen 5 4600H · 6 cœurs · 12 threads");
  expect(text[5]).toBe("Encodeur H.265 (NVENC) : Utilisable");
  expect(text[6]).toMatch(/^Disque Windows \(C:\) : /);
});

it("AQ temporelle : rien tant que la réponse est inconnue, mise en garde seulement si la carte la refuse", () => {
  expect(temporalAqNote(null)).toBe("");
  expect(temporalAqNote(true)).toBe("AQ temporelle : prise en charge");
  expect(temporalAqNote(false)).toBe("AQ temporelle : non prise en charge");
  expect(temporalAqWarning(null, "hevc")).toBeUndefined();
  expect(temporalAqWarning(true, "hevc")).toBeUndefined();
  expect(temporalAqWarning(false, "hevc")).toMatch(/H\.265/);
  expect(temporalAqWarning(false, "h264")).toMatch(/H\.264/);
});
