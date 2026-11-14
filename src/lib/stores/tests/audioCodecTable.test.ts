// Tableau « Règles par codec source » (lot 1). Les .svelte ne se chargent pas sous Vitest : on teste le modèle pur
// (audioCodecTable.ts) et, en texte brut, le câblage des composants.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SRC, KNOWN_CODECS, activeAudioPresetId, anyReencode, applyAction, applyTarget, getRule, isTargetAvailable, rowView, rulesMatch,
  targetOptions, type AudioRule,
} from "../encoding/audioCodecTable";

const reenc = (targetCodec: AudioRule["targetCodec"]): AudioRule => ({ action: "reencode", targetCodec });
const copy = (targetCodec: AudioRule["targetCodec"]): AudioRule => ({ action: "copy", targetCodec });

describe("OPUS grisé (jamais supprimé) en MP4", () => {
  it("OPUS grisé (jamais supprimé) en MP4", () => {
    // les trois cibles restent listées dans les deux conteneurs
    {
      expect(targetOptions("mkv").map((o) => o.id)).toEqual(["aac", "ac3", "opus"]);
      expect(targetOptions("mp4").map((o) => o.id)).toEqual(["aac", "ac3", "opus"]);
    }
    // OPUS désactivé en MP4 uniquement
    {
      expect(targetOptions("mp4").find((o) => o.id === "opus")?.disabled).toBe(true);
      expect(targetOptions("mp4").filter((o) => o.id !== "opus").every((o) => !o.disabled)).toBe(true);
      expect(targetOptions("mkv").every((o) => !o.disabled)).toBe(true);
    }
    // isTargetAvailable
    {
      expect(isTargetAvailable("opus", "mp4")).toBe(false);
      expect(isTargetAvailable("opus", "mkv")).toBe(true);
      expect(isTargetAvailable("aac", "mp4")).toBe(true);
    }
    // règle OPUS mémorisée + MP4 : cible signalée bloquée (pas réécrite)
    {
      const v = rowView(reenc("opus"), "mp4", 192);
      expect(v.targetBlocked).toBe(true);
      expect(v.target).toBe("opus");
      expect(rowView(reenc("opus"), "mkv", 192).targetBlocked).toBe(false);
    }
    // en Copier, une cible OPUS mémorisée n'est pas signalée (la piste n'est pas réencodée)
    {
      expect(rowView(copy("opus"), "mp4", 192).targetBlocked).toBe(false);
    }
  });
});

describe("copy ↔ reencode met à jour la ligne (cible, débit)", () => {
  it("copy ↔ reencode met à jour la ligne (cible, débit)", () => {
    // Copier : cible grisée, pas de débit ; la cible mémorisée est conservée
    {
      const v = rowView(applyAction(reenc("ac3"), "copy"), "mkv", 192);
      expect(v).toMatchObject({ isCopy: true, targetDisabled: true, target: "ac3", bitrate: null });
    }
    // retour en Réencoder : cible réactivée, même cible, débit hérité affiché
    {
      const back = applyAction(applyAction(reenc("ac3"), "copy"), "reencode");
      expect(back).toEqual(reenc("ac3"));
      expect(rowView(back, "mkv", 256)).toMatchObject({ isCopy: false, targetDisabled: false, target: "ac3", bitrate: 256 });
    }
    // choisir une cible depuis Copier bascule en Réencoder (comportement historique de setTarget)
    {
      expect(applyTarget(copy("aac"), "opus")).toEqual(reenc("opus"));
    }
    // le débit affiché suit le groupe Débit de réencodage
    {
      expect(rowView(reenc("aac"), "mkv", 128).bitrate).toBe(128);
      expect(rowView(reenc("aac"), "mkv", 320).bitrate).toBe(320);
    }
    // les fonctions ne mutent pas la règle d'origine
    {
      const r = reenc("aac");
      applyAction(r, "copy"); applyTarget(r, "ac3");
      expect(r).toEqual(reenc("aac"));
    }
  });
});

describe("règle effective (inchangée)", () => {
  it("règle effective (inchangée)", () => {
    // codec sans règle → __default__ → AAC réencodé
    {
      expect(getRule({ __default__: copy("ac3") }, "dts")).toEqual(copy("ac3"));
      expect(getRule({}, "dts")).toEqual(reenc("aac"));
      expect(getRule({ dts: reenc("opus"), __default__: copy("ac3") }, "dts")).toEqual(reenc("opus"));
    }
    // 12 lignes possibles : 11 codecs connus + « Autres codecs »
    {
      expect(KNOWN_CODECS).toHaveLength(11);
      expect(DEFAULT_SRC.id).toBe("__default__");
    }
  });
});

describe("règles et préréglages audio (partagés par la fenêtre et le menu)", () => {
  const copyAll = { __default__: copy("aac"), dts: copy("ac3") };
  const reencAll = { __default__: reenc("aac") };

  it("règles et préréglages audio (partagés par la fenêtre et le menu)", () => {
    // rulesMatch : mêmes codecs, actions et cibles
    {
      expect(rulesMatch(copyAll, { dts: copy("ac3"), __default__: copy("aac") })).toBe(true);
      expect(rulesMatch(copyAll, { ...copyAll, dts: reenc("ac3") })).toBe(false);
      expect(rulesMatch(copyAll, { ...copyAll, dts: copy("aac") })).toBe(false);
      expect(rulesMatch(copyAll, { __default__: copy("aac") })).toBe(false);
    }
    // activeAudioPresetId : le premier préréglage qui correspond, sinon null
    {
      const presets = [{ id: "a", rules: copyAll }, { id: "b", rules: reencAll }];
      expect(activeAudioPresetId(presets, reencAll)).toBe("b");
      expect(activeAudioPresetId(presets, { __default__: copy("aac") })).toBeNull();
    }
    // anyReencode : se base sur la règle effective, « autres codecs » compris
    {
      expect(anyReencode(reencAll)).toBe(true);
      expect(anyReencode({ __default__: copy("aac"), dts: reenc("ac3") })).toBe(true);
      expect(anyReencode({ __default__: copy("aac") })).toBe(false);
      expect(anyReencode({})).toBe(true); // sans règle : repli AAC réencodé (FALLBACK_RULE)
    }
  });
});
