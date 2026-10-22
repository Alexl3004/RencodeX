import { describe, expect, it } from "vitest";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { norm } from "../prefs/settingsIndex";
import { NAV_ALLOWED } from "../app/navModel";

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
  presets: source(
    "PresetsTab.svelte", "PresetContainer.svelte", "PresetTracks.svelte", "PresetLanguages.svelte",
    "PresetDefaultAudio.svelte", "PresetDefaultSubs.svelte", "PresetSubtitles.svelte",
    "AutoAssignment.svelte", "AutoPresetRules.svelte", "ContentKindProfiles.svelte",
  ),
  audio: source("AudioTab.svelte"),
  verify: source("VerifyTab.svelte"),
};

const RENAMING_SOURCES: Record<string, string> = {
  template: source("TemplateEditor.svelte", "TagOrderGroups.svelte"),
  langtags: source("LangTagsTab.svelte"),
  format: source("FormatTab.svelte"),
  groups: source("GroupsTab.svelte", "ExclusionList.svelte"),
  preview: source("PreviewTab.svelte"),
};

describe("index de recherche — aucune ancre orpheline", () => {
  it("Encodage : chaque ancre existe dans l'écran de son onglet", () => {
    for (const e of ENCODING_INDEX) {
      const src = norm(ENCODING_SOURCES[e.tab] ?? "");
      expect(src.length, `onglet ${e.tab} sans source`).toBeGreaterThan(0);
      expect(src, `« ${e.label} » : ancre « ${e.anchor ?? e.label} »`).toContain(norm(e.anchor ?? e.label));
    }
  });

  it("Renommage : chaque ancre existe dans l'écran de son onglet", () => {
    for (const e of RENAMING_INDEX) {
      const src = norm(RENAMING_SOURCES[e.tab] ?? "");
      expect(src.length, `onglet ${e.tab} sans source`).toBeGreaterThan(0);
      expect(src, `« ${e.label} » : ancre « ${e.anchor ?? e.label} »`).toContain(norm(e.anchor ?? e.label));
    }
  });

  it("chaque entrée vise un onglet autorisé (NAV_ALLOWED)", () => {
    expect(ENCODING_INDEX.every((e) => NAV_ALLOWED.encoding.includes(e.tab))).toBe(true);
    expect(RENAMING_INDEX.every((e) => NAV_ALLOWED.renaming.includes(e.tab))).toBe(true);
  });

  it("Pistes et Sous-titres : entrées marquées éditeur (ouvert avant le scroll)", () => {
    const inEditor = ENCODING_INDEX.filter((e) => /Préréglages › (Pistes|Sous-titres|Conteneur)/.test(e.section));
    expect(inEditor.length).toBeGreaterThan(0);
    expect(inEditor.every((e) => e.tab === "presets" && e.editor === true)).toBe(true);
  });

  it("anciens libellés conservés en mots-clés", () => {
    for (const e of ENCODING_INDEX.filter((x) => x.section.startsWith("Profil › Préréglages › Pistes"))) expect(e.keywords).toContain("onglet pistes");
    for (const e of ENCODING_INDEX.filter((x) => x.section === "Profil › Préréglages › Sous-titres")) expect(e.keywords).toContain("onglet sous-titres");
  });

  it("aucun doublon exact (onglet + libellé)", () => {
    for (const idx of [ENCODING_INDEX, RENAMING_INDEX] as { tab: string; label: string }[][]) {
      const keys = idx.map((e) => `${e.tab}|${e.label}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

describe("navigation — onglets déclarés dans les écrans = NAV_ALLOWED", () => {
  const declared = (file: string) =>
    [...source(file).matchAll(/\{\s*id:\s*"(\w+)"\s*,\s*label:/g)].map((m) => m[1]).sort();

  it("Renommage", () => {
    expect(declared("RenamingSettings.svelte")).toEqual([...NAV_ALLOWED.renaming].sort());
  });
  it("Encodage", () => {
    expect(declared("EncodingSettings.svelte")).toEqual([...NAV_ALLOWED.encoding].sort());
  });
});
