import { describe, it, expect } from "vitest";
import {
  aggregateTracks, bulkSummaryText, deriveTrackViews, deriveTracksForFile, kindOf, orderedRows, sharedValue,
  trackAttr, trackAutoTitle, trackDelay, trackFlag, trackLang, trackLangOverridden, trackNormalized,
  trackOutputTech, trackRegion, trackSummaryLine, trackTitle, trackTitleHint, trackWarningCount,
} from "#lib/inspector/tracksModel";
import type { TrackSettings } from "#lib/inspector/tracksModel";
import { derivePistesViews, planFlagEdit } from "#lib/inspector/pistesContext";
import { EXTRAS, STREAMS, SETTINGS, ctxOf, withEdits } from "./tracksFixtures";

const [V, A1, A2, S1, S2] = STREAMS;

describe("lecture par piste", () => {
  it("lecture par piste", () => {
    // langue : correction manuelle sinon source
    {
      const ctx = ctxOf({ audioLangOv: { "1": "eng" } });
      expect(trackLang(A1, ctx)).toBe("eng");
      expect(trackLangOverridden(A1, ctx)).toBe(true);
      expect(trackLang(A2, ctx)).toBe("fre");
      expect(trackLangOverridden(A2, ctx)).toBe(false);
    }
    // les surcharges audio et sous-titres sont séparées
    {
      const ctx = ctxOf({ subLangOv: { "3": "spa" } });
      expect(trackLang(S1, ctx)).toBe("spa");
      expect(trackLang(A1, ctx)).toBe("jpn");
    }
    // titre : automatique, imposé, mode « effacer »
    {
      expect(trackTitle(A2, ctxOf())).toBe("FR AAC 2.0"); // copiée : titre de la source
      expect(trackTitle(A1, ctxOf())).toBe("JP AAC 5.1"); // ré-encodée AC3 → AAC : le codec du titre suit
      expect(trackTitle(A1, ctxOf({ edits: withEdits({ edits: { "1": { title: "Mon titre" } } }) }))).toBe("Mon titre");
      const clear: TrackSettings = { ...SETTINGS, trackTitleMode: "clear" };
      expect(trackAutoTitle(A1, ctxOf({ settings: clear }))).toBe("");
    }
    // titre imposé à vide (« effacer ») est conservé, pas confondu avec « absent »
    {
      expect(trackTitle(A1, ctxOf({ edits: withEdits({ edits: { "1": { title: "" } } }) }))).toBe("");
    }
    // infobulle du titre
    {
      expect(trackTitleHint(A2, ctxOf())).toBe("Titre de la source");
      expect(trackTitleHint(A1, ctxOf({ edits: withEdits({ edits: { "1": { title: "x" } } }) }))).toBe("Titre imposé à la main");
      expect(trackTitleHint(A1, ctxOf())).toContain("Mis à jour selon le profil"); // AC3 → AAC
      const clear: TrackSettings = { ...SETTINGS, trackTitleMode: "clear" };
      expect(trackTitleHint(A2, ctxOf({ settings: clear }))).toContain("Mis à jour selon le profil");
    }
    // drapeaux : source puis correction
    {
      expect(trackFlag(A1, "default", ctxOf())).toBe(true);
      expect(trackFlag(S1, "forced", ctxOf())).toBe(true);
      const ctx = ctxOf({ edits: withEdits({ edits: { "1": { default: false }, "4": { forced: true } } }) });
      expect(trackFlag(A1, "default", ctx)).toBe(false);
      expect(trackFlag(S2, "forced", ctx)).toBe(true);
    }
    // attributs : correction manuelle
    {
      const ctx = ctxOf({ edits: withEdits({ edits: { "4": { hearing_impaired: true } } }) });
      expect(trackAttr(S2, "hearing_impaired", ctx)).toBe(true);
      expect(trackAttr(S1, "hearing_impaired", ctx)).toBe(false);
    }
    // délai et normalisation
    {
      const ctx = ctxOf({ edits: withEdits({ edits: { "1": { audio_delay_ms: 250, normalize: true } } }) });
      expect(trackDelay(A1, ctx)).toBe(250);
      expect(trackDelay(A2, ctx)).toBe(0);
      expect(trackNormalized(A1, ctx)).toBe(true);
      expect(trackNormalized(S1, ctx)).toBe(false);
    }
  });
});

