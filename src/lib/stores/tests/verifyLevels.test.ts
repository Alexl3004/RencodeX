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
  ESSENTIAL_OVERRIDES, VERIFY_ROWS, countVerifyRows, matchVerifyLevel, verifyCards, verifyCountsLabel, verifyHeadlineOf,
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
  const after = (p: Partial<VerifyHeadlineInput>) => verifyHeadlineOf({ ...base, ...p }).after;

  it("sans vérification, l'original est conservé quel que soit le choix enregistré", () => {
    expect(after({ sourceAction: "trash" })).toBe("Rien n'est vérifié. L'original est conservé.");
    expect(after({ quality: "ssim" })).toBe("Seule la qualité est notée. L'original est conservé.");
  });
  it("dit le niveau, les contrôles en plus et le sort de l'original", () => {
    expect(after({ level: "complete" })).toBe("Vérification complète. L'original est conservé.");
    expect(after({ level: "essential", quality: "vmaf", sourceAction: "trash" })).toBe("Vérification essentielle et score de qualité. Si tout va bien, l'original va à la corbeille.");
    expect(after({ level: "custom", quality: "vmaf", audioCheck: true, sourceAction: "move" })).toBe("Vérification personnalisée, score de qualité et volume du son. Si tout va bien, l'original est déplacé dans « _originals ».");
  });
  it("annonce la suppression d'un résultat plus lourd", () => {
    expect(verifyHeadlineOf({ ...base, sizeGuard: "discard" }).problem).toContain("est supprimé");
    expect(verifyHeadlineOf(base).problem).not.toContain("plus lourd");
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
