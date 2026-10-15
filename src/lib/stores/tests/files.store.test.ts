import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { filesStore } from "../files/files.store.svelte";
import { prefs } from "../prefs/prefs.store.svelte";
import type { AppFile, StreamInfo, CleanedName, ExternalSubtitleTrack } from "../types";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function stream(overrides: Partial<StreamInfo> = {}): StreamInfo {
  return { index: 0, codec_type: "audio", codec_name: "aac", language: "fre", ...overrides };
}

function makeCleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Mon Film",
    year: "2020",
    season_episode: "",
    edition: "",
    resolution: "1080p",
    source: "BluRay",
    hdr: "",
    provider: "NF",
    audio_tags: "",
    suggested: "",
    ...overrides,
  };
}

function makeFile(overrides: Partial<AppFile> = {}): AppFile {
  return {
    path: "C:\\videos\\film.mkv",
    filename: "film.mkv",
    size_mb: 1000,
    duration_secs: 3600,
    fps: 24,
    audio_langs: ["fre"],
    sub_langs: [],
    streams: [stream()],
    status: "ready",
    output_name: "film.mkv",
    output_ext: "mkv",
    sub_extract_status: "none",
    external_subs: [],
    ...overrides,
  };
}

// filesStore est un singleton partagé : on repart d'un état propre à chaque test.
beforeEach(() => {
  filesStore.clearAll();
});

// ─── Réordonnancement ─────────────────────────────────────────────────────────

describe("reorderFiles", () => {
  it("déplace un fichier à la position d'un autre", () => {
    const a = makeFile({ path: "a" });
    const b = makeFile({ path: "b" });
    const c = makeFile({ path: "c" });
    filesStore.files = [a, b, c];

    filesStore.reorderFiles("a", "c");

    expect(filesStore.files.map((f) => f.path)).toEqual(["b", "c", "a"]);
  });

  it("ne fait rien si l'un des chemins est introuvable", () => {
    const a = makeFile({ path: "a" });
    const b = makeFile({ path: "b" });
    filesStore.files = [a, b];

    filesStore.reorderFiles("a", "does-not-exist");

    expect(filesStore.files.map((f) => f.path)).toEqual(["a", "b"]);
  });

  it("ne fait rien si from === to", () => {
    const a = makeFile({ path: "a" });
    const b = makeFile({ path: "b" });
    filesStore.files = [a, b];

    filesStore.reorderFiles("a", "a");

    expect(filesStore.files.map((f) => f.path)).toEqual(["a", "b"]);
  });
});

// ─── Suppression ──────────────────────────────────────────────────────────────

describe("removeFile", () => {
  it("retire le fichier de la liste", () => {
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    filesStore.removeFile("a");
    expect(filesStore.files.map((f) => f.path)).toEqual(["b"]);
  });

  it("retire aussi le fichier des sélections d'extraction/encodage", () => {
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    filesStore.setExtractSelection(["a", "b"]);
    filesStore.setEncodeSelection(["a", "b"]);

    filesStore.removeFile("a");

    expect([...filesStore.selectedForExtraction]).toEqual(["b"]);
    expect([...filesStore.selectedForEncoding]).toEqual(["b"]);
  });

  it("ne plante pas si le chemin n'existe pas", () => {
    filesStore.files = [makeFile({ path: "a" })];
    expect(() => filesStore.removeFile("ghost")).not.toThrow();
    expect(filesStore.files).toHaveLength(1);
  });
});

// ─── Renommage manuel ─────────────────────────────────────────────────────────

describe("renameFile", () => {
  it("met à jour uniquement output_name du fichier ciblé", () => {
    filesStore.files = [
      makeFile({ path: "a", output_name: "old-a.mkv" }),
      makeFile({ path: "b", output_name: "old-b.mkv" }),
    ];
    filesStore.renameFile("a", "new-a.mkv");
    expect(filesStore.files.find((f) => f.path === "a")!.output_name).toBe("new-a.mkv");
    expect(filesStore.files.find((f) => f.path === "b")!.output_name).toBe("old-b.mkv");
  });
});

// ─── Sélection de langues par fichier ─────────────────────────────────────────