describe("trackOutputTech", () => {
  it("trackOutputTech", () => {
    // audio ré-encodé : codec cible + canaux, changed
    {
      const o = trackOutputTech(A1, ctxOf());
      expect(o.changed).toBe(true);
      expect(o.text.startsWith("AAC")).toBe(true);
      expect(o.title).toContain("AC3 (source)");
    }
    // audio copié : codec source
    {
      const o = trackOutputTech(A2, ctxOf());
      expect(o.changed).toBe(false);
      expect(o.text.startsWith("AAC")).toBe(true);
      expect(o.title).toBe("Copié tel quel (AAC)");
    }
    // la normalisation impose le ré-encodage même en copie
    {
      const ctx = ctxOf({
        audioRules: { "2": { action: "copy", targetCodec: "opus" } },
        edits: withEdits({ edits: { "2": { normalize: true } } }),
      });
      expect(trackOutputTech(A2, ctx).text.startsWith("Opus")).toBe(true);
    }
    // sous-titre converti
    {
      expect(trackOutputTech(S2, ctxOf()).text).toBe("SRT");
      expect(trackOutputTech(S2, ctxOf()).changed).toBe(true);
      expect(trackOutputTech(S1, ctxOf()).changed).toBe(false);
    }
    // vidéo et piste sans règle : codec source
    {
      expect(trackOutputTech(V, ctxOf()).text).toBe("HEVC");
      expect(trackOutputTech(A1, ctxOf({ audioRules: {} })).changed).toBe(false);
    }
  });
});

describe("orderedRows / kindOf", () => {
  it("orderedRows / kindOf", () => {
    // ordre de la source par défaut, ordre voulu sinon
    {
      expect(orderedRows(STREAMS, "audio", []).map((s) => s.index)).toEqual([1, 2]);
      expect(orderedRows(STREAMS, "audio", [2, 1]).map((s) => s.index)).toEqual([2, 1]);
    }
    // kindOf
    {
      expect(kindOf(A1)).toBe("audio");
      expect(kindOf(S1)).toBe("subtitle");
    }
  });
});

