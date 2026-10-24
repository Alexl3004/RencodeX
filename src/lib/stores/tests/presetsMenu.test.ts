// Lot 1 — menu Encodage › Presets ▸ : sous-menu, « Liste des presets… », bouton préréglage retiré de la barre d'outils.
import { describe, expect, it } from "vitest";
import { buildPresetMenuItems, type PresetMenuSource } from "../app/presetsMenuModel";
import { MENUS, PRESETS_SUBMENU_LABEL, menuOf, submenuEntries, topEntries } from "../app/windowsModel";
import { buildNavEntries, searchNav } from "../app/paletteModel";
import { BUILTIN_PRESETS, FACTORY_DEFAULT_PRESET_ID } from "../prefs/builtinPresets";
import { DEFAULTS as DEFAULT_SHORTCUTS } from "../prefs/shortcuts.store.svelte";

// Sources lues en texte brut (les .svelte ne se chargent pas sous Vitest).
const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((p) => p.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!];
};
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const CUSTOM: PresetMenuSource = { id: "custom-1", label: "Mon preset", icon: "star" };
const ALL: PresetMenuSource[] = [...BUILTIN_PRESETS, CUSTOM];

describe("buildPresetMenuItems — contenu du sous-menu", () => {
  it("garde l'ordre fourni : intégrés d'abord, personnalisés ensuite (6 intégrés + 1 perso)", () => {
    expect(BUILTIN_PRESETS).toHaveLength(6);
    const items = buildPresetMenuItems(ALL, FACTORY_DEFAULT_PRESET_ID, "none", "Ctrl+P");
    expect(items.map((i) => i.id)).toEqual([...BUILTIN_PRESETS.map((p) => p.id), "custom-1"]);
    expect(items.map((i) => i.label)).toEqual(ALL.map((p) => p.label));
  });

  it("coche (✓) sur le seul preset actif", () => {
    const items = buildPresetMenuItems(ALL, "custom-1", "none", "Ctrl+P");
    expect(items.filter((i) => i.active).map((i) => i.id)).toEqual(["custom-1"]);
    const fixed = buildPresetMenuItems(ALL, FACTORY_DEFAULT_PRESET_ID, "none", "Ctrl+P");
    expect(fixed.filter((i) => i.active).map((i) => i.id)).toEqual([FACTORY_DEFAULT_PRESET_ID]);
  });

  it("le binding de Ctrl+P n'apparaît que sur l'entrée active", () => {
    const items = buildPresetMenuItems(ALL, FACTORY_DEFAULT_PRESET_ID, "none", "Ctrl+P");
    expect(items.filter((i) => i.hint !== null).map((i) => [i.id, i.hint])).toEqual([[FACTORY_DEFAULT_PRESET_ID, "Ctrl+P"]]);
  });

  it("raccourci supprimé par l'utilisateur : aucune indication", () => {
    const items = buildPresetMenuItems(ALL, FACTORY_DEFAULT_PRESET_ID, "none", null);
    expect(items.every((i) => i.hint === null)).toBe(true);
    expect(items.some((i) => i.active)).toBe(true);
  });

  it("aucune coche en mode automatique (profils / règles) ni sans preset actif (« Personnalisé »)", () => {
    for (const mode of ["profiles", "rules"] as const) {
      expect(buildPresetMenuItems(ALL, FACTORY_DEFAULT_PRESET_ID, mode, "Ctrl+P").some((i) => i.active || i.hint)).toBe(false);
    }
    expect(buildPresetMenuItems(ALL, null, "none", "Ctrl+P").some((i) => i.active || i.hint)).toBe(false);
  });

  it("icône : la clé du preset, ou null", () => {
    const items = buildPresetMenuItems([{ id: "a", label: "A" }, CUSTOM], null, "none", null);
    expect(items.map((i) => i.iconKey)).toEqual([null, "star"]);
  });

  it("id actif inconnu : aucune coche, pas d'erreur", () => {
    expect(buildPresetMenuItems(ALL, "supprimé", "none", "Ctrl+P").some((i) => i.active)).toBe(false);
  });
});

