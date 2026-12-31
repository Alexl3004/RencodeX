import { describe, it, expect } from "vitest";
import type { EncodeJob, SourceAction } from "#lib/stores/types";
import type { ReviewRow } from "#lib/stores/encoding/libraryReview";
import {
  allSame, applyStartDecision, buildStartRows, chosenAction, describeBatchOptions, describeJob, describePreset,
  describeTracks, forcesVerification, isInert, lacksAudio, refreshTrackFields, sourceCounts, summarizeTracks, totalSourceMb, tracksAtRisk,
} from "#lib/stores/encoding/startRecap";

const job = (n: string, o: Record<string, unknown> = {}): EncodeJob => ({
  input_path: `D:\\in\\${n}.mkv`, output_path: `D:\\out\\${n}.mkv`,
  video_mode: "encode", video_codec: "hevc", crf: 19, container: "mkv",
  verify_enabled: false, source_action: "keep", quality_metric: "none", size_guard_mode: "off",
  library_sort: { file_mode: "auto", config: { enabled: true, review: "before" } },
  ...o,
} as unknown as EncodeJob);

const libRow = (j: EncodeJob, o: Partial<ReviewRow> = {}): ReviewRow => ({
  key: j.input_path, name: "x.mkv", from: "D:\\out", to: "D:\\B", state: "ready", note: "", checked: true, selectable: true, ...o,
});

const rowsOf = (jobs: EncodeJob[], lib = new Map<string, ReviewRow>(), editable?: Set<string>) =>
  buildStartRows(jobs, lib, new Map(jobs.map((j) => [j.input_path, 500])), editable ?? new Set(jobs.map((j) => j.input_path)));

describe("describeJob", () => {
  it("describeJob", () => {
    // réencodage : codec · CQ · conteneur
    {
      expect(describeJob(job("a"))).toBe("Qualité maximale · H.265, CQ 19 · MKV");
      expect(describeJob(job("a", { video_codec: "h264", container: "mp4" }))).toBe("Très haute qualité · H.264, CQ 19 · MP4");
    }
    // copie vidéo : pas de CQ
    {
      expect(describeJob(job("a", { video_mode: "copy" }))).toBe("Vidéo copiée · MKV");
    }
  });
});

describe("buildStartRows", () => {
  it("buildStartRows", () => {
    // reprend noms, dossier de sortie, taille, sort global et vérification
    {
      const j = job("a", { source_action: "trash", verify_enabled: true });
      const [r] = rowsOf([j]);
      expect(r).toMatchObject({ key: j.input_path, sourceName: "a.mkv", outputName: "a.mkv", outputDir: "D:\\out", sizeMb: 500, sourceAction: "trash", verifyEnabled: true, library: null });
    }
    // valeur de sort inconnue → conserver
    {
      expect(rowsOf([job("a", { source_action: "delete" })])[0].sourceAction).toBe("keep");
    }
    // totalSourceMb additionne les tailles
    {
      expect(totalSourceMb(rowsOf([job("a"), job("b")]))).toBe(1000);
    }
  });
});

describe("describeBatchOptions", () => {
  it("describeBatchOptions", () => {
    // lit les réglages dans les jobs et signale ceux qui méritent attention
    {
      const opts = describeBatchOptions([job("a", { verify_enabled: true, quality_metric: "vmaf", size_guard_mode: "discard" })], "overwrite");
      const by = Object.fromEntries(opts.map((o) => [o.id, o]));
      expect(by.verify.value).toBe("Activée");
      expect(by.quality.value).toBe("VMAF");
      expect(by.sizeGuard).toMatchObject({ value: "Supprimer la sortie", tone: "warn" });
      expect(by.exists).toMatchObject({ value: "Écraser la sortie", tone: "warn" });
    }
    // jobs différents → « variable »
    {
      const opts = describeBatchOptions([job("a", { verify_enabled: true }), job("b")], "number");
      expect(opts.find((o) => o.id === "verify")!.value).toBe("variable");
      expect(opts.find((o) => o.id === "exists")!.tone).toBeUndefined();
    }
  });
});

