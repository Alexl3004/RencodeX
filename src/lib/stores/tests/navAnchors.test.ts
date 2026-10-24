import { describe, expect, it } from "vitest";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { norm } from "../prefs/settingsIndex";
import { WINDOW_IDS } from "../app/windowsModel";

// Sources Svelte lues en texte brut : garde-fou « aucune ancre orpheline » — chaque ancre de l'index
// de recherche doit exister dans le composant qui porte l'onglet (ou le groupe de l'éditeur).
const raw = import.meta.glob<string>(["/src/ui/encoding/*.svelte", "/src/ui/renaming/*.svelte"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Source d'un composant sans commentaires HTML ni commentaires de ligne (un commentaire ne rend aucun texte). */
function source(...files: string[]): string {
  return files
    .map((f) => {
      const key = Object.keys(raw).find((k) => k.endsWith(`/${f}`));
      expect(key, `composant ${f} introuvable`).toBeDefined();
      return raw[key!].replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, "");
    })
    .join("\n");
}

const ENCODING_SOURCES: Record<string, string> = {
  "encoding-presets": source("PresetsList.svelte"),   // liste compacte : onglets « Modifications » / « Comparaison » (légendes des tableaux)
  "encoding-auto-assign": source("AutoAssignment.svelte", "AutoPresetRules.svelte", "ContentKindProfiles.svelte"),
  "encoding-preset-editor": source(
    "PresetsTab.svelte", "PresetContainer.svelte", "PresetTracks.svelte", "PresetLanguages.svelte",
    "PresetDefaultAudio.svelte", "PresetDefaultSubs.svelte", "PresetSubtitles.svelte",
  ),
  "encoding-audio": source("AudioTab.svelte"),
  "encoding-verify": source("VerifyTab.svelte"),
};

const RENAMING_SOURCES: Record<string, string> = {
  "renaming-template": source("TemplateEditor.svelte", "TagOrderGroups.svelte"),
  "renaming-langtags": source("LangTagsTab.svelte"),
  "renaming-format-team": source("FormatTab.svelte"),
  "renaming-exclusions": source("GroupsTab.svelte", "ExclusionList.svelte"),
  "renaming-preview": source("PreviewTab.svelte"),
};

describe("index de recherche — aucune ancre orpheline", () => {
  it("Encodage : chaque ancre existe dans l'écran de sa fenêtre", () => {
    for (const e of ENCODING_INDEX) {
      const src = norm(ENCODING_SOURCES[e.window] ?? "");
      expect(src.length, `fenêtre ${e.window} sans source`).toBeGreaterThan(0);
      expect(src, `« ${e.label} » : ancre « ${e.anchor ?? e.label} »`).toContain(norm(e.anchor ?? e.label));
    }
  });

  it("Renommage : chaque ancre existe dans l'écran de sa fenêtre", () => {
    for (const e of RENAMING_INDEX) {
      const src = norm(RENAMING_SOURCES[e.window] ?? "");
      expect(src.length, `fenêtre ${e.window} sans source`).toBeGreaterThan(0);
      expect(src, `« ${e.label} » : ancre « ${e.anchor ?? e.label} »`).toContain(norm(e.anchor ?? e.label));
    }
  });

  it("chaque entrée vise un WindowId existant de son groupe de menus", () => {
    expect(ENCODING_INDEX.every((e) => (WINDOW_IDS as readonly string[]).includes(e.window) && e.window.startsWith("encoding-"))).toBe(true);
    expect(RENAMING_INDEX.every((e) => (WINDOW_IDS as readonly string[]).includes(e.window) && e.window.startsWith("renaming-"))).toBe(true);
  });

  it("Pistes et Sous-titres : entrées marquées éditeur (ouvert avant le scroll)", () => {
    const inEditor = ENCODING_INDEX.filter((e) => /^Préréglages d'encodage › (Pistes|Sous-titres|Conteneur)/.test(e.section));
    expect(inEditor.length).toBeGreaterThan(0);
    expect(inEditor.every((e) => e.window === "encoding-preset-editor" && e.editor === true)).toBe(true);
  });

  it("anciens libellés conservés en mots-clés", () => {
    for (const e of ENCODING_INDEX.filter((x) => x.section.startsWith("Préréglages d'encodage › Pistes"))) expect(e.keywords).toContain("onglet pistes");
    for (const e of ENCODING_INDEX.filter((x) => x.section === "Préréglages d'encodage › Sous-titres")) expect(e.keywords).toContain("onglet sous-titres");
  });

  it("aucun doublon exact (fenêtre + libellé)", () => {
    for (const idx of [ENCODING_INDEX, RENAMING_INDEX] as readonly (readonly { window: string; label: string }[])[]) {
      const keys = idx.map((e) => `${e.window}|${e.label}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
