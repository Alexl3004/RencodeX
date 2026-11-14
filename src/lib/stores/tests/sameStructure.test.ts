import { describe, it, expect, beforeEach } from "vitest";
import {
  streamSignature, hasSameStructure, findSameStructure, collectCorrections,
  hasCorrections, correctionLabels, type CorrectionSources,
  planSameStructure, blockedSummary, blockedCounts, previewHeadline, overwrittenCorrections,
} from "../files/sameStructure";
import { canSetContentKind } from "../files/presetAssign";
import { filesStore } from "../files/files.store.svelte";
import { keepSyncDelays, stripSyncDelays } from "../encoding/trackEdits";
import type { AppFile, FileTrackEdits, StreamInfo } from "../types";

const st = (index: number, codec_type: string, codec_name: string, language: string, extra: Partial<StreamInfo> = {}): StreamInfo =>
  ({ index, codec_type, codec_name, language, ...extra });

/** Épisode type : vidéo + VF/VO (aac, eac3) + 2 sous-titres (dont un « und »). */
const episodeStreams = (): StreamInfo[] => [
  st(0, "video", "h264", ""),
  st(1, "audio", "eac3", "fre"),
  st(2, "audio", "aac", "jpn"),
  st(3, "subtitle", "subrip", "fre"),
  st(4, "subtitle", "ass", "und"),
];

const file = (path: string, o: Partial<AppFile> = {}): AppFile => ({
  path, filename: path, size_mb: 1, duration_secs: 1400, fps: 24,
  audio_langs: ["fre", "jpn"], sub_langs: ["fre", "und"], streams: episodeStreams(),
  status: "ready", output_name: path, output_ext: ".mkv", sub_extract_status: "none", external_subs: [], ...o,
});

const emptySources = (): CorrectionSources => ({
  fileSelAudio: new Map(), fileSelSubs: new Map(),
  audioOverrides: {}, subOverrides: {}, regionOverrides: {}, trackEdits: {},
});

const edits = (): FileTrackEdits => ({ edits: { "2": { default: true } }, audio_order: [2, 1], sub_order: [] });

describe("streamSignature / hasSameStructure", () => {
  it("streamSignature / hasSameStructure", () => {
    // ignore la vidéo, les titres et l'ordre du tableau
    {
      const a = file("a");
      const b = file("b", {
        streams: [
          st(4, "subtitle", "ass", "und", { title: "Signs" }),
          st(0, "video", "hevc", ""),
          st(1, "audio", "eac3", "fre", { title: "VF 5.1" }),
          st(3, "subtitle", "subrip", "fre"),
          st(2, "audio", "aac", "jpn"),
        ],
      });
      expect(hasSameStructure(a, b)).toBe(true);
    }
    // distingue le codec, la langue ou l'index d'une piste
    {
      const base = file("a");
      const codec = file("b", { streams: episodeStreams().map((s) => (s.index === 2 ? { ...s, codec_name: "opus" } : s)) });
      const lang = file("c", { streams: episodeStreams().map((s) => (s.index === 3 ? { ...s, language: "eng" } : s)) });
      const shifted = file("d", { streams: episodeStreams().map((s) => (s.index > 0 ? { ...s, index: s.index + 1 } : s)) });
      expect(hasSameStructure(base, codec)).toBe(false);
      expect(hasSameStructure(base, lang)).toBe(false);
      expect(hasSameStructure(base, shifted)).toBe(false);
    }
    // un fichier sans piste audio ni sous-titre ne ressemble à rien
    {
      const video = file("v", { streams: [st(0, "video", "h264", "")] });
      expect(streamSignature(video.streams)).toBe("");
      expect(hasSameStructure(video, file("w", { streams: [st(0, "video", "h264", "")] }))).toBe(false);
      expect(hasSameStructure(video, { streams: undefined as unknown as StreamInfo[] })).toBe(false);
    }
    // traite une langue vide comme « und »
    {
      const a = file("a", { streams: [st(1, "audio", "aac", "")] });
      const b = file("b", { streams: [st(1, "audio", "aac", "und")] });
      expect(hasSameStructure(a, b)).toBe(true);
    }
  });
});

