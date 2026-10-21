import { describe, it, expect } from "vitest";
import {
  aggregateEncodingRecap, aggregatePresets, aggregateTypes, applyPendingToRecap, formatDistinct, hasPending,
  lockedSummary, lockedText, ownPresetId, previewPresetId, targetsSignature, type PendingConfig, type PreviewDeps,
} from "$lib/inspector/configModel";
import type { RecapItem } from "$lib/stores/encoding/profileRecap";
import type { AppFile } from "$lib/stores/types";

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
  "": [{ label: "Vidéo", value: "HEVC NVENC · CRF 24" }, { label: "Conteneur", value: "MKV" }],
  hevc1080: [{ label: "Vidéo", value: "HEVC NVENC · CRF 22" }, { label: "Conteneur", value: "MKV" }],
  hevc2160: [{ label: "Vidéo", value: "H.264 NVENC · CRF 20" }, { label: "Conteneur", value: "MP4" }],
  auto_series: [{ label: "Vidéo", value: "HEVC NVENC · CRF 26" }, { label: "Conteneur", value: "MKV" }],
};
const deps = (over: Partial<PreviewDeps> = {}): PreviewDeps => ({
  recapFor: (id) => RECAPS[id ?? ""],
  autoPresetFor: (_s, key) => (key === "series" ? "auto_series" : null),
  canSetType: (f) => f.status === "ready",
  canSetPreset: (f) => f.status === "ready",
  ...over,
});

describe("aggregateTypes", () => {
  it("1 fichier : une valeur, pas distinct", () => {
    const a = aggregateTypes([movie("a")]);
    expect(a.values).toEqual(["movie"]);
    expect(a.labels).toEqual(["Film"]);
    expect(a.isDistinct).toBe(false);
  });
  it("N fichiers du même type : une seule valeur", () => {
    const a = aggregateTypes([movie("a"), movie("b"), movie("c")]);
    expect(a.values).toEqual(["movie"]);
    expect(a.isDistinct).toBe(false);
  });
  it("types distincts : ordre d'apparition, sans doublon", () => {
    const a = aggregateTypes([movie("a"), series("b"), movie("c")]);
    expect(a.values).toEqual(["movie", "series"]);
    expect(a.labels).toEqual(["Film", "Série"]);
    expect(a.isDistinct).toBe(true);
  });
});

describe("aggregatePresets", () => {
  it("Par défaut + préréglage nommé", () => {
    const a = aggregatePresets([movie("a"), movie("b", { preset_id: "hevc1080" })], KNOWN, labelOf);
    expect(a.values).toEqual([null, "hevc1080"]);
    expect(a.labels).toEqual(["Par défaut", "HEVC 1080p"]);
    expect(a.isDistinct).toBe(true);
  });
  it("préréglage disparu = Par défaut (comme le tableau)", () => {
    const a = aggregatePresets([movie("a", { preset_id: "gone" }), movie("b")], KNOWN, labelOf);
    expect(a.values).toEqual([null]);
    expect(a.isDistinct).toBe(false);
    expect(ownPresetId(movie("a", { preset_id: "gone" }), KNOWN)).toBeNull();
  });
  it("même préréglage partout : pas distinct", () => {
    const a = aggregatePresets([movie("a", { preset_id: "hevc2160" }), movie("b", { preset_id: "hevc2160" })], KNOWN, labelOf);
    expect(a.labels).toEqual(["HEVC 2160p"]);
    expect(a.isDistinct).toBe(false);
  });
});

describe("formatDistinct (format C1)", () => {
  it("1 valeur : telle quelle", () => expect(formatDistinct(["HEVC"]).text).toBe("HEVC"));
  it("2 valeurs : « 2 distincts (A, B) »", () => expect(formatDistinct(["HEVC", "H.264"]).text).toBe("2 distincts (HEVC, H.264)"));
  it("plus de 3 : tronqué + infobulle complète", () => {
    const d = formatDistinct(["a", "b", "c", "d"]);
    expect(d.text).toBe("4 distincts (a, b, c…)");
    expect(d.title).toBe("a\nb\nc\nd");
  });
  it("aucune valeur : vide", () => expect(formatDistinct([]).text).toBe(""));
});