describe("setFileLangSel / clearFileLangSel", () => {
  it("stocke une sélection de langues spécifique à un fichier", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setFileLangSel("a", new Set(["fre", "eng"]), new Set(["fre"]));
    expect(filesStore.fileSelAudio.get("a")).toEqual(new Set(["fre", "eng"]));
    expect(filesStore.fileSelSubs.get("a")).toEqual(new Set(["fre"]));
  });

  it("un Set vide retire l'override (retour aux réglages globaux)", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setFileLangSel("a", new Set(["fre"]), null);
    filesStore.setFileLangSel("a", new Set(), null);
    expect(filesStore.fileSelAudio.has("a")).toBe(false);
  });

  it("null laisse le champ correspondant inchangé", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setFileLangSel("a", new Set(["fre"]), new Set(["eng"]));
    filesStore.setFileLangSel("a", null, new Set(["jpn"]));
    expect(filesStore.fileSelAudio.get("a")).toEqual(new Set(["fre"]));
    expect(filesStore.fileSelSubs.get("a")).toEqual(new Set(["jpn"]));
  });

  it("clearFileLangSel retire les deux overrides", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setFileLangSel("a", new Set(["fre"]), new Set(["fre"]));
    filesStore.clearFileLangSel("a");
    expect(filesStore.fileSelAudio.has("a")).toBe(false);
    expect(filesStore.fileSelSubs.has("a")).toBe(false);
  });
});

describe("setBatchFileLangSel", () => {
  it("applique la même sélection à plusieurs fichiers", () => {
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    filesStore.setBatchFileLangSel(["a", "b"], new Set(["fre"]), null);
    expect(filesStore.fileSelAudio.get("a")).toEqual(new Set(["fre"]));
    expect(filesStore.fileSelAudio.get("b")).toEqual(new Set(["fre"]));
  });
});

// ─── Sélection de langues globales ────────────────────────────────────────────

describe("toggleAudioLang / toggleSubLang", () => {
  it("ajoute puis retire une langue de la sélection globale", () => {
    filesStore.files = [];
    // Départ : suit prefs.defaultAudioLangs = ["fre","eng","jpn"]
    expect(filesStore.selAudio.has("kor")).toBe(false);
    filesStore.toggleAudioLang("kor");
    expect(filesStore.selAudio.has("kor")).toBe(true);
    filesStore.toggleAudioLang("kor");
    expect(filesStore.selAudio.has("kor")).toBe(false);
  });

  it("toggleSubLang fonctionne de la même façon pour les sous-titres", () => {
    filesStore.toggleSubLang("eng");
    expect(filesStore.selSubs.has("eng")).toBe(true);
    filesStore.toggleSubLang("eng");
    expect(filesStore.selSubs.has("eng")).toBe(false);
  });
});

// ─── Overrides de streams ──────────────────────────────────────────────────────

describe("setAudioOverride / setSubOverride", () => {
  it("stocke un override de langue par fichier et par index de stream", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setAudioOverride("a", 0, "eng");
    expect(filesStore.audioOverrides["a"][0]).toBe("eng");
  });

  it("conserve les overrides existants d'autres streams du même fichier", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setAudioOverride("a", 0, "eng");
    filesStore.setAudioOverride("a", 1, "jpn");
    expect(filesStore.audioOverrides["a"]).toEqual({ 0: "eng", 1: "jpn" });
  });

  it("setSubOverride stocke indépendamment des overrides audio", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setSubOverride("a", 0, "eng");
    expect(filesStore.subOverrides["a"][0]).toBe("eng");
    expect(filesStore.audioOverrides["a"]).toBeUndefined();
  });
});

describe("setRegionOverride / clearRegionOverride / clearRegionOverrides", () => {
  it("force une région en majuscules", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setRegionOverride("a", 0, "ca");
    expect(filesStore.regionOverrides["a"][0]).toBe("CA");
  });

  it("clearRegionOverride ne retire qu'un seul stream", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setRegionOverride("a", 0, "CA");
    filesStore.setRegionOverride("a", 1, "FR");
    filesStore.clearRegionOverride("a", 0);
    expect(filesStore.regionOverrides["a"]).toEqual({ 1: "FR" });
  });

  it("clearRegionOverrides() sans argument efface tout", () => {
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    filesStore.setRegionOverride("a", 0, "CA");
    filesStore.setRegionOverride("b", 0, "FR");
    filesStore.clearRegionOverrides();
    expect(filesStore.regionOverrides).toEqual({});
  });

  it("clearRegionOverrides(path) n'efface que ce fichier", () => {
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    filesStore.setRegionOverride("a", 0, "CA");
    filesStore.setRegionOverride("b", 0, "FR");
    filesStore.clearRegionOverrides("a");
    expect(filesStore.regionOverrides["a"]).toBeUndefined();
    expect(filesStore.regionOverrides["b"]).toEqual({ 0: "FR" });
  });
});