describe("findSameStructure", () => {
  it("findSameStructure", () => {
    // exclut la source, les structures différentes et les fichiers non éligibles
    {
      const src = file("e01");
      const other = file("e02");
      const diff = file("e03", { streams: episodeStreams().slice(0, 3) });
      const queued = file("e04", { status: "queued" });
      const pending = file("e05", { status: "pending" });
      const done = file("e06", { status: "done" });
      const r = findSameStructure(src, [src, other, diff, queued, pending, done], canSetContentKind);
      expect(r.map((f) => f.path)).toEqual(["e02"]);
    }
    // ne trouve rien pour une source sans piste exploitable
    {
      const src = file("x", { streams: [st(0, "video", "h264", "")] });
      expect(findSameStructure(src, [src, file("y")], () => true)).toEqual([]);
    }
  });
});

describe("collectCorrections", () => {
  it("collectCorrections", () => {
    // renvoie vide pour un fichier qui suit les réglages globaux
    {
      const c = collectCorrections(file("a"), emptySources());
      expect(c).toEqual({});
      expect(hasCorrections(c)).toBe(false);
    }
    // relève chaque catégorie, par copie
    {
      const src = emptySources();
      src.fileSelAudio = new Map([["a", new Set(["jpn"])]]);
      src.fileSelSubs = new Map([["a", new Set(["fre"])]]);
      src.audioOverrides = { a: { "2": "jpn" } };
      src.subOverrides = { a: { "4": "eng" } };
      src.regionOverrides = { a: { "1": "CA" } };
      src.trackEdits = { a: edits() };
      const f = file("a", { content_kind_override: "anime", animation_override: false });
  
      const c = collectCorrections(f, src);
      expect(c.selAudio).toEqual(["jpn"]);
      expect(c.selSubs).toEqual(["fre"]);
      expect(c.audioOverrides).toEqual({ "2": "jpn" });
      expect(c.subOverrides).toEqual({ "4": "eng" });
      expect(c.regionOverrides).toEqual({ "1": "CA" });
      expect(c.trackEdits).toEqual(edits());
      expect(c.contentKind).toBe("anime");
      expect(c.animation).toBe(false);
      expect(correctionLabels(c)).toHaveLength(6);
  
      // Copies : modifier le relevé ne touche pas la source.
      c.audioOverrides!["2"] = "x";
      c.trackEdits!.edits["2"].default = false;
      expect(src.audioOverrides.a["2"]).toBe("jpn");
      expect(src.trackEdits.a.edits["2"].default).toBe(true);
    }
    // ignore les corrections vides (ensemble vide, record vide, édition sans champ)
    {
      const src = emptySources();
      src.fileSelAudio = new Map([["a", new Set<string>()]]);
      src.audioOverrides = { a: {} };
      src.trackEdits = { a: { edits: { "1": {} }, audio_order: [], sub_order: [] } };
      expect(collectCorrections(file("a"), src)).toEqual({});
    }
  });
});

// ── Intégration store ────────────────────────────────────────────────────────

