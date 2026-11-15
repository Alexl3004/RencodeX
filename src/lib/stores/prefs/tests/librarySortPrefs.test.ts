import { describe, it, expect, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));

import { createPrefsState } from "../prefsState.svelte";
import { snapshotPrefs, applyLoadedPrefs, type LoadedPrefs } from "../serialization.svelte";
import { createLibraryCustomType, defaultLibrarySortConfig } from "../../encoding/librarySort";

describe("préférences : tri en bibliothèque", () => {
  it("préférences : tri en bibliothèque", () => {
    // désactivé par défaut et présent dans la sauvegarde
    {
      const s = createPrefsState();
      expect(s.librarySort).toEqual(defaultLibrarySortConfig());
      expect(snapshotPrefs(s).library_sort).toEqual(defaultLibrarySortConfig());
    }
    // aller-retour : ce qui est sauvegardé est relu à l'identique
    {
      const a = createPrefsState();
      a.librarySort = { ...defaultLibrarySortConfig(), enabled: true, root: "D:\\Médias", if_exists: "skip", no_season: "season1" };
      a.librarySort.series = { enabled: false, root: "E:\\Séries", template: "{title}/S{season_n}" };
      const saved = JSON.parse(JSON.stringify(snapshotPrefs(a))) as LoadedPrefs;
  
      const b = createPrefsState();
      applyLoadedPrefs(b, saved);
      expect(b.librarySort).toEqual(a.librarySort);
    }
    // types personnalisés : aller-retour des préférences, et setters qui conservent les types valides
    {
      const a = createPrefsState();
      const t = { ...createLibraryCustomType("Documentaire"), rules: [{ field: "title" as const, op: "contains" as const, value: "x" }] };
      a.librarySort = { ...defaultLibrarySortConfig(), custom_types: [t] };
      const saved = JSON.parse(JSON.stringify(snapshotPrefs(a))) as LoadedPrefs;
      const b = createPrefsState();
      applyLoadedPrefs(b, saved);
      expect(b.librarySort.custom_types).toEqual([t]);
    }
    // préférences d'avant (5 règles fixes, sans `custom_types`) : chargées sans perte
    {
      const saved = JSON.parse(JSON.stringify(snapshotPrefs(createPrefsState()))) as Record<string, any>;
      delete saved.library_sort.custom_types;
      saved.library_sort.enabled = true;
      saved.library_sort.anime = { enabled: false, root: "F:\\Animés", template: "{title}" };
      const s = createPrefsState();
      applyLoadedPrefs(s, saved as LoadedPrefs);
      expect(s.librarySort).toEqual({ ...saved.library_sort, custom_types: [] });
    }
    // anciennes préférences sans `library_sort` : tri désactivé, aucune erreur
    {
      const saved = JSON.parse(JSON.stringify(snapshotPrefs(createPrefsState()))) as Record<string, unknown>;
      delete saved.library_sort;
      const s = createPrefsState();
      s.librarySort = { ...defaultLibrarySortConfig(), enabled: true };
      applyLoadedPrefs(s, saved as LoadedPrefs);
      expect(s.librarySort).toEqual(defaultLibrarySortConfig());
    }
    // valeur corrompue : retour au défaut champ par champ
    {
      const saved = JSON.parse(JSON.stringify(snapshotPrefs(createPrefsState()))) as Record<string, unknown>;
      saved.library_sort = { enabled: true, if_exists: 42, series: { template: 7 }, movie: null };
      const s = createPrefsState();
      applyLoadedPrefs(s, saved as LoadedPrefs);
      expect(s.librarySort.enabled).toBe(true);
      expect(s.librarySort.if_exists).toBe("number");
      expect(s.librarySort.series).toEqual(defaultLibrarySortConfig().series);
      expect(s.librarySort.movie).toEqual(defaultLibrarySortConfig().movie);
    }
  });
});
