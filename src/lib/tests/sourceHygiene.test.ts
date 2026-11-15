// sourceHygiene.test.ts — garde-fou : aucun fichier source vide dans src/.
//
// Contexte : après la refonte du tableau, plusieurs fichiers (FileRow.svelte, FileTableHeader.svelte, columns.ts…) sont
// restés dans le dépôt à 0 octet : plus importés, mais trompeurs (on les croit encore en service). Un fichier source vide
// est presque toujours un reste de refactor ou un enregistrement raté ; ce test le signale dès `npm test`.
// (CSS exclu : Vite le traite même avec ?raw dans Vitest.) `import.meta.glob(?raw)` plutôt que `node:fs` : le projet n'a pas les types Node (même choix que detectionWiring.test.ts).

import { describe, expect, it } from "vitest";

const sources = import.meta.glob("/src/**/*.{ts,svelte}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("src/ : hygiène des fichiers source", () => {
  it("src/ : hygiène des fichiers source", () => {
    // le glob trouve bien les sources (le test ne passe pas à vide)
    {
      expect(Object.keys(sources).length).toBeGreaterThan(50);
    }
    // aucun fichier .svelte / .ts vide
    {
      const empty = Object.entries(sources)
        .filter(([, text]) => text.trim().length === 0)
        .map(([path]) => path.replace(/^\/src\//, ""));
      expect(empty, `fichiers vides à supprimer ou compléter : ${empty.join(", ")}`).toEqual([]);
    }
  });
});