describe("filesStore.applyCorrectionsToSimilar", () => {
  // `clearAll` ne vide pas les choix de langues par fichier : on les retire à la main.
  beforeEach(() => {
    filesStore.clearAll();
    for (const p of ["e01", "e02", "e03", "autre", "fini"]) filesStore.clearFileLangSel(p);
  });

  function setup() {
    filesStore.files = [
      file("e01"), file("e02"), file("e03"),
      file("autre", { streams: episodeStreams().slice(0, 3) }),
      file("fini", { status: "done" }),
    ];
    filesStore.setBatchFileLangSel(["e01"], new Set(["jpn"]), new Set(["fre"]));
    filesStore.setSubOverride("e01", 4, "eng");
    filesStore.setFileTrackEdits("e01", edits());
    filesStore.setContentKind(["e01"], "anime");
  }

  it("filesStore.applyCorrectionsToSimilar", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      for (const p of ["e01", "e02", "e03", "autre", "fini"]) filesStore.clearFileLangSel(p);
    };
    // recopie pistes, langues UND, corrections de pistes et type sur les fichiers de même structure
    {
      resetBeforeTest();
      setup();
      const r = filesStore.applyCorrectionsToSimilar("e01");
      expect(r.targets).toBe(2);
  
      for (const p of ["e02", "e03"]) {
        expect([...(filesStore.fileSelAudio.get(p) ?? [])]).toEqual(["jpn"]);
        expect([...(filesStore.fileSelSubs.get(p) ?? [])]).toEqual(["fre"]);
        expect(filesStore.subOverrides[p]).toEqual({ "4": "eng" });
        expect(filesStore.trackEdits[p]).toEqual(edits());
        expect(filesStore.files.find((f) => f.path === p)!.content_kind_override).toBe("anime");
      }
      // Structure différente / déjà encodé : intacts.
      for (const p of ["autre", "fini"]) {
        expect(filesStore.fileSelAudio.has(p)).toBe(false);
        expect(filesStore.trackEdits[p]).toBeUndefined();
        expect(filesStore.files.find((f) => f.path === p)!.content_kind_override).toBeUndefined();
      }
    }
    // ne partage aucun objet entre fichiers (modifier une cible ne touche ni la source ni les autres)
    {
      resetBeforeTest();
      setup();
      filesStore.applyCorrectionsToSimilar("e01");
      filesStore.setFileTrackEdits("e02", { edits: { "1": { forced: true } }, audio_order: [], sub_order: [] });
      expect(filesStore.trackEdits["e01"]).toEqual(edits());
      expect(filesStore.trackEdits["e03"]).toEqual(edits());
      filesStore.setSubOverride("e02", 4, "spa");
      expect(filesStore.subOverrides["e01"]).toEqual({ "4": "eng" });
      expect(filesStore.subOverrides["e03"]).toEqual({ "4": "eng" });
    }
    // laisse intactes les catégories que la source n'a pas corrigées
    {
      resetBeforeTest();
      filesStore.files = [file("e01"), file("e02")];
      filesStore.setFileTrackEdits("e02", edits());
      filesStore.setBatchFileLangSel(["e01"], new Set(["jpn"]), null);
  
      const r = filesStore.applyCorrectionsToSimilar("e01");
      expect(r.targets).toBe(1);
      expect([...filesStore.fileSelAudio.get("e02")!]).toEqual(["jpn"]);
      expect(filesStore.trackEdits["e02"]).toEqual(edits()); // propre à e02, non écrasé
    }
    // ne fait rien sans correction sur la source ou sans fichier compatible
    {
      resetBeforeTest();
      filesStore.files = [file("e01"), file("e02")];
      expect(filesStore.applyCorrectionsToSimilar("e01").targets).toBe(0);
  
      filesStore.files = [file("e01"), file("autre", { streams: episodeStreams().slice(0, 3) })];
      filesStore.setFileTrackEdits("e01", edits());
      expect(filesStore.applyCorrectionsToSimilar("e01").targets).toBe(0);
      expect(filesStore.trackEdits["autre"]).toBeUndefined();
    }
  });
});

// ── Aperçu avant application ─────────────────────────────────────────────────