describe("sort de la source", () => {
  it("sort de la source", () => {
    // sans choix : le réglage global ; avec choix : le choix
    {
      const [r] = rowsOf([job("a", { source_action: "move" })]);
      expect(chosenAction(r, new Map())).toBe("move");
      expect(chosenAction(r, new Map<string, SourceAction>([[r.key, "keep"]]))).toBe("keep");
    }
    // un choix non « keep » sur un fichier non vérifié active la vérification
    {
      const [r] = rowsOf([job("a")]);
      expect(forcesVerification(r, new Map())).toBe(false);
      expect(forcesVerification(r, new Map<string, SourceAction>([[r.key, "trash"]]))).toBe(true);
      expect(forcesVerification(r, new Map<string, SourceAction>([[r.key, "keep"]]))).toBe(false);
    }
    // vérification déjà active : rien à forcer
    {
      const [r] = rowsOf([job("a", { verify_enabled: true })]);
      expect(forcesVerification(r, new Map<string, SourceAction>([[r.key, "trash"]]))).toBe(false);
    }
    // réglage global « corbeille » sans vérification et sans choix : inerte, signalé
    {
      const [r] = rowsOf([job("a", { source_action: "trash" })]);
      expect(isInert(r, new Map())).toBe(true);
      // Toucher le choix (même vers la même valeur) active la vérification : plus inerte.
      const touched = new Map<string, SourceAction>([[r.key, "trash"]]);
      expect(isInert(r, touched)).toBe(false);
      expect(forcesVerification(r, touched)).toBe(true);
    }
    // sourceCounts totalise actions, vérifications forcées et inertes
    {
      const rows = rowsOf([job("a"), job("b", { source_action: "move" }), job("c", { verify_enabled: true, source_action: "trash" })]);
      const choices = new Map<string, SourceAction>([[rows[0].key, "trash"]]);
      expect(sourceCounts(rows, choices)).toEqual({ keep: 0, move: 1, trash: 2, forcedVerify: 1, inert: 1 });
    }
    // allSame donne la même action à tous
    {
      const rows = rowsOf([job("a"), job("b")]);
      expect([...allSame(rows, "move").values()]).toEqual(["move", "move"]);
    }
  });
});

describe("applyStartDecision", () => {
  it("applyStartDecision", () => {
    // applique le sort choisi et active la vérification de ces fichiers seulement
    {
      const jobs = [job("a"), job("b"), job("c", { verify_enabled: true })];
      const rows = rowsOf(jobs);
      const sources = new Map<string, SourceAction>([[jobs[0].input_path, "trash"], [jobs[2].input_path, "move"]]);
      const r = applyStartDecision(jobs, rows, { libraryKept: new Set(), sources });
      expect(jobs.map((j) => j.source_action)).toEqual(["trash", "keep", "move"]);
      expect(jobs.map((j) => j.verify_enabled)).toEqual([true, false, true]);
      expect(r).toEqual({ libraryExcluded: 0, sourceOverridden: 2, verifyForced: 1, batchExcluded: 0, reordered: false, outputDirChanged: 0 });
    }
    // choisir « conserver » ne touche pas à la vérification
    {
      const jobs = [job("a", { source_action: "trash" })];
      const rows = rowsOf(jobs);
      applyStartDecision(jobs, rows, { libraryKept: new Set(), sources: new Map<string, SourceAction>([[jobs[0].input_path, "keep"]]) });
      expect(jobs[0].source_action).toBe("keep");
      expect(jobs[0].verify_enabled).toBe(false);
    }
    // sans choix : les jobs sont inchangés
    {
      const jobs = [job("a", { source_action: "move" })];
      const r = applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map() });
      expect(jobs[0].source_action).toBe("move");
      expect(jobs[0].verify_enabled).toBe(false);
      expect(r).toEqual({ libraryExcluded: 0, sourceOverridden: 0, verifyForced: 0, batchExcluded: 0, reordered: false, outputDirChanged: 0 });
    }
    // tri en bibliothèque : une case décochée exclut le fichier du tri pour ce lot
    {
      const jobs = [job("a"), job("b")];
      const lib = new Map(jobs.map((j) => [j.input_path, libRow(j)]));
      const rows = rowsOf(jobs, lib);
      const r = applyStartDecision(jobs, rows, { libraryKept: new Set([jobs[0].input_path]), sources: new Map() });
      expect(jobs.map((j) => j.library_sort.file_mode)).toEqual(["auto", "off"]);
      expect(r.libraryExcluded).toBe(1);
    }
    // tri en affichage seul (réglage « après » / « off ») : jamais exclu
    {
      const jobs = [job("a")];
      const lib = new Map([[jobs[0].input_path, libRow(jobs[0])]]);
      const rows = rowsOf(jobs, lib, new Set());
      applyStartDecision(jobs, rows, { libraryKept: new Set(), sources: new Map() });
      expect(jobs[0].library_sort.file_mode).toBe("auto");
    }
  });
});

