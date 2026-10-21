import { describe, it, expect } from "vitest";
import { inspectorEmpty, NO_SELECTION_TITLE } from "$lib/inspector/emptyStates";
import { INSPECTOR_TABS } from "$lib/inspector/inspectorModel";
import type { AppFile } from "$lib/stores/types";

const f = (status: string, streams = 1): AppFile => ({ status, streams: Array.from({ length: streams }, (_, i) => ({ index: i })) }) as unknown as AppFile;

describe("inspectorEmpty", () => {
  it("aucune cible → none, avec un titre par onglet", () => {
    for (const t of INSPECTOR_TABS) {
      expect(inspectorEmpty(t, 0, null)).toBe("none");
      expect(NO_SELECTION_TITLE[t]).toMatch(/^Sélectionnez un fichier/);
    }
  });
  it("multi → l'onglet gère", () => expect(inspectorEmpty("pistes", 3, f("pending"))).toBeNull());
  it("analyse en cours : onglets dépendants seulement", () => {
    expect(inspectorEmpty("pistes", 1, f("analysing", 0))).toBe("loading");
    expect(inspectorEmpty("commande", 1, f("pending", 0))).toBe("loading");
    expect(inspectorEmpty("infos", 1, f("pending", 0))).toBeNull();
    expect(inspectorEmpty("configuration", 1, f("pending", 0))).toBeNull();
  });
  it("erreur d'analyse sans piste", () => {
    expect(inspectorEmpty("chapitre", 1, f("error", 0))).toBe("error");
    expect(inspectorEmpty("chapitre", 1, f("error", 2))).toBeNull();
  });
  it("encodage : contenu conservé", () => expect(inspectorEmpty("pistes", 1, f("encoding"))).toBeNull());
  it("prêt sans piste → no-tracks (Pistes seulement)", () => {
    expect(inspectorEmpty("pistes", 1, f("ready", 0))).toBe("no-tracks");
    expect(inspectorEmpty("chapitre", 1, f("ready", 0))).toBeNull();
  });
});