describe("planSameStructure", () => {
  const diffStreams = () => episodeStreams().slice(0, 3);

  it("planSameStructure", () => {
    // sépare cibles, fichiers ignorés (avec la raison) et structures différentes
    {
      const src = file("e01");
      const plan = planSameStructure(src, [
        src,
        file("e02"),
        file("e03", { status: "queued" }),
        file("e04", { status: "done" }),
        file("e05", { status: "encoding" }),
        file("e06", { status: "pending", streams: [] }),
        file("e07", { status: "analysing", streams: [] }),
        file("autre", { streams: diffStreams() }),
      ], canSetContentKind);
  
      expect(plan.targets.map((f) => f.path)).toEqual(["e02"]);
      expect(plan.blocked.map((b) => [b.file.path, b.reason])).toEqual([
        ["e03", "queued"], ["e04", "done"], ["e05", "encoding"], ["e06", "unanalysed"], ["e07", "unanalysed"],
      ]);
      expect(plan.different.map((f) => f.path)).toEqual(["autre"]);
    }
    // un fichier de structure différente est « différent » même s'il est terminé
    {
      const src = file("e01");
      const plan = planSameStructure(src, [src, file("x", { status: "done", streams: diffStreams() })], canSetContentKind);
      expect(plan.blocked).toEqual([]);
      expect(plan.different.map((f) => f.path)).toEqual(["x"]);
    }
    // renvoie un plan vide pour une source sans piste exploitable
    {
      const src = file("x", { streams: [st(0, "video", "h264", "")] });
      expect(planSameStructure(src, [src, file("y")], () => true)).toEqual({ targets: [], blocked: [], different: [] });
    }
    // est cohérent avec findSameStructure
    {
      const src = file("e01");
      const all = [src, file("e02"), file("e03", { status: "queued" }), file("e04", { status: "done" })];
      expect(planSameStructure(src, all, canSetContentKind).targets).toEqual(findSameStructure(src, all, canSetContentKind));
    }
  });
});

describe("blockedSummary / blockedCounts", () => {
  const blocked = (...reasons: ("queued" | "done" | "encoding" | "unanalysed")[]) => ({
    blocked: reasons.map((reason, i) => ({ file: file(`b${i}`), reason })),
  });

  it("blockedSummary / blockedCounts", () => {
    // résume « 2 ignorés : en file / terminé »
    {
      expect(blockedSummary(blocked("queued", "done"))).toBe("2 ignorés : en file / terminé");
    }
    // dédoublonne les raisons, dans un ordre stable, et accorde le singulier
    {
      expect(blockedSummary(blocked("done", "queued", "done"))).toBe("3 ignorés : en file / terminé");
      expect(blockedSummary(blocked("encoding"))).toBe("1 ignoré : en cours d'encodage");
    }
    // est vide sans fichier ignoré
    {
      expect(blockedSummary(blocked())).toBe("");
      expect(blockedCounts(blocked())).toEqual([]);
    }
    // compte chaque raison
    {
      expect(blockedCounts(blocked("done", "queued", "done")).map((r) => [r.reason, r.count])).toEqual([["queued", 1], ["done", 2]]);
    }
  });
});

describe("previewHeadline", () => {
  it("accorde et distingue sélection complète / partielle / vide", () => {
    expect(previewHeadline(11, 11)).toBe("11 fichiers concernés");
    expect(previewHeadline(1, 1)).toBe("1 fichier concerné");
    expect(previewHeadline(9, 11)).toBe("9 fichiers sur 11");
    expect(previewHeadline(1, 11)).toBe("1 fichier sur 11");
    expect(previewHeadline(0, 11)).toBe("Aucun fichier sélectionné");
    expect(previewHeadline(0, 0)).toBe("Aucun fichier concerné");
  });
});

describe("overwrittenCorrections", () => {
  it("overwrittenCorrections", () => {
    // ne liste que les catégories recopiées ET déjà définies sur la cible
    {
      const src = { selAudio: ["jpn"], trackEdits: edits(), contentKind: "anime" as const };
      const tgt = { selAudio: ["fre"], subOverrides: { "4": "eng" } };
      expect(overwrittenCorrections(src, tgt)).toEqual(["Pistes audio / sous-titres choisies"]);
    }
    // est vide quand la cible n'a rien en commun avec la source
    {
      expect(overwrittenCorrections({ trackEdits: edits() }, { contentKind: "movie" as const })).toEqual([]);
      expect(overwrittenCorrections({ trackEdits: edits() }, {})).toEqual([]);
    }
    // gère les booléens (animation à false inclus)
    {
      expect(overwrittenCorrections({ animation: true }, { animation: false })).toEqual(["Animation / prise de vue réelle"]);
    }
  });
});

