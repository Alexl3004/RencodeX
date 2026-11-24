import { describe, expect, it } from "vitest";
import { compactSizeRows } from "../resultReportModel";

describe("compactSizeRows", () => {
  it("réunit Taille et Écart sur une ligne, le ton suit l'écart", () => {
    const rows = compactSizeRows([
      { key: "size", label: "Taille", value: "888,1 Mo → 265,9 Mo", hint: "622 Mo gagnés" },
      { key: "delta", label: "Écart", value: "+4,0 % · plus lourd", tone: "warn" },
      { key: "bitrate", label: "Débit moyen", value: "5.0 → 1.5 Mb/s", mono: true },
    ]);
    expect(rows.map((r) => [r.label, r.value, r.tone])).toEqual([
      ["Taille", "888,1 Mo → 265,9 Mo · +4,0 % · plus lourd", "warn"],
      ["Débit moyen", "5.0 → 1.5 Mb/s", undefined],
    ]);
  });
  it("sans écart (taille seule) : inchangé", () => {
    const rows = [{ key: "size", label: "Taille", value: "888,1 Mo" }];
    expect(compactSizeRows(rows)).toEqual(rows);
  });
});
