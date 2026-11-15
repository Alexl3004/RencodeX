import { describe, expect, it } from "vitest";
import { dropRecentFolder, pushRecentFolder, sanitizeRecentFolders } from "#lib/stores/app/recentFolders.svelte";

describe("dossiers récents", () => {
  it("dossiers récents", () => {
    // ajoute en tête, remonte un dossier déjà présent (casse et séparateur final ignorés) et borne la liste
    {
      let l = pushRecentFolder([], { path: "D:\\A", count: 1 });
      l = pushRecentFolder(l, { path: "D:\\B", count: 2 });
      l = pushRecentFolder(l, { path: "d:\\a\\", count: 3 });
      expect(l).toEqual([{ path: "d:\\a\\", count: 3 }, { path: "D:\\B", count: 2 }]);
      const many = ["1", "2", "3", "4", "5", "6"].reduce((acc, p) => pushRecentFolder(acc, { path: p, count: 0 }), [] as ReturnType<typeof pushRecentFolder>);
      expect(many.map((f) => f.path)).toEqual(["6", "5", "4", "3", "2"]);
    }
    // retire un dossier
    {
      expect(dropRecentFolder([{ path: "D:\\A", count: 1 }, { path: "D:\\B", count: 0 }], "d:\\a")).toEqual([{ path: "D:\\B", count: 0 }]);
    }
    // assainit une valeur stockée
    {
      expect(sanitizeRecentFolders(null)).toEqual([]);
      expect(sanitizeRecentFolders([{ path: "D:\\A", count: 2.7 }, { path: "" }, 3, { path: "d:\\a" }, { path: "E:\\B", count: -1 }]))
        .toEqual([{ path: "D:\\A", count: 2 }, { path: "E:\\B", count: 0 }]);
    }
  });
});
