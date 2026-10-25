import { describe, it, expect } from "vitest";
import { SCHEMA_VERSION, checkExportFile, hasPlainToken, readUiData, mergePresets, sanitizeShortcutOverrides, filterExport, type SectionId } from "../prefs/configTransfer";

const IDS = new Set(["add-files", "scan-folder", "focus-search"]);
const NONE = { audioPresets: [], encodePresets: [] };

const v2 = (extra: Record<string, unknown> = {}) => ({
  schema_version: 2,
  exported_at: "2026-10-09T10:00:00Z",
  app_config: { ffmpeg_path: "C:/ff.exe", output_dir_presets: ["D:/out"], discord_bot_token: "" },
  encoding_prefs: { crf: 24, tag_order: ["title", "year"], lang_order: ["fre", "jpn"] },
  ...extra,
});

describe("checkExportFile", () => {
  it("accepte les schémas 1 et 2", () => {
    expect(checkExportFile(v2()).ok).toBe(true);
    expect(checkExportFile({ ...v2(), schema_version: 1 }).ok).toBe(true);
  });
  it("refuse un fichier étranger", () => {
    expect(checkExportFile({ foo: 1 }).ok).toBe(false);
    expect(checkExportFile(null).ok).toBe(false);
    expect(checkExportFile([]).ok).toBe(false);
  });
  it("refuse un schéma trop récent avec un message explicite", () => {
    const r = checkExportFile({ ...v2(), schema_version: SCHEMA_VERSION + 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/plus récente/);
  });
  it("refuse un schéma 0 ou non entier", () => {
    expect(checkExportFile({ ...v2(), schema_version: 0 }).ok).toBe(false);
    expect(checkExportFile({ ...v2(), schema_version: 1.5 }).ok).toBe(false);
  });
});

describe("hasPlainToken", () => {
  it("détecte un token en clair (ancien export)", () => {
    expect(hasPlainToken({ app_config: { discord_bot_token: "abc" } })).toBe(true);
    expect(hasPlainToken(v2())).toBe(false);
  });
});

describe("readUiData", () => {
  it("lit le bloc ui (v2) et les presets audio de encoding_prefs", () => {
    const d = readUiData(v2({
      encoding_prefs: { audio_presets: [{ id: "a", label: "A", rules: {} }] },
      ui: {
        encode_presets: [{ id: "e" }], builtin_hidden: ["x"], builtin_overrides: { balanced: {} },
        default_preset_id: "balanced", shortcuts: { "add-files": { key: "o" } },
        theme: { dark: true, accent: "#112233", bg: "#000000" }, appearance: { uiScale: 110 },
      },
    }));
    expect(d.audioPresets).toHaveLength(1);
    expect(d.encodePresets).toHaveLength(1);
    expect(d.defaultPresetId).toBe("balanced");
    expect(d.theme).toEqual({ dark: true, accent: "#112233", bg: "#000000" });
    expect(d.appearance).toEqual({ uiScale: 110 });
  });
  it("lit le format v1 (presets à la racine)", () => {
    const d = readUiData({
      ...v2({ schema_version: 1 }),
      audio_presets: [{ id: "a", label: "A", rules: {} }],
      encode_presets: [{ id: "e" }],
    });
    expect(d.audioPresets).toHaveLength(1);
    expect(d.encodePresets).toHaveLength(1);
    expect(d.shortcuts).toBeUndefined();
    expect(d.theme).toBeUndefined();
  });
});


describe("mergePresets", () => {
  const ex = [{ id: "1", label: "A", v: 1 }, { id: "2", label: "B", v: 1 }];
  let n = 0;
  const mk = () => `new${++n}`;

  it("rename : garde les deux, renomme le doublon, id unique", () => {
    const r = mergePresets(ex, [{ id: "1", label: "A", v: 2 }, { id: "3", label: "C", v: 2 }], "rename", mk);
    expect(r.result.map((p) => p.label)).toEqual(["A", "B", "A (2)", "C"]);
    expect(new Set(r.result.map((p) => p.id)).size).toBe(4);
    expect(r).toMatchObject({ added: 1, renamed: 1, overwritten: 0 });
  });
  it("overwrite : remplace le contenu et garde l'id existant", () => {
    const r = mergePresets(ex, [{ id: "zzz", label: "a", v: 2 }], "overwrite", mk);
    expect(r.result).toHaveLength(2);
    expect(r.result[0]).toMatchObject({ id: "1", label: "a", v: 2 });
    expect(r.overwritten).toBe(1);
  });
  it("replace : ne garde que l'import", () => {
    const r = mergePresets(ex, [{ id: "9", label: "X", v: 3 }], "replace", mk);
    expect(r.result).toEqual([{ id: "9", label: "X", v: 3 }]);
  });
});

describe("sanitizeShortcutOverrides", () => {
  it("tolère n'importe quoi", () => {
    expect(sanitizeShortcutOverrides(null, IDS)).toEqual({});
    expect(sanitizeShortcutOverrides([1], IDS)).toEqual({});
  });
});



describe("filterExport (export partiel)", () => {
  const full = (): Record<string, any> => v2({
    custom_groups: ["GRP"],
    custom_providers: ["PRV"],
    ui: { shortcuts: { "add-files": { key: "a" } }, hidden_columns: ["size"], active_preset_id: "p1" },
  });
  const keep = (...ids: SectionId[]): Set<SectionId> => new Set(ids);

  it("garde les chemins quand « paths » est coché, vide le token dans tous les cas", () => {
    const f = full();
    f.app_config.discord_bot_token = "secret";
    const out = filterExport(f, keep("paths"));
    expect(out.app_config.ffmpeg_path).toBe("C:/ff.exe");
    expect(out.app_config.discord_bot_token).toBe("");
  });

  it("retire le bloc detection (clé TMDB comprise) dans tous les cas", () => {
    const f = full();
    f.app_config.detection = { enabled: true, tmdb_api_key: "tmdb-secret", ttl_found_days: 90, ttl_miss_days: 7 };
    const out = filterExport(f, keep("paths", "discord"));
    expect(out.app_config.detection).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("tmdb-secret");
  });

});