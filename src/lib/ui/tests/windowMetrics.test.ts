import { describe, expect, it } from "vitest";
import { formatTable } from "../../dev/windowMetrics";

describe("windowMetrics — tableau", () => {
  it("formate une ligne par fenêtre avec groupes et dépassement", () => {
    const t = formatTable([{ id: "encoding-audio", viewport: "1920×1080@1", natural: 980, compact: 860, cap: 900, overflows: false, groups: [{ name: "Pistes", height: 300 }, { name: "Langues", height: 200 }] }]);
    expect(t.split("\n")).toHaveLength(3);
    expect(t).toContain("| encoding-audio | 1920×1080@1 | 980 | 860 | 900 | non | Pistes (300) ; Langues (200) |");
  });
});
