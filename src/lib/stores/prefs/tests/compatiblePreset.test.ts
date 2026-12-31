import { describe, expect, it } from "vitest";
import { searchNav } from "../../app/paletteModel";
import { summarize } from "../../app/onboardingModel";
import { BUILTIN_PRESETS, COMPATIBLE_PRESET_ID } from "../builtinPresets";

describe("préréglage « Compatible partout » (ALE-163)", () => {
  it("H.264, son en AAC (jamais copié sinon), MP4", () => {
    const p = BUILTIN_PRESETS.find((x) => x.id === COMPATIBLE_PRESET_ID)!;
    expect([p.label, p.videoMode, p.videoCodec, p.container]).toEqual(["Compatible partout", "encode", "h264", "mp4"]);
    for (const [codec, r] of Object.entries(p.audioCodecRules)) {
      expect(r.targetCodec, codec).toBe("aac");
      if (r.action === "copy") expect(codec).toBe("aac");
    }
  });

  it("le résumé de l'assistant annonce son format, même pour des films et séries", () => {
    const rows = summarize({
      kind: "library", container: "mkv", presetContainer: "mp4", outputDir: "D:\\", presetLabel: "Compatible partout",
      langMode: "all", audioLangs: [], subLangs: [], themeLabel: "", modeLabel: "",
    });
    expect(rows[0].value).toContain("MP4");
  });

  it.each(["télé", "téléphone", "envoyer", "compatible"])("la recherche « %s » y mène", (q) => {
    expect(searchNav(q).map((e) => e.label)).toContain("Préréglage « Compatible partout » (télé, téléphone)");
  });
});
