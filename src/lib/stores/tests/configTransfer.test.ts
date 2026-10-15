import { describe, it, expect } from "vitest";
import {
  SCHEMA_VERSION, SECTIONS,
  checkExportFile, hasPlainToken, readUiData,
  uniqueName, countConflicts, mergePresets,
  sanitizeShortcutOverrides, buildSectionPreviews, defaultSelection,
  isBackendSection, filterExport, readExportedSections,
  type SectionId,
} from "../prefs/configTransfer";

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
  it("ignore un thème mal formé", () => {
    expect(readUiData(v2({ ui: { theme: { dark: true, accent: "red", bg: "#000000" } } })).theme).toBeUndefined();
  });
});

describe("uniqueName / countConflicts", () => {
  it("incrémente le suffixe, sans tenir compte de la casse", () => {
    expect(uniqueName("Rapide", ["rapide"])).toBe("Rapide (2)");
    expect(uniqueName("Rapide", ["Rapide", "Rapide (2)"])).toBe("Rapide (3)");
    expect(uniqueName("Rapide (2)", ["Rapide", "Rapide (2)"])).toBe("Rapide (3)");
    expect(uniqueName("Libre", ["Autre"])).toBe("Libre");
  });
  it("compte les conflits par id ou par nom", () => {
    const ex = [{ id: "1", label: "A" }, { id: "2", label: "B" }];
    const inc = [{ id: "1", label: "Z" }, { id: "9", label: "b" }, { id: "8", label: "N" }];
    expect(countConflicts(ex, inc)).toBe(2);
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
  it("sans conflit, ajoute simplement", () => {
    const r = mergePresets(ex, [{ id: "9", label: "X", v: 3 }], "rename", mk);
    expect(r).toMatchObject({ added: 1, renamed: 0, overwritten: 0 });
    expect(r.result).toHaveLength(3);
  });
  it("n'altère pas les tableaux d'entrée", () => {
    const copy = JSON.stringify(ex);
    mergePresets(ex, [{ id: "1", label: "A", v: 9 }], "overwrite", mk);
    expect(JSON.stringify(ex)).toBe(copy);
  });
});

describe("sanitizeShortcutOverrides", () => {
  it("ne garde que les ids connus et les bindings valides", () => {
    const out = sanitizeShortcutOverrides({
      "add-files": { ctrl: true, key: "P", junk: 1 },
      "inconnu": { key: "x" },
      "scan-folder": { key: "" },
      "focus-search": "oops",
    }, IDS);
    expect(out).toEqual({ "add-files": { ctrl: true, key: "p" } });
  });
  it("tolère n'importe quoi", () => {
    expect(sanitizeShortcutOverrides(null, IDS)).toEqual({});
    expect(sanitizeShortcutOverrides([1], IDS)).toEqual({});
  });
});

describe("buildSectionPreviews", () => {
  it("couvre toutes les sections, dans l'ordre déclaré", () => {
    const p = buildSectionPreviews(v2(), NONE, IDS);
    expect(p.map((x) => x.id)).toEqual(SECTIONS.map((s) => s.id));
  });

  it("un export v1 : sections récentes indisponibles, jamais cochées", () => {
    const p = buildSectionPreviews(v2({ schema_version: 1 }), NONE, IDS);
    const by = Object.fromEntries(p.map((x) => [x.id, x]));
    expect(by.shortcuts.available).toBe(false);
    expect(by.appearance.available).toBe(false);
    expect(by.audio_presets.available).toBe(false);
    expect(by.sources.available).toBe(false);
    expect(by.naming_encoding.available).toBe(true);
    const sel = defaultSelection(p);
    expect(sel.shortcuts).toBe(false);
    expect(sel.naming_encoding).toBe(true);
  });

  it("les chemins locaux sont décochés par défaut", () => {
    const sel = defaultSelection(buildSectionPreviews(v2(), NONE, IDS));
    expect(sel.paths).toBe(false);
    expect(sel.discord).toBe(true);
  });

  it("résume les presets, conflits et raccourcis modifiés", () => {
    const parsed = v2({
      encoding_prefs: { audio_presets: [{ id: "a", label: "Stéréo", rules: {} }, { id: "b", label: "5.1", rules: {} }] },
      ui: { shortcuts: { "add-files": { key: "p" }, "scan-folder": { key: "q" }, "bogus": { key: "z" } } },
    });
    const p = Object.fromEntries(
      buildSectionPreviews(parsed, { audioPresets: [{ id: "x", label: "stéréo" }], encodePresets: [] }, IDS)
        .map((x) => [x.id, x]),
    );
    expect(p.audio_presets.summary).toBe("2 presets (1 conflit de nom)");
    expect(p.shortcuts.summary).toBe("2 raccourcis modifiés");
  });

  it("classe correctement sections backend / frontend", () => {
    expect(isBackendSection("paths")).toBe(true);
    expect(isBackendSection("audio_presets")).toBe(false);
    expect(isBackendSection("shortcuts")).toBe(false);
    expect(SECTIONS.filter((s) => isBackendSection(s.id))).toHaveLength(9);
  });
});

describe("espace de travail (extraction, colonnes, barre latérale, préréglage actif)", () => {
  const ui = {
    extraction: { existsPolicy: "number", includeTitle: true, includeUnd: false, imageMode: "copy" },
    hidden_columns: ["size", "bogus", "size", "time"],
    table_view: { sort: { key: "size", dir: "desc" }, colWidths: { name: 45, size: "x" } },
    sidebar_collapsed: true,
    active_preset_id: "balanced",
  };

  it("readUiData normalise les champs", () => {
    const d = readUiData(v2({ ui }));
    expect(d.extraction).toEqual({ existsPolicy: "number", includeTitle: true, includeUnd: false, imageMode: "copy" });
    expect(d.hiddenColumns).toEqual(["size", "time"]);
    expect(d.sidebarCollapsed).toBe(true);
    expect(d.activePresetId).toBe("balanced");
  });

  it("readUiData lit le tri et les largeurs (valeurs invalides → défauts)", () => {
    const d = readUiData(v2({ ui }));
    expect(d.tableView?.sort).toEqual({ key: "size", dir: "desc" });
    expect(d.tableView?.colWidths.name).toBe(45);
    expect(d.tableView?.colWidths.size).toBe(8); // « x » invalide → défaut
    const bad = readUiData(v2({ ui: { table_view: { sort: { key: "bogus" }, colWidths: 3 } } }));
    expect(bad.tableView?.sort.key).toBeNull();
    expect(readUiData(v2({ ui: { table_view: "x" } })).tableView).toBeUndefined();
    expect(readUiData(v2()).tableView).toBeUndefined();
  });

  it("table_view dépend de la section workspace (export partiel)", () => {
    const full = v2({ ui });
    expect(filterExport(full, new Set<SectionId>(["workspace"])).ui.table_view).toBeDefined();
    expect(filterExport(full, new Set<SectionId>(["shortcuts"])).ui.table_view).toBeUndefined();
  });

  it("valeurs invalides → défauts ; \"custom\" → null ; absent → undefined", () => {
    const bad = readUiData(v2({ ui: { extraction: { existsPolicy: "x", imageMode: 3 }, active_preset_id: "custom", sidebar_collapsed: "oui" } }));
    expect(bad.extraction).toEqual({ existsPolicy: "skip", includeTitle: false, includeUnd: false, imageMode: "skip" });
    expect(bad.activePresetId).toBeNull();
    expect(bad.sidebarCollapsed).toBeUndefined();
    const none = readUiData(v2());
    expect(none.extraction).toBeUndefined();
    expect(none.hiddenColumns).toBeUndefined();
    expect(none.activePresetId).toBeUndefined();
  });

  it("la section workspace est indisponible pour un ancien fichier, disponible sinon", () => {
    const find = (parsed: Record<string, any>) => buildSectionPreviews(parsed, NONE, IDS).find((s) => s.id === "workspace")!;
    expect(find(v2()).available).toBe(false);
    const p = find(v2({ ui }));
    expect(p.available).toBe(true);
    expect(p.summary).toContain("options d'extraction");
    expect(p.summary).toContain("2 colonnes masquées");
    expect(p.summary).toContain("tableau trié (size, décroissant) et largeurs");
    expect(p.summary).toContain("barre latérale réduite");
  });

  it("le préréglage actif est signalé dans la section encodage", () => {
    const s = buildSectionPreviews(v2({ ui }), NONE, IDS).find((x) => x.id === "naming_encoding")!;
    expect(s.summary).toContain("préréglage actif inclus");
  });
});


describe("filterExport (export partiel)", () => {
  const full = (): Record<string, any> => v2({
    custom_groups: ["GRP"],
    custom_providers: ["PRV"],
    ui: { shortcuts: { "add-files": { key: "a" } }, hidden_columns: ["size"], active_preset_id: "p1" },
  });
  const keep = (...ids: SectionId[]): Set<SectionId> => new Set(ids);

  it("retire les sections non cochées et note les sections retenues", () => {
    const out = filterExport(full(), keep("groups", "naming_encoding"));
    expect(out.custom_groups).toEqual(["GRP"]);
    expect("custom_providers" in out).toBe(false);
    expect("shortcuts" in out.ui).toBe(false);
    expect("hidden_columns" in out.ui).toBe(false);
    expect("ffmpeg_path" in out.app_config).toBe(false);
    expect(out.ui.active_preset_id).toBe("p1");
    expect(out.exported_sections).toEqual(["naming_encoding", "groups"]);
  });

  it("reste un export valide et ne modifie pas l'original", () => {
    const f = full();
    const out = filterExport(f, keep());
    expect(checkExportFile(out).ok).toBe(true);
    expect(f.custom_groups).toEqual(["GRP"]);
  });

  it("garde les chemins quand « paths » est coché, vide le token dans tous les cas", () => {
    const f = full();
    f.app_config.discord_bot_token = "secret";
    const out = filterExport(f, keep("paths"));
    expect(out.app_config.ffmpeg_path).toBe("C:/ff.exe");
    expect(out.app_config.discord_bot_token).toBe("");
  });

  it("grise à l'import les sections non exportées", () => {
    const out = filterExport(full(), keep("groups"));
    const previews = buildSectionPreviews(out, NONE, IDS);
    const by = (id: string) => previews.find((p) => p.id === id)!;
    expect(by("groups").available).toBe(true);
    expect(by("naming_encoding").available).toBe(false);
    expect(by("paths").available).toBe(false);
    expect(readExportedSections(out)?.has("groups")).toBe(true);
  });

  it("un export complet sans exported_sections reste intégralement disponible", () => {
    expect(readExportedSections(full())).toBeNull();
    const previews = buildSectionPreviews(full(), NONE, IDS);
    expect(previews.find((p) => p.id === "naming_encoding")!.available).toBe(true);
  });
});