describe("deriveTracksForFile", () => {
  it("deriveTracksForFile", () => {
    // inclusion : règle de langue, puis cases cochées à la main
    {
      const m = deriveTracksForFile(ctxOf());
      expect([...m.audio.incl].sort()).toEqual([1, 2]);
      expect([...m.subtitle.incl]).toEqual([3]);
      const m2 = deriveTracksForFile(ctxOf({ edits: withEdits({ edits: { "4": { included: true }, "1": { included: false } } }) }));
      expect([...m2.audio.incl]).toEqual([2]);
      expect([...m2.subtitle.incl].sort()).toEqual([3, 4]);
      expect([...m2.audio.auto].sort()).toEqual([1, 2]); // la règle de langue seule ne change pas
    }
    // groups = [audio, sous-titres] avec libellés
    {
      const m = deriveTracksForFile(ctxOf());
      expect(m.groups.map((g) => g.kind)).toEqual(["audio", "subtitle"]);
      expect(m.groups.map((g) => g.label)).toEqual(["Audio", "Sous-titres"]);
      expect(m.video?.index).toBe(0);
    }
    // l'ordre voulu est respecté
    {
      const m = deriveTracksForFile(ctxOf({ edits: withEdits({ audio_order: [2, 1] }) }));
      expect(m.audio.rows.map((s) => s.index)).toEqual([2, 1]);
    }
    // audioFallback : aucune langue ne correspond, rien décidé à la main
    {
      expect(deriveTracksForFile(ctxOf({ audioSel: new Set(["ger"]) })).audioFallback).toBe(true);
      expect(deriveTracksForFile(ctxOf()).audioFallback).toBe(false);
      const manual = ctxOf({ audioSel: new Set(["ger"]), edits: withEdits({ edits: { "1": { included: true } } }) });
      expect(deriveTracksForFile(manual).audioFallback).toBe(false);
    }
    // avertissements : deux pistes audio « défaut » sans règle automatique
    {
      const m = deriveTracksForFile(ctxOf());
      expect(m.warnings.audio.some((w) => w.code === "multiple_default")).toBe(true);
      expect(m.warnedIndexes.has(1) && m.warnedIndexes.has(2)).toBe(true);
    }
    // règle audio automatique : plus d'avertissement « défaut », mais l'indice s'affiche
    {
      const auto: TrackSettings = { ...SETTINGS, defaultAudioRules: { enabled: true, rules: [], ifNone: "first" } };
      const m = deriveTracksForFile(ctxOf({ settings: auto }));
      expect(m.warnings.audio.some((w) => w.code === "multiple_default")).toBe(false);
      expect(m.autoDefaultHint.audio).toBe(true);
      // une piste désignée à la main désactive l'indice
      const manual = deriveTracksForFile(ctxOf({ settings: auto, edits: withEdits({ edits: { "1": { default: true } } }) }));
      expect(manual.autoDefaultHint.audio).toBe(false);
    }
    // seules les pistes de la sortie sont évaluées
    {
      const m = deriveTracksForFile(ctxOf({ audioSel: new Set(["jpn"]) }));
      expect(m.warnings.audio.some((w) => w.code === "multiple_default")).toBe(false);
      expect(m.warnedIndexes.has(2)).toBe(false);
    }
    // vidéo en « und » : aucun avertissement (la langue de la vidéo n'a pas d'effet)
    {
      const m = deriveTracksForFile(ctxOf());
      expect("videoWarning" in m).toBe(false);
      expect(m.warnedIndexes.has(0)).toBe(false);
    }
    // sous-titre externe : compte pour le sous-titre par défaut automatique
    {
      const s: TrackSettings = { ...SETTINGS, defaultSubLang: "ita" };
      // Deux sous-titres « défaut » dans la source, tous deux dans la sortie.
      const extras = EXTRAS.map((e) => (e.index === 3 || e.index === 4 ? { ...e, default_flag: true } : e));
      const base = ctxOf({ settings: s, extras, edits: withEdits({ edits: { "4": { included: true } } }) });
      const without = deriveTracksForFile(base);
      const withExt = deriveTracksForFile({ ...base, externalSubLangs: ["ita"] });
      expect(without.warnings.subtitle.some((w) => w.code === "multiple_default")).toBe(true);
      expect(withExt.warnings.subtitle.some((w) => w.code === "multiple_default")).toBe(false);
    }
    // fichier sans audio ni sous-titres
    {
      const m = deriveTracksForFile(ctxOf({ streams: [STREAMS[0]], extras: undefined }));
      expect(m.audio.rows).toEqual([]);
      expect(m.audioFallback).toBe(false);
      expect(trackWarningCount(m)).toBe(0); // la vidéo « und » ne compte pas
    }
    // trackWarningCount additionne audio et sous-titres
    {
      const m = deriveTracksForFile(ctxOf());
      expect(trackWarningCount(m)).toBe(m.warnings.audio.length + m.warnings.subtitle.length);
    }
  });
});