describe("setGlobalCodecOverride", () => {
  it("mémorise un mapping codec source → codec cible", () => {
    filesStore.setGlobalCodecOverride("dts", "opus");
    expect(filesStore.globalCodecOverride["dts"]).toBe("opus");
  });
});

// ─── Sélections extraction / encodage ─────────────────────────────────────────

describe("sélection extraction", () => {
  it("toggleExtractSelection ajoute puis retire un chemin", () => {
    filesStore.toggleExtractSelection("a");
    expect(filesStore.selectedForExtraction.has("a")).toBe(true);
    filesStore.toggleExtractSelection("a");
    expect(filesStore.selectedForExtraction.has("a")).toBe(false);
  });

  it("setExtractSelectionMode(false) vide la sélection en cours", () => {
    filesStore.setExtractSelectionMode(true);
    filesStore.setExtractSelection(["a", "b"]);
    filesStore.setExtractSelectionMode(false);
    expect(filesStore.selectedForExtraction.size).toBe(0);
  });
});

describe("sélection encodage", () => {
  it("toggleEncodeSelection ajoute puis retire un chemin", () => {
    filesStore.toggleEncodeSelection("a");
    expect(filesStore.selectedForEncoding.has("a")).toBe(true);
    filesStore.toggleEncodeSelection("a");
    expect(filesStore.selectedForEncoding.has("a")).toBe(false);
  });

  it("clearEncodeSelection vide la sélection", () => {
    filesStore.setEncodeSelection(["a", "b"]);
    filesStore.clearEncodeSelection();
    expect(filesStore.selectedForEncoding.size).toBe(0);
  });
});

// ─── Sous-titres externes ──────────────────────────────────────────────────────

describe("sous-titres externes", () => {
  const track: ExternalSubtitleTrack = {
    path: "C:\\subs\\film.fr.srt",
    language: "fre",
    codec: "subrip",
  };

  it("addExternalSub ajoute une piste au fichier ciblé", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.addExternalSub("a", track);
    expect(filesStore.files[0].external_subs).toEqual([track]);
  });

  it("ignore les doublons (même chemin de sous-titre)", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.addExternalSub("a", track);
    filesStore.addExternalSub("a", track);
    expect(filesStore.files[0].external_subs).toHaveLength(1);
  });

  it("ne fait rien si le fichier n'existe pas", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.addExternalSub("ghost", track);
    expect(filesStore.files[0].external_subs).toHaveLength(0);
  });

  it("updateExternalSubLang met à jour la langue d'une piste précise", () => {
    filesStore.files = [makeFile({ path: "a", external_subs: [track] })];
    filesStore.updateExternalSubLang("a", track.path, "eng");
    expect(filesStore.files[0].external_subs[0].language).toBe("eng");
  });

  it("updateExternalSubTitle met à jour le titre d'une piste précise", () => {
    filesStore.files = [makeFile({ path: "a", external_subs: [track] })];
    filesStore.updateExternalSubTitle("a", track.path, "Français (forcé)");
    expect(filesStore.files[0].external_subs[0].title).toBe("Français (forcé)");
  });

  it("updateExternalSubOffset règle le décalage d'une piste précise (ms)", () => {
    const other: ExternalSubtitleTrack = { path: "C:\\subs\\film.en.srt", language: "eng", codec: "subrip" };
    filesStore.files = [makeFile({ path: "a", external_subs: [track, other] })];
    filesStore.updateExternalSubOffset("a", track.path, -1500);
    expect(filesStore.files[0].external_subs[0].offset_ms).toBe(-1500);
    expect(filesStore.files[0].external_subs[1].offset_ms).toBeUndefined();
  });

  it("updateExternalSubOffset arrondit à la milliseconde et ignore les valeurs non finies", () => {
    filesStore.files = [makeFile({ path: "a", external_subs: [track] })];
    filesStore.updateExternalSubOffset("a", track.path, 250.6);
    expect(filesStore.files[0].external_subs[0].offset_ms).toBe(251);
    filesStore.updateExternalSubOffset("a", track.path, NaN);
    expect(filesStore.files[0].external_subs[0].offset_ms).toBe(0);
  });

  it("removeExternalSub retire la piste ciblée uniquement", () => {
    const other: ExternalSubtitleTrack = { path: "C:\\subs\\film.en.srt", language: "eng", codec: "subrip" };
    filesStore.files = [makeFile({ path: "a", external_subs: [track, other] })];
    filesStore.removeExternalSub("a", track.path);
    expect(filesStore.files[0].external_subs).toEqual([other]);
  });
});

