// Paramètres d'encodage propres à un fichier : contenu de la fenêtre, report sur les fichiers, attribution, revue.
import { describe, expect, it } from "vitest";
import type { AppFile, EncodeJob, StreamInfo } from "../../types";
import { filePresetCell, overlayFileSettings, presetMenuValue, resolveFilePreset, CUSTOM_PRESET, type EncodeSettings } from "../filePreset";
import { applyDraft, changeCount, encodesAudio, encodesVideo, resultRows, sameShown, settingsScope } from "../fileSettingsModel";
import { assignFilePreset, assignFileSettings, clearFileSettings, reapplyAuto, releaseToAuto } from "../../files/presetAssign";
import { describePreset, encodeKey, refreshEncodeFields } from "../startRecap";
import { computeFacets, filterAndSortFiles } from "#lib/fileTable/sortFilter";

const settings = (p: Partial<EncodeSettings> = {}): EncodeSettings => ({
  crf: 24, preset: "p5", videoMode: "encode", videoCodec: "hevc",
  audioCodecRules: { aac: { action: "copy", targetCodec: "aac" }, dts: { action: "reencode", targetCodec: "ac3" }, __default__: { action: "copy", targetCodec: "aac" } },
  audioBitrate: 192, spatialAq: true, temporalAq: false, aqStrength: 8, multipass: "disabled", preserveDv: true, container: "mkv",
  defaultSubLang: "fre", defaultAudioRules: {} as EncodeSettings["defaultAudioRules"], titleMode: "keep", encoderTag: "ffmpeg",
  trackTitleMode: "keep", chaptersMode: "keep", metadataMode: "keep", attachmentsMode: "keep", ...p,
});
const stream = (index: number, codec_type: string, codec_name: string) => ({ index, codec_type, codec_name, language: "fre", title: "" }) as StreamInfo;
const file = (path: string, p: Partial<AppFile> = {}) =>
  ({ path, filename: path, folder: "", cleaned: null, audio_langs: [], sub_langs: [], status: "ready", streams: [stream(0, "video", "h264"), stream(1, "audio", "DTS")], ...p }) as AppFile;

describe("ce que la fenêtre montre", () => {
  it("seulement ce que le fichier contient", () => {
    const s = settingsScope([file("a")]);
    expect(s).toMatchObject({ audio: [{ id: "dts", label: "DTS", tracks: 1 }], dolbyVision: false, chapters: false, attachments: false, cut: false });
  });
  it("Dolby Vision, chapitres, polices et coupes quand ils existent", () => {
    const f = file("a", {
      hdr_format: "DV HDR10", chapters: [{}] as AppFile["chapters"], cuts: [{}] as AppFile["cuts"],
      streams: [stream(0, "video", "hevc"), stream(1, "attachment", "ttf")],
    });
    expect(settingsScope([f])).toMatchObject({ audio: [], dolbyVision: true, chapters: true, attachments: true, cut: true });
  });
  it("chapitres tous supprimés à la main : plus de réglage", () => {
    expect(settingsScope([file("a", { chapters: [{}] as AppFile["chapters"], custom_chapters: [] })]).chapters).toBe(false);
  });
  it("qualité masquée en copie, sauf coupe ; débit seulement si une piste est réencodée", () => {
    const s = settingsScope([file("a")]);
    expect(encodesVideo(settings({ videoMode: "copy" }), s)).toBe(false);
    expect(encodesVideo(settings({ videoMode: "copy" }), { ...s, cut: true })).toBe(true);
    expect(encodesAudio(settings(), s)).toBe(true);
    expect(encodesAudio(settings({ audioCodecRules: { dts: { action: "copy", targetCodec: "aac" } } }), s)).toBe(false);
  });
});

describe("report du brouillon", () => {
  const scope = settingsScope([file("a")]);
  it("reprend les réglages visibles, garde les pistes par défaut et les autres codecs du fichier", () => {
    const own = settings({ defaultSubLang: "eng" });
    const draft = settings({ crf: 19, container: "mp4", audioCodecRules: { dts: { action: "copy", targetCodec: "aac" }, aac: { action: "reencode", targetCodec: "ac3" } } });
    const r = applyDraft(own, draft, scope);
    expect(r).toMatchObject({ crf: 19, container: "mp4", defaultSubLang: "eng" });
    expect(r.audioCodecRules.dts.action).toBe("copy");
    expect(r.audioCodecRules.aac.action).toBe("copy");
  });
  it("sameShown ignore la cible d'une piste copiée et les codecs absents", () => {
    const copy = (targetCodec: "aac" | "ac3") => settings({ audioCodecRules: { dts: { action: "copy", targetCodec } } });
    expect(sameShown(copy("aac"), copy("ac3"), scope)).toBe(true);
    expect(sameShown(settings(), settings({ crf: 25 }), scope)).toBe(false);
  });
});

describe("résultat affiché à droite", () => {
  const scope = settingsScope([file("a")]);
  const rows = (to: Partial<EncodeSettings>) => resultRows(settings(), settings(to), scope);
  it("barre l'ancienne valeur seulement quand elle change", () => {
    const r = rows({ crf: 20, chaptersMode: "remove" as EncodeSettings["chaptersMode"] });
    expect(r.find((x) => x.label === "Qualité")).toEqual({ label: "Qualité", value: "CQ 20", was: "CQ 24" });
    expect(r.find((x) => x.label === "Codec")?.was).toBeNull();
    expect(r.find((x) => x.label === "Audio")?.value).toBe("AC3, 192 kbps");
    expect(r.at(-1)).toEqual({ label: "Autres", value: "1 réglage modifié", was: null });
    expect(changeCount(settings(), settings({ crf: 20, container: "mp4" }), scope)).toBe(2);
  });
  it("une vidéo copiée n'a ni codec, ni qualité, ni vitesse", () => {
    expect(rows({ videoMode: "copy" }).map((x) => x.label)).toEqual(["Vidéo", "Audio", "Conteneur"]);
  });
});