describe("applyStartDecision — réglages de la revue", () => {
  it("reporte vérification, score qualité et garde-fou sur les jobs du lot", () => {
    const jobs = [job("a"), job("b")];
    applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map(), settings: { verify: true, quality: "vmaf", sizeGuard: "warn" } });
    for (const j of jobs) {
      expect(j.verify_enabled).toBe(true);
      expect(j.quality_metric).toBe("vmaf");
      expect(j.size_guard_mode).toBe("warn");
    }
  });

  it("un champ absent laisse le job tel qu'il a été construit", () => {
    const jobs = [job("a", { verify_enabled: true, quality_metric: "ssim" })];
    applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map(), settings: { sizeGuard: "discard" } });
    expect(jobs[0].verify_enabled).toBe(true);
    expect(jobs[0].quality_metric).toBe("ssim");
    expect(jobs[0].size_guard_mode).toBe("discard");
  });

  it("vérification coupée : un sort de source choisi la réactive pour ce fichier", () => {
    const jobs = [job("a", { verify_enabled: true }), job("b", { verify_enabled: true })];
    const rows = rowsOf(jobs);
    const r = applyStartDecision(jobs, rows, {
      libraryKept: new Set(), sources: new Map<string, SourceAction>([[jobs[0].input_path, "move"]]), settings: { verify: false },
    });
    expect(jobs.find((j) => j.input_path.endsWith("a.mkv"))!.verify_enabled).toBe(true);
    expect(jobs.find((j) => j.input_path.endsWith("b.mkv"))!.verify_enabled).toBe(false);
    expect(r.verifyForced).toBe(1);
  });

  it("un fichier retiré du lot ne reçoit pas les réglages", () => {
    const jobs = [job("a"), job("b")];
    const out = jobs[1].input_path;
    applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map(), excluded: new Set([out]), settings: { verify: true } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].verify_enabled).toBe(true);
  });
});

const st = (index: number, codec_type: string, language: string, codec_name = "x") => ({ index, codec_type, language, codec_name });
const STREAMS = [st(0, "video", "und", "hevc"), st(1, "audio", "eng", "ac3"), st(2, "audio", "fre", "eac3"), st(3, "audio", "jpn", "aac"),
  st(4, "subtitle", "eng", "subrip"), st(5, "subtitle", "fre", "ass"), st(6, "subtitle", "jpn", "ass"), st(7, "subtitle", "ger", "ass")];