// ─── Reset ──────────────────────────────────────────────────────────────────

describe("clearAll / clearSession", () => {
  it("clearAll réinitialise entièrement le store", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.toggleAudioLang("kor");
    filesStore.setExtractSelection(["a"]);

    filesStore.clearAll();

    expect(filesStore.files).toEqual([]);
    expect(filesStore.selectedForExtraction.size).toBe(0);
    expect(filesStore.selAudio).toEqual(new Set(["fre", "eng", "jpn"])); // override reset → suit à nouveau prefs
  });

  it("clearSession vide aussi la liste des fichiers", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.clearSession();
    expect(filesStore.files).toEqual([]);
  });
});

describe("sélection des fichiers non prêts (actions groupées)", () => {
  beforeEach(() => {
    filesStore.clearAll();
    filesStore.setEncodeSelectionMode(false);
    filesStore.files = [
      makeFile({ path: "a", status: "ready" }),
      makeFile({ path: "b", status: "error" }),
      makeFile({ path: "c", status: "done" }),
    ];
  });

  it("bascule un fichier sans toucher à la sélection d'encodage", () => {
    filesStore.toggleStateSelection("b");
    filesStore.toggleStateSelection("c");
    expect([...filesStore.selectedForState]).toEqual(["b", "c"]);
    expect(filesStore.selectedForEncoding.size).toBe(0);
    filesStore.toggleStateSelection("b");
    expect([...filesStore.selectedForState]).toEqual(["c"]);
  });

  it("se vide avec « Aucun » et en quittant le mode sélection", () => {
    filesStore.setStateSelection(["b", "c"]);
    filesStore.clearEncodeSelection();
    expect(filesStore.selectedForState.size).toBe(0);

    filesStore.setEncodeSelectionMode(true);
    filesStore.setStateSelection(["b"]);
    filesStore.setEncodeSelectionMode(false);
    expect(filesStore.selectedForState.size).toBe(0);
  });

  it("retire un fichier supprimé de la liste", () => {
    filesStore.setStateSelection(["b", "c"]);
    filesStore.removeFile("b");
    expect([...filesStore.selectedForState]).toEqual(["c"]);
  });

  it("clearSession la vide ; l'instantané la restitue", () => {
    filesStore.setStateSelection(["b"]);
    const snap = filesStore.takeSnapshot();
    filesStore.clearSession();
    expect(filesStore.selectedForState.size).toBe(0);
    filesStore.applySnapshot(snap);
    expect([...filesStore.selectedForState]).toEqual(["b"]);
  });
});

// ─── Pipeline de nommage complet ───────────────────────────────────────────────

