import { describe, it, expect } from "vitest";
import {
  SCHEMA_VERSION, checkExportFile, hasPlainToken, readUiData, mergePresets, sanitizeShortcutOverrides, filterExport,
  libraryCustomTypesOf, withLibraryCustomTypes, buildSectionPreviews, type SectionId,
} from "../prefs/configTransfer";
import { createLibraryCustomType, defaultLibrarySortConfig, migrateLibrarySortConfig } from "../encoding/librarySort";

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
  it("checkExportFile", () => {
    // accepte les schémas 1 et 2
    {
      expect(checkExportFile(v2()).ok).toBe(true);
      expect(checkExportFile({ ...v2(), schema_version: 1 }).ok).toBe(true);
    }
    // refuse un fichier étranger
    {
      expect(checkExportFile({ foo: 1 }).ok).toBe(false);
      expect(checkExportFile(null).ok).toBe(false);
      expect(checkExportFile([]).ok).toBe(false);
    }
    // refuse un schéma trop récent avec un message explicite
    {
      const r = checkExportFile({ ...v2(), schema_version: SCHEMA_VERSION + 1 });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/plus récente/);
    }
    // refuse un schéma 0 ou non entier
    {
      expect(checkExportFile({ ...v2(), schema_version: 0 }).ok).toBe(false);
      expect(checkExportFile({ ...v2(), schema_version: 1.5 }).ok).toBe(false);
    }
  });
});

describe("hasPlainToken", () => {
  it("détecte un token en clair (ancien export)", () => {
    expect(hasPlainToken({ app_config: { discord_bot_token: "abc" } })).toBe(true);
    expect(hasPlainToken(v2())).toBe(false);
  });
});

describe("readUiData", () => {
  it("readUiData", () => {
    // lit le bloc ui (v2) et les presets audio de encoding_prefs
    {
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
    }
    // lit le format v1 (presets à la racine)
    {
      const d = readUiData({
        ...v2({ schema_version: 1 }),
        audio_presets: [{ id: "a", label: "A", rules: {} }],
        encode_presets: [{ id: "e" }],
      });
      expect(d.audioPresets).toHaveLength(1);
      expect(d.encodePresets).toHaveLength(1);
      expect(d.shortcuts).toBeUndefined();
      expect(d.theme).toBeUndefined();
    }
  });
});


