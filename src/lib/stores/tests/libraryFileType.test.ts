import { describe, it, expect } from "vitest";
import { assignFileLibraryType, createLibraryCustomType, defaultLibrarySortConfig, libraryJobFor } from "../encoding/librarySort";
import type { AppFile } from "../types";

// Affectation manuelle d'un type personnalisé à un fichier (sélecteur de l'onglet Configuration) et job envoyé à Rust.

const file = (over: Partial<AppFile> = {}): AppFile =>
  ({
    path: "C:\\src\\Planète Terre S01E03.mkv", filename: "Planète Terre S01E03.mkv", status: "pending", audio_langs: [],
    cleaned: { title: "Planète Terre", year: "2006", season_episode: "S01E03" },
    ...over,
  }) as unknown as AppFile;

const withType = () => {
  const t = createLibraryCustomType("Documentaire");
  const config = { ...defaultLibrarySortConfig(), custom_types: [t] };
  return { t, config };
};

describe("assignFileLibraryType", () => {
  it("assignFileLibraryType", () => {
    // affecte le type aux fichiers demandés seulement
    {
      const { t } = withType();
      const a = file(), b = file({ path: "C:\\src\\autre.mkv" });
      const r = assignFileLibraryType([a, b], [a.path], t.id);
      expect(r.changed).toBe(1);
      expect(r.files[0].library_type).toBe(t.id);
      expect(r.files[1].library_type).toBeUndefined();
    }
    // null = retour à la détection normale (le champ disparaît)
    {
      const { t } = withType();
      const a = file({ library_type: t.id });
      const r = assignFileLibraryType([a], [a.path], null);
      expect(r.changed).toBe(1);
      expect("library_type" in r.files[0]).toBe(false);
    }
    // sans effet si déjà dans cet état
    {
      const { t } = withType();
      const a = file({ library_type: t.id });
      expect(assignFileLibraryType([a], [a.path], t.id).changed).toBe(0);
      expect(assignFileLibraryType([file()], ["C:\\src\\Planète Terre S01E03.mkv"], null).changed).toBe(0);
    }
    // un fichier en file / terminé n'est pas modifiable
    {
      const { t } = withType();
      const a = file({ status: "done" } as Partial<AppFile>);
      expect(assignFileLibraryType([a], [a.path], t.id).changed).toBe(0);
    }
  });
});

describe("libraryJobFor : type de la bibliothèque", () => {
  it("libraryJobFor : type de la bibliothèque", () => {
    // affectation manuelle → le job porte l'id du type personnalisé
    {
      const { t, config } = withType();
      expect(libraryJobFor(file({ library_type: t.id }), config).profile).toBe(t.id);
    }
    // règle de rattachement satisfaite → le type personnalisé, sans affectation
    {
      const { t, config } = withType();
      config.custom_types[0] = { ...t, rules: [{ field: "filename", op: "contains", value: "terre" }] };
      expect(libraryJobFor(file(), config).profile).toBe(t.id);
    }
    // type supprimé (id orphelin) : retour à la détection normale, sans erreur
    {
      const { t } = withType();
      const job = libraryJobFor(file({ library_type: t.id }), defaultLibrarySortConfig());
      expect(job.profile).toBe("series");
    }
    // type désactivé : retour à la détection normale
    {
      const { t, config } = withType();
      config.custom_types[0] = { ...t, enabled: false, rules: [{ field: "filename", op: "contains", value: "terre" }] };
      expect(libraryJobFor(file({ library_type: t.id }), config).profile).toBe("series");
    }
    // sans type personnalisé : comportement d'origine
    {
      expect(libraryJobFor(file(), defaultLibrarySortConfig()).profile).toBe("series");
    }
  });
});
