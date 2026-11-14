import { describe, expect, it } from "vitest";
import { presetOriginLabel, previewAssignments, type PreviewFile } from "../autoPreview";
import type { AutoPresetRule } from "../autoPreset";

const hevc1080: PreviewFile = {
  path: "a.mkv", filename: "a.mkv",
  streams: [{ index: 0, codec_type: "video", codec_name: "hevc", language: "", width: 1920, height: 1080 }],
};
const h264720: PreviewFile = {
  path: "b.mkv", filename: "b.mkv",
  streams: [{ index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1280, height: 720 }],
};
const rules: AutoPresetRule[] = [
  { id: "r1", enabled: true, conditions: [{ kind: "codec", value: "hevc" }], presetId: "remux" },
  { id: "r2", enabled: true, conditions: [{ kind: "resolution", value: "720p" }], presetId: "light" },
];
const presets = [{ id: "remux" }, { id: "light" }];
const key = () => null;

describe("aperçu de l'attribution automatique", () => {
  it("aperçu de l'attribution automatique", () => {
    // donne la règle gagnante de chaque fichier
    {
      const out = previewAssignments([hevc1080, h264720], rules, presets, key, true);
      expect(out.map((o) => o.outcome)).toEqual([
        { kind: "rule", ruleIndex: 0, presetId: "remux" },
        { kind: "rule", ruleIndex: 1, presetId: "light" },
      ]);
    }
    // règle désactivée ou préréglage disparu : ignorée
    {
      const out = previewAssignments([hevc1080], [{ ...rules[0], enabled: false }, { ...rules[0], id: "r3", presetId: "gone" }], presets, key, true);
      expect(out[0].outcome).toEqual({ kind: "fallback" });
    }
    // règles coupées : tout suit le préréglage global ; un choix manuel est conservé
    {
      const manual = { ...h264720, preset_id: "light", preset_auto: false };
      const out = previewAssignments([hevc1080, manual], rules, presets, key, false);
      expect(out.map((o) => o.outcome.kind)).toEqual(["fallback", "manual"]);
    }
  });
});

describe("« Sinon » et origine du préréglage", () => {
  const other: PreviewFile = { path: "c.avi", filename: "c.avi", streams: [{ index: 0, codec_type: "video", codec_name: "mpeg4", language: "", width: 640, height: 360 }] };
  it("« Sinon » porte son préréglage s'il existe", () => {
    expect(previewAssignments([other], rules, presets, key, true, "light")[0].outcome).toEqual({ kind: "fallback", presetId: "light" });
    expect(previewAssignments([other], rules, presets, key, true, "disparu")[0].outcome).toEqual({ kind: "fallback" });
  });
  it("dit d'où vient le préréglage d'un fichier", () => {
    expect(presetOriginLabel(hevc1080, false, rules, presets, key)).toBe("Global");
    expect(presetOriginLabel({ ...hevc1080, preset_id: "light" }, true, rules, presets, key)).toBe("Choisi à la main");
    expect(presetOriginLabel({ ...hevc1080, preset_id: "remux", preset_auto: true }, true, rules, presets, key)).toBe("Règle 1");
    expect(presetOriginLabel({ ...other, preset_id: "light", preset_auto: true }, true, rules, presets, key, "light")).toBe("Sinon");
  });
});
