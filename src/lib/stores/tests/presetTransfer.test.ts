import { describe, it, expect } from "vitest";
import {
  PRESET_FILE_FORMAT, PRESET_FILE_VERSION, buildPresetFile, findConflict, planPresetImport, presetFileName,
  readPresetFile, toExisting, uniqueLabel, type ExistingPreset,
} from "../prefs/presetTransfer";
import type { EncodePreset } from "../types";

const preset = (over: Partial<EncodePreset> = {}): EncodePreset => ({
  id: "enc_custom_1", label: "Anime 1080p", crf: 22, preset: "p5", videoMode: "encode",
  audioCodecRules: { __default__: { action: "copy", targetCodec: "aac" } }, audioBitrate: 192,
  spatialAq: true, temporalAq: true, aqStrength: 8, multipass: "disabled", ...over,
});

const ex = (id: string, label: string, builtin = false): ExistingPreset => ({ id, label, builtin });
let n = 0;
const makeId = () => `new_${n++}`;

describe("fichier de preset", () => {
  it("fichier de preset", () => {
    // buildPresetFile : format, version, type ; modifiedAt n'est pas exporté
    {
      const f = buildPresetFile(preset({ modifiedAt: 123 }), new Date("2026-10-25T10:00:00Z"));
      expect(f).toMatchObject({ format: PRESET_FILE_FORMAT, schema_version: PRESET_FILE_VERSION, kind: "encode", exported_at: "2026-10-25T10:00:00.000Z" });
      expect(f.preset).not.toHaveProperty("modifiedAt");
      expect(f.preset.label).toBe("Anime 1080p");
    }
    // aller-retour : ce qui est exporté est relu à l'identique
    {
      const original = preset({ icon: "film", description: "Pour les séries", container: "mkv" });
      const r = readPresetFile(JSON.parse(JSON.stringify(buildPresetFile(original))));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.preset).toEqual(original);
    }
    // un id intégré, vide ou réservé est remplacé par un id libre
    {
      for (const id of ["balanced", "", "custom"]) {
        const file = { ...buildPresetFile(preset()), preset: { ...preset(), id } };
        const r = readPresetFile(file, () => "enc_custom_fresh");
        expect(r.ok && r.preset.id, id).toBe("enc_custom_fresh");
      }
    }
    // refuse un fichier étranger, un export de configuration (message dédié), un schéma trop récent, un autre type
    {
      expect(readPresetFile(null)).toMatchObject({ ok: false });
      expect(readPresetFile([])).toMatchObject({ ok: false });
      expect(readPresetFile({ foo: 1 })).toMatchObject({ ok: false, error: expect.stringMatching(/pas un préréglage RencodeX/) });
      const cfg = readPresetFile({ schema_version: 2, app_config: {}, encoding_prefs: {} });
      expect(cfg).toMatchObject({ ok: false, error: expect.stringMatching(/configuration complète/) });
      const future = readPresetFile({ ...buildPresetFile(preset()), schema_version: PRESET_FILE_VERSION + 1 });
      expect(future).toMatchObject({ ok: false, error: expect.stringMatching(/plus récente/) });
      expect(readPresetFile({ ...buildPresetFile(preset()), schema_version: 0 })).toMatchObject({ ok: false });
      expect(readPresetFile({ ...buildPresetFile(preset()), kind: "audio" })).toMatchObject({ ok: false, error: expect.stringMatching(/autre type/) });
    }
    // refuse un préréglage sans nom ou sans réglages exploitables
    {
      const f = buildPresetFile(preset());
      expect(readPresetFile({ ...f, preset: { ...f.preset, label: "  " } })).toMatchObject({ ok: false });
      expect(readPresetFile({ ...f, preset: { ...f.preset, crf: "bas" } })).toMatchObject({ ok: false });
      expect(readPresetFile({ ...f, preset: null })).toMatchObject({ ok: false });
    }
    // valeurs hors plage ramenées, comme au chargement local
    {
      const f = buildPresetFile(preset());
      const r = readPresetFile({ ...f, preset: { ...f.preset, crf: 99 } });
      expect(r.ok && r.preset.crf).toBe(51);
    }
  });
});

describe("presetFileName", () => {
  it("presetFileName", () => {
    // sans accents ni caractères interdits sous Windows
    {
      expect(presetFileName("Équilibré")).toBe("rencodex-preset-equilibre.json");
      expect(presetFileName('Film: 4K/HDR <v2>?')).toBe("rencodex-preset-film-4k-hdr-v2.json");
    }
    // nom vide ou sans lettres : repli
    {
      expect(presetFileName("   ")).toBe("rencodex-preset-preset.json");
      expect(presetFileName("★★★")).toBe("rencodex-preset-preset.json");
    }
  });
});