describe("MENUS — Encodage › Presets ▸", () => {
  const enc = MENUS.find((m) => m.id === "encoding")!;

  it("« Liste des presets… » est dans le sous-menu Presets, plus au niveau du menu", () => {
    expect(submenuEntries(enc, "presets").map((e) => [e.label, e.windowId])).toEqual([["Liste des presets…", "encoding-presets"]]);
    expect(topEntries(enc).map((e) => e.label)).toEqual(["Règles audio", "Vérification des encodages"]);
    expect(menuOf("encoding-presets")?.id).toBe("encoding");
  });

  it("plus aucune entrée « Préréglages » dans les menus", () => {
    const labels = MENUS.flatMap((m) => m.entries.map((e) => e.label));
    expect(labels.filter((l) => /préréglages/i.test(l))).toEqual([]);
    expect(PRESETS_SUBMENU_LABEL).toBe("Presets");
  });

  it("autres menus inchangés : aucune entrée n'y porte de sous-menu", () => {
    for (const m of MENUS.filter((x) => x.id !== "encoding")) expect(m.entries.some((e) => e.parent)).toBe(false);
  });
});

describe("palette Ctrl+K — « Liste des presets… »", () => {
  it("l'entrée ouvre la section encoding-presets (PresetsTab)", () => {
    const e = buildNavEntries().find((x) => x.label === "Liste des presets…");
    expect(e?.target).toEqual({ id: "encoding-presets" });
    expect(e?.breadcrumb).toBe("Encodage › Liste des presets…");
  });

  it("« liste des presets » et « presets » mènent à la section en premier ; l'ancien mot « préréglages » la trouve encore", () => {
    for (const q of ["liste des presets", "presets"]) expect(searchNav(q)[0]?.target, q).toEqual({ id: "encoding-presets" });
    expect(searchNav("préréglages").some((e) => e.target.id === "encoding-presets" && e.target.anchor === undefined)).toBe(true);
  });
});

describe("raccourcis — Ctrl+P conservé, aucune référence en dur à « Préréglages »", () => {
  it("cycle-preset garde Ctrl+P et son action dans ShortcutManager", () => {
    const s = DEFAULT_SHORTCUTS.find((d) => d.id === "cycle-preset");
    expect(s?.binding).toEqual({ ctrl: true, key: "p" });
    expect(code(src("/ui/ShortcutManager.svelte"))).toMatch(/"cycle-preset":\s*\(\)\s*=>/);
  });

  it("aucun raccourci ne cite « Préréglages » dans sa description", () => {
    expect(DEFAULT_SHORTCUTS.filter((d) => /préréglages/i.test(d.description))).toEqual([]);
  });
});

describe("MenuBar — câblage du sous-menu (sources)", () => {
  const bar = code(src("/ui/MenuBar.svelte"));

  it("Presets est la 1re entrée du menu, ouvre un sous-menu latéral natif de <Menu>", () => {
    expect(bar).toMatch(/bind:sub/);
    expect(bar).toMatch(/<MenuItem sub="presets"/);
    expect(bar.indexOf('sub="presets"')).toBeLessThan(bar.indexOf("topEntries(def)"));
  });

  it("clic sur un preset : applyPreset + sortie du mode automatique + fermeture du menu", () => {
    const fn = bar.match(/function pickPreset\([^)]*\)\s*\{[\s\S]*?\n  \}/)?.[0] ?? "";
    expect(fn).toContain("openMenu = null");
    expect(fn).toContain("encoder.applyPreset(id)");
    expect(fn).toContain('encoder.setAssignMode("none")');
  });

  it("binding lu via shortcutLabel(\"cycle-preset\"), presets lus depuis le store, « Liste des presets… » après un séparateur", () => {
    expect(bar).toContain('shortcutLabel("cycle-preset")');
    expect(bar).toContain("encoder.allEncodePresets()");
    expect(bar).toMatch(/<MenuSeparator \/>\s*\{#each presetsSubEntries/);
    expect(bar).not.toMatch(/Préréglages/);
  });

  it("← / → : MenuBar laisse <Menu> gérer les flèches dans le sous-menu", () => {
    expect(bar).toContain('closest(".menu-fly")');
  });
});

describe("FileToolbar — plus de bouton préréglage", () => {
  const tb = code(src("/ui/FileToolbar.svelte"));

  it("ni bouton, ni popover, ni état de préréglage", () => {
    expect(tb).not.toMatch(/preset-trigger|preset-popover|preset-wrap|preset-detail|preset-auto-tag/);
    expect(tb).not.toMatch(/Préréglage d'encodage/);
    expect(tb).not.toMatch(/applyQuickPreset|allEncodePresets|activePresetId|setAssignMode|PresetInfoSegment/);
  });

  it("garde Fichiers, Sortie et l'action primaire", () => {
    expect(tb).toContain('aria-label="Ajouter des fichiers ou un dossier"');
    expect(tb).toContain('aria-label="Dossier de sortie"');
    expect(tb).toContain('data-tour="output-dir"');
  });
});
