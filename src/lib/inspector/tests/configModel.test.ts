import { describe, it, expect } from "vitest";
import {
  aggregateEncodingRecap, aggregatePresets, aggregateTypes, applyPendingToRecap, formatDistinct, hasPending,
  lockedSummary, lockedText, ownPresetId, previewPresetId, targetsSignature, type PendingConfig, type PreviewDeps,
  aggregateAudioLangs, aggregateSubLangs, applyLangsPending, availableAudioLangs, availableSubLangs, countUndAudio,
  countUndSubs, forcedLangsText, langsSummary, rowDisplay, undCounterText, visibleLangs, withoutLangs,
  type LangsContext,
} from "#lib/inspector/configModel";
import type { RecapItem } from "#lib/stores/encoding/profileRecap";
import type { AppFile } from "#lib/stores/types";

const file = (over: Partial<AppFile> = {}): AppFile => ({
  path: "D:\\Films\\A.mkv", filename: "A.mkv", size_mb: 1000, duration_secs: 3600, fps: 24,
  audio_langs: [], sub_langs: [],
  streams: [{ index: 0, codec_type: "video", codec_name: "hevc", language: "und", width: 1920, height: 1080 }],
  status: "ready", output_name: "", output_ext: "mkv", sub_extract_status: "none", external_subs: [],
  container: "matroska", bit_rate: 8_000_000,
  content_kind_override: "movie", animation_override: false,
  ...over,
});
const movie = (path: string, over: Partial<AppFile> = {}) => file({ path, filename: path, ...over });
const series = (path: string, over: Partial<AppFile> = {}) =>
  file({ path, filename: path, content_kind_override: "series", animation_override: false, ...over });

const KNOWN = new Set(["hevc1080", "hevc2160"]);
const LABELS: Record<string, string> = { hevc1080: "HEVC 1080p", hevc2160: "HEVC 2160p" };
const labelOf = (id: string | null) => (id ? LABELS[id] : "Par défaut");

const RECAPS: Record<string, RecapItem[]> = {
  "": [{ label: "Vidéo", value: "HEVC NVENC · CQ 24" }, { label: "Conteneur", value: "MKV" }],
  hevc1080: [{ label: "Vidéo", value: "HEVC NVENC · CQ 22" }, { label: "Conteneur", value: "MKV" }],
  hevc2160: [{ label: "Vidéo", value: "H.264 NVENC · CQ 20" }, { label: "Conteneur", value: "MP4" }],
  auto_series: [{ label: "Vidéo", value: "HEVC NVENC · CQ 26" }, { label: "Conteneur", value: "MKV" }],
};
const deps = (over: Partial<PreviewDeps> = {}): PreviewDeps => ({
  recapFor: (id) => RECAPS[id ?? ""],
  recapOf: () => [{ label: "Vidéo", value: "HEVC NVENC · CQ 18" }],
  autoPresetFor: (_s, key) => (key === "series" ? "auto_series" : null),
  canSetType: (f) => f.status === "ready",
  canSetPreset: (f) => f.status === "ready",
  ...over,
});

describe("aggregateTypes", () => {
  it("aggregateTypes", () => {
    // 1 fichier : une valeur, pas distinct
    {
      const a = aggregateTypes([movie("a")]);
      expect(a.values).toEqual(["movie"]);
      expect(a.labels).toEqual(["Film"]);
      expect(a.isDistinct).toBe(false);
    }
    // N fichiers du même type : une seule valeur
    {
      const a = aggregateTypes([movie("a"), movie("b"), movie("c")]);
      expect(a.values).toEqual(["movie"]);
      expect(a.isDistinct).toBe(false);
    }
    // types distincts : ordre d'apparition, sans doublon
    {
      const a = aggregateTypes([movie("a"), series("b"), movie("c")]);
      expect(a.values).toEqual(["movie", "series"]);
      expect(a.labels).toEqual(["Film", "Série"]);
      expect(a.isDistinct).toBe(true);
    }
  });
});

