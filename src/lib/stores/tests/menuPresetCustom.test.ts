// Menus (lot style) — M3 (valeur courante), M5 (« Personnalisé » coché en lecture seule), câblage MenuBar / Menu.
import { describe, expect, it } from "vitest";
import {
  AUTO_ASSIGN_VALUE, CUSTOM_PRESET_ID, CUSTOM_PRESET_LABEL, buildPresetMenuItems, presetsEntryValue,
  type PresetMenuSource,
} from "../app/presetsMenuModel";
import { BUILTIN_PRESETS, FACTORY_DEFAULT_PRESET_ID } from "../prefs/builtinPresets";

const raw = import.meta.glob<string>(["/src/ui/**/*.svelte", "/src/ui/**/*.css"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((p) => p.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!].replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
};

const ALL: PresetMenuSource[] = [...BUILTIN_PRESETS];

describe("M5 — état « Custom » : entrée « Personnalisé » en tête", () => {
  it("préréglage fixe modifié à la main (aucun preset actif) → « Personnalisé » en tête, cochée, lecture seule", () => {
    const items = buildPresetMenuItems(ALL, null, "none", "Ctrl+P");
    expect(items[0]).toEqual({
      id: CUSTOM_PRESET_ID, label: CUSTOM_PRESET_LABEL, iconKey: null, active: true, hint: null, readOnly: true,
    });
    expect(items.slice(1).map((i) => i.id)).toEqual(ALL.map((p) => p.id)); // ordre des presets inchangé
    expect(items.filter((i) => i.active)).toHaveLength(1); // aucun autre preset coché
    expect(CUSTOM_PRESET_LABEL).toBe("Personnalisé");
  });

  it("un preset actif : pas de ligne « Personnalisé »", () => {
    const items = buildPresetMenuItems(ALL, FACTORY_DEFAULT_PRESET_ID, "none", "Ctrl+P");
    expect(items.some((i) => i.readOnly)).toBe(false);
    expect(items).toHaveLength(ALL.length);
  });

  it("modes automatiques : rien n'est coché, pas de « Personnalisé » non plus", () => {
    for (const mode of ["profiles", "rules"] as const) {
      const items = buildPresetMenuItems(ALL, null, mode, "Ctrl+P");
      expect(items.some((i) => i.active || i.readOnly)).toBe(false);
    }
  });
});

describe("M3 — valeur courante à droite des entrées de sous-menu", () => {
  it("Presets : preset actif, « Personnalisé » si modifié, rien en mode automatique", () => {
    const first = ALL[0];
    expect(presetsEntryValue(buildPresetMenuItems(ALL, first.id, "none", null))).toBe(first.label);
    expect(presetsEntryValue(buildPresetMenuItems(ALL, null, "none", null))).toBe("Personnalisé");
    expect(presetsEntryValue(buildPresetMenuItems(ALL, null, "rules", null))).toBe(null);
  });

  it("Attribution automatique : une valeur courte par mode", () => {
    expect(AUTO_ASSIGN_VALUE).toEqual({ none: "Aucune", profiles: "Profils", rules: "Règles" });
  });
});

describe("câblage des composants", () => {
  const bar = src("/MenuBar.svelte");
  const menu = src("/base/Menu.svelte");
  const item = src("/base/MenuItem.svelte");
  const global = src("/menus/GlobalContextMenu.svelte");

  it("MenuBar : titre → menu à 4 px, ancrage « element », plus de survol instantané ni de chevron factice", () => {
    expect(bar).toContain("r.bottom + 4");
    expect(bar).toContain('anchor="element"');
    expect(bar).not.toContain("onpointerenter");
    expect(bar).not.toContain("ChevronRight");
  });

  it("MenuBar : « Liste des presets… » réserve les mêmes colonnes que les autres entrées (M1)", () => {
    expect(bar).toMatch(/reserve="both"[^>]*hint=\{hintOf/);
  });

  it("MenuBar : pas d'infobulle sur les presets (M4), ligne d'état « Personnalisé » en lecture seule (M5)", () => {
    expect(bar).not.toContain("title={p.label}");
    expect(bar).toContain("readonly checked={true}");
  });

  it("Menu : placement, survol temporisé et saisie de lettres viennent de menuBehavior", () => {
    expect(menu).toContain("#lib/menu/menuBehavior");
    expect(menu).toContain("createHoverIntent");
    expect(menu).toContain("typeaheadIndex");
    expect(menu).toContain("var(--color-border2)");
    expect(menu).toContain("var(--sh-menu-elev)");
  });

  it("MenuItem : désactivé à 0,38, focus clavier = contour 2 px accent, hover = voile --menu-item-hover", () => {
    expect(item).toContain("opacity: 0.38");
    expect(item).toMatch(/focus-visible[\s\S]*outline: 2px solid var\(--color-accent\)/);
    expect(item).toContain("var(--menu-item-hover)");
  });

  it("GlobalContextMenu : plus d'« Aller à » (plus d'onglets) ; Presets ▸ et Attribution automatique ▸ ajoutés", () => {
    expect(global).not.toContain("Aller à");
    expect(global).not.toContain("ChevronRight");
    expect(global).toContain('sub="presets"');
    expect(global).toContain('sub="auto-assign"');
    expect(global).toContain("readonly checked={true}");
  });
});
