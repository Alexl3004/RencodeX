import { beforeEach, describe, expect, it, vi } from "vitest";

const enc = vi.hoisted(() => ({
  verifyEnabled: false,
  verifyCheckOverrides: {} as Record<string, string>,
  setVerifyEnabled(v: boolean) { this.verifyEnabled = v; },
  resetVerifyCheckOverrides() { this.verifyCheckOverrides = {}; },
  setVerifyCheckOverride(ids: readonly string[], mode: string | null) {
    const next = { ...this.verifyCheckOverrides };
    for (const id of ids) { if (mode === null) delete next[id]; else next[id] = mode; }
    this.verifyCheckOverrides = next;
  },
}));
vi.mock("#lib/stores/encoder.svelte", () => ({ encoder: enc }));

import {
  ESSENTIAL_OVERRIDES, VERIFY_ROWS, countVerifyRows, matchVerifyLevel, verifyCards, verifyCountsLabel, verifyHeadlineOf, verifyOutcomesOf,
  verifyLevelOf, verifyTrashCaution, type VerifyHeadlineInput,
} from "../encoding/verifyLevels";
import { VERIFY_CHECK_LABEL } from "../encoding/verify";
import { parseSavedChecks, verifyLevels } from "../app/verifyLevels.svelte";

const CUSTOM = { video_bitrate: "off", audio_default: "warning", sub_default: "warning" } as const;

describe("niveaux de vérification", () => {
  it("les 17 lignes couvrent tous les critères Rust, une seule fois (hors score de qualité, réglé à part)", () => {
    const ids = VERIFY_ROWS.flatMap((r) => r.ids);
    expect(VERIFY_ROWS).toHaveLength(17);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids, "quality"].sort()).toEqual(Object.keys(VERIFY_CHECK_LABEL).sort());
  });

  it("Essentielle garde lecture, durée, pistes, synchro et volume du son", () => {
    for (const id of ["probe", "duration", "video_tracks", "audio_tracks", "subtitle_tracks", "av_sync", "audio_levels"] as const) {
      expect(ESSENTIAL_OVERRIDES[id]).toBeUndefined();
    }
    expect(new Set(Object.values(ESSENTIAL_OVERRIDES))).toEqual(new Set(["off"]));
    expect(verifyCountsLabel(ESSENTIAL_OVERRIDES)).toBe("5 suivis, 12 ignorés");
  });

  it("reconnaît le niveau", () => {
    expect(verifyLevelOf(false, {})).toBe("none");
    expect(verifyLevelOf(true, {})).toBe("complete");
    expect(verifyLevelOf(true, { ...ESSENTIAL_OVERRIDES })).toBe("essential");
    expect(matchVerifyLevel(CUSTOM)).toBe("custom");
    expect(countVerifyRows(CUSTOM)).toEqual({ tracked: 16, ignored: 1, changed: 2 });
  });

  it("la carte Personnalisée n'existe que s'il y a des critères personnalisés", () => {
    expect(verifyCards(true, {}, null).map((c) => c.id)).toEqual(["none", "essential", "complete"]);
    const cards = verifyCards(false, {}, CUSTOM);
    expect(cards.at(-1)).toMatchObject({ id: "custom", checked: false, detail: "16 suivis, 1 ignoré, 2 réglages changés" });
    expect(cards.filter((c) => c.checked).map((c) => c.id)).toEqual(["none"]);
  });
});