describe("filesStore.applyCorrectionsToSimilar — sélection restreinte", () => {
  beforeEach(() => {
    filesStore.clearAll();
    for (const p of ["e01", "e02", "e03", "e04"]) filesStore.clearFileLangSel(p);
    filesStore.files = [file("e01"), file("e02"), file("e03"), file("e04")];
    filesStore.setFileTrackEdits("e01", edits());
  });

  it("filesStore.applyCorrectionsToSimilar — sélection restreinte", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      for (const p of ["e01", "e02", "e03", "e04"]) filesStore.clearFileLangSel(p);
      filesStore.files = [file("e01"), file("e02"), file("e03"), file("e04")];
      filesStore.setFileTrackEdits("e01", edits());
    };
    // ne modifie que les fichiers demandés
    {
      resetBeforeTest();
      const r = filesStore.applyCorrectionsToSimilar("e01", ["e02", "e04"]);
      expect(r.targets).toBe(2);
      expect(filesStore.trackEdits["e02"]).toEqual(edits());
      expect(filesStore.trackEdits["e04"]).toEqual(edits());
      expect(filesStore.trackEdits["e03"]).toBeUndefined();
    }
    // ignore un chemin demandé qui n'est pas de même structure ou plus éligible
    {
      resetBeforeTest();
      filesStore.files = [file("e01"), file("e02", { status: "done" }), file("e03", { streams: episodeStreams().slice(0, 3) })];
      const r = filesStore.applyCorrectionsToSimilar("e01", ["e02", "e03", "inconnu"]);
      expect(r.targets).toBe(0);
      expect(filesStore.trackEdits["e02"]).toBeUndefined();
      expect(filesStore.trackEdits["e03"]).toBeUndefined();
    }
    // une liste vide ne modifie rien ; sans liste, tous les fichiers compatibles le sont
    {
      resetBeforeTest();
      expect(filesStore.applyCorrectionsToSimilar("e01", []).targets).toBe(0);
      expect(filesStore.trackEdits["e02"]).toBeUndefined();
      expect(filesStore.applyCorrectionsToSimilar("e01").targets).toBe(3);
    }
    // similarPlan reflète les mêmes cibles que l'application
    {
      resetBeforeTest();
      filesStore.files = [file("e01"), file("e02"), file("e03", { status: "queued" }), file("e04", { status: "done" })];
      const plan = filesStore.similarPlan("e01");
      expect(plan.targets.map((f) => f.path)).toEqual(["e02"]);
      expect(blockedSummary(plan)).toBe("2 ignorés : en file / terminé");
    }
  });
});

// ── Chapitres ────────────────────────────────────────────────────────────────