describe("aggregatePresets", () => {
  it("aggregatePresets", () => {
    // Par défaut + préréglage nommé
    {
      const a = aggregatePresets([movie("a"), movie("b", { preset_id: "hevc1080" })], KNOWN, labelOf);
      expect(a.values).toEqual([null, "hevc1080"]);
      expect(a.labels).toEqual(["Par défaut", "HEVC 1080p"]);
      expect(a.isDistinct).toBe(true);
    }
    // préréglage disparu = Par défaut (comme le tableau)
    {
      const a = aggregatePresets([movie("a", { preset_id: "gone" }), movie("b")], KNOWN, labelOf);
      expect(a.values).toEqual([null]);
      expect(a.isDistinct).toBe(false);
      expect(ownPresetId(movie("a", { preset_id: "gone" }), KNOWN)).toBeNull();
    }
    // même préréglage partout : pas distinct
    {
      const a = aggregatePresets([movie("a", { preset_id: "hevc2160" }), movie("b", { preset_id: "hevc2160" })], KNOWN, labelOf);
      expect(a.labels).toEqual(["HEVC 2160p"]);
      expect(a.isDistinct).toBe(false);
    }
  });
});

describe("formatDistinct (format C1)", () => {
  it("formatDistinct (format C1)", () => {
    // 1 valeur : telle quelle
    { expect(formatDistinct(["HEVC"]).text).toBe("HEVC"); }
    // 2 valeurs : « 2 distincts (A, B) »
    { expect(formatDistinct(["HEVC", "H.264"]).text).toBe("2 distincts (HEVC, H.264)"); }
    // plus de 3 : tronqué + infobulle complète
    {
      const d = formatDistinct(["a", "b", "c", "d"]);
      expect(d.text).toBe("4 distincts (a, b, c…)");
      expect(d.title).toBe("a\nb\nc\nd");
    }
    // aucune valeur : vide
    { expect(formatDistinct([]).text).toBe(""); }
  });
});

describe("aggregateEncodingRecap", () => {
  it("aggregateEncodingRecap", () => {
    // 1 fichier : lignes telles quelles, pas distinct
    {
      const r = aggregateEncodingRecap([RECAPS[""]]);
      expect(r).toEqual([
        { label: "Vidéo", values: ["HEVC NVENC · CQ 24"], isDistinct: false },
        { label: "Conteneur", values: ["MKV"], isDistinct: false },
      ]);
    }
    // valeurs distinctes agrégées par libellé
    {
      const r = aggregateEncodingRecap([RECAPS.hevc1080, RECAPS.hevc2160, RECAPS.hevc1080]);
      expect(r[0]).toEqual({ label: "Vidéo", values: ["HEVC NVENC · CQ 22", "H.264 NVENC · CQ 20"], isDistinct: true });
      expect(r[1]).toEqual({ label: "Conteneur", values: ["MKV", "MP4"], isDistinct: true });
    }
    // ligne absente pour certains fichiers : gardée avec les valeurs présentes
    {
      const r = aggregateEncodingRecap([[{ label: "Vitesse", value: "P5" }], [{ label: "Audio", value: "copie" }]]);
      expect(r.map((x) => x.label)).toEqual(["Vitesse", "Audio"]);
    }
    // aucun fichier : aucune ligne
    { expect(aggregateEncodingRecap([])).toEqual([]); }
  });
});

describe("brouillon : Forcer type", () => {
  const files = [movie("a"), series("b", { preset_id: "auto_series", preset_auto: true })];
  it("brouillon : Forcer type", () => {
    // rejoue les règles auto (préréglage non manuel) et agrège le résultat
    {
      const p: PendingConfig = { typeOverride: "series" };
      expect(previewPresetId(files[0], p, deps())).toBe("auto_series");
      const r = applyPendingToRecap(files, p, deps());
      // Les deux fichiers → préréglage auto de la série : une seule valeur.
      expect(r[0]).toEqual({ label: "Vidéo", values: ["HEVC NVENC · CQ 26"], isDistinct: false });
    }
    // préréglage choisi à la main : jamais touché
    {
      const f = movie("a", { preset_id: "hevc2160" });
      expect(previewPresetId(f, { typeOverride: "series" }, deps())).toBe("hevc2160");
    }
    // Auto : clé détectée sans correction
    {
      const seen: (string | null)[] = [];
      const d = deps({ autoPresetFor: (_s, k) => (seen.push(k), null) });
      previewPresetId(series("b"), { typeOverride: "auto" }, d);
      expect(seen).toHaveLength(1);
      expect(seen[0]).not.toBeNull();
    }
    // fichier non éligible (terminé) : inchangé
    {
      const f = movie("a", { status: "done" });
      expect(previewPresetId(f, { typeOverride: "series" }, deps())).toBeNull();
    }
  });
});

