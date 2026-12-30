import { describe, expect, it } from "vitest";
import { pickStatusSignal } from "../rowSignals";
import type { VerifyCheck } from "#lib/stores/types";

const base = { status: "done" as const };

describe("pickStatusSignal : mot court affiché à côté de l'icône", () => {
  it("pickStatusSignal : mot court affiché à côté de l'icône", () => {
    // aucun signal → null
    {
      expect(pickStatusSignal(base)).toBeNull();
    }
    // erreur
    {
      const s = pickStatusSignal({ status: "error", failure: { short: "Disque plein", detail: "Libérez de l'espace" } });
      expect(s).toMatchObject({ kind: "error", tone: "danger", label: "Erreur" });
      expect(s?.message).toContain("Disque plein");
    }
    // préréglage introuvable
    {
      expect(pickStatusSignal({ ...base, presetMissing: true })).toMatchObject({ kind: "presetMissing", label: "Préréglage perdu" });
    }
    // copie conseillée
    {
      expect(pickStatusSignal({ ...base, copyWarn: { title: "Déjà en HEVC" } })).toMatchObject({ kind: "copyWarning", label: "Copie conseillée" });
    }
    // H.264 puis HDR perdu
    {
      expect(pickStatusSignal({ ...base, codecBadge: { title: "H.264", hdrWarn: null } })).toBeNull(); // un choix, pas une alerte
      expect(pickStatusSignal({ ...base, codecBadge: { title: "H.264", hdrWarn: { title: "HDR perdu" } } })?.label).toBe("HDR perdu");
    }
    // piste
    {
      expect(pickStatusSignal({ ...base, trackWarning: "Langue manquante" })).toMatchObject({ kind: "trackWarning", label: "Pistes" });
    }
    // chaque signal a un mot court non vide et assez court pour la colonne d'état
    {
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
    }
  });
});

describe("pickStatusSignal : sortie tronquée", () => {
  const chk = (id: VerifyCheck["id"], status: VerifyCheck["status"]): VerifyCheck => ({ id, status, expected: "", actual: "", message: "m" });
  it("rapport réduit à la durée → « À vérifier », avec la cause probable", () => {
    const truncated = { status: "failed" as const, checks: [chk("duration", "failed")] };
    expect(pickStatusSignal({ ...base, verify: truncated })).toMatchObject({ kind: "verifyFailed", tone: "warn", label: "À vérifier", hint: "La source est peut-être incomplète" });
    const full = { status: "failed" as const, checks: [chk("audio_tracks", "failed")] };
    expect(pickStatusSignal({ ...base, verify: full })).toMatchObject({ label: "À vérifier", hint: undefined });
  });
});
