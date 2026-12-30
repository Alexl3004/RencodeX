import { describe, expect, it } from "vitest";
import models from "../../../../../src-tauri/src/models.rs?raw";
import { SETTING_DEFAULTS } from "../../app/modifiedSettings";
import { createPrefsState } from "../../prefs/prefsState.svelte";
import { ESSENTIAL_OVERRIDES, verifyLevelOf } from "../verifyLevels";

describe("vérification « Essentielle » d'une nouvelle installation (ALE-162)", () => {
  it("réglages d'origine : « Essentielle », originaux conservés, son non décodé", () => {
    const s = createPrefsState();
    expect(verifyLevelOf(s.verifyEnabled, s.verifyCheckOverrides)).toBe("essential");
    expect(s.sourceAction).toBe("keep");
    expect(s.audioCheckEnabled).toBe(false);
    // Vue d'ensemble des paramètres : pas signalée comme modifiée.
    expect(SETTING_DEFAULTS.verifyEnabled).toBe(s.verifyEnabled);
  });
  it("mêmes critères ignorés en Rust et dans l'interface", () => {
    const list = /NOT_ESSENTIAL_CHECKS: \[&str; \d+\] = \[([^\]]+)\]/.exec(models)?.[1] ?? "";
    expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(Object.keys(ESSENTIAL_OVERRIDES).sort());
  });
  it("une ancienne config sans ce champ garde la vérification désactivée", () => {
    expect(models).toMatch(/#\[serde\(default\)\]\s*pub verify_enabled: bool,\s*\/\/\/ Tolérance de durée en secondes/);
  });
});