describe("brouillon : Forcer préréglage", () => {
  const files = [movie("a"), movie("b", { preset_id: "hevc1080" })];
  it("brouillon : Forcer préréglage", () => {
    // applique le préréglage unique à tous les fichiers éligibles
    {
      const r = applyPendingToRecap(files, { presetOverride: "hevc2160" }, deps());
      expect(r[0]).toEqual({ label: "Vidéo", values: ["H.264 NVENC · CQ 20"], isDistinct: false });
      expect(r[1]).toEqual({ label: "Conteneur", values: ["MP4"], isDistinct: false });
    }
    // Paramètres propres au fichier : gardés quand le type change, effacés par un préréglage imposé
    {
      const own = [movie("own", { encode_settings: {} as AppFile["encode_settings"] })];
      expect(applyPendingToRecap(own, { typeOverride: "series" }, deps())[0].values).toEqual(["HEVC NVENC · CQ 18"]);
      expect(applyPendingToRecap(own, { presetOverride: "hevc2160" }, deps())[0].values).toEqual(["H.264 NVENC · CQ 20"]);
    }
    // null = Par défaut (réglages globaux)
    {
      expect(previewPresetId(files[1], { presetOverride: null }, deps())).toBeNull();
    }
    // gagne sur le type forcé
    {
      expect(previewPresetId(files[0], { presetOverride: "hevc1080", typeOverride: "series" }, deps())).toBe("hevc1080");
    }
    // fichier verrouillé : garde son préréglage
    {
      const f = movie("c", { status: "encoding", preset_id: "hevc1080" });
      expect(previewPresetId(f, { presetOverride: "hevc2160" }, deps())).toBe("hevc1080");
    }
    // sans brouillon : récap actuel
    {
      const r = applyPendingToRecap(files, {}, deps());
      expect(r[0].isDistinct).toBe(true);
    }
  });
});

describe("brouillon : utilitaires", () => {
  it("brouillon : utilitaires", () => {
    // hasPending
    {
      expect(hasPending({})).toBe(false);
      expect(hasPending({ presetOverride: null })).toBe(true);
      expect(hasPending({ typeOverride: "auto" })).toBe(true);
    }
    // targetsSignature : ordre et chemins comptent
    {
      expect(targetsSignature(["a", "b"])).toBe(targetsSignature(["a", "b"]));
      expect(targetsSignature(["a", "b"])).not.toBe(targetsSignature(["b", "a"]));
      expect(targetsSignature(["a"])).not.toBe(targetsSignature(["a", "b"]));
      expect(targetsSignature(["ab"])).not.toBe(targetsSignature(["a", "b"]));
    }
  });
});

describe("fichiers verrouillés", () => {
  it("fichiers verrouillés", () => {
    // compte et formule
    {
      const s = lockedSummary([movie("a"), movie("b", { status: "encoding" }), movie("c", { status: "done" }), movie("d", { status: "encoding" })]);
      expect(s).toEqual({ encoding: 2, queued: 0, done: 1, total: 3 });
      expect(lockedText(s)).toBe("2 fichiers en cours d'encodage, 1 fichier terminé — non modifiables en multi");
    }
    // aucun : vide
    { expect(lockedText(lockedSummary([movie("a")]))).toBe(""); }
    // un seul : singulier
    {
      expect(lockedText(lockedSummary([movie("a", { status: "encoding" })]))).toBe("1 fichier en cours d'encodage — non modifiable en multi");
    }
  });
});

// ── C4b : langues ────────────────────────────────────────────────────────────

const st = (index: number, codec_type: string, language: string) => ({ index, codec_type, codec_name: "x", language });
const withLangs = (path: string, audio: string[], subs: string[], over: Partial<AppFile> = {}): AppFile =>
  movie(path, {
    streams: [
      st(0, "video", "und"),
      ...audio.map((l, i) => st(1 + i, "audio", l)),
      ...subs.map((l, i) => st(10 + i, "subtitle", l)),
    ],
    ...over,
  });