describe("chapitres édités", () => {
  const chap = (start: number, end: number, title: string) => ({ start_secs: start, end_secs: end, title });
  const introCredits = () => [chap(0, 90, "Intro"), chap(90, 1300, "Épisode"), chap(1300, 1400, "Générique")];

  beforeEach(() => {
    filesStore.clearAll();
    for (const p of ["e01", "e02", "e03"]) filesStore.clearFileLangSel(p);
  });

  it("chapitres édités", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      for (const p of ["e01", "e02", "e03"]) filesStore.clearFileLangSel(p);
    };
    // collectCorrections relève custom_chapters (copie) et la durée source
    {
      resetBeforeTest();
      const f = file("a", { custom_chapters: introCredits() });
      const c = collectCorrections(f, emptySources());
      expect(c.chapters).toEqual(introCredits());
      expect(c.chaptersDuration).toBe(1400);
      expect(hasCorrections(c)).toBe(true);
      expect(correctionLabels(c)).toHaveLength(1);
      c.chapters![0].title = "x";
      expect(f.custom_chapters![0].title).toBe("Intro");
    }
    // « aucun chapitre » (liste vide) est une correction ; chapitres de la source seuls ne le sont pas
    {
      resetBeforeTest();
      expect(hasCorrections(collectCorrections(file("a", { custom_chapters: [] }), emptySources()))).toBe(true);
      expect(collectCorrections(file("b", { chapters: introCredits() }), emptySources())).toEqual({});
    }
    // overwrittenCorrections signale les chapitres déjà édités sur la cible
    {
      resetBeforeTest();
      const c = { chapters: introCredits() };
      expect(overwrittenCorrections(c, c)).toEqual(["Chapitres (replacés selon la durée de chaque fichier)"]);
      expect(overwrittenCorrections(c, {})).toEqual([]);
    }
    // applyCorrectionsToSimilar replace les chapitres selon la durée de chaque cible
    {
      resetBeforeTest();
      filesStore.files = [
        file("e01", { custom_chapters: introCredits() }),
        file("e02", { duration_secs: 1470 }),
        file("e03", { duration_secs: 1400 }),
      ];
      const r = filesStore.applyCorrectionsToSimilar("e01", undefined, { chapterMode: "proportional" });
      expect(r.targets).toBe(2);
      const by = (p: string) => filesStore.files.find((f) => f.path === p)!;
      expect(by("e02").custom_chapters!.map((c) => c.start_secs)).toEqual([0, 94.5, 1365]);
      expect(by("e03").custom_chapters).toEqual(introCredits());
      expect(by("e01").custom_chapters).toEqual(introCredits());
      // Aucun objet partagé entre fichiers.
      by("e03").custom_chapters![0].title = "x";
      expect(by("e01").custom_chapters![0].title).toBe("Intro");
    }
    // le mode « ancré » garde le générique à la même distance de la fin
    {
      resetBeforeTest();
      filesStore.files = [file("e01", { custom_chapters: introCredits() }), file("e02", { duration_secs: 1470 })];
      filesStore.applyCorrectionsToSimilar("e01", undefined, { chapterMode: "anchored" });
      expect(filesStore.files[1].custom_chapters!.map((c) => c.start_secs)).toEqual([0, 90, 1370]);
    }
    // compte les chapitres écartés (hors de la cible)
    {
      resetBeforeTest();
      filesStore.files = [file("e01", { custom_chapters: introCredits() }), file("e02", { duration_secs: 1250 })];
      const r = filesStore.applyCorrectionsToSimilar("e01", undefined, { chapterMode: "exact" });
      expect(r.chaptersDropped).toBe(1);
      expect(filesStore.files[1].custom_chapters!.map((c) => c.start_secs)).toEqual([0, 90]);
    }
    // chapters: false laisse les chapitres des cibles intacts (et ne copie rien d'autre sans correction)
    {
      resetBeforeTest();
      const own = [chap(0, 1400, "Mien")];
      filesStore.files = [file("e01", { custom_chapters: introCredits() }), file("e02", { custom_chapters: own })];
      expect(filesStore.applyCorrectionsToSimilar("e01", undefined, { chapters: false }).targets).toBe(0);
      expect(filesStore.files[1].custom_chapters).toEqual(own);
  
      filesStore.setFileTrackEdits("e01", edits());
      expect(filesStore.applyCorrectionsToSimilar("e01", undefined, { chapters: false }).targets).toBe(1);
      expect(filesStore.files[1].custom_chapters).toEqual(own);
      expect(filesStore.trackEdits["e02"]).toEqual(edits());
    }
    // une cible dont le résultat redonne ses chapitres d'origine n'a plus de chapitres édités
    {
      resetBeforeTest();
      const original = [chap(0, 1400, "Tout")];
      filesStore.files = [
        file("e01", { custom_chapters: [chap(0, 1400, "Tout")] }),
        file("e02", { chapters: original, custom_chapters: [chap(0, 700, "A"), chap(700, 1400, "B")] }),
      ];
      filesStore.applyCorrectionsToSimilar("e01", undefined, { chapterMode: "exact" });
      expect(filesStore.files[1].custom_chapters).toBeUndefined();
    }
  });
});

