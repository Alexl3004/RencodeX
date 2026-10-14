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
  cloneTrackEdits,
  includedIndexes,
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
  it("ordre vide → ordre de la source, par type", () => {
    expect(orderedIndexes(STREAMS, "audio", [])).toEqual([1, 2, 3]);
    expect(orderedIndexes(STREAMS, "subtitle", [])).toEqual([4, 5, 6]);
  });

  it("les pistes citées passent devant, les autres suivent dans l'ordre de la source", () => {
    expect(orderedIndexes(STREAMS, "audio", [3, 1])).toEqual([3, 1, 2]);
  });

  it("ignore les index inconnus, d'un autre type ou répétés (même sémantique que Rust)", () => {
    expect(orderedIndexes(STREAMS, "audio", [9, 5, 2, 2])).toEqual([2, 1, 3]);
  });
});

describe("moveItem", () => {
  it("déplace et borne la destination", () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 2, -5)).toEqual([3, 1, 2]);
    expect(moveItem([1, 2, 3], 0, 99)).toEqual([2, 3, 1]);
  });
  it("source hors bornes → copie inchangée", () => {
    const a = [1, 2];
    expect(moveItem(a, 5, 0)).toEqual([1, 2]);
    expect(moveItem(a, 5, 0)).not.toBe(a);
  });
});

describe("patchEdit", () => {
  it("fusionne, retire un champ avec undefined, supprime la clé quand plus rien ne change", () => {
    let t = patchEdit(none(), 2, { title: "VFF", forced: true });
    expect(t.edits["2"]).toEqual({ title: "VFF", forced: true });
    t = patchEdit(t, 2, { title: undefined });
    expect(t.edits["2"]).toEqual({ forced: true });
    t = patchEdit(t, 2, { forced: undefined });
    expect(t.edits).toEqual({});
  });

  it("un titre vide est une vraie correction (efface le titre), pas une absence", () => {
    const t = patchEdit(none(), 3, { title: "" });
    expect(t.edits["3"]).toEqual({ title: "" });
    expect(isEmptyTrackEdits(t)).toBe(false);
  });

  it("ne modifie pas l'objet d'origine", () => {
    const base = none();
    patchEdit(base, 1, { default: true });
    expect(base.edits).toEqual({});
  });
});

describe("setDefaultFlag", () => {
  it("désigner une piste la rend seule « défaut » : les autres reçoivent un non explicite", () => {
    const t = setDefaultFlag(none(), 2, true, [1, 2, 3]);
    expect(t.edits["1"].default).toBe(false);
    expect(t.edits["2"].default).toBe(true);
    expect(t.edits["3"].default).toBe(false);
  });

  it("retirer le drapeau ne touche que cette piste", () => {
    const t = setDefaultFlag(none(), 2, false, [1, 2, 3]);
    expect(t.edits).toEqual({ "2": { default: false } });
  });

  it("préserve titre et forcé déjà corrigés", () => {
    let t = patchEdit(none(), 1, { title: "VO", forced: true });
    t = setDefaultFlag(t, 2, true, [1, 2]);
    expect(t.edits["1"]).toEqual({ title: "VO", forced: true, default: false });
  });
});

describe("normalizeTrackEdits", () => {
  it("un ordre identique à celui de la source est stocké vide", () => {
    const t = normalizeTrackEdits({ edits: {}, audio_order: [1, 2, 3], sub_order: [] }, STREAMS);
    expect(t.audio_order).toEqual([]);
  });

  it("un ordre déplacé est complété (pistes non citées à la suite)", () => {
    const t = normalizeTrackEdits({ edits: {}, audio_order: [3], sub_order: [6, 5] }, STREAMS);
    expect(t.audio_order).toEqual([3, 1, 2]);
    expect(t.sub_order).toEqual([6, 5, 4]);
  });

  it("retire les corrections vides", () => {
    const t = normalizeTrackEdits({ edits: { "2": {}, "3": { forced: true } }, audio_order: [], sub_order: [] }, STREAMS);
    expect(t.edits).toEqual({ "3": { forced: true } });
  });
});