describe("refreshOutputNames — pipeline complet", () => {
  it("recalcule le nom de sortie d'un fichier 'cleaned' avec les réglages par défaut", () => {
    const file = makeFile({
      path: "a",
      streams: [stream({ index: 0, codec_type: "audio", codec_name: "aac", language: "fre" })],
      cleaned: makeCleaned(),
      output_name: "ancien-nom.mkv",
    });
    filesStore.files = [file];

    filesStore.refreshOutputNames();

    const out = filesStore.files[0].output_name;
    expect(out).toContain("Mon Film");
    expect(out).toContain("(2020)");
    expect(out).toContain("VF"); // une seule piste audio française → tag VF par défaut
  });

  it("ignore les fichiers sans 'cleaned' (nom laissé tel quel)", () => {
    const file = makeFile({ path: "a", cleaned: undefined, output_name: "raw-name.mkv" });
    filesStore.files = [file];
    filesStore.refreshOutputNames();
    expect(filesStore.files[0].output_name).toBe("raw-name.mkv");
  });

  it("ignore les fichiers déjà encodés ou en cours d'encodage", () => {
    const encoding = makeFile({ path: "a", cleaned: makeCleaned(), status: "encoding", output_name: "kept.mkv" });
    const done = makeFile({ path: "b", cleaned: makeCleaned(), status: "done", output_name: "kept-too.mkv" });
    filesStore.files = [encoding, done];
    filesStore.refreshOutputNames();
    expect(filesStore.files[0].output_name).toBe("kept.mkv");
    expect(filesStore.files[1].output_name).toBe("kept-too.mkv");
  });
});
describe("setContentKind — correction du type de contenu", () => {
  const videoStreams = [
    stream({ index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1920, height: 1080 }),
    stream({ index: 1, codec_type: "audio", codec_name: "aac", language: "fre" }),
  ];
  const episode = (over: Partial<AppFile> = {}) =>
    makeFile({ path: "ep", streams: videoStreams, cleaned: makeCleaned({ season_episode: "S01E01" }), ...over });

  beforeEach(() => {
    // Règles source vides : seul le profil par type de contenu peut attribuer un préréglage.
    prefs.setAutoPresetRules([]);
    prefs.setAutoPresetEnabled(true);
    prefs.resetContentProfiles();
    prefs.setContentProfilesEnabled(true);
    prefs.setContentProfile("anime", "remux");
  });

  afterAll(() => {
    prefs.resetAutoPresetRules();
    prefs.setAutoPresetEnabled(true);
    prefs.resetContentProfiles();
  });

  it("pose puis retire la correction manuelle", () => {
    filesStore.files = [episode()];
    const r1 = filesStore.setContentKind(["ep"], "movie");
    expect(r1.changed).toBe(1);
    expect(filesStore.files[0].content_kind_override).toBe("movie");

    const r2 = filesStore.setContentKind(["ep"], null);
    expect(r2.changed).toBe(1);
    expect("content_kind_override" in filesStore.files[0]).toBe(false);
  });

  it("ne change rien si le type est déjà celui demandé", () => {
    filesStore.files = [episode({ content_kind_override: "anime" })];
    expect(filesStore.setContentKind(["ep"], "anime")).toEqual({ changed: 0, presetChanged: 0 });
  });

  it("ignore les fichiers en file, en cours, terminés ou pas encore analysés", () => {
    filesStore.files = ["queued", "encoding", "done", "analysing", "pending"].map((status) =>
      episode({ path: status, status: status as AppFile["status"] }),
    );
    const r = filesStore.setContentKind(filesStore.files.map((f) => f.path), "anime");
    expect(r.changed).toBe(0);
    expect(filesStore.files.every((f) => !f.content_kind_override)).toBe(true);
  });

  it("rejoue les règles automatiques avec le nouveau type", () => {
    filesStore.files = [episode()];                       // détecté « série » : aucune règle ne correspond
    expect(filesStore.files[0].preset_id).toBeUndefined();

    const r = filesStore.setContentKind(["ep"], "anime"); // corrigé en « anime » → règle anime → remux
    expect(r).toEqual({ changed: 1, presetChanged: 1 });
    expect(filesStore.files[0].preset_id).toBe("remux");
    expect(filesStore.files[0].preset_auto).toBe(true);

    filesStore.setContentKind(["ep"], "movie");           // plus d'« anime » → retour aux réglages globaux
    expect(filesStore.files[0].preset_id).toBeUndefined();
    expect(filesStore.files[0].preset_auto).toBeUndefined();
  });

  it("ne touche jamais un préréglage choisi à la main", () => {
    filesStore.files = [episode()];
    filesStore.setFilePreset(["ep"], "quality");
    expect(filesStore.files[0].preset_auto).toBeUndefined();

    const r = filesStore.setContentKind(["ep"], "anime");
    expect(r.changed).toBe(1);
    expect(r.presetChanged).toBe(0);
    expect(filesStore.files[0].preset_id).toBe("quality");
  });

  it("un choix manuel de préréglage retire le pilotage automatique", () => {
    filesStore.files = [episode({ preset_id: "remux", preset_auto: true })];
    filesStore.setFilePreset(["ep"], "quality");
    expect(filesStore.files[0].preset_id).toBe("quality");
    expect(filesStore.files[0].preset_auto).toBeUndefined();
  });

  it("profils désactivés : la correction ne pose aucun préréglage", () => {
    prefs.setContentProfilesEnabled(false);
    filesStore.files = [episode()];
    expect(filesStore.setContentKind(["ep"], "anime").presetChanged).toBe(0);
    expect(filesStore.files[0].preset_id).toBeUndefined();
  });

  it("corrige plusieurs fichiers d'un coup", () => {
    filesStore.files = [episode({ path: "a" }), episode({ path: "b" }), episode({ path: "c" })];
    expect(filesStore.setContentKind(["a", "c"], "anime").changed).toBe(2);
    expect(filesStore.files.map((f) => f.content_kind_override ?? null)).toEqual(["anime", null, "anime"]);
  });
});
