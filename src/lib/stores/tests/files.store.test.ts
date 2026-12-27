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

});

// ─── Suppression ──────────────────────────────────────────────────────────────

describe("removeFile", () => {
  it("removeFile", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
    };
    // retire le fichier de la liste
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
      filesStore.removeFile("a");
      expect(filesStore.files.map((f) => f.path)).toEqual(["b"]);
    }
    // retire aussi le fichier des sélections d'extraction/encodage
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
      filesStore.setExtractSelection(["a", "b"]);
      filesStore.setEncodeSelection(["a", "b"]);
  
      filesStore.removeFile("a");
  
      expect([...filesStore.selectedForExtraction]).toEqual(["b"]);
      expect([...filesStore.selectedForEncoding]).toEqual(["b"]);
    }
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
  it("setFileLangSel / clearFileLangSel", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
    };
    // stocke une sélection de langues spécifique à un fichier
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a" })];
      filesStore.setFileLangSel("a", new Set(["fre", "eng"]), new Set(["fre"]));
      expect(filesStore.fileSelAudio.get("a")).toEqual(new Set(["fre", "eng"]));
      expect(filesStore.fileSelSubs.get("a")).toEqual(new Set(["fre"]));
    }
    // un Set vide retire l'override (retour aux réglages globaux)
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a" })];
      filesStore.setFileLangSel("a", new Set(["fre"]), null);
      filesStore.setFileLangSel("a", new Set(), null);
      expect(filesStore.fileSelAudio.has("a")).toBe(false);
    }
  });

});

// ─── Sélection de langues globales ────────────────────────────────────────────

// ─── Overrides de streams ──────────────────────────────────────────────────────

describe("setAudioOverride / setSubOverride", () => {
  it("stocke un override de langue par fichier et par index de stream", () => {
    filesStore.files = [makeFile({ path: "a" })];
    filesStore.setAudioOverride("a", 0, "eng");
    expect(filesStore.audioOverrides["a"][0]).toBe("eng");
  });

});

describe("setGlobalCodecOverride", () => {
  it("mémorise un mapping codec source → codec cible", () => {
    filesStore.setGlobalCodecOverride("dts", "opus");
    expect(filesStore.globalCodecOverride["dts"]).toBe("opus");
  });
});

// ─── Sélections extraction / encodage ─────────────────────────────────────────

// ─── Sous-titres externes ──────────────────────────────────────────────────────

describe("sous-titres externes", () => {
  const track: ExternalSubtitleTrack = {
    path: "C:\\subs\\film.fr.srt",
    language: "fre",
    codec: "subrip",
  };

  it("sous-titres externes", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
    };
    // addExternalSub ajoute une piste au fichier ciblé
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a" })];
      filesStore.addExternalSub("a", track);
      expect(filesStore.files[0].external_subs).toEqual([track]);
    }
    // ignore les doublons (même chemin de sous-titre)
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a" })];
      filesStore.addExternalSub("a", track);
      filesStore.addExternalSub("a", track);
      expect(filesStore.files[0].external_subs).toHaveLength(1);
    }
    // removeExternalSub retire la piste ciblée uniquement
    {
      resetBeforeTest();
      const other: ExternalSubtitleTrack = { path: "C:\\subs\\film.en.srt", language: "eng", codec: "subrip" };
      filesStore.files = [makeFile({ path: "a", external_subs: [track, other] })];
      filesStore.removeExternalSub("a", track.path);
      expect(filesStore.files[0].external_subs).toEqual([other]);
    }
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

});

describe("removeFiles (suppression groupée)", () => {
  it("retire les fichiers indiqués, nettoie les sélections et recalcule les langues", () => {
    filesStore.files = [
      makeFile({ path: "a", audio_langs: ["fre"] }),
      makeFile({ path: "b", audio_langs: ["kor"] }),
      makeFile({ path: "c", audio_langs: ["fre"] }),
    ];
    filesStore.setExtractSelection(["a", "b", "c"]);

    filesStore.removeFiles(["b", "c", "inconnu"]);

    expect(filesStore.files.map((f) => f.path)).toEqual(["a"]);
    expect([...filesStore.selectedForExtraction]).toEqual(["a"]);
    expect(filesStore.audioLangs.has("kor")).toBe(false);
  });
});

// ─── Pipeline de nommage complet ───────────────────────────────────────────────

