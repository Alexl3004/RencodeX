import { describe, it, expect } from "vitest";
import {
  RESET_SECTIONS, ALL_RESET_IDS, DISCORD_TOKEN_ID,
  isBackendResetSection, fullResetIds, splitResetSelection,
} from "../prefs/resetModel";
import { SECTIONS } from "../prefs/configTransfer";

describe("resetModel", () => {
  it("chaque section est décrite et aucune n'est cochée par défaut", () => {
    expect(RESET_SECTIONS.length).toBe(13);
    for (const s of RESET_SECTIONS) {
      expect(s.label).toBeTruthy();
      expect(s.desc).toBeTruthy();
      expect(s.defaultChecked).toBe(false);
    }
    expect(new Set(ALL_RESET_IDS).size).toBe(ALL_RESET_IDS.length);
  });

  it("les sections backend sont celles de l'import (+ le token pour le reset total)", () => {
    const importBackend = SECTIONS.map((s) => s.id).filter((id) => isBackendResetSection(id));
    // « naming_encoding » et « languages » sont appliqués par l'interface au reset.
    expect(importBackend.sort()).toEqual(
      ["discord", "groups", "interface", "paths", "providers", "sources", "tech_tags"],
    );
    expect(isBackendResetSection(DISCORD_TOKEN_ID)).toBe(true);
    expect(isBackendResetSection("naming_encoding")).toBe(false);
  });

  it("le reset total couvre tout, token Discord compris", () => {
    const ids = fullResetIds();
    expect(ids).toContain(DISCORD_TOKEN_ID);
    for (const id of ALL_RESET_IDS) expect(ids).toContain(id);
  });

  it("splitResetSelection sépare, déduplique et ignore l'inconnu", () => {
    const r = splitResetSelection(["appearance", "discord", "discord", "bogus", "groups", "workspace"]);
    expect(r.backend).toEqual(["discord", "groups"]);
    expect(r.frontend).toEqual(["appearance", "workspace"]);
    expect(splitResetSelection([])).toEqual({ backend: [], frontend: [] });
  });
});
