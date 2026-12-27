import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri (buildJob passe par previewCommand → invoke) ─────────────────
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => vi.fn()),
}));

const {
  ATTR_FLAGS,
  activeAttrLabels,
  attrFlagsFor,
  setAttrFlag,
  setAttrFlagMany,
  shownAttrFlag,
  sourceAttrFlag,
  autoIncludedIndexes,
  clearAudioSettings,
  clearVideoSettings,
  hasVideoSettings,
  setVideoLanguage,
  setVideoTitle,
  videoLanguage,
  clearIncluded,
  hasSelectionEdits,
  stripSelection,
  effectiveAudio,
  formatBitrate,
  formatSampleRate,
  hasAudioSettings,
  secondsToDelayMs,
  technicalDetails,
  setIncluded,
  cloneTrackEdits,
  includedIndexes,
  keepIncludedOnLangChange,
  isEmptyTrackEdits,
  moveItem,
  normalizeTrackEdits,
  orderedIndexes,
  patchEdit,
  setDefaultFlag,
  shownFlag,
  sourceFlags,
  trackEditCount,
} = await import("../encoding/trackEdits");
const { autoTrackTitle } = await import("../encoding/trackTitles");
const { filesStore } = await import("../files/files.store.svelte");
const { encodingStore } = await import("../encoding/encoding.store.svelte");

import type { AppFile, FileTrackEdits, StreamInfo } from "../types";

// ─── Fabriques ────────────────────────────────────────────────────────────────

function st(index: number, codec_type: string, language: string, title = ""): StreamInfo {
  return { index, codec_type, codec_name: codec_type === "audio" ? "ac3" : "subrip", language, title };
}

/** 0 vidéo · audio 1 jpn, 2 fre, 3 eng · ST 4 eng, 5 fre, 6 fre « Forced » */
const STREAMS: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "hevc", language: "und" },
  st(1, "audio", "jpn"),
  st(2, "audio", "fre"),
  st(3, "audio", "eng", "Commentary"),
  st(4, "subtitle", "eng"),
  st(5, "subtitle", "fre"),
  st(6, "subtitle", "fre", "Forced"),
];

const none = (): FileTrackEdits => ({ edits: {}, audio_order: [], sub_order: [] });

function makeFile(path = "D:\\in\\film.mkv"): AppFile {
  return {
    path,
    filename: "film.mkv",
    size_mb: 1000,
    duration_secs: 3600,
    fps: 24,
    audio_langs: ["jpn", "fre", "eng"],
    sub_langs: ["eng", "fre"],
    streams: STREAMS,
    status: "ready",
    output_name: "film",
    output_ext: ".mkv",
    sub_extract_status: "none",
    external_subs: [],
  } as AppFile;
}

// ─── Modèle pur ───────────────────────────────────────────────────────────────

describe("orderedIndexes", () => {
  it("orderedIndexes", () => {
    // ordre vide → ordre de la source, par type
    {
      expect(orderedIndexes(STREAMS, "audio", [])).toEqual([1, 2, 3]);
      expect(orderedIndexes(STREAMS, "subtitle", [])).toEqual([4, 5, 6]);
    }
    // les pistes citées passent devant, les autres suivent dans l'ordre de la source
    {
      expect(orderedIndexes(STREAMS, "audio", [3, 1])).toEqual([3, 1, 2]);
    }
    // ignore les index inconnus, d'un autre type ou répétés (même sémantique que Rust)
    {
      expect(orderedIndexes(STREAMS, "audio", [9, 5, 2, 2])).toEqual([2, 1, 3]);
    }
  });
});


describe("patchEdit", () => {
  it("patchEdit", () => {
    // fusionne, retire un champ avec undefined, supprime la clé quand plus rien ne change
    {
      let t = patchEdit(none(), 2, { title: "VFF", forced: true });
      expect(t.edits["2"]).toEqual({ title: "VFF", forced: true });
      t = patchEdit(t, 2, { title: undefined });
      expect(t.edits["2"]).toEqual({ forced: true });
      t = patchEdit(t, 2, { forced: undefined });
      expect(t.edits).toEqual({});
    }
    // un titre vide est une vraie correction (efface le titre), pas une absence
    {
      const t = patchEdit(none(), 3, { title: "" });
      expect(t.edits["3"]).toEqual({ title: "" });
      expect(isEmptyTrackEdits(t)).toBe(false);
    }
  });

});