describe("bandeau", () => {
  const base: VerifyHeadlineInput = { level: "none", quality: "none", audioCheck: false, sizeGuard: "off", sourceAction: "keep", moveDir: "_originals" };
  const head = (p: Partial<VerifyHeadlineInput>) => verifyHeadlineOf({ ...base, ...p });
  const then = (p: Partial<VerifyHeadlineInput>) => verifyOutcomesOf({ ...base, ...p });

  it("sans vérification, l'original est conservé quel que soit le choix enregistré", () => {
    expect(head({ sourceAction: "trash" })).toEqual({ title: "Les encodages ne sont pas vérifiés", detail: "L'original est toujours conservé" });
    expect(head({ quality: "ssim" }).title).toBe("Seulement : score de qualité");
    expect(then({ sourceAction: "trash" }).good).toContain("conservé");
  });
  it("dit le niveau, les contrôles en plus et le sort de l'original", () => {
    expect(head({ level: "complete" })).toEqual({ title: "Vérification complète après chaque encodage", detail: "L'original est toujours conservé" });
    expect(head({ level: "essential", quality: "vmaf", audioCheck: true, sourceAction: "trash" })).toEqual({
      title: "Vérification essentielle après chaque encodage, avec score de qualité et volume du son", detail: "L'original part à la Corbeille si tout va bien",
    });
    expect(head({ level: "custom", sourceAction: "move" }).detail).toContain(base.moveDir);
    expect(then({ level: "complete", sourceAction: "trash" }).problem).toContain("conservé");
  });
  it("annonce le sort d'un résultat plus lourd", () => {
    expect((["discard", "keep", "warn", "off"] as const).map((sizeGuard) => then({ sizeGuard }).heavier)).toEqual([
      "Supprimé, l'original est intact", "Remplacé par une copie de la vidéo d'origine", "Gardé et signalé", "Gardé, sans rien signaler",
    ]);
  });
  it("met en garde avant la corbeille seulement si des critères sont ignorés", () => {
    expect(verifyTrashCaution("essential", ESSENTIAL_OVERRIDES, "trash")).toContain("Complète");
    expect(verifyTrashCaution("custom", CUSTOM, "trash")).toContain("critère ignoré");
    expect(verifyTrashCaution("complete", {}, "trash")).toBeNull();
    expect(verifyTrashCaution("essential", ESSENTIAL_OVERRIDES, "move")).toBeNull();
  });
});

describe("choix d'un niveau", () => {
  beforeEach(() => { enc.verifyEnabled = false; enc.verifyCheckOverrides = {}; verifyLevels.savedCustom = null; });

  it("applique un niveau et active la vérification", () => {
    verifyLevels.pick("essential");
    expect(enc.verifyEnabled).toBe(true);
    expect(enc.verifyCheckOverrides).toEqual(ESSENTIAL_OVERRIDES);
    verifyLevels.pick("complete");
    expect(enc.verifyCheckOverrides).toEqual({});
  });
  it("met les critères personnalisés de côté et les rétablit à l'identique", () => {
    enc.verifyEnabled = true; enc.verifyCheckOverrides = { ...CUSTOM };
    verifyLevels.pick("essential");
    verifyLevels.pick("custom");
    expect(enc.verifyCheckOverrides).toEqual(CUSTOM);
  });
  it("Aucune ne touche pas aux critères", () => {
    enc.verifyEnabled = true; enc.verifyCheckOverrides = { ...CUSTOM };
    verifyLevels.pick("none");
    expect(enc.verifyEnabled).toBe(false);
    expect(enc.verifyCheckOverrides).toEqual(CUSTOM);
    verifyLevels.pick("custom");
    expect(enc.verifyEnabled).toBe(true);
  });
  it("tout remettre par défaut oublie les critères en cours, pas ceux mis de côté", () => {
    enc.verifyCheckOverrides = { ...ESSENTIAL_OVERRIDES }; verifyLevels.savedCustom = { ...CUSTOM };
    verifyLevels.reset();
    expect(verifyLevels.savedCustom).toEqual(CUSTOM);
    enc.verifyCheckOverrides = { ...CUSTOM };
    verifyLevels.reset();
    expect(verifyLevels.savedCustom).toBeNull();
    expect(enc.verifyCheckOverrides).toEqual({});
  });
  it("ignore une sauvegarde illisible ou identique à un niveau prêt", () => {
    expect(parseSavedChecks("{")).toBeNull();
    expect(parseSavedChecks("{}")).toBeNull();
    expect(parseSavedChecks(JSON.stringify(ESSENTIAL_OVERRIDES))).toBeNull();
    expect(parseSavedChecks(JSON.stringify(CUSTOM))).toEqual(CUSTOM);
  });
});