describe("deriveTrackViews / agrégation", () => {
  const ctx = ctxOf();
  const model = deriveTracksForFile(ctx);
  const views = deriveTrackViews(ctx, model);
  it("deriveTrackViews / agrégation", () => {
    // vidéo, audio, sous-titres, dans l'ordre d'affichage
    {
      expect(views.map((v) => v.index)).toEqual([0, 1, 2, 3, 4]);
      expect(views.map((v) => v.kind)).toEqual(["video", "audio", "audio", "subtitle", "subtitle"]);
    }
    // champs résolus
    {
      const a1 = views[1];
      expect(a1).toMatchObject({ codec: "AC3", lang: "jpn", included: true, isDefault: true, isForced: false, title: "JP AAC 5.1", warned: true });
      expect(a1.output.changed).toBe(true);
      expect(views[4]).toMatchObject({ included: false, warned: false });
      expect(views[3]).toMatchObject({ isForced: true });
      expect(views[0]).toMatchObject({ included: true, warned: false, lang: "und", langOverridden: false });
    }
    // vidéo : langue imposée marquée comme corrigée
    {
      const c = ctxOf({ edits: withEdits({ edits: { "0": { language: "jpn" } } }) });
      const v = deriveTrackViews(c, deriveTracksForFile(c))[0];
      expect(v).toMatchObject({ lang: "jpn", langOverridden: true, edited: true, warned: false });
    }
    // attributs et délai dans la vue
    {
      const c = ctxOf({ edits: withEdits({ edits: { "4": { hearing_impaired: true, sub_delay_ms: 100 }, "1": { commentary: true, original: true, visual_impaired: true } } }) });
      const vs = deriveTrackViews(c, deriveTracksForFile(c));
      expect(vs[4]).toMatchObject({ isSdh: true, delayMs: 100, edited: true });
      expect(vs[1]).toMatchObject({ isCommentary: true, isOriginal: true, isAudioDescription: true });
    }
    // aggregateTracks
    {
      const agg = aggregateTracks(views);
      expect(agg.count).toBe(5);
      expect(agg.byType).toEqual({ video: 1, audio: 2, subtitle: 2 });
      expect(agg.byLang).toEqual({ und: 1, jpn: 1, fre: 2, eng: 1 });
      expect(agg.languages).toEqual(["eng", "fre", "jpn"]);
      expect(agg.warnings).toBe(2); // la vidéo « und » n'en fait plus partie
    }
    // aggregateTracks : liste vide
    {
      expect(aggregateTracks([])).toEqual({ count: 0, byType: { video: 0, audio: 0, subtitle: 0 }, byLang: {}, languages: [], warnings: 0 });
    }
    // une langue vide est comptée comme « und »
    {
      const c = ctxOf({ streams: [{ ...STREAMS[1], language: "" }] });
      const agg = aggregateTracks(deriveTrackViews(c, deriveTracksForFile(c)));
      expect(agg.languages).toEqual([]);
      expect(agg.byLang).toEqual({ und: 1 });
    }
    // trackSummaryLine
    {
      expect(trackSummaryLine(aggregateTracks(views))).toBe("5 pistes · 3 langues · 2 avertissements");
      expect(trackSummaryLine({ count: 1, byType: { video: 1, audio: 0, subtitle: 0 }, byLang: { jpn: 1 }, languages: ["jpn"], warnings: 0 })).toBe("1 piste · 1 langue");
      expect(trackSummaryLine({ count: 2, byType: { video: 1, audio: 1, subtitle: 0 }, byLang: { jpn: 1, und: 1 }, languages: ["jpn"], warnings: 1 })).toBe("2 pistes · 1 langue · 1 avertissement");
    }
  });
});

describe("sélection multiple : valeurs communes", () => {
  it("sélection multiple : valeurs communes", () => {
    // sharedValue
    {
      expect(sharedValue([])).toBeNull();
      expect(sharedValue([3])).toBe(3);
      expect(sharedValue([3, 3, 3])).toBe(3);
      expect(sharedValue([3, 4])).toBeNull();
      expect(sharedValue(["fre", "fre"])).toBe("fre");
    }
    // sharedValue : 0 est une valeur commune valide
    {
      expect(sharedValue([0, 0])).toBe(0);
    }
    // bulkSummaryText
    {
      expect(bulkSummaryText([A1, A2, S1])).toBe("2 audio · 1 sous-titre");
      expect(bulkSummaryText([S1, S2])).toBe("2 sous-titres");
      expect(bulkSummaryText([A1])).toBe("1 audio");
      expect(bulkSummaryText([])).toBe("");
    }
  });
});

