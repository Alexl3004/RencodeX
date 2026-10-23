import { describe, expect, it } from "vitest";
import { formatTable } from "../../dev/windowMetrics";

describe("windowMetrics — tableau", () => {
  it("formate une ligne par fenêtre avec groupes et dépassement", () => {
    const t = formatTable([{ id: "encoding-audio", viewport: "1920×1080@1", natural: 980, compact: 860, cap: 900, overflows: false, groups: [{ name: "Pistes", height: 300 }, { name: "Langues", height: 200 }] }]);
    expect(t.split("\n")).toHaveLength(3);
    expect(t).toContain("| encoding-audio | 1920×1080@1 | 980 | 860 | 900 | non | Pistes (300) ; Langues (200) |");
  });

  it("fenêtres à onglets : colonne « Onglets », ⚠ si la fenêtre qui afficherait l'onglet dépasse le plafond", () => {
    const row = {
      id: "encoding-verify", viewport: "1366×768@1", natural: 1300, compact: 700, cap: 653, overflows: true, groups: [],
      tabs: [{ id: "check", label: "Contrôle", height: 480, window: 700 }, { id: "size", label: "Taille et source", height: 300, window: 520 }],
    };
    const t = formatTable([row]);
    expect(t).toContain("Onglets (panneau → fenêtre)");
    expect(t).toContain("Contrôle (480 → 700 ⚠) ; Taille et source (300 → 520) |");
  });
  it("sans onglets : colonne vide (—)", () => {
    expect(formatTable([{ id: "x", viewport: "v", natural: 1, compact: 1, cap: 9, overflows: false, groups: [] }]).split("\n")[2]).toMatch(/\| — \| — \|$/);
  });
});
