import { describe, expect, it } from "vitest";
import { pickStatusSignal } from "../rowSignals";

const base = { status: "done" as const };

describe("pickStatusSignal : mot court affiché à côté de l'icône", () => {
  it("aucun signal → null", () => {
    expect(pickStatusSignal(base)).toBeNull();
  });
  it("erreur", () => {
    const s = pickStatusSignal({ status: "error", failure: { short: "Disque plein", detail: "Libérez de l'espace" } });
    expect(s).toMatchObject({ kind: "error", tone: "danger", label: "Erreur" });
    expect(s?.message).toContain("Disque plein");
  });
  it("préréglage introuvable", () => {
    expect(pickStatusSignal({ ...base, presetMissing: true })).toMatchObject({ kind: "presetMissing", label: "Preset absent" });
  });
  it("copie conseillée", () => {
    expect(pickStatusSignal({ ...base, copyWarn: { title: "Déjà en HEVC" } })).toMatchObject({ kind: "copyWarning", label: "Copie conseillée" });
  });
  it("H.264 puis HDR perdu", () => {
    expect(pickStatusSignal({ ...base, codecBadge: { title: "H.264", hdrWarn: null } })?.label).toBe("H.264");
    expect(pickStatusSignal({ ...base, codecBadge: { title: "H.264", hdrWarn: { title: "HDR perdu" } } })?.label).toBe("HDR perdu");
  });
  it("piste", () => {
    expect(pickStatusSignal({ ...base, trackWarning: "Langue manquante" })).toMatchObject({ kind: "trackWarning", label: "Pistes" });
  });
  it("chaque signal a un mot court non vide et assez court pour la colonne d'état", () => {
    const all = [
      pickStatusSignal({ status: "error" }),
      pickStatusSignal({ ...base, presetMissing: true }),
      pickStatusSignal({ ...base, copyWarn: { title: "x" } }),
      pickStatusSignal({ ...base, trackWarning: "x" }),
    ];
    for (const s of all) {
      expect(s?.label.length ?? 0).toBeGreaterThan(0);
      expect(s!.label.length).toBeLessThanOrEqual(16);
    }
  });
});
