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
    // « Créer » : un nom valide suffit, sans parcourir les sections (l'intention a rempli les réglages)
    {
      expect(canCreate(initialWizard(), ctx)).toBe(true);
      expect(canCreate(initialWizard(), { name: "  ", nameTaken: false })).toBe(false);
      expect(canCreate(initialWizard(), { name: "Anime", nameTaken: true })).toBe(false);
    }
    // un écran tout juste ouvert se ferme sans confirmation
    {
      expect(needsAbandonConfirm(initialWizard(), { name: "", nameTaken: false })).toBe(false);
      expect(needsAbandonConfirm(visitSteps(initialWizard(), [1]), { name: "", nameTaken: false })).toBe(true);
    }
  });
});