describe("isEmptyTrackEdits / trackEditCount / cloneTrackEdits", () => {
  it("vide, null et undefined comptent pour rien", () => {
    expect(isEmptyTrackEdits(none())).toBe(true);
    expect(isEmptyTrackEdits(null)).toBe(true);
    expect(isEmptyTrackEdits(undefined)).toBe(true);
    expect(trackEditCount(none())).toBe(0);
  });

  it("compte les pistes corrigées + un par type dont l'ordre est déplacé", () => {
    const t: FileTrackEdits = { edits: { "1": { title: "a" }, "2": { forced: true } }, audio_order: [2, 1, 3], sub_order: [] };
    expect(trackEditCount(t)).toBe(3);
  });

  it("le clone ne partage aucun objet avec l'original", () => {
    const t: FileTrackEdits = { edits: { "1": { title: "a" } }, audio_order: [1], sub_order: [] };
    const c = cloneTrackEdits(t);
    c.edits["1"].title = "b";
    c.audio_order.push(2);
    expect(t.edits["1"].title).toBe("a");
    expect(t.audio_order).toEqual([1]);
  });
});

describe("includedIndexes", () => {
  it("garde les pistes dont la langue effective est cochée", () => {
    expect([...includedIndexes(STREAMS, "audio", new Set(["jpn", "fre"]), undefined)]).toEqual([1, 2]);
  });

  it("tient compte des langues forcées sur les pistes « und »", () => {
    const streams = [...STREAMS, st(7, "audio", "und")];
    expect(includedIndexes(streams, "audio", new Set(["eng"]), { "7": "eng" }).has(7)).toBe(true);
    expect(includedIndexes(streams, "audio", new Set(["eng"]), undefined).has(7)).toBe(false);
  });
});

describe("sourceFlags / shownFlag", () => {
  const extras = [{ index: 5, default_flag: true, forced_flag: false }];

  it("lit les drapeaux de la source ; inconnus si l'analyse est ancienne", () => {
    expect(sourceFlags(extras, 5)).toEqual({ default: true, forced: false });
    expect(sourceFlags(undefined, 5)).toEqual({ default: undefined, forced: undefined });
  });

  it("la correction l'emporte sur la source, qui l'emporte sur « non »", () => {
    expect(shownFlag({ default: false }, "default", { default: true })).toBe(false);
    expect(shownFlag(undefined, "default", { default: true })).toBe(true);
    expect(shownFlag(undefined, "forced", {})).toBe(false);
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

  it("clearFileTrackEdits est sans effet sur un fichier sans correction", () => {
    expect(() => filesStore.clearFileTrackEdits("jamais-vu")).not.toThrow();
  });

  it("clearAll / clearSession remettent tout à zéro", () => {
    filesStore.setFileTrackEdits("a", { edits: { "1": { forced: true } }, audio_order: [], sub_order: [] });
    filesStore.clearAll();
    expect(filesStore.trackEdits).toEqual({});

    filesStore.setFileTrackEdits("a", { edits: { "1": { forced: true } }, audio_order: [], sub_order: [] });
    filesStore.clearSession();
    expect(filesStore.trackEdits).toEqual({});
  });

  it("l'instantané (annuler « Vider la session ») restitue les corrections", () => {
    filesStore.setFileTrackEdits("a", { edits: { "1": { forced: true } }, audio_order: [2, 1, 3], sub_order: [] });
    const snap = filesStore.takeSnapshot();
    filesStore.clearSession();
    expect(filesStore.trackEdits).toEqual({});
    filesStore.applySnapshot(snap);
    expect(filesStore.trackEdits["a"].audio_order).toEqual([2, 1, 3]);
    expect(filesStore.trackEdits["a"].edits["1"].forced).toBe(true);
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

  it("sans correction : valeurs neutres (la commande reste celle d'avant)", async () => {
    const job = await sentJob(makeFile());
    expect(job.track_edits).toEqual({});
    expect(job.audio_order).toEqual([]);
    expect(job.sub_order).toEqual([]);
  });

  it("avec corrections : ordre, titres et drapeaux partent dans le job", async () => {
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
  });

  it("le job ne partage aucun objet avec le store", async () => {
    const f = makeFile();
    filesStore.setFileTrackEdits(f.path, { edits: { "2": { title: "VFF" } }, audio_order: [], sub_order: [] });
    const job = await sentJob(f);
    (job.track_edits as Record<string, { title: string }>)["2"].title = "muté";
    expect(filesStore.trackEdits[f.path].edits["2"].title).toBe("VFF");
  });

  it("les corrections d'un fichier n'atteignent pas un autre fichier", async () => {
    filesStore.setFileTrackEdits("autre", { edits: { "2": { forced: true } }, audio_order: [], sub_order: [] });
    const job = await sentJob(makeFile());
    expect(job.track_edits).toEqual({});
  });
});