describe("setDefaultFlag", () => {
  it("désigner une piste la rend seule « défaut » : les autres reçoivent un non explicite", () => {
    const t = setDefaultFlag(none(), 2, true, [1, 2, 3]);
    expect(t.edits["1"].default).toBe(false);
    expect(t.edits["2"].default).toBe(true);
    expect(t.edits["3"].default).toBe(false);
  });

});

describe("normalizeTrackEdits", () => {
  it("un ordre identique à celui de la source est stocké vide", () => {
    const t = normalizeTrackEdits({ edits: {}, audio_order: [1, 2, 3], sub_order: [] }, STREAMS);
    expect(t.audio_order).toEqual([]);
  });

});


describe("includedIndexes", () => {
  it("garde les pistes dont la langue effective est cochée", () => {
    expect([...includedIndexes(STREAMS, "audio", new Set(["jpn", "fre"]), undefined)]).toEqual([1, 2]);
  });

});

// ─── Store + job envoyé au backend ────────────────────────────────────────────

describe("filesStore — corrections de pistes", () => {
  beforeEach(() => filesStore.clearAll());

  it("stocke une copie, et une valeur vide retire l'entrée", () => {
    const t: FileTrackEdits = { edits: { "2": { title: "VFF" } }, audio_order: [], sub_order: [] };
    filesStore.setFileTrackEdits("a", t);
    expect(filesStore.trackEdits["a"].edits["2"].title).toBe("VFF");

    t.edits["2"].title = "muté après coup";
    expect(filesStore.trackEdits["a"].edits["2"].title).toBe("VFF");

    filesStore.setFileTrackEdits("a", none());
    expect("a" in filesStore.trackEdits).toBe(false);
  });

});

describe("buildJob — corrections de pistes", () => {
  beforeEach(() => {
    filesStore.clearAll();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
  });

  async function sentJob(f: AppFile) {
    await encodingStore.previewCommand(f, "D:\\out");
    return invokeMock.mock.calls.at(-1)![1].job as Record<string, unknown>;
  }

  it("buildJob — corrections de pistes", async () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      invokeMock.mockReset();
      invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
    };
    // sans correction : valeurs neutres (la commande reste celle d'avant)
    {
      resetBeforeTest();
      const job = await sentJob(makeFile());
      expect(job.track_edits).toEqual({});
      expect(job.audio_order).toEqual([]);
      expect(job.sub_order).toEqual([]);
    }
    // avec corrections : ordre, titres et drapeaux partent dans le job
    {
      resetBeforeTest();
      const f = makeFile();
      filesStore.setFileTrackEdits(f.path, {
        edits: { "2": { title: "VFF", default: true }, "6": { forced: true } },
        audio_order: [2, 1, 3],
        sub_order: [6, 5, 4],
      });
      const job = await sentJob(f);
      expect(job.track_edits).toEqual({ "2": { title: "VFF", default: true }, "6": { forced: true } });
      expect(job.audio_order).toEqual([2, 1, 3]);
      expect(job.sub_order).toEqual([6, 5, 4]);
    }
    // le job ne partage aucun objet avec le store
    {
      resetBeforeTest();
      const f = makeFile();
      filesStore.setFileTrackEdits(f.path, { edits: { "2": { title: "VFF" } }, audio_order: [], sub_order: [] });
      const job = await sentJob(f);
      (job.track_edits as Record<string, { title: string }>)["2"].title = "muté";
      expect(filesStore.trackEdits[f.path].edits["2"].title).toBe("VFF");
    }
    // les corrections d'un fichier n'atteignent pas un autre fichier
    {
      resetBeforeTest();
      filesStore.setFileTrackEdits("autre", { edits: { "2": { forced: true } }, audio_order: [], sub_order: [] });
      const job = await sentJob(makeFile());
      expect(job.track_edits).toEqual({});
    }
  });
});