describe("mergePresets", () => {
  const ex = [{ id: "1", label: "A", v: 1 }, { id: "2", label: "B", v: 1 }];
  let n = 0;
  const mk = () => `new${++n}`;

  it("mergePresets", () => {
    // rename : garde les deux, renomme le doublon, id unique
    {
      const r = mergePresets(ex, [{ id: "1", label: "A", v: 2 }, { id: "3", label: "C", v: 2 }], "rename", mk);
      expect(r.result.map((p) => p.label)).toEqual(["A", "B", "A (2)", "C"]);
      expect(new Set(r.result.map((p) => p.id)).size).toBe(4);
      expect(r).toMatchObject({ added: 1, renamed: 1, overwritten: 0 });
    }
    // overwrite : remplace le contenu et garde l'id existant
    {
      const r = mergePresets(ex, [{ id: "zzz", label: "a", v: 2 }], "overwrite", mk);
      expect(r.result).toHaveLength(2);
      expect(r.result[0]).toMatchObject({ id: "1", label: "a", v: 2 });
      expect(r.overwritten).toBe(1);
    }
    // replace : ne garde que l'import
    {
      const r = mergePresets(ex, [{ id: "9", label: "X", v: 3 }], "replace", mk);
      expect(r.result).toEqual([{ id: "9", label: "X", v: 3 }]);
    }
  });

  it("ignore un preset identique (restauration d'une sauvegarde) au lieu de le dupliquer", () => {
    type P = { id: string; label: string; v: number; modifiedAt?: number; opt?: string };
    const cur: P[] = [{ id: "1", label: "A", v: 1, modifiedAt: 10 }, { id: "2", label: "B", v: 1, opt: undefined }];
    // même contenu ; id, date de modification, casse du nom, ordre des clés et champs undefined ignorés
    const backup: P[] = [{ v: 1, label: "a", id: "1", modifiedAt: 99 }, { id: "other", label: "B", v: 1 }];
    for (const strategy of ["rename", "overwrite"] as const) {
      const r = mergePresets(cur, backup, strategy, mk);
      expect(r.result).toEqual(cur);
      expect(r).toMatchObject({ added: 0, overwritten: 0, renamed: 0, unchanged: 2 });
    }
    // contenu différent : toujours conservé en double (« A (2) »)
    const r = mergePresets(cur, [{ id: "1", label: "A", v: 2 }], "rename", mk);
    expect(r.result.map((p) => p.label)).toEqual(["A", "B", "A (2)"]);
    expect(r).toMatchObject({ renamed: 1, unchanged: 0 });
    // deux fois le même preset dans le fichier : un seul ajouté
    const twice = mergePresets([], [{ id: "x", label: "X", v: 1 }, { id: "y", label: "X", v: 1 }], "rename", mk);
    expect(twice).toMatchObject({ added: 1, unchanged: 1 });
    // les objets imbriqués comptent (règles, langues…)
    const nested = mergePresets([{ id: "1", label: "A", r: { a: 1, b: [1] } }], [{ id: "1", label: "A", r: { b: [1], a: 1 } }], "rename", mk);
    expect(nested.unchanged).toBe(1);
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

  it("filterExport (export partiel)", () => {
    // garde les chemins quand « paths » est coché, vide le token dans tous les cas
    {
      const f = full();
      f.app_config.discord_bot_token = "secret";
      const out = filterExport(f, keep("paths"));
      expect(out.app_config.ffmpeg_path).toBe("C:/ff.exe");
      expect(out.app_config.discord_bot_token).toBe("");
    }
    // retire le bloc detection (clé TMDB comprise) dans tous les cas
    {
      const f = full();
      f.app_config.detection = { enabled: true, tmdb_api_key: "tmdb-secret", ttl_found_days: 90, ttl_miss_days: 7 };
      const out = filterExport(f, keep("paths", "discord"));
      expect(out.app_config.detection).toBeUndefined();
      expect(JSON.stringify(out)).not.toContain("tmdb-secret");
    }
  });

});
describe("types de contenu personnalisés (tri en bibliothèque) : compat export / sauvegarde", () => {
  const docs = () => ({ ...createLibraryCustomType("Documentaire"), rules: [{ field: "path" as const, op: "contains" as const, value: "Docs" }] });
  const withLs = (library_sort: unknown) => v2({ encoding_prefs: { crf: 24, library_sort } });

  it("types de contenu personnalisés (tri en bibliothèque) : compat export / sauvegarde", () => {
    // le schéma ne change pas : une version d'avant accepte toujours l'export
    {
      expect(SCHEMA_VERSION).toBe(2);
      expect(checkExportFile(withLs({ custom_types: [docs()] })).ok).toBe(true);
    }
    // ascendante : un export d'avant (sans `custom_types`, ou sans `library_sort`) se lit comme « aucun type »
    {
      expect(libraryCustomTypesOf(v2())).toEqual([]);
      expect(libraryCustomTypesOf(withLs({ enabled: true, root: "D:\\Biblio" }))).toEqual([]);
      expect(libraryCustomTypesOf(withLs(null))).toEqual([]);
      expect(libraryCustomTypesOf(withLs({ custom_types: "x" }))).toEqual([]);
      // et la config de bibliothèque d'un tel export se charge sans perte
      const old = { enabled: true, root: "D:\\Biblio", no_season: "skip" };
      expect(migrateLibrarySortConfig((v2({ encoding_prefs: { library_sort: old } }) as any).encoding_prefs.library_sort))
        .toEqual({ ...defaultLibrarySortConfig(), ...old });
    }
    // descendante : sans type personnalisé, l'export est rendu tel quel (aucune clé ajoutée, octet pour octet)
    {
      for (const ls of [undefined, { enabled: false, root: "" }]) {
        const exported = v2({ encoding_prefs: { crf: 24, library_sort: ls } });
        const before = JSON.stringify(exported);
        expect(JSON.stringify(withLibraryCustomTypes(exported, []))).toBe(before);
      }
      const noPrefs: Record<string, any> = { schema_version: 2 };
      expect(withLibraryCustomTypes(noPrefs, [])).toEqual({ schema_version: 2 });
    }
    // avec des types : ajoutés dans `encoding_prefs.library_sort.custom_types`, le reste du fichier intact, relus à l'identique
    {
      const types = [docs(), createLibraryCustomType("Sport", "by_title")];
      const exported = v2({ encoding_prefs: { crf: 24, library_sort: { enabled: true, root: "D:\\Biblio" } } });
      const out = withLibraryCustomTypes(exported, types) as any;
      expect(out.encoding_prefs.crf).toBe(24);
      expect(out.encoding_prefs.library_sort).toMatchObject({ enabled: true, root: "D:\\Biblio" });
      const back = libraryCustomTypesOf(JSON.parse(JSON.stringify(out)));
      expect(back).toEqual(types);
      expect(checkExportFile(out).ok).toBe(true);
    }
    // crée `library_sort` / `encoding_prefs` s'ils manquent
    {
      const out = withLibraryCustomTypes({ schema_version: 2 }, [docs()]) as any;
      expect(out.encoding_prefs.library_sort.custom_types).toHaveLength(1);
    }
    // un fichier modifié à la main est assaini à la lecture (doublons, noms vides)
    {
      const t = docs();
      const got = libraryCustomTypesOf(withLs({ custom_types: [t, { ...t, id: "ct_other00001", name: t.name.toUpperCase() }, { ...t, name: "" }] }));
      expect(got).toEqual([t]);
    }
    // filterExport conserve les types dans le fichier (ils suivent la section « Réglages d'encodage & nommage »)
    {
      const full = withLibraryCustomTypes(v2(), [docs()]);
      const out = filterExport(full, new Set<SectionId>(["audio_presets"]));
      expect(libraryCustomTypesOf(out)).toHaveLength(1); // ignorés à l'import tant que la section est décochée (exported_sections)
      expect(out.exported_sections).toEqual(["audio_presets"]);
    }
    // l'aperçu d'import mentionne les types personnalisés, et seulement s'il y en a
    {
      const cur = { audioPresets: [], encodePresets: [] } as any;
      const summary = (parsed: any) => buildSectionPreviews(parsed, cur, IDS).find((p) => p.id === "naming_encoding")!.summary;
      expect(summary(v2())).not.toMatch(/type/);
      expect(summary(withLibraryCustomTypes(v2(), [docs()]))).toMatch(/1 type de contenu personnalisé/);
      expect(summary(withLibraryCustomTypes(v2(), [docs(), createLibraryCustomType("Sport")]))).toMatch(/2 types de contenu personnalisés/);
    }
  });
});

describe("readUiData : anciens exports avec colonnes", () => {
  it("ignore hidden_columns sans erreur et ne garde que le tri de table_view", () => {
    const ui = readUiData({ ui: { hidden_columns: ["size", "zzz"], table_view: { colWidths: { name: 30 }, sort: { key: "size", dir: "desc" } } } });
    expect(ui).not.toHaveProperty("hiddenColumns");
    expect(ui.tableView?.sort).toEqual({ key: "size", dir: "desc" });
  });
});
