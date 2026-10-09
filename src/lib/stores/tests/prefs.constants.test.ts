import { describe, it, expect } from "vitest";
import {
  AUDIO_RULES_COPY_ALL,
  AUDIO_RULES_SMART,
  AUDIO_RULES_REENCODE_ALL,
  BUILTIN_PRESETS,
  BUILTIN_AUDIO_PRESETS,
  DEFAULT_SUB_NONE,
} from "../prefs/prefs.store.svelte";

describe("AUDIO_RULES_*", () => {
  it("AUDIO_RULES_COPY_ALL copie tout par défaut", () => {
    expect(AUDIO_RULES_COPY_ALL.__default__).toEqual({ action: "copy", targetCodec: "aac" });
  });

  it("AUDIO_RULES_REENCODE_ALL réencode tous les codecs listés", () => {
    for (const rule of Object.values(AUDIO_RULES_REENCODE_ALL)) {
      expect(rule.action).toBe("reencode");
      expect(rule.targetCodec).toBe("aac");
    }
  });

  it("AUDIO_RULES_SMART copie les codecs natifs et réencode les lourds", () => {
    expect(AUDIO_RULES_SMART.aac.action).toBe("copy");
    expect(AUDIO_RULES_SMART.ac3.action).toBe("copy");
    expect(AUDIO_RULES_SMART.opus.action).toBe("copy");
    expect(AUDIO_RULES_SMART.dts.action).toBe("reencode");
    expect(AUDIO_RULES_SMART.truehd.action).toBe("reencode");
    expect(AUDIO_RULES_SMART.flac.action).toBe("reencode");
  });

  it("chaque règle non-copy a un targetCodec parmi les codecs audio valides", () => {
    const VALID = new Set(["aac", "ac3", "opus"]);
    for (const rules of [AUDIO_RULES_COPY_ALL, AUDIO_RULES_SMART, AUDIO_RULES_REENCODE_ALL]) {
      for (const rule of Object.values(rules)) {
        expect(VALID.has(rule.targetCodec)).toBe(true);
      }
    }
  });
});

describe("BUILTIN_PRESETS", () => {
  it("a des ids uniques", () => {
    const ids = BUILTIN_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("a un CRF valide (0-51) pour chaque préréglage", () => {
    for (const p of BUILTIN_PRESETS) {
      expect(p.crf).toBeGreaterThanOrEqual(0);
      expect(p.crf).toBeLessThanOrEqual(51);
    }
  });

  it("classe les préréglages par qualité croissante (CRF décroissant) dans l'ordre attendu", () => {
    // Rapide (30) → Équilibré (28) → Haute qualité (24) → Archive (20)
    const order = ["fast", "balanced", "quality", "archive"];
    const crfs = order.map((id) => BUILTIN_PRESETS.find((p) => p.id === id)!.crf);
    for (let i = 1; i < crfs.length; i++) {
      expect(crfs[i]).toBeLessThan(crfs[i - 1]);
    }
  });

  it("le préréglage 'archive' privilégie la copie sans perte de l'audio", () => {
    const archive = BUILTIN_PRESETS.find((p) => p.id === "archive")!;
    expect(archive.audioCodecRules).toBe(AUDIO_RULES_COPY_ALL);
  });

  it("aucun préréglage intégré n'impose de piste de sous-titres par défaut", () => {
    // Sinon appliquer un préréglage écraserait le choix de l'utilisateur.
    for (const p of BUILTIN_PRESETS) {
      expect(p.defaultSubLang).toBeUndefined();
    }
  });

  it("DEFAULT_SUB_NONE vaut '__none__' (valeur attendue par le backend Rust)", () => {
    expect(DEFAULT_SUB_NONE).toBe("__none__");
  });

  it("le préréglage 'remux_audio' copie la vidéo mais réencode l'audio", () => {
    const p = BUILTIN_PRESETS.find((x) => x.id === "remux_audio")!;
    expect(p.videoMode).toBe("copy");
    expect(p.audioCodecRules.__default__.action).toBe("reencode");
    expect(Object.values(p.audioCodecRules).every((r) => r.action === "reencode")).toBe(true);
  });

  it("chaque préréglage a un label non vide", () => {
    for (const p of BUILTIN_PRESETS) {
      expect(p.label.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("BUILTIN_AUDIO_PRESETS", () => {
  it("a des ids uniques", () => {
    const ids = BUILTIN_AUDIO_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("tous les préréglages intégrés sont marqués builtin", () => {
    for (const p of BUILTIN_AUDIO_PRESETS) {
      expect(p.builtin).toBe(true);
    }
  });

  it("chaque preset expose au moins une règle (__default__ ou un codec précis)", () => {
    for (const p of BUILTIN_AUDIO_PRESETS) {
      expect(Object.keys(p.rules).length).toBeGreaterThan(0);
    }
  });
});