// ── Décalages de synchro : propres à chaque fichier ─────────────────────────

describe("décalages de synchro (audio_delay_ms / sub_delay_ms)", () => {
  const withDelays = (): FileTrackEdits => ({
    edits: {
      "1": { audio_delay_ms: 600, default: true },
      "2": { audio_delay_ms: -250 }, // uniquement un décalage : disparaît de la copie
      "3": { sub_delay_ms: 1500, title: "VF" },
    },
    audio_order: [2, 1],
    sub_order: [],
  });

  it("décalages de synchro (audio_delay_ms / sub_delay_ms)", () => {
    // stripSyncDelays retire les décalages et garde le reste
    {
      const out = stripSyncDelays(withDelays());
      expect(out.edits).toEqual({ "1": { default: true }, "3": { title: "VF" } });
      expect(out.audio_order).toEqual([2, 1]);
    }
    // stripSyncDelays ne modifie pas l'original
    {
      const t = withDelays();
      stripSyncDelays(t);
      expect(t.edits["1"].audio_delay_ms).toBe(600);
    }
    // keepSyncDelays reporte les décalages de la cible sans toucher aux autres champs
    {
      const incoming: FileTrackEdits = { edits: { "1": { default: false } }, audio_order: [], sub_order: [] };
      const target: FileTrackEdits = { edits: { "1": { audio_delay_ms: 300, title: "x" }, "3": { sub_delay_ms: 80 } }, audio_order: [], sub_order: [] };
      const out = keepSyncDelays(incoming, target);
      expect(out.edits["1"]).toEqual({ default: false, audio_delay_ms: 300 });
      expect(out.edits["3"]).toEqual({ sub_delay_ms: 80 });
    }
    // collectCorrections ne relève pas les décalages
    {
      const src = emptySources();
      src.trackEdits = { a: withDelays() };
      const c = collectCorrections(file("a"), src);
      expect(c.trackEdits?.edits).toEqual({ "1": { default: true }, "3": { title: "VF" } });
    }
    // un fichier qui n'a QUE des décalages n'a rien à recopier
    {
      const src = emptySources();
      src.trackEdits = { a: { edits: { "1": { audio_delay_ms: 600 } }, audio_order: [], sub_order: [] } };
      const c = collectCorrections(file("a"), src);
      expect(c).toEqual({});
      expect(hasCorrections(c)).toBe(false);
    }
    // applyCorrectionsToSimilar ne copie pas le décalage de la source et garde celui de la cible
    {
      filesStore.clearAll();
      filesStore.files = [file("e01"), file("e02")];
      filesStore.setFileTrackEdits("e01", withDelays());
      filesStore.setFileTrackEdits("e02", {
        edits: { "1": { audio_delay_ms: 120 } },
        audio_order: [],
        sub_order: [],
      });
  
      const r = filesStore.applyCorrectionsToSimilar("e01");
      expect(r.targets).toBe(1);
      // Cible : réglages de la source (sans ses décalages) + SON décalage d'origine.
      expect(filesStore.trackEdits["e02"].edits["1"]).toEqual({ default: true, audio_delay_ms: 120 });
      expect(filesStore.trackEdits["e02"].edits["3"]).toEqual({ title: "VF" });
      expect(filesStore.trackEdits["e02"].edits["2"]).toBeUndefined();
      // Source : intacte.
      expect(filesStore.trackEdits["e01"].edits["1"].audio_delay_ms).toBe(600);
    }
  });
});
