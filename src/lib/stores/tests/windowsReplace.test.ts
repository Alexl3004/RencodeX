import { describe, it, expect } from "vitest";
import { discardsCurrent, openWindow, INITIAL_WINDOWS_STATE } from "../app/windowsModel";

describe("ouverture d'une seconde fenêtre", () => {
  const first = openWindow(INITIAL_WINDOWS_STATE, { id: "settings-paths" });

  it("ouverture d'une seconde fenêtre", () => {
    // remplace la fenêtre ouverte et remonte le contenu
    {
      const next = openWindow(first, { id: "stats-encoding" });
      expect(next.current?.id).toBe("stats-encoding");
      expect(next.seq).toBe(first.seq + 1);
    }
    // consulte la garde de la fenêtre remplacée
    {
      expect(discardsCurrent(first, openWindow(first, { id: "stats-encoding" }))).toBe(true);
    }
    // rouvrir la même fenêtre sans changement ne perd rien
    {
      const same = openWindow(first, { id: "settings-paths" });
      expect(same).toBe(first);
      expect(discardsCurrent(first, same)).toBe(false);
    }
    // une ancre seule ne remonte pas la fenêtre
    {
      const next = openWindow(first, { id: "settings-paths", anchor: "Sortie" });
      expect(next.seq).toBe(first.seq);
      expect(discardsCurrent(first, next)).toBe(false);
    }
  });
});
