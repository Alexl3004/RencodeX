import { describe, expect, it } from "vitest";
import { DEFAULTS, SUBTITLE_MODAL_GROUP, bindingEquals } from "../shortcuts.store.svelte";
import { FILE_SHORTCUT_IDS } from "../shortcutsModel";

// Raccourcis globaux (hors calage, qui a son propre écouteur) : deux actions ne doivent jamais partager une touche,
// sinon la première de la liste gagne et l'autre devient injoignable.
const globals = DEFAULTS.filter((d) => d.group !== SUBTITLE_MODAL_GROUP);

describe("raccourcis par défaut", () => {
  it("aucune touche partagée entre deux raccourcis globaux", () => {
    const clashes: string[] = [];
    globals.forEach((a, i) => globals.slice(i + 1).forEach((b) => {
      if (bindingEquals(a.binding, b.binding)) clashes.push(`${a.id} / ${b.id}`);
    }));
    expect(clashes).toEqual([]);
  });

  it("navigation : Ctrl+1…5 suivent l'ordre de la barre de gauche", () => {
    const key = (id: string) => DEFAULTS.find((d) => d.id === id)?.binding;
    expect(key("goto-queue")).toEqual({ ctrl: true, key: "1" });
    expect(key("goto-presets")).toEqual({ ctrl: true, key: "2" });
    expect(key("goto-renaming")).toEqual({ ctrl: true, key: "3" });
    expect(key("goto-releases")).toEqual({ ctrl: true, key: "4" });
    expect(key("goto-stats")).toEqual({ ctrl: true, key: "5" });
  });

  it("agrandir le lecteur : F, avec les actions du fichier (suspendu quand une fenêtre est ouverte)", () => {
    expect(DEFAULTS.find((d) => d.id === "player-expand")?.binding).toEqual({ key: "f" });
    expect(FILE_SHORTCUT_IDS.has("player-expand")).toBe(true);
  });

  it("les raccourcis de la file sont suspendus quand une vue est ouverte, pas ceux de navigation", () => {
    for (const d of DEFAULTS.filter((x) => x.group === "File d'attente")) expect(FILE_SHORTCUT_IDS.has(d.id)).toBe(true);
    for (const id of ["goto-queue", "goto-presets", "goto-renaming", "goto-stats"]) expect(FILE_SHORTCUT_IDS.has(id)).toBe(false);
  });
});