// ─── Inclusion manuelle (cases à cocher du panneau déplié) ────────────────────
describe("inclusion manuelle des pistes", () => {
  const streams = [
    { index: 1, codec_type: "audio", codec_name: "ac3", language: "fre" },
    { index: 2, codec_type: "audio", codec_name: "dts", language: "eng" },
    { index: 3, codec_type: "subtitle", codec_name: "srt", language: "eng" },
  ] as StreamInfo[];
  const empty = (): FileTrackEdits => ({ edits: {}, audio_order: [], sub_order: [] });
  const sel = new Set(["fre"]);

  it("inclusion manuelle des pistes", () => {
    // sans correction : la règle de langue décide
    {
      expect([...includedIndexes(streams, "audio", sel, undefined)]).toEqual([1]);
      expect([...autoIncludedIndexes(streams, "audio", sel, undefined)]).toEqual([1]);
    }
    // une case cochée à la main l'emporte sur la langue
    {
      const t = setIncluded(empty(), 2, true, autoIncludedIndexes(streams, "audio", sel, undefined));
      expect(t.edits["2"]).toEqual({ included: true });
      expect([...includedIndexes(streams, "audio", sel, undefined, t)].sort()).toEqual([1, 2]);
    }
    // décocher une piste retenue par la langue la retire de la sortie
    {
      const t = setIncluded(empty(), 1, false, autoIncludedIndexes(streams, "audio", sel, undefined));
      expect([...includedIndexes(streams, "audio", sel, undefined, t)]).toEqual([]);
    }
    // revenir à la valeur automatique retire la correction
    {
      const auto = autoIncludedIndexes(streams, "audio", sel, undefined);
      let t = setIncluded(empty(), 2, true, auto);
      t = setIncluded(t, 2, false, auto);
      expect(t.edits["2"]).toBeUndefined();
      expect(isEmptyTrackEdits(t)).toBe(true);
    }
    // clearIncluded rend les cases d'un type à la règle automatique
    {
      const auto = autoIncludedIndexes(streams, "audio", sel, undefined);
      let t = setIncluded(empty(), 2, true, auto);
      t = patchEdit(t, 1, { title: "VFF" });
      t = clearIncluded(t, streams, "audio");
      expect(t.edits["2"]).toBeUndefined();
      expect(t.edits["1"]).toEqual({ title: "VFF" });
    }
    // l'inclusion compte comme une correction
    {
      const t = setIncluded(empty(), 2, true, new Set<number>());
      expect(isEmptyTrackEdits(t)).toBe(false);
      expect(trackEditCount(t)).toBe(1);
      expect(normalizeTrackEdits(t, streams).edits["2"]).toEqual({ included: true });
    }
  });
});


// ─── Réglages audio par piste ─────────────────────────────────────────────────

const EMPTY = { edits: {}, audio_order: [], sub_order: [] };

describe("réglages audio par piste", () => {
  it("réglages audio par piste", () => {
    // un décalage nul n'est pas stocké (la correction disparaît)
    {
      const withDelay = patchEdit(EMPTY, 1, { audio_delay_ms: 500 });
      expect(withDelay.edits["1"].audio_delay_ms).toBe(500);
      expect(patchEdit(withDelay, 1, { audio_delay_ms: 0 }).edits["1"]).toBeUndefined();
    }
    // compte la piste comme corrigée et sait la réinitialiser sans toucher au titre
    {
      let t = patchEdit(EMPTY, 1, { title: "VFF", normalize: true, audio_codec: "opus" });
      expect(trackEditCount(t)).toBe(1);
      expect(hasAudioSettings(t.edits["1"])).toBe(true);
      t = clearAudioSettings(t, 1);
      expect(t.edits["1"]).toEqual({ title: "VFF" });
      expect(hasAudioSettings(t.edits["1"])).toBe(false);
    }
    // secondsToDelayMs arrondit, borne et ignore les valeurs invalides
    {
      expect(secondsToDelayMs(0.25)).toBe(250);
      expect(secondsToDelayMs(-1.2346)).toBe(-1235);
      expect(secondsToDelayMs(99999)).toBe(600_000);
      expect(secondsToDelayMs(Number.NaN)).toBe(0);
    }
    // effectiveAudio : la correction l'emporte sur la règle, la normalisation force le ré-encodage
    {
      const copyRule = { action: "copy" as const, targetCodec: "aac" as const };
      expect(effectiveAudio(undefined, copyRule)).toMatchObject({ action: "copy", forcedByNormalize: false });
      expect(effectiveAudio({ audio_action: "reencode", audio_codec: "opus" }, copyRule)).toMatchObject({
        action: "reencode",
        targetCodec: "opus",
      });
      expect(effectiveAudio({ normalize: true }, copyRule)).toMatchObject({
        action: "reencode",
        targetCodec: "aac",
        forcedByNormalize: true,
      });
      // Règle déjà en ré-encodage : normaliser n'y change rien d'« imposé ».
      expect(effectiveAudio({ normalize: true }, { action: "reencode", targetCodec: "ac3" }).forcedByNormalize).toBe(false);
    }
  });
});

