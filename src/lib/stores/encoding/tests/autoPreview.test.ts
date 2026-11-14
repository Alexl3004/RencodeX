import { describe, expect, it } from "vitest";
import { previewAssignments, type PreviewFile } from "../autoPreview";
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
