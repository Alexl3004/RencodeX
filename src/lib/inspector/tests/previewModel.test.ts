import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import { clampSecond, previewMode, shortTimecode, startSecond, toTimestamp } from "../previewModel";

const file = (status: AppFile["status"], output_path?: string) =>
  ({ status, duration_secs: 2826, result: output_path ? { output_path } : undefined }) as unknown as AppFile;

describe("previewModel", () => {
  it("previewModel", () => {
    // choisit ce que l'aperçu montre
    {
      expect(previewMode(null)).toBe("none");
      expect(previewMode(file("analysing"))).toBe("none");
      expect(previewMode(file("error"))).toBe("none");
      expect(previewMode(file("ready"))).toBe("source");
      expect(previewMode(file("done"))).toBe("source");
      expect(previewMode(file("done", "E:\\out.mkv"))).toBe("compare");
    }
    // formate les positions
    {
      expect(toTimestamp(1062.7)).toBe("00:17:42");
      expect(toTimestamp(-3)).toBe("00:00:00");
      expect(shortTimecode(1062)).toBe("17:42");
      expect(shortTimecode(3909)).toBe("1:05:09");
    }
    // part vers 10 % et borne au fichier
    {
      expect(startSecond(2826)).toBe(282);
      expect(startSecond(0)).toBe(5);
      expect(clampSecond(5000, 2826)).toBe(2825);
      expect(clampSecond(-2, 2826)).toBe(0);
      expect(clampSecond(10, 0)).toBe(0);
    }
  });
});
