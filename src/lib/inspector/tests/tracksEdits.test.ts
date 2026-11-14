import { describe, it, expect } from "vitest";
import {
  attrTargetTracks, bulkAttrEdits, bulkDefaultOffEdits, bulkDefaultOnEdits, bulkForcedEdits, bulkIncludeEdits,
  canBulkDefault, flaggableTracks, moveTrackEdits, stepTrackEdits, planBulkLang, planSetLang, setAudioActionEdits, setAudioCodecEdits,
  setNormalizeEdits, setTitleEdits, targetsOfKind, toggleAttrEdits, toggleDefaultEdits, toggleForcedEdits,
} from "#lib/inspector/tracksEdits";
import { deriveTracksForFile } from "#lib/inspector/tracksModel";
import { includedIndexes } from "#lib/stores/encoding/trackEdits";
import { STREAMS, ctxOf, withEdits } from "./tracksFixtures";

const [, A1, A2, S1, S2] = STREAMS;
const modelOf = (c = ctxOf()) => deriveTracksForFile(c);

describe("planSetLang", () => {
  it("planSetLang", () => {
    // même langue : rien à faire
    {
      expect(planSetLang(ctxOf(), A2, "fre", true)).toBeNull();
    }
    // la piste incluse reste incluse après changement de langue (case figée)
    {
      const ctx = ctxOf();
      const plan = planSetLang(ctx, A2, "eng", true)!;
      expect(plan.langChanges).toEqual([{ index: 2, kind: "audio", lang: "eng" }]);
      expect(plan.changed).toBe(true);
      expect(plan.edits.edits["2"]?.included).toBe(true);
    }
    // la piste exclue reste exclue
    {
      const ctx = ctxOf();
      const plan = planSetLang(ctx, S2, "fre", false)!; // eng → fre : la règle l'inclurait, on fige « exclue »
      expect(plan.edits.edits["4"]?.included).toBe(false);
    }
    // retomber sur ce que la règle donne ne laisse aucune correction
    {
      const ctx = ctxOf();
      const plan = planSetLang(ctx, A2, "jpn", true)!; // jpn est cochée : la règle inclut déjà
      expect(plan.edits.edits["2"]).toBeUndefined();
      expect(plan.changed).toBe(false);
    }
    // « und » qui reçoit une langue est incluse
    {
      const streams = [...STREAMS, { index: 5, codec_type: "audio", codec_name: "aac", language: "und", title: "" }];
      const ctx = ctxOf({ streams });
      const plan = planSetLang(ctx, streams[5], "eng", false)!; // eng non cochée → correction « incluse »
      expect(plan.edits.edits["5"]?.included).toBe(true);
    }
    // sous-titre : surcharge dans le bon type
    {
      const plan = planSetLang(ctxOf(), S1, "spa", true)!;
      expect(plan.langChanges[0]).toEqual({ index: 3, kind: "subtitle", lang: "spa" });
    }
  });
});

describe("planBulkLang", () => {
  it("planBulkLang", () => {
    // applique à toutes les cibles et cumule les langues déjà changées
    {
      const ctx = ctxOf();
      const model = modelOf(ctx);
      const plan = planBulkLang(ctx, model, [A1, A2], "eng");
      expect(plan.langChanges.map((c) => c.index)).toEqual([1, 2]);
      // Les deux pistes sont en « eng », non cochée : elles restent incluses grâce aux corrections figées.
      const sel = ctx.audioSel;
      const out = includedIndexes(STREAMS, "audio", sel, { "1": "eng", "2": "eng" }, plan.edits);
      expect([...out].sort()).toEqual([1, 2]);
    }
    // ignore les pistes déjà dans cette langue
    {
      const ctx = ctxOf();
      const plan = planBulkLang(ctx, modelOf(ctx), [A1, A2], "fre");
      expect(plan.langChanges.map((c) => c.index)).toEqual([1]);
    }
    // tout déjà dans la langue : aucun changement
    {
      const ctx = ctxOf();
      const plan = planBulkLang(ctx, modelOf(ctx), [A2], "fre");
      expect(plan).toEqual({ edits: ctx.edits, changed: false, langChanges: [] });
    }
    // mélange audio et sous-titres
    {
      const ctx = ctxOf();
      const plan = planBulkLang(ctx, modelOf(ctx), [A2, S1], "spa");
      expect(plan.langChanges).toEqual([
        { index: 2, kind: "audio", lang: "spa" },
        { index: 3, kind: "subtitle", lang: "spa" },
      ]);
    }
  });
});

