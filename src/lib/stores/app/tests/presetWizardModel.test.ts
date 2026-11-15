import { describe, expect, it } from "vitest";
import { canCreate, initialWizard, needsAbandonConfirm, visitSteps } from "../presetWizardModel";

const ctx = { name: "Anime", nameTaken: false, icon: null };

describe("écran unique du préréglage : visite des sections", () => {
  it("écran unique du préréglage : visite des sections", () => {
    // marque les étapes couvertes par une section
    {
      const s = visitSteps(initialWizard(), [1, 2]);
      expect(s.visited).toEqual([true, true, true, false, false, false]);
    }
    // rien de nouveau : même objet ; indices hors bornes ignorés
    {
      const s = initialWizard();
      expect(visitSteps(s, [0, -1, 9])).toBe(s);
    }
    // « Créer » attend que toutes les étapes aient été vues
    {
      let s = visitSteps(initialWizard(), [1, 2, 3, 4]);
      expect(canCreate(s, ctx)).toBe(false);
      s = visitSteps(s, [5]);
      expect(canCreate(s, ctx)).toBe(true);
    }
    // un écran tout juste ouvert se ferme sans confirmation
    {
      expect(needsAbandonConfirm(initialWizard(), { name: "", nameTaken: false })).toBe(false);
      expect(needsAbandonConfirm(visitSteps(initialWizard(), [1]), { name: "", nameTaken: false })).toBe(true);
    }
  });
});