const ctx = (over: Partial<LangsContext> = {}): LangsContext => ({
  selAudio: new Map(), selSubs: new Map(), audioOverrides: {}, subOverrides: {}, ...over,
});

describe("aggregateAudioLangs / aggregateSubLangs", () => {
  it("aggregateAudioLangs / aggregateSubLangs", () => {
    // 1 fichier : langues effectives (pas de sélection explicite)
    {
      const a = aggregateAudioLangs([withLangs("a", ["fre", "eng"], ["fre"])], ctx());
      expect(a.codes).toEqual(["eng", "fre"]);
      expect(a.count).toBe(2);
      expect(a.fileCount).toBe(1);
      const s = aggregateSubLangs([withLangs("a", ["fre"], ["fre"])], ctx());
      expect(s.codes).toEqual(["fre"]);
    }
    // N fichiers aux langues identiques : fichiers concernés = N
    {
      const fs = [withLangs("a", ["fre", "eng"], []), withLangs("b", ["fre", "eng"], []), withLangs("c", ["fre", "eng"], [])];
      const a = aggregateAudioLangs(fs, ctx());
      expect(a.count).toBe(2);
      expect(a.fileCount).toBe(3);
      expect(a.perCode).toEqual([{ code: "eng", files: 3 }, { code: "fre", files: 3 }]);
    }
    // langues distinctes : une langue absente d'un fichier ne le compte pas
    {
      const fs = [withLangs("a", ["fre", "eng"], []), withLangs("b", ["fre"], []), withLangs("c", ["jpn"], [])];
      const a = aggregateAudioLangs(fs, ctx());
      expect(a.perCode).toEqual([{ code: "fre", files: 2 }, { code: "eng", files: 1 }, { code: "jpn", files: 1 }]);
      expect(a.fileCount).toBe(3);
    }
    // la sélection explicite (fileSel) prime sur les langues effectives
    {
      const fs = [withLangs("a", ["fre", "eng"], []), withLangs("b", ["fre", "eng"], [])];
      const a = aggregateAudioLangs(fs, ctx({ selAudio: new Map([["a", new Set(["fre"])]]) }));
      expect(a.perCode).toEqual([{ code: "eng", files: 1 }, { code: "fre", files: 2 }].sort((x, y) => y.files - x.files));
      expect(a.perCode.find((p) => p.code === "fre")?.files).toBe(2);
      expect(a.perCode.find((p) => p.code === "eng")?.files).toBe(1);
    }
    // sélection explicitement vide partout : « Aucune sélection »
    {
      const fs = [withLangs("a", ["fre"], []), withLangs("b", ["fre"], [])];
      const a = aggregateAudioLangs(fs, ctx({ selAudio: new Map([["a", new Set<string>()], ["b", new Set<string>()]]) }));
      expect(a.codes).toEqual([]);
      expect(a.emptySelection).toBe(true);
      const sum = langsSummary(a, "Aucune piste audio");
      expect(sum.text).toBe("Aucune sélection");
      expect(sum.muted).toBe(true);
    }
    // aucune piste : message d'absence, pas « Aucune sélection »
    {
      const fs = [withLangs("a", [], []), withLangs("b", [], [])];
      const a = aggregateAudioLangs(fs, ctx());
      expect(a.emptySelection).toBe(false);
      expect(a.tracklessCount).toBe(2);
      expect(langsSummary(a, "Aucune piste audio").text).toBe("Aucune piste audio");
    }
    // sous-titres externes comptés (langues effectives)
    {
      const f = withLangs("a", [], [], { external_subs: [{ language: "fre" }] as unknown as AppFile["external_subs"] });
      expect(aggregateSubLangs([f], ctx()).codes).toEqual(["fre"]);
    }
    // corrections und déjà posées (mono) : langue effective
    {
      const f = withLangs("a", ["und"], []);
      const a = aggregateAudioLangs([f], ctx({ audioOverrides: { a: { 1: "fre" } } }));
      expect(a.codes).toEqual(["fre"]);
    }
  });
});