describe("détails techniques d'une piste", () => {
  it("détails techniques d'une piste", () => {
    // formate débit et fréquence
    {
      expect(formatBitrate(640_000)).toBe("640 kb/s");
      expect(formatBitrate(4_200_000)).toBe("4,2 Mb/s");
      expect(formatBitrate(null)).toBeNull();
      expect(formatSampleRate(48000)).toBe("48 kHz");
      expect(formatSampleRate(44100)).toBe("44,1 kHz");
    }
    // n'affiche que les valeurs connues (jamais de « — »)
    {
      const stream = { index: 1, codec_type: "audio", codec_name: "eac3", language: "jpn", channels: 6 } as any;
      expect(technicalDetails(stream, undefined)).toEqual([
        { label: "Codec", value: "EAC3" },
        { label: "Canaux", value: "6" },
      ]);
      const lines = technicalDetails(stream, {
        index: 1,
        profile: "LC",
        channels: 6,
        channel_layout: "5.1(side)",
        sample_rate: 48000,
        bit_rate: 640000,
        default_flag: true,
      } as any);
      expect(lines).toContainEqual({ label: "Canaux", value: "6 (5.1(side))" });
      expect(lines).toContainEqual({ label: "Débit", value: "640 kb/s" });
      expect(lines).toContainEqual({ label: "Défaut (source)", value: "oui" });
    }
  });
});

describe("keepIncludedOnLangChange", () => {
  const sel = new Set(["fre"]);

  it("keepIncludedOnLangChange", () => {
    // garde une piste incluse quand sa nouvelle langue n'est pas cochée (correction figée)
    {
      // piste 2 « fre » incluse par la règle ; elle devient « eng » (non cochée) mais doit rester incluse
      const next = keepIncludedOnLangChange(none(), STREAMS, "audio", 2, true, sel, undefined, "eng");
      expect(next.edits["2"]?.included).toBe(true);
    }
    // garde une piste exclue quand sa nouvelle langue est cochée
    {
      // piste 1 « jpn » exclue ; elle devient « fre » (cochée) mais doit rester exclue
      const next = keepIncludedOnLangChange(none(), STREAMS, "audio", 1, false, sel, undefined, "fre");
      expect(next.edits["1"]?.included).toBe(false);
    }
    // ne crée aucune correction quand l'état voulu suit déjà la nouvelle règle
    {
      const next = keepIncludedOnLangChange(none(), STREAMS, "audio", 1, true, sel, undefined, "fre");
      expect(next.edits["1"]).toBeUndefined();
    }
    // retire une ancienne case manuelle devenue inutile
    {
      const before = patchEdit(none(), 2, { included: false });
      const next = keepIncludedOnLangChange(before, STREAMS, "audio", 2, false, sel, undefined, "eng");
      expect(next.edits["2"]).toBeUndefined();
    }
    // tient compte des autres corrections de langue du fichier
    {
      // piste 1 déjà corrigée en « fre » : seule la piste 3 change ici
      const next = keepIncludedOnLangChange(none(), STREAMS, "audio", 3, true, sel, { "1": "fre" }, "fre");
      expect(next.edits["3"]).toBeUndefined();
    }
  });
});

// ─── Piste vidéo : titre et langue ───────────────────────────────────────────

