// Liste compacte des préréglages (lot 3) : logique pure (presetsListModel) + garde de forme sur les sources .svelte
// (les .svelte ne se chargent pas sous Vitest : même méthode que windowTabs.test.ts).
import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS } from "#lib/stores/prefs/builtinPresets";
import type { EncodePreset } from "#lib/stores/types";
import { WINDOW_TABS } from "#lib/ui/windowTabs";
import {
  buildModRows, idTimestamp, isBuiltinModified, presetDate, resolveCompare,
} from "#lib/stores/encoding/presetsListModel";

const raw = import.meta.glob<string>(["/src/ui/encoding/PresetsList.svelte", "/src/ui/encoding/PresetsTab.svelte"], { query: "?raw", import: "default", eager: true });
const source = (name: string) => raw[Object.keys(raw).find((k) => k.endsWith(name))!];

const custom = (id: string, label: string, over: Partial<EncodePreset> = {}): EncodePreset =>
  ({ ...BUILTIN_PRESETS[1], id, label, ...over });

describe("Onglets", () => {
  it("2 onglets : Modifications, Comparaison — pas d'onglet « Actuel »", () => {
    expect(WINDOW_TABS["encoding-presets"].map((t) => t.label)).toEqual(["Modifications", "Comparaison"]);
    expect(JSON.stringify(WINDOW_TABS["encoding-presets"])).not.toMatch(/Actuel/);
  });
});

describe("Onglet Modifications", () => {
  const base = { activeId: "balanced", defaultId: "balanced", sort: "name" as const };

  it("vide si aucun preset personnel et aucun intégré modifié", () => {
    expect(buildModRows({ ...base, presets: BUILTIN_PRESETS })).toEqual([]);
  });

  it("liste les presets personnels, jamais les intégrés intacts", () => {
    const rows = buildModRows({ ...base, presets: [...BUILTIN_PRESETS, custom("enc_custom_1", "Anime")] });
    expect(rows.map((r) => r.preset.id)).toEqual(["enc_custom_1"]);
    expect(rows[0].origin).toBe("custom");
  });

  it("liste un intégré dont un réglage, le nom ou l'icône a changé", () => {
    for (const patch of [{ crf: 19 }, { label: "Mon équilibré" }, { icon: "zap" }]) {
      const presets = BUILTIN_PRESETS.map((b) => (b.id === "quality" ? { ...b, ...patch } : b));
      const rows = buildModRows({ ...base, presets });
      expect(rows.map((r) => r.preset.id), JSON.stringify(patch)).toEqual(["quality"]);
      expect(rows[0].origin).toBe("builtin");
    }
  });

  it("un override identique à l'usine (ou limité à la date) ne compte pas comme modifié", () => {
    const b = BUILTIN_PRESETS[0];
    expect(isBuiltinModified({ ...b, modifiedAt: Date.now() })).toBe(false);
    expect(isBuiltinModified({ ...b, crf: b.crf + 1 })).toBe(true);
  });

  it("✓ : uniquement la ligne du preset actif ; null → aucune coche", () => {
    const presets = [...BUILTIN_PRESETS, custom("enc_custom_1", "A"), custom("enc_custom_2", "B")];
    const on = buildModRows({ ...base, presets, activeId: "enc_custom_2" });
    expect(on.filter((r) => r.active).map((r) => r.preset.id)).toEqual(["enc_custom_2"]);
    expect(buildModRows({ ...base, presets, activeId: null }).some((r) => r.active)).toBe(false);
    // actif = intégré intact (absent de la liste) : aucune coche, aucune erreur
    expect(buildModRows({ ...base, presets, activeId: "fast" }).some((r) => r.active)).toBe(false);
  });

  it("repère le preset par défaut et ses écarts avec lui", () => {
    const presets = [...BUILTIN_PRESETS, custom("enc_custom_1", "Plus net", { crf: 22 }), custom("enc_custom_2", "Pareil")];
    const rows = buildModRows({ ...base, presets });
    const net = rows.find((r) => r.preset.id === "enc_custom_1")!;
    const pareil = rows.find((r) => r.preset.id === "enc_custom_2")!;
    expect(net.diffs).toContain("Qualité (CRF)");
    expect(pareil.diffs).toEqual([]);
    const asDefault = buildModRows({ ...base, presets, defaultId: "enc_custom_1" });
    expect(asDefault.find((r) => r.preset.id === "enc_custom_1")).toMatchObject({ isDefault: true, diffs: [] });
  });

  it("tri par nom (insensible à la casse/accents) et par date (récent d'abord, sans date en dernier)", () => {
    const presets = [
      custom("enc_custom_1000000000000", "zèbre"),
      custom("enc_custom_3", "Alpha", { modifiedAt: 3_000_000_000_000 }),
      custom("imported", "Beta"),
      custom("enc_custom_2", "Charlie", { modifiedAt: 2_000_000_000_000 }),
    ];
    expect(buildModRows({ ...base, presets, sort: "name" }).map((r) => r.preset.label)).toEqual(["Alpha", "Beta", "Charlie", "zèbre"]);
    expect(buildModRows({ ...base, presets, sort: "date" }).map((r) => r.preset.label)).toEqual(["Alpha", "Charlie", "zèbre", "Beta"]);
  });

  it("date : modifiedAt, sinon horodatage de l'id", () => {
    expect(idTimestamp("enc_custom_1700000000000")).toBe(1700000000000);
    expect(idTimestamp("fast")).toBeNull();
    expect(presetDate(custom("enc_custom_1700000000000", "x"))).toBe(1700000000000);
    expect(presetDate(custom("enc_custom_1700000000000", "x", { modifiedAt: 5 }))).toBe(5);
    expect(presetDate(custom("imported", "x"))).toBeNull();
  });
});

