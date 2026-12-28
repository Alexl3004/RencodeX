import { describe, expect, it } from "vitest";
import type { EncodePreset } from "#lib/stores/types";
import { BUILTIN_PRESETS } from "#lib/stores/prefs/builtinPresets";
import { buildLibrary, libraryDetail, libraryLine } from "#lib/stores/encoding/presetsListModel";

const builtin = BUILTIN_PRESETS[0];
const custom = (label: string, over: Partial<EncodePreset> = {}): EncodePreset =>
  ({ ...builtin, id: `enc_custom_${1700000000000 + label.length}`, label, description: undefined, ...over }) as EncodePreset;

describe("bibliothèque de presets", () => {
  it("bibliothèque de presets", () => {
    // range tous les presets en deux groupes triés par nom, intégrés intacts compris
    {
      const lib = buildLibrary({ presets: [builtin, custom("Zeta"), custom("Alpha")], activeId: builtin.id, defaultId: builtin.id });
      expect(lib.custom.map((r) => r.preset.label)).toEqual(["Alpha", "Zeta"]);
      expect(lib.builtin).toHaveLength(1);
      expect(lib.builtin[0]).toMatchObject({ origin: "builtin", modified: false, active: true, isDefault: true });
    }
    // marque un intégré modifié
    {
      const changed = { ...builtin, crf: builtin.crf + 3 };
      expect(buildLibrary({ presets: [changed], activeId: null, defaultId: "x" }).builtin[0].modified).toBe(true);
    }
    // filtre sur le nom, sans casse ni accents
    {
      const lib = buildLibrary({ presets: [custom("Série animée"), custom("Film")], activeId: null, defaultId: "x", filter: "SERIE" });
      expect(lib.custom.map((r) => r.preset.label)).toEqual(["Série animée"]);
    }
    // résume un preset en une ligne
    {
      expect(libraryLine({ ...builtin, videoMode: "encode", videoCodec: "hevc", crf: 24 } as EncodePreset)).toBe("Haute qualité · H.265 · CQ 24");
      expect(libraryDetail({ ...builtin, videoMode: "encode", videoCodec: "hevc", crf: 24 } as EncodePreset)).toMatch(/^Haute qualité · H\.265 · CQ 24 · Audio /);
      expect(libraryLine({ ...builtin, videoMode: "copy" } as EncodePreset)).toMatch(/^Copie \(remux\)/);
    }
  });
});
