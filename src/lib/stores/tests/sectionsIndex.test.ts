import { describe, expect, it } from "vitest";
import { ENCODING_INDEX, searchEncoding, searchRenaming } from "../prefs/sectionsIndex";
import { searchSettings } from "../prefs/settingsIndex";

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

describe("sectionsIndex — Conteneur dans Préréglages, Audio séparé", () => {
  it("n'a plus d'entrée pour les onglets supprimés", () => {
    expect(ENCODING_INDEX.every((e) => ["presets", "audio", "verify"].includes(e.tab))).toBe(true);
  });

  it("Audio reste un onglet à part, sans ouvrir l'éditeur", () => {
    const hits = searchEncoding("audio").filter((e) => e.tab === "audio");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => !e.editor)).toBe(true);
  });

  it("« Aller à Conteneur » mène à Préréglages, éditeur ouvert", () => {
    const hit = searchEncoding("conteneur").find((e) => e.label === "Conteneur de sortie");
    expect(hit).toBeDefined();
    expect(hit!.tab).toBe("presets");
    expect(hit!.editor).toBe(true);
  });

  it("les anciens libellés restent trouvables (keywords)", () => {
    expect(searchEncoding("onglet conteneur").some((e) => e.tab === "presets")).toBe(true);
  });

  it("chaque ancre Conteneur existe dans PresetContainer", () => {
    expect(Object.keys(editorSources)).toHaveLength(1);
    const src = Object.values(editorSources).join("\n");
    for (const e of ENCODING_INDEX.filter((x) => x.section.endsWith("› Conteneur"))) {
      expect(src, `ancre « ${e.anchor} »`).toContain(e.anchor ?? e.label);
    }
  });

  it("« Si la sortie existe déjà » est passé dans Paramètres › Chemins", () => {
    expect(ENCODING_INDEX.some((e) => /sortie existe/i.test(e.label))).toBe(false);
    const hit = searchSettings("écraser").find((e) => e.label === "Si la sortie existe déjà");
    expect(hit).toBeDefined();
    expect(hit!.tab).toBe("presets");
    expect(Object.values(pathsSources).join("\n")).toContain(hit!.anchor ?? hit!.label);
  });
});

describe("sectionsIndex — Pistes, Sous-titres, Tags et Groupe fusionnés", () => {
  it("« Aller à Pistes / Sous-titres » mène à Préréglages, éditeur ouvert", () => {
    for (const q of ["onglet pistes", "onglet sous-titres", "audio par défaut", "langues conservées", "extraction"]) {
      const hits = searchEncoding(q).filter((e) => e.tab === "presets" && e.editor);
      expect(hits.length, q).toBeGreaterThan(0);
    }
  });

  it("« Aller à Tags » pointe sur Template, « Aller à Groupe / Team » sur Format", () => {
    expect(searchRenaming("tags")[0]).toMatchObject({ tab: "template", anchor: "Ordre des tags" });
    expect(searchRenaming("onglet tags").every((e) => e.tab === "template" || e.tab === "preview" || e.tab === "groups")).toBe(true);
    expect(searchRenaming("team")[0]).toMatchObject({ tab: "format", anchor: "Nom de la team" });
    expect(searchRenaming("groupe").some((e) => e.tab === "format" && e.label === "Nom de la team")).toBe(true);
  });
});