describe("langsSummary / forcedLangsText (format)", () => {
  const agg = (n: number) => aggregateAudioLangs(
    [withLangs("a", ["fre", "eng", "jpn", "ger", "spa"].slice(0, n), [])], ctx(),
  );
  it("langsSummary / forcedLangsText (format)", () => {
    // 2 langues, 3 fichiers
    {
      const fs = [withLangs("a", ["fre", "eng"], []), withLangs("b", ["fre"], []), withLangs("c", ["eng"], [])];
      expect(langsSummary(aggregateAudioLangs(fs, ctx()), "").text).toBe("eng, fre (2 langues, 3 fichiers)");
    }
    // 1 langue, 1 fichier : singulier
    { expect(langsSummary(agg(1), "").text).toBe("fre (1 langue, 1 fichier)"); }
    // plus de 3 langues : tronqué + infobulle
    {
      const s = langsSummary(agg(5), "");
      expect(s.text.endsWith("… (5 langues, 1 fichier)")).toBe(true);
      expect(s.title?.split(", ")).toHaveLength(5);
    }
    // forcé
    {
      expect(forcedLangsText(["fre", "eng"]).text).toBe("fre, eng (2 langues)");
      expect(forcedLangsText([]).text).toBe("Aucune langue");
    }
  });
});

describe("availableAudioLangs / availableSubLangs : tri", () => {
  it("availableAudioLangs / availableSubLangs : tri", () => {
    // fréquence décroissante puis alphabétique
    {
      const fs = [
        withLangs("a", ["fre", "eng", "jpn"], ["fre"]),
        withLangs("b", ["fre", "ger"], ["eng"]),
        withLangs("c", ["fre", "eng"], ["fre"]),
      ];
      expect(availableAudioLangs(fs, ctx())).toEqual([
        { code: "fre", frequency: 3 }, { code: "eng", frequency: 2 }, { code: "ger", frequency: 1 }, { code: "jpn", frequency: 1 },
      ]);
      expect(availableSubLangs(fs, ctx())).toEqual([{ code: "fre", frequency: 2 }, { code: "eng", frequency: 1 }]);
    }
    // une langue sélectionnée mais absente des pistes reste proposée (fréquence 0)
    {
      const fs = [withLangs("a", ["fre"], [])];
      const r = availableAudioLangs(fs, ctx({ selAudio: new Map([["a", new Set(["fre", "kor"])]]) }));
      expect(r).toEqual([{ code: "fre", frequency: 1 }, { code: "kor", frequency: 0 }]);
    }
    // cas vide
    {
      expect(availableAudioLangs([], ctx())).toEqual([]);
      expect(availableSubLangs([withLangs("a", ["fre"], [])], ctx())).toEqual([]);
    }
  });
});

describe("countUndAudio / countUndSubs", () => {
  it("countUndAudio / countUndSubs", () => {
    // nominal : pistes und (et vides) de tous les fichiers
    {
      const fs = [withLangs("a", ["und", "fre", "und"], ["und"]), withLangs("b", [""], ["fre", "und"])];
      expect(countUndAudio(fs)).toBe(3);
      expect(countUndSubs(fs)).toBe(2);
    }
    // vide : aucune piste und
    {
      const fs = [withLangs("a", ["fre"], ["eng"])];
      expect(countUndAudio(fs)).toBe(0);
      expect(countUndSubs(fs)).toBe(0);
      expect(countUndAudio([])).toBe(0);
    }
    // partiel : certains fichiers sans piste und
    {
      const fs = [withLangs("a", ["fre"], []), withLangs("b", ["und"], ["und", "und"]), withLangs("c", [], [])];
      expect(countUndAudio(fs)).toBe(1);
      expect(countUndSubs(fs)).toBe(2);
    }
    // une piste déjà corrigée une à une n'est pas comptée
    {
      const fs = [withLangs("a", ["und", "und"], [])];
      expect(countUndAudio(fs, { a: { 1: "fre" } })).toBe(1);
    }
    // la vidéo n'est jamais comptée
    {
      expect(countUndAudio([withLangs("a", [], [])])).toBe(0);
    }
    // libellé du compteur
    {
      expect(undCounterText("audio", 3, "Français (FRE)")).toBe("3 pistes audio sans langue seront assignées à Français (FRE)");
      expect(undCounterText("audio", 1, "Français (FRE)")).toBe("1 piste audio sans langue sera assignée à Français (FRE)");
      expect(undCounterText("subtitle", 2, "Anglais (ENG)")).toBe("2 sous-titres sans langue seront assignées à Anglais (ENG)");
    }
  });
});

