import { describe, it, expect } from "vitest";
import { presetLabel } from "#lib/stores/encoding/progressView";
import { BUILTIN_PRESETS } from "#lib/stores/prefs/builtinPresets";

describe("presetLabel", () => {
  it("lit le libellé de chaque préréglage intégré", () => {
    for (const p of BUILTIN_PRESETS) expect(presetLabel(p.id, [])).toBe(p.label);
    expect(presetLabel("quality", [])).toBe("Haute qualité");
    expect(presetLabel("remux", [])).toBe("Copie / Remux");
  });
  it("retombe sur les préréglages personnalisés, sinon null", () => {
    expect(presetLabel("mine", [{ id: "mine", label: "Le mien" }])).toBe("Le mien");
    expect(presetLabel("inconnu", [])).toBeNull();
    expect(presetLabel(null, [])).toBeNull();
  });
});