describe("trackOutputTech — vidéo ré-encodée", () => {
  it("vidéo ré-encodée : codec cible, changed si différent de la source", () => {
    const enc: TrackSettings = { ...SETTINGS, videoMode: "encode", videoCodec: "h264" };
    const o = trackOutputTech(V, ctxOf({ settings: enc }));
    expect(o.text).toBe("H264");
    expect(o.changed).toBe(true);
    const same = trackOutputTech(V, ctxOf({ settings: { ...enc, videoCodec: "hevc" } }));
    expect(same.text).toBe("HEVC");
    expect(same.changed).toBe(false);
  });
});

describe("région des pistes", () => {
  const A_CA = { ...A2, region: "CA" };
  it("région des pistes", () => {
    // région détectée, corrigée à la main ou effacée
    {
      const streams = [V, A1, A_CA, S1, S2];
      expect(trackRegion(A_CA, ctxOf({ streams }))).toBe("CA");
      expect(trackRegion(A_CA, ctxOf({ streams, regionOv: { "2": "FR" } }))).toBe("FR");
      expect(trackRegion(A_CA, ctxOf({ streams, regionOv: { "2": "" } }))).toBe("");
      expect(trackRegion(A1, ctxOf({ streams }))).toBe("");
    }
    // sous-titres : région détectée et corrigeable, comme l'audio
    {
      const S_CA = { ...S1, region: "CA" };
      const streams = [V, A1, A2, S_CA, S2];
      expect(trackRegion(S_CA, ctxOf({ streams }))).toBe("CA");
      expect(trackRegion(S_CA, ctxOf({ streams, regionOv: { "3": "" } }))).toBe("");
      const ctx = ctxOf({ streams, regionOv: { "4": "FR" } });
      const views = deriveTrackViews(ctx, deriveTracksForFile(ctx));
      expect(views.find((v) => v.index === 4)).toMatchObject({ region: "FR", regionOverridden: true });
      expect(trackRegion(V, ctxOf({ streams, regionOv: { "0": "FR" } }))).toBe(""); // vidéo : jamais de région
    }
    // la vue porte la région et signale la correction
    {
      const streams = [V, A1, A_CA, S1, S2];
      const ctx = ctxOf({ streams, regionOv: { "1": "FR" } });
      const views = deriveTrackViews(ctx, deriveTracksForFile(ctx));
      const byIndex = new Map(views.map((v) => [v.index, v]));
      expect(byIndex.get(1)).toMatchObject({ region: "FR", regionOverridden: true });
      expect(byIndex.get(2)).toMatchObject({ region: "CA", regionOverridden: false });
      expect(byIndex.get(0)?.region).toBe("");
    }
    // titre normalisé : la variante suit la région effective
    {
      const streams = [V, A1, { ...A_CA, channels: 6 }, S1, S2];
      const settings: TrackSettings = { ...SETTINGS, trackTitleMode: "normalize" };
      expect(trackAutoTitle(streams[2], ctxOf({ streams, settings }))).toBe("Français canadien 5.1");
      expect(trackAutoTitle(streams[2], ctxOf({ streams, settings, regionOv: { "2": "FR" } }))).toBe("Français 5.1");
    }
  });
});

