import { describe, it, expect } from "vitest";
import { explainError, errorText, formatExplained } from "../encoding/errorExplain";

describe("errorText", () => {
  it("gère string, Error, objet et valeurs vides", () => {
    expect(errorText("  boom ")).toBe("boom");
    expect(errorText(new Error("x"))).toBe("x");
    expect(errorText({ message: "m" })).toBe("m");
    expect(errorText(null)).toBe("");
  });
});

describe("explainError", () => {
  it("reconnaît l'espace disque, les droits et les fichiers manquants", () => {
    expect(explainError("No space left on device").message).toMatch(/Espace disque/);
    expect(explainError("Permission denied (os error 13)").message).toMatch(/Accès refusé/);
    expect(explainError("No such file or directory").message).toMatch(/introuvable/);
  });
  it("reconnaît un fichier corrompu", () => {
    expect(explainError("moov atom not found").hint).toBeTruthy();
  });
  it("cause inconnue : garde le texte d'origine sans astuce inventée", () => {
    const r = explainError("quelque chose d'étrange");
    expect(r.message).toBe("quelque chose d'étrange");
    expect(r.hint).toBeUndefined();
  });
  it("tronque les messages très longs et gère l'absence de message", () => {
    expect(explainError("x".repeat(500)).message.length).toBeLessThanOrEqual(201);
    expect(explainError("").message).toBe("Erreur inconnue.");
  });
});

describe("formatExplained", () => {
  it("met l'action sur la 2e ligne", () => {
    expect(formatExplained({ message: "A", hint: "B", raw: "" })).toBe("A\n→ B");
    expect(formatExplained({ message: "A", raw: "" })).toBe("A");
  });
});