describe("summarizeTracks", () => {
  const withTracks = (o: Record<string, unknown>) => job("a", { streams: STREAMS, audio_langs: [], sub_langs: [], audio_overrides: {}, sub_overrides: {}, track_edits: {}, audio_order: [], sub_order: [], external_subs: [], ...o });

  it("summarizeTracks", () => {
    // compte les pistes gardées par les langues cochées et liste les retirées
    {
      const t = summarizeTracks(withTracks({ audio_langs: ["fre", "eng"], sub_langs: ["fre"] }));
      expect(t).toMatchObject({ audioKept: 2, audioTotal: 3, subKept: 1, subTotal: 4, subExternal: 0, subImage: 0 });
      expect(t.dropped).toEqual(["audio · jpn · aac", "sous-titres · eng · subrip", "sous-titres · jpn · ass", "sous-titres · ger · ass"]);
      expect(describeTracks(t)).toBe("audio 2/3 · sous-titres 1/4");
    }
    // une case cochée / décochée à la main l'emporte sur la langue
    {
      const t = summarizeTracks(withTracks({
        audio_langs: ["fre"], sub_langs: ["fre"],
        track_edits: { "1": { included: true }, "2": { included: false }, "7": { included: true } },
      }));
      expect(t.audioKept).toBe(1);               // eng ajoutée, fre retirée
      expect(t.subKept).toBe(2);                 // fre + ger
      expect(t.dropped).toContain("audio · fre · eac3");
    }
    // une langue corrigée sur la piste est prise en compte (étiquette comprise)
    {
      const t = summarizeTracks(withTracks({ audio_langs: ["fre"], audio_overrides: { "3": "fre" } }));
      expect(t.audioKept).toBe(2);               // la piste 3 (jpn) est corrigée en fre
      expect(t.dropped).toContain("audio · eng · ac3");
    }
    // sous-titres externes comptés ; type absent de la source omis
    {
      const t = summarizeTracks(withTracks({ streams: [st(0, "video", "und"), st(1, "audio", "eng")], audio_langs: ["eng"], external_subs: [{}, {}] }));
      expect(describeTracks(t)).toBe("audio 1/1 · sous-titres (+2 externes)");
      expect(summarizeTracks(withTracks({ streams: [] })).dropped).toEqual([]);
      expect(describeTracks(summarizeTracks(withTracks({ streams: [] })))).toBe("aucune piste audio ni sous-titres");
    }
    // repli du backend : aucune langue ne correspond, aucune case touchée → toutes les pistes audio sont gardées
    {
      const t = summarizeTracks(withTracks({ audio_langs: ["zzz"] }));
      expect(t).toMatchObject({ audioKept: 3, audioTotal: 3 });
      expect(t.dropped.some((d) => d.startsWith("audio"))).toBe(false);
      expect(lacksAudio(t)).toBe(false);
    }
    // lacksAudio : source avec audio mais tout décoché à la main (pas de repli)
    {
      const allOff = { "1": { included: false }, "2": { included: false }, "3": { included: false } };
      expect(lacksAudio(summarizeTracks(withTracks({ audio_langs: ["eng"], track_edits: allOff })))).toBe(true);
      expect(lacksAudio(summarizeTracks(withTracks({ audio_langs: ["eng"] })))).toBe(false);
      expect(lacksAudio(summarizeTracks(withTracks({ streams: [st(0, "video", "und")] })))).toBe(false);
    }
    // tracksAtRisk : pistes retirées ET source traitée
    {
      const j = withTracks({ audio_langs: ["eng"] });
      const [r] = rowsOf([j]);
      expect(tracksAtRisk(r, new Map())).toBe(false);                                      // source conservée
      expect(tracksAtRisk(r, new Map<string, SourceAction>([[r.key, "trash"]]))).toBe(true);
      const [full] = rowsOf([withTracks({ audio_langs: ["eng", "fre", "jpn"], sub_langs: ["eng", "fre", "jpn", "ger"] })]);
      expect(tracksAtRisk(full, new Map<string, SourceAction>([[full.key, "trash"]]))).toBe(false);   // rien retiré
    }
  });
});

describe("describePreset", () => {
  const labels: Record<string, string> = { p1: "Anime", p2: "Film" };
  const labelOf = (id: string) => labels[id];

  it("describePreset", () => {
    // préréglage automatique conforme : pas d'écart
    {
      expect(describePreset({ preset_id: "p1", preset_auto: true }, "p1", labelOf)).toEqual({ label: "Anime", origin: "auto", expectedLabel: "Anime", mismatch: false });
    }
    // préréglage choisi à la main différent de l'attendu : écart signalé
    {
      expect(describePreset({ preset_id: "p2", preset_auto: false }, "p1", labelOf)).toMatchObject({ origin: "manual", expectedLabel: "Anime", mismatch: true });
    }
    // aucun préréglage alors que les règles en donneraient un : écart
    {
      expect(describePreset({}, "p1", labelOf)).toEqual({ label: "Réglages globaux", origin: "global", expectedLabel: "Anime", mismatch: true });
    }
    // règles désactivées / sans résultat : jamais d'écart
    {
      expect(describePreset({ preset_id: "p2" }, null, labelOf).mismatch).toBe(false);
      expect(describePreset({}, null, labelOf)).toMatchObject({ origin: "global", mismatch: false, expectedLabel: null });
    }
    // préréglage supprimé : libellé de repli
    {
      expect(describePreset({ preset_id: "gone", preset_auto: true }, null, labelOf).label).toBe("préréglage supprimé");
    }
    // transmis à la ligne via buildStartRows
    {
      const j = job("a");
      const info = describePreset({ preset_id: "p1", preset_auto: true }, "p1", labelOf);
      expect(buildStartRows([j], new Map(), new Map(), new Set(), new Map([[j.input_path, info]]))[0].preset).toBe(info);
      expect(rowsOf([j])[0].preset).toBeNull();
    }
  });
});