describe("titre, drapeaux, attributs", () => {
  it("titre, drapeaux, attributs", () => {
    // titre identique à l'automatique : pas de correction
    {
      expect(setTitleEdits(ctxOf(), A1, "JP AAC 5.1").edits["1"]).toBeUndefined(); // titre auto (AC3 → AAC)
      expect(setTitleEdits(ctxOf(), A1, "Autre").edits["1"]?.title).toBe("Autre");
      expect(setTitleEdits(ctxOf(), A1, "").edits["1"]?.title).toBe("");
    }
    // toggleDefault : la piste désignée devient la seule
    {
      const ctx = ctxOf();
      const m = modelOf(ctx);
      const next = toggleDefaultEdits(ctx, A1, m.audio.incl, m.audio.rows); // A1 est « défaut » dans la source → on la retire
      expect(next.edits["1"]?.default).toBe(false);
      const ctx2 = ctxOf();
      const m2 = modelOf(ctx2);
      const on = toggleDefaultEdits(ctx2, S2, m2.subtitle.incl, m2.subtitle.rows);
      expect(on.edits["4"]?.default).toBe(true);
    }
    // toggleForced : retomber sur la source retire la correction
    {
      const once = toggleForcedEdits(ctxOf(), S2);
      expect(once.edits["4"]?.forced).toBe(true);
      const back = toggleForcedEdits(ctxOf({ edits: once }), S2);
      expect(back.edits["4"]).toBeUndefined();
      expect(toggleForcedEdits(ctxOf(), S1).edits["3"]?.forced).toBe(false);
    }
    // toggleAttr
    {
      const on = toggleAttrEdits(ctxOf(), S2, "hearing_impaired");
      expect(on.edits["4"]?.hearing_impaired).toBe(true);
      expect(toggleAttrEdits(ctxOf({ edits: on }), S2, "hearing_impaired").edits["4"]).toBeUndefined();
    }
  });
});

describe("réglages audio", () => {
  it("réglages audio", () => {
    // action : égale à la règle → pas de correction
    {
      expect(setAudioActionEdits(ctxOf(), A1, "reencode")!.edits["1"]).toBeUndefined();
      expect(setAudioActionEdits(ctxOf(), A1, "copy")!.edits["1"]?.audio_action).toBe("copy");
    }
    // copier efface le codec cible choisi avant
    {
      const ctx = ctxOf({ edits: withEdits({ edits: { "1": { audio_codec: "opus" } } }) });
      const next = setAudioActionEdits(ctx, A1, "copy")!;
      expect(next.edits["1"]?.audio_codec).toBeUndefined();
      expect(next.edits["1"]?.audio_action).toBe("copy");
    }
    // sans règle : null
    {
      expect(setAudioActionEdits(ctxOf({ audioRules: {} }), A1, "copy")).toBeNull();
      expect(setAudioCodecEdits(ctxOf({ audioRules: {} }), A1, "opus")).toBeNull();
    }
    // codec : égal à la règle → pas de correction
    {
      expect(setAudioCodecEdits(ctxOf(), A1, "aac")!.edits["1"]).toBeUndefined();
      expect(setAudioCodecEdits(ctxOf(), A1, "opus")!.edits["1"]?.audio_codec).toBe("opus");
    }
    // normalisation
    {
      expect(setNormalizeEdits(ctxOf(), A1, true).edits["1"]?.normalize).toBe(true);
      expect(setNormalizeEdits(ctxOf({ edits: setNormalizeEdits(ctxOf(), A1, true) }), A1, false).edits["1"]).toBeUndefined();
    }
  });
});