describe("Onglet Comparaison", () => {
  const presets = [...BUILTIN_PRESETS, custom("enc_custom_1", "Perso")];

  it("A = preset actif, B = premier autre", () => {
    expect(resolveCompare(presets, null, null, "quality")).toEqual({ a: "quality", b: "fast" });
    expect(resolveCompare(presets, null, null, "fast")).toEqual({ a: "fast", b: "balanced" });
  });
  it("sans preset actif : A = premier, B = suivant", () => {
    expect(resolveCompare(presets, null, null, null)).toEqual({ a: "fast", b: "balanced" });
  });
  it("respecte le choix de l'utilisateur ; B ≠ A garanti ; choix périmé ignoré", () => {
    expect(resolveCompare(presets, "archive", "enc_custom_1", "fast")).toEqual({ a: "archive", b: "enc_custom_1" });
    expect(resolveCompare(presets, "archive", "archive", "fast").b).not.toBe("archive");
    expect(resolveCompare(presets, "supprimé", "disparu", "quality")).toEqual({ a: "quality", b: "fast" });
  });
  it("moins de deux presets : B nul, pas d'exception", () => {
    expect(resolveCompare([presets[0]], null, null, null)).toEqual({ a: "fast", b: null });
    expect(resolveCompare([], null, null, null)).toEqual({ a: null, b: null });
  });
});

describe("Garde de forme des sources", () => {
  it("PresetsList : coche, message vide, menu contextuel, actions globales", () => {
    const s = source("PresetsList.svelte");
    expect(s).toContain("Aucun preset modifié");
    expect(s).toContain("Créer un preset…");
    expect(s).toContain("Réinitialiser les presets intégrés");
    for (const a of ["Modifier", "Dupliquer", "Définir par défaut", "Supprimer"]) expect(s).toContain(a);
    expect(s).toContain("oncontextmenu");
    expect(s).toContain("ondblclick");
    expect(s).toMatch(/aria-current/);
  });
  it("l'éditeur n'est pas dans la liste ; la liste n'a pas d'onglet « Actuel »", () => {
    const list = source("PresetsList.svelte");
    expect(list).not.toMatch(/PresetWizard|PresetContainer|PresetTracks|PresetSubtitles/);
    expect(source("PresetsTab.svelte")).not.toContain("<PresetsList");   // la liste a sa propre fenêtre
    expect(source("PresetsTab.svelte")).not.toMatch(/Réglages actuels/);
  });
});