describe("file : ordre et retrait du lot", () => {
  const three = () => [job("a"), job("b"), job("c")];
  const keys = (js: EncodeJob[]) => js.map((j) => j.input_path.split("\\").pop());

  it("file : ordre et retrait du lot", () => {
    // réordonne les jobs en place
    {
      const jobs = three();
      const r = applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map(), order: [jobs[2].input_path, jobs[0].input_path, jobs[1].input_path] });
      expect(keys(jobs)).toEqual(["c.mkv", "a.mkv", "b.mkv"]);
      expect(r).toMatchObject({ reordered: true, batchExcluded: 0 });
    }
    // retire les fichiers exclus en place
    {
      const jobs = three();
      const r = applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map(), excluded: new Set([jobs[1].input_path]) });
      expect(keys(jobs)).toEqual(["a.mkv", "c.mkv"]);
      expect(r).toMatchObject({ batchExcluded: 1, reordered: false });
    }
    // un fichier retiré ne reçoit ni sort de source ni vérification ni exclusion du tri
    {
      const jobs = three();
      const gone = jobs[1];
      const lib = new Map(jobs.map((j) => [j.input_path, libRow(j)]));
      const rows = rowsOf(jobs, lib);
      const r = applyStartDecision(jobs, rows, {
        libraryKept: new Set(), sources: new Map<string, SourceAction>([[gone.input_path, "trash"]]), excluded: new Set([gone.input_path]),
      });
      expect(gone.source_action).toBe("keep");
      expect(gone.verify_enabled).toBe(false);
      expect(r).toMatchObject({ sourceOverridden: 0, verifyForced: 0, libraryExcluded: 2, batchExcluded: 1 });   // seuls a et c décochés du tri
    }
    // ordre + retrait combinés
    {
      const jobs = three();
      applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map(), order: [jobs[2].input_path, jobs[1].input_path, jobs[0].input_path], excluded: new Set([jobs[1].input_path]) });
      expect(keys(jobs)).toEqual(["c.mkv", "a.mkv"]);
    }
    // sans ordre ni exclusion : la file est inchangée
    {
      const jobs = three();
      const r = applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map() });
      expect(keys(jobs)).toEqual(["a.mkv", "b.mkv", "c.mkv"]);
      expect(r).toMatchObject({ reordered: false, batchExcluded: 0 });
    }
  });
});

describe("refreshTrackFields", () => {
  it("refreshTrackFields", () => {
    // reprend les pistes du job frais, garde les choix de la revue, ignore les sources absentes
    const a = job("a", { audio_langs: [], track_edits: {}, source_action: "trash", verify_enabled: true });
    const b = job("b", { audio_langs: ["eng"] });
    const jobs = [a, b];
    const n = refreshTrackFields(jobs, [job("a", { audio_langs: ["eng"], track_edits: { 1: { include: true } }, source_action: "keep" })]);
    expect(n).toBe(1);
    expect(a.audio_langs).toEqual(["eng"]);
    expect(a.track_edits).toEqual({ 1: { include: true } });
    expect(a.source_action).toBe("trash");
    expect(a.verify_enabled).toBe(true);
    expect(b.audio_langs).toEqual(["eng"]);
    // rien de changé → 0 ; champ disparu du job frais → retiré
    expect(refreshTrackFields(jobs, [job("b", { audio_langs: ["eng"] })])).toBe(0);
    const c = job("c", { external_audios: [{ path: "x.ac3" }] });
    expect(refreshTrackFields([c], [job("c")])).toBe(1);
    expect("external_audios" in c).toBe(false);
  });
});

describe("applyStartDecision — dossier de sortie du lot", () => {
  it("remplace le dossier des fichiers inclus, garde le nom de sortie", () => {
    const jobs = [job("a"), job("b")];
    const rows = rowsOf(jobs);
    const done = applyStartDecision(jobs, rows, {
      libraryKept: new Set(), sources: new Map(), excluded: new Set([jobs[1].input_path]), outputDir: "E:\\Films\\",
    });
    expect(done.outputDirChanged).toBe(1);
    expect(jobs.map((j) => j.output_path)).toEqual(["E:\\Films\\a.mkv"]);
  });
  it("un fichier dont le dossier a été choisi sur sa ligne garde le sien", () => {
    const jobs = [job("a"), job("b")];
    const done = applyStartDecision(jobs, rowsOf(jobs), {
      libraryKept: new Set(), sources: new Map(), outputDir: "E:\\Films", ownOutput: new Set([jobs[1].input_path]),
    });
    expect(done.outputDirChanged).toBe(1);
    expect(jobs.map((j) => j.output_path)).toEqual(["E:\\Films\\a.mkv", "D:\\out\\b.mkv"]);
  });
  it("sans dossier choisi, rien ne change", () => {
    const jobs = [job("a")];
    const done = applyStartDecision(jobs, rowsOf(jobs), { libraryKept: new Set(), sources: new Map() });
    expect(done.outputDirChanged).toBe(0);
    expect(jobs[0].output_path).toBe("D:\\out\\a.mkv");
  });
});