describe("piste « par défaut » de la sortie", () => {
  const rule = (lang: string, when: object = {}) => ({ id: lang, enabled: true, when, pick: { lang } });
  const audio = (rules: ReturnType<typeof rule>[], ifNone: "first" | "keep" = "first"): TrackSettings =>
    ({ ...SETTINGS, defaultAudioRules: { enabled: true, rules, ifNone } });
  const defaults = (ctx: ReturnType<typeof ctxOf>) => {
    const m = deriveTracksForFile(ctx);
    return deriveTrackViews(ctx, m).filter((v) => v.isDefault).map((v) => v.index);
  };
  const flags = (...on: number[]) => EXTRAS.map((e) => ({ ...e, default_flag: on.includes(e.index) }));

  it("audio : la règle automatique l'emporte sur la source", () => {
    expect(defaults(ctxOf({ extras: flags(1), settings: audio([rule("fre")]) }))).toEqual([2]);
    // Règles coupées, ou aucune piste désignée et « garder la source » : drapeaux de la source.
    expect(defaults(ctxOf({ extras: flags(1) }))).toEqual([1]);
    expect(defaults(ctxOf({ extras: flags(2), settings: audio([rule("ger")], "keep") }))).toEqual([2]);
    expect(defaults(ctxOf({ extras: flags(2), settings: audio([rule("ger")]) }))).toEqual([1]);
  });

  it("audio : type de contenu, sous-titres conservés et ordre de sortie", () => {
    const anime = audio([rule("jpn", { kind: "anime" }), rule("fre")]);
    expect(defaults(ctxOf({ extras: flags(), settings: anime }))).toEqual([2]);
    expect(defaults(ctxOf({ extras: flags(), settings: anime, contentKind: "anime" }))).toEqual([1]);
    const withSubs = audio([rule("fre", { subsInclude: ["ita"] })]);
    expect(defaults(ctxOf({ extras: flags(), settings: withSubs }))).toEqual([1]);
    expect(defaults(ctxOf({ extras: flags(), settings: withSubs, externalSubLangs: ["ita"] }))).toEqual([2]);
    expect(defaults(ctxOf({ extras: flags(), settings: audio([]), edits: withEdits({ audio_order: [2, 1] }) }))).toEqual([2]);
  });

  it("audio : choix manuel et piste retirée", () => {
    const settings = audio([rule("fre")]);
    expect(defaults(ctxOf({ settings, edits: withEdits({ edits: { "1": { default: true } } }) }))).toEqual([1]);
    // Retirer l'étoile de la piste choisie par la règle : plus aucune piste par défaut.
    expect(defaults(ctxOf({ settings, edits: withEdits({ edits: { "2": { default: false } } }) }))).toEqual([]);
    expect(defaults(ctxOf({ extras: flags(), settings, edits: withEdits({ edits: { "2": { included: false } } }) }))).toEqual([1]);
  });

  it("sous-titres : langue demandée, aucune, piste forcée évitée, sous-titre externe", () => {
    const sub = (defaultSubLang: string, over: Parameters<typeof ctxOf>[0] = {}) =>
      ctxOf({ extras: flags(3), subSel: new Set(["fre", "eng"]), settings: { ...SETTINGS, defaultSubLang }, ...over });
    expect(defaults(sub(""))).toEqual([3]);
    expect(defaults(sub("eng"))).toEqual([4]);
    expect(defaults(sub("ita"))).toEqual([3]);
    expect(defaults(sub("__none__"))).toEqual([]);
    const forced = withEdits({ edits: { "3": { title: "FR Forced" } } });
    expect(defaults(sub("fre", { edits: forced }))).toEqual([3]);
    expect(defaults(sub("fre", { edits: forced, externalSubLangs: ["fre"] }))).toEqual([]);
    expect(defaults(sub("fre", { edits: forced, externalSubLangs: ["fre"], externalSubTitles: ["SDH"] }))).toEqual([3]);
  });

  it("vue « Avant » : drapeaux de la source, règles ignorées", () => {
    const { before, after } = derivePistesViews(ctxOf({ extras: flags(1), settings: audio([rule("fre")]) }));
    expect([before.get(1)?.isDefault, before.get(2)?.isDefault]).toEqual([true, false]);
    expect(after.filter((v) => v.isDefault).map((v) => v.index)).toEqual([2]);
  });

  it("l'étoile bascule depuis la valeur affichée", () => {
    const ctx = ctxOf({ extras: flags(1), settings: audio([rule("fre")]) });
    const m = deriveTracksForFile(ctx);
    expect(planFlagEdit(ctx, m, A2, "default", true)).toBeNull();
    expect(planFlagEdit(ctx, m, A1, "default", true)?.edits).toEqual({ "1": { default: true }, "2": { default: false } });
  });
});
