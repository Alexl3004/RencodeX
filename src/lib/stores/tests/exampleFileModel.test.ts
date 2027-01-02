import { describe, expect, it } from "vitest";
import { resolveExample, stepExample } from "#lib/exampleFileModel";

const Q = ["a", "b", "c"];

describe("fichier pris en exemple", () => {
  it("sans choix : le fichier visé dans la file, sinon le premier, sinon aucun", () => {
    expect(resolveExample(Q, null, "b")).toBe("b");
    expect(resolveExample(Q, null, null)).toBe("a");
    expect(resolveExample(Q, null, "absent")).toBe("a");
    expect(resolveExample([], null, null)).toBeNull();
  });
  it("le choix tient tant qu'aucun autre fichier n'est visé dans la file", () => {
    const choice = { path: "c", selected: "a" };
    expect(resolveExample(Q, choice, "a")).toBe("c");
    expect(resolveExample(Q, choice, null)).toBe("c");
    expect(resolveExample(Q, choice, "b")).toBe("b");
  });
  it("fichier choisi retiré de la file : un autre est montré", () => {
    expect(resolveExample(["a", "b"], { path: "c", selected: null }, null)).toBe("a");
  });
  it("précédent et suivant s'arrêtent aux bouts", () => {
    expect(stepExample(Q, "b", 1)).toBe("c");
    expect(stepExample(Q, "b", -1)).toBe("a");
    expect(stepExample(Q, "c", 1)).toBeNull();
    expect(stepExample(Q, null, 1)).toBeNull();
  });
});