describe("attribution", () => {
  const own = settings({ crf: 18 });
  it("ne touche que les fichiers visés, garde l'origine et remplace le CQ de ré-encodage", () => {
    const files = [file("a", { preset_id: "x", crf_override: 30 }), file("b"), file("c", { status: "encoding" })];
    const r = assignFileSettings(files, ["a", "c"], () => own);
    expect(r.changed).toBe(1);
    expect(r.files[0]).toMatchObject({ preset_id: "x", encode_settings: { crf: 18 } });
    expect(r.files[0].crf_override).toBeUndefined();
    expect(r.files[1]).toBe(files[1]);
    expect(r.files[2]).toBe(files[2]);
  });
  it("les règles automatiques ne les écrasent pas", () => {
    const f = file("a", { preset_id: "x", preset_auto: true, encode_settings: own });
    expect(reapplyAuto([f], () => "y").files[0]).toBe(f);
  });
  it("choisir un préréglage les efface, même celui d'origine", () => {
    const r = assignFilePreset([file("a", { preset_id: "x", encode_settings: own })], ["a"], "x");
    expect(r.changed).toBe(1);
    expect(r.files[0].encode_settings).toBeUndefined();
    expect(r.files[0].preset_id).toBe("x");
  });
  it("revenir au préréglage : le même, ou recalculé s'il venait des règles", () => {
    const manual = clearFileSettings([file("a", { preset_id: "x", encode_settings: own })], ["a"], () => "y").files[0];
    expect(manual).toMatchObject({ preset_id: "x" });
    expect(manual.encode_settings).toBeUndefined();
    const auto = clearFileSettings([file("a", { preset_id: "x", preset_auto: true, encode_settings: own })], ["a"], () => "y").files[0];
    expect(auto).toMatchObject({ preset_id: "y", preset_auto: true });
  });
  it("rendre aux règles les efface aussi", () => {
    const f = releaseToAuto([file("a", { preset_id: "x", encode_settings: own })], ["a"], () => "y").files[0];
    expect(f.encode_settings).toBeUndefined();
    expect(f.preset_id).toBe("y");
  });
});

describe("affichage", () => {
  const own = settings({ crf: 18 });
  it("« Personnalisé » partout, même si le préréglage d'origine a disparu", () => {
    const st = resolveFilePreset("disparu", [], own);
    expect(st.kind).toBe("custom");
    expect(filePresetCell(st, "Équilibré")).toMatchObject({ text: "Personnalisé", own: true, missing: false });
    expect(presetMenuValue(CUSTOM_PRESET, [])).toBe("Personnalisé");
  });
  it("complète un champ absent d'une ancienne session", () => {
    const { multipass: _m, ...old } = own;
    expect(overlayFileSettings(settings({ multipass: "qres" }), old as EncodeSettings)).toMatchObject({ crf: 18, multipass: "qres" });
  });
  it("revue : pas d'écart signalé avec les règles", () => {
    expect(describePreset({ preset_id: "x", encode_settings: own }, "y", (id) => id)).toMatchObject({ label: "Personnalisé", mismatch: false });
  });
  it("filtre : un fichier personnalisé n'est rangé ni sous son origine ni sous « globaux »", () => {
    const files = [file("a", { preset_id: "x", encode_settings: own }), file("b", { preset_id: "x" })];
    expect(computeFacets(files).presetIds.sort()).toEqual([CUSTOM_PRESET, "x"].sort());
    const pick = (preset: string) =>
      filterAndSortFiles(files, { status: "all", text: "", sort: { key: null, dir: "asc" }, pending: new Set(), preset } as Parameters<typeof filterAndSortFiles>[1]).map((f) => f.path);
    expect(pick(CUSTOM_PRESET)).toEqual(["a"]);
    expect(pick("x")).toEqual(["b"]);
  });
});

describe("revue : paramètres modifiés pendant qu'elle est ouverte", () => {
  const job = (p: Partial<EncodeJob> = {}) =>
    ({ job_id: "1", input_path: "a", output_path: "D:\\out\\a.mkv", crf: 24, container: "mkv", source_action: "trash", ...p }) as EncodeJob;
  it("le job reprend paramètres et nom de sortie, pas le reste", () => {
    const jobs = [job()];
    const fresh = job({ job_id: "a", crf: 19, container: "mp4", output_path: "D:\\out\\a.mp4", source_action: "keep" });
    expect(encodeKey(jobs[0])).not.toBe(encodeKey(fresh));
    expect(refreshEncodeFields(jobs, [fresh])).toBe(1);
    expect(jobs[0]).toMatchObject({ job_id: "1", crf: 19, container: "mp4", output_path: "D:\\out\\a.mp4", source_action: "trash" });
  });
  it("sans changement, le job n'est pas touché", () => {
    const jobs = [job()];
    expect(refreshEncodeFields(jobs, [job()])).toBe(0);
    expect(jobs[0].output_path).toBe("D:\\out\\a.mkv");
  });

  it("un nom ou un dossier changé seul est repris", () => {
    const jobs = [job()];
    expect(refreshEncodeFields(jobs, [job({ output_path: "D:\\autre\\b.mkv" })])).toBe(1);
    expect(jobs[0].output_path).toBe("D:\\autre\\b.mkv");
  });
});