describe("refreshOutputNames — extension de sortie", () => {
  const ext = () => filesStore.files.map((f) => f.output_ext);
  const mp4 = () => ({ ...prefs.settingsFor(null), container: "mp4" as const });

  it("suit le conteneur propre au fichier, même si le nom a été édité à la main", () => {
    filesStore.files = [
      makeFile({ path: "a", cleaned: makeCleaned(), encode_settings: mp4() }),
      makeFile({ path: "b", cleaned: makeCleaned(), encode_settings: mp4(), output_name: "à moi", output_name_edited: true }),
      makeFile({ path: "c", cleaned: makeCleaned() }),
    ];
    filesStore.refreshOutputNames();
    expect(ext()).toEqual([".mp4", ".mp4", ".mkv"]);
    expect(filesStore.files[1].output_name).toBe("à moi");
  });

  it("suit le conteneur global et le reprend dans {container}", () => {
    const { container, namingTemplates } = prefs;
    try {
      filesStore.files = [makeFile({ path: "a", cleaned: makeCleaned() })];
      prefs.setNamingTemplate("movie", "{title} {container}");
      prefs.setContainer("mp4");
      filesStore.refreshOutputNames();
      expect(ext()).toEqual([".mp4"]);
      expect(filesStore.files[0].output_name).toBe("Mon Film MP4");
    } finally {
      prefs.setContainer(container);
      prefs.setNamingTemplate("movie", namingTemplates.movie);
    }
  });

  it("ne touche pas à un fichier déjà encodé", () => {
    filesStore.files = [makeFile({ path: "a", cleaned: makeCleaned(), status: "done", output_ext: ".mkv", encode_settings: mp4() })];
    filesStore.refreshOutputNames();
    expect(ext()).toEqual([".mkv"]);
  });
});

describe("refreshOutputNames — pipeline complet", () => {
  it("refreshOutputNames — pipeline complet", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
    };
    // recalcule le nom de sortie d'un fichier 'cleaned' avec les réglages par défaut
    {
      resetBeforeTest();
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
    }
    // ignore les fichiers sans 'cleaned' (nom laissé tel quel)
    {
      resetBeforeTest();
      const file = makeFile({ path: "a", cleaned: undefined, output_name: "raw-name.mkv" });
      filesStore.files = [file];
      filesStore.refreshOutputNames();
      expect(filesStore.files[0].output_name).toBe("raw-name.mkv");
    }
    // ignore les fichiers déjà encodés ou en cours d'encodage
    {
      resetBeforeTest();
      const encoding = makeFile({ path: "a", cleaned: makeCleaned(), status: "encoding", output_name: "kept.mkv" });
      const done = makeFile({ path: "b", cleaned: makeCleaned(), status: "done", output_name: "kept-too.mkv" });
      filesStore.files = [encoding, done];
      filesStore.refreshOutputNames();
      expect(filesStore.files[0].output_name).toBe("kept.mkv");
      expect(filesStore.files[1].output_name).toBe("kept-too.mkv");
    }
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
    // Une seule règle « Type = Animé → remux » : seul le type de contenu peut attribuer un préréglage.
    prefs.setAutoPresetRules([{ id: "t-anime", enabled: true, presetId: "remux", conditions: [{ kind: "contentKind", value: "anime" }] }]);
    prefs.setAutoPresetEnabled(true);
  });

  afterAll(() => {
    prefs.resetAutoPresetRules();
    prefs.setAutoPresetEnabled(true);
  });

  it("setContentKind — correction du type de contenu", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      // Une seule règle « Type = Animé → remux » : seul le type de contenu peut attribuer un préréglage.
      prefs.setAutoPresetRules([{ id: "t-anime", enabled: true, presetId: "remux", conditions: [{ kind: "contentKind", value: "anime" }] }]);
      prefs.setAutoPresetEnabled(true);
    };
    // ignore les fichiers en file, en cours, terminés ou pas encore analysés
    {
      resetBeforeTest();
      filesStore.files = ["queued", "encoding", "done", "analysing", "pending"].map((status) =>
        episode({ path: status, status: status as AppFile["status"] }),
      );
      const r = filesStore.setContentKind(filesStore.files.map((f) => f.path), "anime");
      expect(r.changed).toBe(0);
      expect(filesStore.files.every((f) => !f.content_kind_override)).toBe(true);
    }
    // ne touche jamais un préréglage choisi à la main
    {
      resetBeforeTest();
      filesStore.files = [episode()];
      filesStore.setFilePreset(["ep"], "quality");
      expect(filesStore.files[0].preset_auto).toBeUndefined();
  
      const r = filesStore.setContentKind(["ep"], "anime");
      expect(r.changed).toBe(1);
      expect(r.presetChanged).toBe(0);
      expect(filesStore.files[0].preset_id).toBe("quality");
    }
  });

});