describe("uniqueLabel", () => {
  it("uniqueLabel", () => {
    // libre : inchangé
    { expect(uniqueLabel("Anime", ["Film"])).toBe("Anime"); }
    // pris (casse et espaces ignorés) : « (2) », « (3) »…
    {
      expect(uniqueLabel("Anime", [" anime "])).toBe("Anime (2)");
      expect(uniqueLabel("Anime", ["Anime", "Anime (2)"])).toBe("Anime (3)");
      expect(uniqueLabel("Anime (2)", ["Anime", "Anime (2)"])).toBe("Anime (3)");
    }
    // le suffixe tient dans la limite de 40 caractères (sinon le stockage le couperait)
    {
      const long = "x".repeat(40);
      const out = uniqueLabel(long, [long]);
      expect(out.length).toBeLessThanOrEqual(40);
      expect(out.endsWith(" (2)")).toBe(true);
      expect(out).not.toBe(long);
    }
  });
});

describe("findConflict", () => {
  const list = [ex("balanced", "Équilibré", true), ex("enc_custom_9", "Film")];
  it("findConflict", () => {
    // aucun conflit
    { expect(findConflict(list, preset())).toEqual({ kind: "none" }); }
    // même nom, casse ignorée, y compris celui d'un préréglage intégré
    {
      expect(findConflict(list, preset({ label: " film " }))).toEqual({ kind: "name", with: list[1] });
      expect(findConflict(list, preset({ label: "équilibré" }))).toEqual({ kind: "name", with: list[0] });
    }
    // même id : prioritaire sur le nom
    {
      expect(findConflict(list, preset({ id: "enc_custom_9", label: "Film" }))).toEqual({ kind: "id", with: list[1] });
      expect(findConflict(list, preset({ id: "enc_custom_9", label: "Autre" }))).toEqual({ kind: "id", with: list[1] });
    }
  });
});

describe("planPresetImport", () => {
  const list = [ex("balanced", "Équilibré", true), ex("enc_custom_9", "Anime 1080p"), ex("enc_custom_7", "Film")];

  it("planPresetImport", () => {
    // sans conflit : ajouté tel quel, daté
    {
      const p = planPresetImport(list, preset({ id: "enc_custom_1", label: "Nouveau" }), "rename", makeId, 555);
      expect(p).toMatchObject({ action: "add", replaces: null, renamedFrom: null, fellBack: false });
      expect(p.preset).toMatchObject({ id: "enc_custom_1", label: "Nouveau", modifiedAt: 555 });
    }
    // rename : doublon de nom ajouté sous un nom libre, l'existant reste
    {
      const p = planPresetImport(list, preset({ id: "enc_custom_1", label: "Anime 1080p" }), "rename", makeId);
      expect(p).toMatchObject({ action: "add", replaces: null, renamedFrom: "Anime 1080p", fellBack: false });
      expect(p.preset.label).toBe("Anime 1080p (2)");
      expect(p.preset.id).toBe("enc_custom_1");
    }
    // rename : id déjà pris (nom différent) → id libre, nom conservé
    {
      const p = planPresetImport(list, preset({ id: "enc_custom_9", label: "Version 2" }), "rename", () => "enc_custom_fresh");
      expect(p.action).toBe("add");
      expect(p.preset).toMatchObject({ id: "enc_custom_fresh", label: "Version 2" });
      expect(p.renamedFrom).toBeNull();
    }
    // overwrite : remplace en gardant l'id de l'existant (actif / défaut / fichiers restent valides)
    {
      const p = planPresetImport(list, preset({ id: "enc_custom_1", label: "anime 1080p", crf: 18 }), "overwrite", makeId, 777);
      expect(p).toMatchObject({ action: "overwrite", replaces: list[1], fellBack: false });
      expect(p.preset).toMatchObject({ id: "enc_custom_9", label: "anime 1080p", crf: 18, modifiedAt: 777 });
    }
    // overwrite par id, nom du fichier pris par un AUTRE preset : pas de doublon de nom
    {
      const p = planPresetImport(list, preset({ id: "enc_custom_9", label: "Film" }), "overwrite", makeId);
      expect(p.action).toBe("overwrite");
      expect(p.replaces?.id).toBe("enc_custom_9");
      expect(p.preset.label).toBe("Film (2)");
      expect(p.renamedFrom).toBe("Film");
    }
    // overwrite sur un préréglage intégré : impossible, repli sur « conserver les deux »
    {
      const p = planPresetImport(list, preset({ id: "enc_custom_1", label: "Équilibré" }), "overwrite", makeId);
      expect(p).toMatchObject({ action: "add", replaces: null, fellBack: true });
      expect(p.preset.label).toBe("Équilibré (2)");
    }
    // toExisting : repère les préréglages intégrés par leur id
    {
      expect(toExisting([{ id: "balanced", label: "Équilibré" }, { id: "enc_custom_1", label: "X" }]).map((e) => e.builtin)).toEqual([true, false]);
    }
  });
});
