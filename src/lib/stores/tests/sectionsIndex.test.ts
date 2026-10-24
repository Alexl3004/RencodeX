import { describe, expect, it } from "vitest";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, searchEntries } from "../prefs/settingsIndex";

// Sources Svelte lues en texte brut (Vite) : garde-fou « l'ancre de l'index existe vraiment dans l'écran ».
const editorSources = import.meta.glob<string>("/src/ui/encoding/PresetContainer.svelte", {
  query: "?raw",
  import: "default",
  eager: true,
});
const pathsSources = import.meta.glob<string>("/src/ui/setting/OutputExistsGroup.svelte", {
  query: "?raw",
  import: "default",
  eager: true,
});

// Recherche à l'échelle d'un GROUPE d'index (équivalent des anciennes recherches de page) : elle sert ici à vérifier
// à quelle fenêtre mène chaque libellé ; la recherche réelle d'une fenêtre est testée dans windowSearch.test.ts.
const searchEncoding = (q: string) => searchEntries(q, ENCODING_INDEX, 8);
const searchRenaming = (q: string) => searchEntries(q, RENAMING_INDEX, 8);
const searchSettings = (q: string) => searchEntries(q, SETTINGS_INDEX, 8);

describe("sectionsIndex — Conteneur dans Préréglages, Audio séparé", () => {
  it("n'a d'entrée que pour les trois fenêtres Encodage", () => {
    expect(ENCODING_INDEX.every((e) => ["encoding-presets", "encoding-preset-editor", "encoding-auto-assign", "encoding-audio", "encoding-verify"].includes(e.window))).toBe(true);
  });

  it("Audio reste une fenêtre à part, sans ouvrir l'éditeur", () => {
    const hits = searchEncoding("audio").filter((e) => e.window === "encoding-audio");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => !e.editor)).toBe(true);
  });

  it("« Conteneur » mène à Préréglages, éditeur ouvert", () => {
    const hit = searchEncoding("conteneur").find((e) => e.label === "Conteneur de sortie");
    expect(hit).toBeDefined();
    expect(hit!.window).toBe("encoding-preset-editor");
    expect(hit!.editor).toBe(true);
  });

  it("les anciens libellés restent trouvables (keywords)", () => {
    expect(searchEncoding("onglet conteneur").some((e) => e.window === "encoding-preset-editor")).toBe(true);
  });

  it("chaque ancre Conteneur existe dans PresetContainer", () => {
    expect(Object.keys(editorSources)).toHaveLength(1);
    const src = Object.values(editorSources).join("\n");
    for (const e of ENCODING_INDEX.filter((x) => x.section.endsWith("› Conteneur"))) {
      expect(src, `ancre « ${e.anchor} »`).toContain(e.anchor ?? e.label);
    }
  });

  it("« Si la sortie existe déjà » est passé dans Paramètres › Dossiers et chemins", () => {
    expect(ENCODING_INDEX.some((e) => /sortie existe/i.test(e.label))).toBe(false);
    const hit = searchSettings("écraser").find((e) => e.label === "Si la sortie existe déjà");
    expect(hit).toBeDefined();
    expect(hit!.window).toBe("settings-paths");
    expect(Object.values(pathsSources).join("\n")).toContain(hit!.anchor ?? hit!.label);
  });
});

describe("sectionsIndex — Pistes, Sous-titres, Tags et Groupe fusionnés", () => {
  it("« Pistes / Sous-titres » mène à Préréglages, éditeur ouvert", () => {
    for (const q of ["onglet pistes", "onglet sous-titres", "audio par défaut", "langues conservées", "extraction"]) {
      const hits = searchEncoding(q).filter((e) => e.window === "encoding-preset-editor" && e.editor);
      expect(hits.length, q).toBeGreaterThan(0);
    }
  });

  it("« Tags » pointe sur Modèle, « Groupe / Team » sur Format et groupe", () => {
    expect(searchRenaming("tags")[0]).toMatchObject({ window: "renaming-template", anchor: "Ordre des tags" });
    expect(searchRenaming("onglet tags").every((e) => ["renaming-template", "renaming-preview", "renaming-exclusions"].includes(e.window))).toBe(true);
    expect(searchRenaming("team")[0]).toMatchObject({ window: "renaming-format-team", anchor: "Nom de la team" });
    expect(searchRenaming("groupe").some((e) => e.window === "renaming-format-team" && e.label === "Nom de la team")).toBe(true);
  });
});
