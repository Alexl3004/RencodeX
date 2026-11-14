import { describe, it, expect } from "vitest";
import {
  AUDIO_BITRATE_CHOICES, CUSTOM_AUDIO_LABEL, QUALITY_SLOW_NOTE, SOURCE_NEEDS_VERIFY_LINE,
  buildAudioMenu, buildVerifyMenu, type AudioPresetLite, type VerifyMenuInput,
} from "../app/encodingMenuModel";
import type { AudioCodecRules } from "../types";

const COPY_ALL: AudioCodecRules = { __default__: { action: "copy", targetCodec: "aac" }, ac3: { action: "copy", targetCodec: "aac" } };
const REENC_ALL: AudioCodecRules = { __default__: { action: "reencode", targetCodec: "aac" } };
const MIXED: AudioCodecRules = { __default__: { action: "copy", targetCodec: "aac" }, dts: { action: "reencode", targetCodec: "ac3" } };

const PRESETS: AudioPresetLite[] = [
  { id: "copy", label: "Tout copier", rules: COPY_ALL },
  { id: "reencode", label: "Tout réencoder", rules: REENC_ALL },
];

describe("buildAudioMenu", () => {
  it("buildAudioMenu", () => {
    // coche le préréglage dont les règles correspondent, sans ligne « Personnalisé »
    {
      const m = buildAudioMenu({ presets: PRESETS, rules: REENC_ALL, bitrate: 192 });
      expect(m.presets.map((r) => [r.id, r.checked])).toEqual([["copy", false], ["reencode", true]]);
      expect(m.customLine).toBeNull();
      expect(m.value).toBe("Tout réencoder");
    }
    // règles modifiées à la main : aucun radio coché, « Personnalisé » en information et en valeur
    {
      const m = buildAudioMenu({ presets: PRESETS, rules: MIXED, bitrate: 192 });
      expect(m.presets.some((r) => r.checked)).toBe(false);
      expect(m.customLine).toBe(CUSTOM_AUDIO_LABEL);
      expect(m.value).toBe(CUSTOM_AUDIO_LABEL);
    }
    // débit : un seul radio coché parmi 128 / 192 / 256 / 320
    {
      expect(AUDIO_BITRATE_CHOICES.map((c) => c.id)).toEqual(["128", "192", "256", "320"]);
      const m = buildAudioMenu({ presets: PRESETS, rules: REENC_ALL, bitrate: 256 });
      expect(m.bitrates.filter((r) => r.checked).map((r) => r.id)).toEqual(["256"]);
    }
    // débit hors liste (ancienne configuration) : aucun radio coché, jamais d'exception
    {
      const m = buildAudioMenu({ presets: PRESETS, rules: REENC_ALL, bitrate: 160 });
      expect(m.bitrates.some((r) => r.checked)).toBe(false);
    }
    // débit grisé seulement quand aucun codec n'est réencodé (comme la fenêtre)
    {
      expect(buildAudioMenu({ presets: PRESETS, rules: COPY_ALL, bitrate: 192 }).bitrateDisabled).toBe(true);
      expect(buildAudioMenu({ presets: PRESETS, rules: REENC_ALL, bitrate: 192 }).bitrateDisabled).toBe(false);
      expect(buildAudioMenu({ presets: PRESETS, rules: MIXED, bitrate: 192 }).bitrateDisabled).toBe(false);
    }
  });
});

describe("buildVerifyMenu", () => {
  const base: VerifyMenuInput = {
    enabled: true, audioCheck: false, quality: "none", sizeGuard: "off", sourceAction: "keep", sourceMoveDir: "",
  };

  it("buildVerifyMenu", () => {
    // cases : reflètent la vérification et le contrôle du volume
    {
      const m = buildVerifyMenu({ ...base, audioCheck: true });
      expect(m.toggles).toEqual([
        { id: "verifyEnabled", label: "Vérifier après l'encodage", checked: true },
        { id: "audioCheck", label: "Contrôler le volume audio", checked: true },
      ]);
      expect(m.value).toBe("Activée");
      expect(buildVerifyMenu({ ...base, enabled: false }).value).toBe("Désactivée");
    }
    // radios : exactement un coché par groupe, sur les valeurs courantes
    {
      const m = buildVerifyMenu({ ...base, quality: "ssim", sizeGuard: "discard", sourceAction: "trash" });
      expect(m.qualityRadios.filter((r) => r.checked).map((r) => r.id)).toEqual(["ssim"]);
      expect(m.sizeRadios.filter((r) => r.checked).map((r) => r.id)).toEqual(["discard"]);
      expect(m.sourceRadios.filter((r) => r.checked).map((r) => r.id)).toEqual(["trash"]);
    }
    // rappel du coût seulement quand une métrique est choisie
    {
      expect(buildVerifyMenu(base).qualityNote).toBeNull();
      expect(buildVerifyMenu({ ...base, quality: "vmaf" }).qualityNote).toBe(QUALITY_SLOW_NOTE);
    }
    // sans vérification : l'action sur la source est figée et la raison est affichée
    {
      const m = buildVerifyMenu({ ...base, enabled: false, sourceAction: "move" });
      expect(m.sourceDisabled).toBe(true);
      expect(m.sourceLine).toBe(SOURCE_NEEDS_VERIFY_LINE);
    }
    // déplacement : le dossier effectif est rappelé (défaut si le champ est vide ou blanc)
    {
      expect(buildVerifyMenu({ ...base, sourceAction: "move" }).sourceLine).toBe("Dossier : _originals");
      expect(buildVerifyMenu({ ...base, sourceAction: "move", sourceMoveDir: "  " }).sourceLine).toBe("Dossier : _originals");
      expect(buildVerifyMenu({ ...base, sourceAction: "move", sourceMoveDir: "D:/old" }).sourceLine).toBe("Dossier : D:/old");
    }
    // conserver / corbeille avec vérification : aucune précision
    {
      expect(buildVerifyMenu({ ...base, sourceAction: "keep" }).sourceLine).toBeNull();
      expect(buildVerifyMenu({ ...base, sourceAction: "trash" }).sourceLine).toBeNull();
      expect(buildVerifyMenu(base).sourceDisabled).toBe(false);
    }
  });
});
