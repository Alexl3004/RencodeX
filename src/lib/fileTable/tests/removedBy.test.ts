import { describe, expect, it } from "vitest";
import { langChips, removedByLabel } from "../rowSignals";

describe("removedByLabel", () => {
  it("donne la priorité au choix manuel", () => {
    expect(removedByLabel({ manual: true, ruleIndex: 1, ruled: true })).toBe("manuellement");
  });
  it("nomme la règle de pistes (numérotée à partir de 1)", () => {
    expect(removedByLabel({ manual: false, ruleIndex: 1, ruled: true })).toBe("par la règle de pistes 2");
  });
  it("se replie sur le préréglage sans règle pour ce type de piste", () => {
    expect(removedByLabel({ manual: false, ruleIndex: 0, ruled: false })).toBe("par le préréglage");
    expect(removedByLabel({ manual: false, ruleIndex: -1, ruled: true })).toBe("par le préréglage");
  });
});

describe("langChips : infobulle du retrait", () => {
  it("dit qui a retiré la langue", () => {
    const b = langChips(["jpn", "eng"], { excluded: ["eng"], removedBy: "par la règle de pistes 1", capacity: 1 });
    expect(b.title).toContain("Retirée par la règle de pistes 1 : ENG");
  });
  it("accorde au pluriel", () => {
    const b = langChips(["jpn", "eng", "fre"], { excluded: ["eng", "fre"], removedBy: "manuellement" });
    expect(b.title).toContain("Retirées manuellement : ENG · FRE");
  });
  it("garde l'ancien libellé sans origine", () => {
    const b = langChips(["jpn", "eng"], { excluded: ["eng"] });
    expect(b.title).toContain("Exclues de la sortie : ENG");
  });
});