describe("brouillon : Forcer langues", () => {
  const fs = [withLangs("a", ["fre", "eng"], ["fre"]), withLangs("b", ["fre"], ["fre", "eng"])];
  const cur = { audio: aggregateAudioLangs(fs, ctx()), subs: aggregateSubLangs(fs, ctx()) };
  const base = [{ label: "Conteneur", values: ["MKV"], isDistinct: false }];
  it("brouillon : Forcer langues", () => {
    // Conserver : lignes langues = valeurs actuelles, récap existant intact
    {
      const r = applyLangsPending(base, cur, {});
      expect(r[0]).toEqual(base[0]);
      expect(r.map((x) => x.label)).toEqual(["Conteneur", "Langues audio", "Langues sous-titres"]);
      expect(rowDisplay(r[1]).text).toBe("fre, eng (2 langues, 2 fichiers)");
    }
    // Forcer : affiche ce qui sera appliqué
    {
      const r = applyLangsPending(base, cur, { langsOverride: { audio: ["fre"], subs: [] } });
      expect(rowDisplay(r[1]).text).toBe("fre (1 langue)");
      expect(rowDisplay(r[2]).text).toBe("Aucune langue");
    }
    // Forcer + UND : rappel du compteur ; null ou N = 0 : rien
    {
      const p: PendingConfig = { langsOverride: { audio: ["fre"], subs: ["fre"] }, undAudioLang: "fre", undSubsLang: null };
      const r = applyLangsPending(base, cur, p, { audio: 2, subs: 4 }, () => "Français (FRE)");
      expect(rowDisplay(r[1]).text).toBe("fre (1 langue) · 2 pistes audio sans langue seront assignées à Français (FRE)");
      expect(rowDisplay(r[2]).text).toBe("fre (1 langue)");
      const r0 = applyLangsPending(base, cur, p, { audio: 0, subs: 0 });
      expect(rowDisplay(r0[1]).text).toBe("fre (1 langue)");
    }
    // rowDisplay : lignes sans texte → format C1
    {
      expect(rowDisplay({ label: "Codec", values: ["a", "b"], isDistinct: true }).text).toBe("2 distincts (a, b)");
    }
  });
});

describe("brouillon : champs UND / reset langues", () => {
  it("brouillon : champs UND / reset langues", () => {
    // hasPending : langsOverride ou langue UND non nulle
    {
      expect(hasPending({ langsOverride: { audio: [], subs: [] } })).toBe(true);
      expect(hasPending({ undAudioLang: "fre" })).toBe(true);
      expect(hasPending({ undAudioLang: null, undSubsLang: null })).toBe(false);
    }
    // withoutLangs retire langues + UND, garde Type / Préréglage
    {
      const p: PendingConfig = { typeOverride: "movie", presetOverride: null, langsOverride: { audio: ["fre"], subs: [] }, undAudioLang: "fre", undSubsLang: "eng" };
      expect(withoutLangs(p)).toEqual({ typeOverride: "movie", presetOverride: null });
    }
  });
});

describe("visibleLangs (dépliage)", () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ code: `l${i}`, frequency: n - i }));
  it("visibleLangs (dépliage)", () => {
    // ≤ 8 : tout est visible
    { expect(visibleLangs(mk(8), new Set(), false)).toEqual({ shown: mk(8), hidden: 0 }); }
    // > 8 : 6 premières + « N autres »
    {
      const r = visibleLangs(mk(10), new Set(), false);
      expect(r.shown).toHaveLength(6);
      expect(r.hidden).toBe(4);
    }
    // une chip active au-delà reste visible
    {
      const r = visibleLangs(mk(10), new Set(["l9"]), false);
      expect(r.shown.map((x) => x.code)).toEqual(["l0", "l1", "l2", "l3", "l4", "l5", "l9"]);
      expect(r.hidden).toBe(3);
    }
    // déplié : tout
    { expect(visibleLangs(mk(10), new Set(), true).hidden).toBe(0); }
  });
});
