import { describe, it, expect, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const { describeSize, describeActualSize } = await import("../apercuModel");

import type { BatchEstimate } from "#lib/stores/encoding/diskSpace";

const GB = 1024 ** 3;

const estimate = (ratio: BatchEstimate["ratio"], expected = 4 * GB): BatchEstimate => ({
  source_bytes: 10 * GB, expected_bytes: expected, worst_bytes: 6.4 * GB, ratio, time: null,
});

describe("describeSize — estimation indicative", () => {
  it("describeSize — estimation indicative", () => {
    // valeur par défaut (codec + CRF) → indicative
    {
      const v = describeSize(10 * 1024, estimate({ expected: 0.4, pessimistic: 0.64, sessions_used: 0, files_used: 0, exact_settings: false, from_defaults: true }));
      expect(v.outputLabel).toMatch(/^≈\s4[.,]00\s(GB|Go)$/);
      expect(v.indicative).toBe(true);
    }
    // estimation mesurée → pas indicative
    {
      const v = describeSize(10 * 1024, estimate({ expected: 0.4, pessimistic: 0.5, sessions_used: 0, files_used: 5, exact_settings: true }));
      expect(v.indicative).toBe(false);
    }
    // ancien backend (champ absent) → pas indicative
    {
      const v = describeSize(10 * 1024, estimate({ expected: 0.4, pessimistic: 0.5, sessions_used: 3, files_used: 9 }));
      expect(v.indicative).toBe(false);
    }
    // taille non estimable → pas de sortie, pas indicative
    {
      const v = describeSize(100, estimate(null, null as unknown as number));
      expect(v.outputLabel).toBeNull();
      expect(v.indicative).toBe(false);
    }
    // taille réelle d'un fichier terminé → jamais indicative
    {
      expect(describeActualSize(1000, 400).indicative).toBe(false);
    }
  });
});