describe("aggregateEncodingRecap", () => {
  it("1 fichier : lignes telles quelles, pas distinct", () => {
    const r = aggregateEncodingRecap([RECAPS[""]]);
    expect(r).toEqual([
      { label: "Vidéo", values: ["HEVC NVENC · CRF 24"], isDistinct: false },
      { label: "Conteneur", values: ["MKV"], isDistinct: false },
    ]);
  });
  it("valeurs distinctes agrégées par libellé", () => {
    const r = aggregateEncodingRecap([RECAPS.hevc1080, RECAPS.hevc2160, RECAPS.hevc1080]);
    expect(r[0]).toEqual({ label: "Vidéo", values: ["HEVC NVENC · CRF 22", "H.264 NVENC · CRF 20"], isDistinct: true });
    expect(r[1]).toEqual({ label: "Conteneur", values: ["MKV", "MP4"], isDistinct: true });
  });
  it("ligne absente pour certains fichiers : gardée avec les valeurs présentes", () => {
    const r = aggregateEncodingRecap([[{ label: "Vitesse", value: "P5" }], [{ label: "Audio", value: "copie" }]]);
    expect(r.map((x) => x.label)).toEqual(["Vitesse", "Audio"]);
  });
  it("aucun fichier : aucune ligne", () => expect(aggregateEncodingRecap([])).toEqual([]));
});

describe("brouillon : Forcer type", () => {
  const files = [movie("a"), series("b", { preset_id: "auto_series", preset_auto: true })];
  it("rejoue les règles auto (préréglage non manuel) et agrège le résultat", () => {
    const p: PendingConfig = { typeOverride: "series" };
    expect(previewPresetId(files[0], p, deps())).toBe("auto_series");
    const r = applyPendingToRecap(files, p, deps());
    // Les deux fichiers → préréglage auto de la série : une seule valeur.
    expect(r[0]).toEqual({ label: "Vidéo", values: ["HEVC NVENC · CRF 26"], isDistinct: false });
  });
  it("préréglage choisi à la main : jamais touché", () => {
    const f = movie("a", { preset_id: "hevc2160" });
    expect(previewPresetId(f, { typeOverride: "series" }, deps())).toBe("hevc2160");
  });
  it("Auto : clé détectée sans correction", () => {
    const seen: (string | null)[] = [];
    const d = deps({ autoPresetFor: (_s, k) => (seen.push(k), null) });
    previewPresetId(series("b"), { typeOverride: "auto" }, d);
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toBeNull();
  });
  it("fichier non éligible (terminé) : inchangé", () => {
    const f = movie("a", { status: "done" });
    expect(previewPresetId(f, { typeOverride: "series" }, deps())).toBeNull();
  });
});

describe("brouillon : Forcer préréglage", () => {
  const files = [movie("a"), movie("b", { preset_id: "hevc1080" })];
  it("applique le préréglage unique à tous les fichiers éligibles", () => {
    const r = applyPendingToRecap(files, { presetOverride: "hevc2160" }, deps());
    expect(r[0]).toEqual({ label: "Vidéo", values: ["H.264 NVENC · CRF 20"], isDistinct: false });
    expect(r[1]).toEqual({ label: "Conteneur", values: ["MP4"], isDistinct: false });
  });
  it("null = Par défaut (réglages globaux)", () => {
    expect(previewPresetId(files[1], { presetOverride: null }, deps())).toBeNull();
  });
  it("gagne sur le type forcé", () => {
    expect(previewPresetId(files[0], { presetOverride: "hevc1080", typeOverride: "series" }, deps())).toBe("hevc1080");
  });
  it("fichier verrouillé : garde son préréglage", () => {
    const f = movie("c", { status: "encoding", preset_id: "hevc1080" });
    expect(previewPresetId(f, { presetOverride: "hevc2160" }, deps())).toBe("hevc1080");
  });
  it("sans brouillon : récap actuel", () => {
    const r = applyPendingToRecap(files, {}, deps());
    expect(r[0].isDistinct).toBe(true);
  });
});

describe("brouillon : utilitaires", () => {
  it("hasPending", () => {
    expect(hasPending({})).toBe(false);
    expect(hasPending({ presetOverride: null })).toBe(true);
    expect(hasPending({ typeOverride: "auto" })).toBe(true);
  });
  it("targetsSignature : ordre et chemins comptent", () => {
    expect(targetsSignature(["a", "b"])).toBe(targetsSignature(["a", "b"]));
    expect(targetsSignature(["a", "b"])).not.toBe(targetsSignature(["b", "a"]));
    expect(targetsSignature(["a"])).not.toBe(targetsSignature(["a", "b"]));
    expect(targetsSignature(["ab"])).not.toBe(targetsSignature(["a", "b"]));
  });
});

describe("fichiers verrouillés", () => {
  it("compte et formule", () => {
    const s = lockedSummary([movie("a"), movie("b", { status: "encoding" }), movie("c", { status: "done" }), movie("d", { status: "encoding" })]);
    expect(s).toEqual({ encoding: 2, queued: 0, done: 1, total: 3 });
    expect(lockedText(s)).toBe("2 fichiers en cours d'encodage, 1 fichier terminé — non modifiables en multi");
  });
  it("aucun : vide", () => expect(lockedText(lockedSummary([movie("a")]))).toBe(""));
  it("un seul : singulier", () => {
    expect(lockedText(lockedSummary([movie("a", { status: "encoding" })]))).toBe("1 fichier en cours d'encodage — non modifiable en multi");
  });
});