describe("actions groupées", () => {
  const ctx = ctxOf();
  const model = modelOf(ctx);
  it("actions groupées", () => {
    // targetsOfKind / flaggable : seules les pistes de la sortie portent des drapeaux
    {
      expect(targetsOfKind("audio", [A1, S1, A2]).map((s) => s.index)).toEqual([1, 2]);
      expect(flaggableTracks(model, [A1, S1, S2]).map((s) => s.index)).toEqual([1, 3]);
    }
    // attrTargets : selon le type de piste
    {
      // SDH : sous-titres seulement ; AD : audio seulement ; « original » : les deux
      expect(attrTargetTracks(model, "hearing_impaired", [A1, S1]).map((s) => s.index)).toEqual([3]);
      expect(attrTargetTracks(model, "visual_impaired", [A1, S1]).map((s) => s.index)).toEqual([1]);
      expect(attrTargetTracks(model, "original", [A1, S1]).map((s) => s.index)).toEqual([1, 3]);
    }
    // bulkInclude : exclure puis revenir à la règle
    {
      const off = bulkIncludeEdits(ctx, model, [A1, S1], false);
      expect(off.edits["1"]?.included).toBe(false);
      expect(off.edits["3"]?.included).toBe(false);
      const ctxOff = ctxOf({ edits: off });
      const back = bulkIncludeEdits(ctxOff, modelOf(ctxOff), [A1, S1], true);
      expect(back.edits["1"]).toBeUndefined();
      expect(back.edits["3"]).toBeUndefined();
    }
    // bulkInclude : inclure une piste hors règle fige la case
    {
      expect(bulkIncludeEdits(ctx, model, [S2], true).edits["4"]?.included).toBe(true);
    }
    // bulkForced : ignore les pistes exclues, retombe sur la source
    {
      const next = bulkForcedEdits(ctx, model, [A1, S1, S2], true);
      expect(next.edits["1"]?.forced).toBe(true);
      expect(next.edits["3"]).toBeUndefined(); // déjà forcée dans la source
      expect(next.edits["4"]).toBeUndefined(); // exclue de la sortie : non touchée
    }
    // bulkAttr
    {
      const next = bulkAttrEdits(ctx, model, [S1, A1], "hearing_impaired", true);
      expect(next.edits["3"]?.hearing_impaired).toBe(true);
      expect(next.edits["1"]).toBeUndefined();
    }
    // bulkDefaultOff : « non » explicite
    {
      const next = bulkDefaultOffEdits(ctx, model, [A1, A2]);
      expect(next.edits["1"]?.default).toBe(false);
      expect(next.edits["2"]?.default).toBe(false);
    }
    // canBulkDefault : une piste par type, toutes dans la sortie
    {
      expect(canBulkDefault(model, [A1])).toBe(true);
      expect(canBulkDefault(model, [A1, S1])).toBe(true);
      expect(canBulkDefault(model, [A1, A2])).toBe(false); // deux pistes audio
      expect(canBulkDefault(model, [S2])).toBe(false); // hors sortie
      expect(canBulkDefault(model, [])).toBe(false);
    }
    // bulkDefaultOn : la piste choisie devient la seule de son type
    {
      const next = bulkDefaultOnEdits(ctx, model, [A2, S1]);
      expect(next.edits["2"]?.default).toBe(true);
      expect(next.edits["1"]?.default).toBe(false);
      expect(next.edits["3"]?.default).toBe(true);
    }
  });
});

describe("ordre de sortie", () => {
  it("ordre de sortie", () => {
    // déplace une piste audio avant sa voisine
    {
      expect(moveTrackEdits(ctxOf(), A2.index, A1.index, "before")?.audio_order).toEqual([2, 1]);
    }
    // déplace une piste de sous-titres après sa voisine
    {
      expect(moveTrackEdits(ctxOf(), S1.index, S2.index, "after")?.sub_order).toEqual([4, 3]);
    }
    // refuse de mélanger les types ou de déplacer la vidéo
    {
      expect(moveTrackEdits(ctxOf(), A1.index, S1.index, "before")).toBeNull();
      expect(moveTrackEdits(ctxOf(), 0, A1.index, "before")).toBeNull();
    }
    // ne change rien quand la piste est déjà à cette place
    {
      expect(moveTrackEdits(ctxOf(), A1.index, A2.index, "before")).toBeNull();
      expect(moveTrackEdits(ctxOf(), A1.index, A1.index, "after")).toBeNull();
    }
    // Alt+↑ / Alt+↓ : un cran, nul en butée
    {
      expect(stepTrackEdits(ctxOf(), A1.index, 1)?.audio_order).toEqual([2, 1]);
      expect(stepTrackEdits(ctxOf(), A1.index, -1)).toBeNull();
      expect(stepTrackEdits(ctxOf(), S2.index, 1)).toBeNull();
      expect(stepTrackEdits(ctxOf(), 0, 1)).toBeNull();
    }
    // part de l'ordre déjà corrigé
    {
      const c = ctxOf({ edits: withEdits({ audio_order: [2, 1] }) });
      expect(stepTrackEdits(c, A2.index, 1)?.audio_order).toEqual([1, 2]);
    }
  });
});
