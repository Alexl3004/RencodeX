import { describe, it, expect } from "vitest";
import { buildPresetImportModel, presetSummary } from "../prefs/presetImportModel";
import { BUILTIN_PRESETS } from "../prefs/builtinPresets";
import type { EncodePreset } from "../types";

const preset = (over: Partial<EncodePreset> = {}): EncodePreset => ({
  id: "enc_custom_1", label: "Anime 1080p", crf: 22, preset: "p5", videoMode: "encode",
  audioCodecRules: { __default__: { action: "copy", targetCodec: "aac" } }, audioBitrate: 192,
  spatialAq: true, temporalAq: true, aqStrength: 8, multipass: "disabled", ...over,
});

const MINE = preset({ id: "enc_custom_9", label: "Anime 1080p", crf: 24 });
const PRESETS: EncodePreset[] = [...BUILTIN_PRESETS, MINE];

describe("presetSummary", () => {
  it("presetSummary", () => {
    // réencodage : CRF, vitesse NVENC, codec, audio
    {
      expect(presetSummary(preset())).toBe("CRF 22 · P5 · H.265 · Audio copy");
      expect(presetSummary(preset({ videoCodec: "h264" }))).toContain("H.264");
    }
    // vidéo copiée : pas de CRF
    {
      expect(presetSummary(preset({ videoMode: "copy" }))).toBe("Vidéo copiée · Audio copy");
    }
  });
});

describe("buildPresetImportModel — sans conflit", () => {
  const m = buildPresetImportModel({ presets: PRESETS, incoming: preset({ id: "enc_custom_2", label: "Nouveau" }), sourceLine: "Exporté le 25/10/2026" }, "rename");
  it("annonce l'absence de conflit, sans choix ni différences", () => {
    expect(m.conflictText).toBeNull();
    expect(m.choices).toEqual([]);
    expect(m.diff).toBeNull();
    expect(m.noConflictText).toBe("Aucun conflit : le preset sera ajouté sous le nom « Nouveau ».");
    expect(m.confirmLabel).toBe("Importer");
    expect(m.sourceLine).toBe("Exporté le 25/10/2026");
  });
});

describe("buildPresetImportModel — conflit de nom avec un preset personnel", () => {
  const input = { presets: PRESETS, incoming: preset({ id: "enc_custom_1", label: "anime 1080p", crf: 18 }) };

  it("buildPresetImportModel — conflit de nom avec un preset personnel", () => {
    // « Conserver les deux » par défaut : nom final annoncé, aucun écart affiché
    {
      const m = buildPresetImportModel(input, "rename");
      expect(m.conflictText).toBe("Un preset de même nom existe déjà : votre preset « Anime 1080p ».");
      expect(m.choices.map((c) => [c.id, c.checked, c.disabled])).toEqual([["rename", true, false], ["overwrite", false, false]]);
      expect(m.choices[0].result).toBe("Importé sous le nom « anime 1080p (2) » ; « Anime 1080p » reste inchangé.");
      expect(m.diff).toBeNull();
      expect(m.confirmLabel).toBe("Importer les deux");
    }
    // « Remplacer » : annonce le remplacement et liste les réglages qui changent (actuel → importé)
    {
      const m = buildPresetImportModel(input, "overwrite");
      expect(m.choices.find((c) => c.id === "overwrite")).toMatchObject({ checked: true, disabled: false });
      expect(m.choices.find((c) => c.id === "overwrite")?.result).toMatch(/remplacé/);
      expect(m.diff?.targetLabel).toBe("Anime 1080p");
      const crf = m.diff?.rows.find((r) => /crf/i.test(r.label));
      expect(crf).toBeDefined();
      expect(crf!.diff).toBe(true);
      expect(m.diff!.rows.every((r) => r.diff)).toBe(true);
      expect(m.confirmLabel).toBe("Remplacer");
    }
    // réglages identiques : « Remplacer » n'affiche aucune ligne d'écart
    {
      const m = buildPresetImportModel({ presets: PRESETS, incoming: { ...MINE, id: "enc_custom_1" } }, "overwrite");
      expect(m.diff?.rows).toEqual([]);
    }
  });
});

describe("buildPresetImportModel — conflit avec un preset intégré", () => {
  const input = { presets: PRESETS, incoming: preset({ id: "enc_custom_1", label: "Équilibré" }) };

  it("« Remplacer » est grisé avec sa raison ; une demande « overwrite » retombe sur « Conserver les deux »", () => {
    const m = buildPresetImportModel(input, "overwrite");
    expect(m.conflictText).toBe("Un preset de même nom existe déjà : le preset intégré « Équilibré ».");
    const ow = m.choices.find((c) => c.id === "overwrite")!;
    expect(ow).toMatchObject({ disabled: true, checked: false });
    expect(ow.result).toMatch(/intégré/);
    expect(m.choices.find((c) => c.id === "rename")?.checked).toBe(true);
    expect(m.diff).toBeNull();
    expect(m.confirmLabel).toBe("Importer les deux");
  });
});

describe("buildPresetImportModel — même identifiant", () => {
  it("même id et même nom : « déjà présent » ; nom différent : « sous un autre nom »", () => {
    const same = buildPresetImportModel({ presets: PRESETS, incoming: { ...MINE } }, "rename");
    expect(same.conflictText).toBe("Ce preset est déjà présent : votre preset « Anime 1080p ».");
    const renamed = buildPresetImportModel({ presets: PRESETS, incoming: { ...MINE, label: "Autre nom" } }, "rename");
    expect(renamed.conflictText).toBe("Ce preset semble déjà présent sous un autre nom : votre preset « Anime 1080p ».");
  });
});