describe("piste vidéo — titre et langue", () => {
  const video = { index: 0, language: "und", title: "" };

  it("piste vidéo — titre et langue", () => {
    // la langue de la source est affichée tant qu'aucune correction n'existe
    {
      expect(videoLanguage(video, undefined)).toBe("und");
      expect(videoLanguage({ language: "" }, undefined)).toBe("und");
      expect(videoLanguage({ language: "jpn" }, undefined)).toBe("jpn");
    }
    // impose une langue et un titre, et les compte comme une correction
    {
      let t = setVideoLanguage(none(), video, "jpn");
      t = setVideoTitle(t, video, "Main video", "");
      expect(t.edits["0"]).toEqual({ language: "jpn", title: "Main video" });
      expect(videoLanguage(video, t.edits["0"])).toBe("jpn");
      expect(hasVideoSettings(t.edits["0"])).toBe(true);
      expect(isEmptyTrackEdits(t)).toBe(false);
      expect(trackEditCount(t)).toBe(1);
    }
    // revenir à la valeur de la source retire la correction
    {
      const withLang = setVideoLanguage(none(), video, "jpn");
      expect(setVideoLanguage(withLang, video, "und").edits["0"]).toBeUndefined();
  
      const src = { index: 0, language: "jpn", title: "Source" };
      expect(setVideoTitle(none(), src, "Source", "Source").edits["0"]).toBeUndefined();
      expect(setVideoLanguage(none(), src, "jpn").edits["0"]).toBeUndefined();
    }
    // un titre vide est une correction (efface le titre de la source)
    {
      const src = { index: 0, language: "und", title: "Source" };
      const t = setVideoTitle(none(), src, "", "Source");
      expect(t.edits["0"]).toEqual({ title: "" });
      expect(hasVideoSettings(t.edits["0"])).toBe(true);
    }
    // clearVideoSettings ne retire que le titre et la langue
    {
      let t = setVideoLanguage(none(), video, "eng");
      t = patchEdit(t, 0, { title: "X" });
      expect(clearVideoSettings(t, 0).edits["0"]).toBeUndefined();
    }
    // normalizeTrackEdits et cloneTrackEdits conservent la langue de la vidéo
    {
      const t = setVideoLanguage(none(), video, "fre");
      expect(normalizeTrackEdits(t, STREAMS).edits["0"]).toEqual({ language: "fre" });
      expect(cloneTrackEdits(t).edits["0"]).toEqual({ language: "fre" });
    }
  });
});

describe("piste vidéo — titre automatique selon le mode des titres de pistes", () => {
  const vid: StreamInfo = { index: 0, codec_type: "video", codec_name: "hevc", language: "und", title: "Source" };
  const ctx = (mode: "keep" | "clear" | "normalize") => ({ lang: "und", mode });

  it("piste vidéo — titre automatique selon le mode des titres de pistes", () => {
    // « effacer » vide le titre de la vidéo
    {
      expect(autoTrackTitle(vid, ctx("clear"))).toBe("");
    }
    // « conserver » garde le titre de la source
    {
      expect(autoTrackTitle(vid, ctx("keep"))).toBe("Source");
    }
    // « normaliser » donne résolution + codec de la sortie
    {
      const v = { ...vid, width: 1920, height: 1080 };
      expect(autoTrackTitle(v, ctx("normalize"))).toBe("1080p HEVC");
      expect(autoTrackTitle({ ...v, codec_name: "h264" }, { ...ctx("normalize"), videoMode: "copy" })).toBe("1080p H.264");
      // Ré-encodage NVENC : la sortie est en HEVC quel que soit le codec source.
      expect(autoTrackTitle({ ...v, codec_name: "h264" }, { ...ctx("normalize"), videoMode: "encode" })).toBe("1080p HEVC");
      // Dimensions inconnues : titre de la source conservé.
      expect(autoTrackTitle(vid, ctx("normalize"))).toBe("Source");
    }
    // saisir le titre automatique retire la correction, un autre titre l'impose
    {
      const auto = autoTrackTitle(vid, ctx("clear"));
      expect(setVideoTitle(none(), vid, auto, auto).edits["0"]).toBeUndefined();
      expect(setVideoTitle(none(), vid, "Source", auto).edits["0"]).toEqual({ title: "Source" });
    }
  });
});


