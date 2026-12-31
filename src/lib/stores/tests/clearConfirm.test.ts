import { describe, expect, it } from "vitest";
import { clearConfirm, clearConfirmCopy } from "#lib/stores/app/clearConfirm.svelte";

describe("clearConfirmCopy", () => {
  it("clearConfirmCopy", () => {
    // accorde au singulier / pluriel
    {
      expect(clearConfirmCopy("list", 1).body).toContain("1 fichier sera retiré");
      expect(clearConfirmCopy("list", 3).body).toContain("3 fichiers seront retirés");
    }
    // distingue la liste et la session
    {
      expect(clearConfirmCopy("list", 2).confirm).toBe("Vider la liste");
      expect(clearConfirmCopy("session", 2).confirm).toBe("Vider la session");
      expect(clearConfirmCopy("session", 2).body).toContain("journal");
    }
    // annulation d'encodage : bouton de retrait sans ambiguïté, terminés conservés
    {
      const c = clearConfirmCopy("encoding", 3);
      expect(c.confirm).toBe("Annuler l'encodage");
      expect(c.keep).toBe("Continuer");
      expect(c.body).toContain("les 3 fichiers restants");
      expect(clearConfirmCopy("encoding", 1).body).toContain("il passe");
      expect(clearConfirmCopy("list", 1).keep).toBe("Annuler");
    }
    // recherches TMDB gardées : une, plusieurs, toutes ; toujours annoncé comme définitif
    {
      expect(clearConfirmCopy("kept", 1).title).toBe("Supprimer cette recherche gardée ?");
      expect(clearConfirmCopy("kept", 3).confirm).toBe("Supprimer (3)");
      const all = clearConfirmCopy("kept-all", 46);
      expect(all.confirm).toBe("Tout vider");
      expect(all.body).toContain("Les 46 recherches gardées seront supprimées, même masquées par un filtre.");
      for (const c of [all, clearConfirmCopy("kept", 1), clearConfirmCopy("kept-all", 1)]) expect(c.body).toContain("C'est définitif");
    }
  });
});

describe("clearConfirm.ask", () => {
  it("clearConfirm.ask", async () => {
    // ne demande rien quand la liste est vide
    {
      await expect(clearConfirm.ask("list", 0)).resolves.toBe(true);
      expect(clearConfirm.current).toBeNull();
    }
    // résout selon la réponse
    {
      const yes = clearConfirm.ask("session", 4);
      expect(clearConfirm.current?.count).toBe(4);
      clearConfirm.answer(true);
      await expect(yes).resolves.toBe(true);
      const no = clearConfirm.ask("list", 2);
      clearConfirm.answer(false);
      await expect(no).resolves.toBe(false);
      expect(clearConfirm.current).toBeNull();
    }
    // une nouvelle demande annule l'ancienne
    {
      const first = clearConfirm.ask("list", 2);
      const second = clearConfirm.ask("session", 2);
      await expect(first).resolves.toBe(false);
      clearConfirm.answer(true);
      await expect(second).resolves.toBe(true);
    }
  });
});