describe("drapeaux d'attribut (SDH, audiodescription, commentaire, langue originale)", () => {
  const extras = [
    { index: 3, hearing_impaired_flag: true, comment_flag: false },
    { index: 4, visual_impaired_flag: false },
  ] as never;

  it("drapeaux d'attribut (SDH, audiodescription, commentaire, langue originale)", () => {
    // n'expose que les attributs applicables au type de piste
    {
      expect(attrFlagsFor("subtitle").map((a: { field: string }) => a.field)).toEqual(["hearing_impaired", "commentary", "original"]);
      expect(attrFlagsFor("audio").map((a: { field: string }) => a.field)).toEqual(["visual_impaired", "commentary", "original"]);
      expect(attrFlagsFor("video")).toEqual([]);
      expect(ATTR_FLAGS).toHaveLength(4);
    }
    // lit la source, la correction manuelle l'emporte, « non » par défaut
    {
      expect(sourceAttrFlag(extras, 3, "hearing_impaired")).toBe(true);
      expect(sourceAttrFlag(extras, 9, "hearing_impaired")).toBeUndefined();
      expect(shownAttrFlag(undefined, "hearing_impaired", extras, 3)).toBe(true);
      expect(shownAttrFlag({ hearing_impaired: false }, "hearing_impaired", extras, 3)).toBe(false);
      expect(shownAttrFlag(undefined, "original", extras, 3)).toBe(false);
    }
    // impose un flag différent de la source, retire la correction quand on y revient
    {
      let t = setAttrFlag(none(), 5, "visual_impaired", true, extras);
      expect(t.edits["5"]).toEqual({ visual_impaired: true });
      t = setAttrFlag(t, 5, "visual_impaired", false, extras);
      expect(t.edits).toEqual({});
      // source déjà « oui » : décocher est une vraie correction
      t = setAttrFlag(none(), 3, "hearing_impaired", false, extras);
      expect(t.edits["3"]).toEqual({ hearing_impaired: false });
      t = setAttrFlag(t, 3, "hearing_impaired", true, extras);
      expect(t.edits).toEqual({});
    }
    // compte comme correction et survit à normalizeTrackEdits
    {
      const t = setAttrFlag(none(), 5, "commentary", true, undefined);
      expect(isEmptyTrackEdits(t)).toBe(false);
      expect(trackEditCount(t)).toBe(1);
      expect(normalizeTrackEdits(t, STREAMS).edits["5"]).toEqual({ commentary: true });
    }
    // action groupée : même règle que pour une piste
    {
      const t = setAttrFlagMany(none(), [3, 5], "hearing_impaired", true, extras);
      expect(t.edits["3"]).toBeUndefined(); // déjà « oui » dans la source
      expect(t.edits["5"]).toEqual({ hearing_impaired: true });
    }
    // liste les attributs actifs d'une piste
    {
      expect(activeAttrLabels(undefined, extras, 3, "subtitle")).toEqual(["SDH"]);
      expect(activeAttrLabels({ commentary: true, hearing_impaired: false }, extras, 3, "subtitle")).toEqual(["Commentaire"]);
      expect(activeAttrLabels(undefined, undefined, 3, "audio")).toEqual([]);
    }
    // technicalDetails mentionne les attributs actifs de la source seulement
    {
      const sub = { index: 3, codec_type: "subtitle", codec_name: "subrip" } as never;
      const lines = technicalDetails(sub, { index: 3, hearing_impaired_flag: true, comment_flag: false } as never);
      expect(lines).toContainEqual({ label: "Sourds et malentendants (source)", value: "oui" });
      expect(lines.some((l: { label: string }) => l.label.startsWith("Commentaire"))).toBe(false);
    }
  });
});

describe("stripSelection", () => {
  const edits = {
    edits: { "1": { included: false, title: "VF" }, "2": { included: true, default: true }, "3": { forced: true, sub_delay_ms: 120 } },
    audio_order: [2, 1], sub_order: [],
  };
  it("annule les choix gardée / défaut / forcée, garde titres, décalages et ordre", () => {
    expect(stripSelection(edits)).toEqual({ edits: { "1": { title: "VF" }, "3": { sub_delay_ms: 120 } }, audio_order: [2, 1], sub_order: [] });
    expect(edits.edits["1"].included).toBe(false);
  });
  it("hasSelectionEdits : seulement les choix de sélection", () => {
    expect(hasSelectionEdits(edits)).toBe(true);
    expect(hasSelectionEdits(stripSelection(edits))).toBe(false);
    expect(hasSelectionEdits(undefined)).toBe(false);
  });
});
