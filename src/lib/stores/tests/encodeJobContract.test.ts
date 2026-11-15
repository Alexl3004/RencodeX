import { createLibraryCustomType, defaultLibrarySortConfig } from "../encoding/librarySort";
import { describe, it, expect, vi, beforeEach } from "vitest";
import contract from "../../../../shared/encode_job_contract.json";

/**
 * Contrat front → back : `shared/encode_job_contract.json` est aussi lu par
 * `src-tauri/tests/tests_encode_job_contract.rs`.
 *
 *   - Rust vérifie que la fixture se désérialise en `EncodeJob` sans valeur par
 *     défaut silencieuse et que ses clés correspondent à ce que Rust sérialise ;
 *   - ici on vérifie que le job RÉELLEMENT construit par `buildJob` (via
 *     `previewCommand`, qui l'envoie à `preview_ffmpeg_command`) a exactement les
 *     mêmes clés et les mêmes types que la fixture.
 *
 * front == fixture == Rust. Sans ça, un champ renommé d'un seul côté est
 * silencieusement ignoré (serde) ou rempli par un défaut vide.
 *
 * Si ce test échoue après l'ajout d'un champ : mettre à jour la fixture ET
 * `EncodeJob` côté Rust (les deux suites de tests le signalent).
 */

// ─── Mocks Tauri ──────────────────────────────────────────────────────────────
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => vi.fn()),
}));

const { encodingStore } = await import("../encoding/encoding.store.svelte");
const { filesStore } = await import("../files/files.store.svelte");
const { prefs } = await import("../prefs/prefs.store.svelte");
import { ENCODER_TAG_MODES, TITLE_MODES } from "../types";

import type { AppFile } from "../types";

type Json = Record<string, unknown>;

const keys = (o: object) => Object.keys(o).sort();

/** « string » | « number » | « boolean » | « array » | « object » | « null » */
const kind = (v: unknown) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);

function makeFile(): AppFile {
  return {
    path: "D:\\in\\Film (2020).mkv",
    filename: "Film (2020).mkv",
    size_mb: 4000,
    duration_secs: 7200.5,
    fps: 23.976,
    audio_langs: ["jpn", "fre"],
    sub_langs: ["fre", "eng"],
    streams: [
      { index: 0, codec_type: "video", codec_name: "hevc", language: "und", width: 3840, height: 2160, title: "" },
      { index: 1, codec_type: "audio", codec_name: "eac3", language: "jpn", title: "Japonais", channels: 2 },
      { index: 2, codec_type: "audio", codec_name: "ac3", language: "fre", title: "Français (VFF)", region: "FR", channels: 6 },
      { index: 3, codec_type: "subtitle", codec_name: "subrip", language: "fre", title: "Forced" },
      { index: 4, codec_type: "subtitle", codec_name: "ass", language: "eng", title: "" },
    ],
    status: "ready",
    output_name: "Film (2020)",
    output_ext: "mkv",
    sub_extract_status: "none",
    color_primaries: "bt2020",
    color_transfer: "smpte2084",
    color_space: "bt2020nc",
    hdr_format: "HDR10",
    external_subs: [
      { path: "D:\\in\\Film.eng.ass", language: "eng", title: "English", codec: "ass" },
    ],
    // Clé en casse « MP4 / MKV » variable : `sourceTitleOf` doit la retrouver.
    format_tags: { Title: "Film (source)", encoder: "Lavf60.16.100" },
  } as AppFile;
}

/** Le job tel qu'il traverse réellement le pont Tauri (sérialisation JSON). */
async function wireJob(): Promise<Json> {
  invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
  await encodingStore.previewCommand(makeFile(), "D:\\out");

  const call = invokeMock.mock.calls.find((c) => c[0] === "preview_ffmpeg_command");
  expect(call, "preview_ffmpeg_command n'a pas été appelé").toBeDefined();
  return JSON.parse(JSON.stringify((call![1] as { job: Json }).job)) as Json;
}

beforeEach(() => {
  invokeMock.mockReset();
  filesStore.clearAll();
  // Les réglages sont globaux : on repart toujours du comportement historique.
  prefs.setTitleMode("keep");
  prefs.setEncoderTag("ffmpeg");
  prefs.setTrackTitleMode("keep");
  prefs.setChaptersMode("keep");
  prefs.setMetadataMode("keep");
  prefs.setAttachmentsMode("remove");
  prefs.setVerifyEnabled(false);
  prefs.setVerifyDurationTolSecs(2);
  prefs.setVerifyDurationTolPct(1);
  prefs.setSizeGuardMode("off");
  prefs.setSourceAction("keep");
  prefs.setSourceMoveDir("_originals");
  prefs.setQualityMetric("none");
  prefs.setQualityThresholdMode("off");
  prefs.setQualityThreshold(0);
  prefs.setAudioCheckEnabled(false);
});

describe("contrat EncodeJob : le job de buildJob == shared/encode_job_contract.json", () => {
  it("contrat EncodeJob : le job de buildJob == shared/encode_job_contract.json", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      filesStore.clearAll();
      // Les réglages sont globaux : on repart toujours du comportement historique.
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
      prefs.setTrackTitleMode("keep");
      prefs.setChaptersMode("keep");
      prefs.setMetadataMode("keep");
      prefs.setAttachmentsMode("remove");
      prefs.setVerifyEnabled(false);
      prefs.setVerifyDurationTolSecs(2);
      prefs.setVerifyDurationTolPct(1);
      prefs.setSizeGuardMode("off");
      prefs.setSourceAction("keep");
      prefs.setSourceMoveDir("_originals");
      prefs.setQualityMetric("none");
      prefs.setQualityThresholdMode("off");
      prefs.setQualityThreshold(0);
      prefs.setAudioCheckEnabled(false);
    };
    // a exactement les mêmes clés que la fixture (ni champ manquant, ni champ en trop)
    {
      resetBeforeTest();
      const job = await wireJob();
      expect(keys(job)).toEqual(keys(contract));
    }
    // chaque champ a le même type que dans la fixture
    {
      resetBeforeTest();
      const job = await wireJob();
      const fx = contract as unknown as Json;
      for (const k of Object.keys(fx)) {
        expect(kind(job[k]), `type du champ « ${k} »`).toBe(kind(fx[k]));
      }
    }
    // les règles par piste sont { action, targetCodec } (camelCase attendu par Rust)
    {
      resetBeforeTest();
      const job = await wireJob();
      const audio = job.stream_audio_rules as Record<string, Json>;
      const subs = job.stream_subtitle_rules as Record<string, Json>;
  
      // une règle par piste audio / sous-titre du fichier
      expect(Object.keys(audio).sort()).toEqual(["1", "2"]);
      expect(Object.keys(subs).sort()).toEqual(["3", "4"]);
  
      const fxAudio = Object.values(contract.stream_audio_rules)[0];
      const fxSubs = Object.values(contract.stream_subtitle_rules)[0];
      for (const r of Object.values(audio)) expect(keys(r)).toEqual(keys(fxAudio));
      for (const r of Object.values(subs)) expect(keys(r)).toEqual(keys(fxSubs));
    }
    // le tri en bibliothèque a la forme de la fixture, à tous les niveaux (config, règles, job)
    {
      resetBeforeTest();
      prefs.setLibrarySort({ ...prefs.librarySort, enabled: true, root: "D:\\Biblio" });
      try {
        const job = await wireJob();
        const ls = job.library_sort as Record<string, Json>;
        const fx = (contract as unknown as Json).library_sort as Record<string, Json>;
        expect(keys(ls)).toEqual(keys(fx));
        for (const k of Object.keys(fx)) expect(kind(ls[k]), `library_sort.${k}`).toBe(kind(fx[k]));
        const cfg = ls.config as Record<string, Json>;
        const fxCfg = fx.config as Record<string, Json>;
        expect(keys(cfg)).toEqual(keys(fxCfg));
        for (const k of Object.keys(fxCfg)) expect(kind(cfg[k]), `library_sort.config.${k}`).toBe(kind(fxCfg[k]));
        for (const p of ["movie", "series", "anime", "animation_movie", "animation_series"]) {
          expect(keys(cfg[p] as object), p).toEqual(keys(fxCfg[p] as object));
        }
        expect(cfg.enabled).toBe(true);
        expect(ls.file_mode).toBe("auto");
      } finally {
        prefs.setLibrarySort(defaultLibrarySortConfig());
      }
    }
    // un type de contenu personnalisé a la forme de la fixture (type et règle de rattachement)
    {
      resetBeforeTest();
      const t = {
        ...createLibraryCustomType("Documentaire"),
        rules: [{ field: "path" as const, op: "contains" as const, value: "Docs", base: "movie" as const }],
      };
      prefs.setLibrarySort({ ...prefs.librarySort, custom_types: [t] });
      try {
        const cfg = ((await wireJob()).library_sort as Record<string, Json>).config as Record<string, Json>;
        const fxCfg = ((contract as unknown as Json).library_sort as Record<string, Json>).config as Record<string, Json>;
        const list = (v: Json) => v as unknown as Record<string, Json>[];
        const got = list(cfg.custom_types)[0];
        const fx = list(fxCfg.custom_types)[0];
        expect(keys(got)).toEqual(keys(fx));
        for (const k of Object.keys(fx)) expect(kind(got[k]), `custom_types[0].${k}`).toBe(kind(fx[k]));
        expect(keys(list(got.rules)[0])).toEqual(keys(list(fx.rules)[0]));
      } finally {
        prefs.setLibrarySort(defaultLibrarySortConfig());
      }
    }
    // par défaut le tri en bibliothèque est désactivé dans le job
    {
      resetBeforeTest();
      const ls = (await wireJob()).library_sort as Record<string, Json>;
      expect((ls.config as Record<string, Json>).enabled).toBe(false);
    }
    // transmet les sous-titres externes avec les clés attendues
    {
      resetBeforeTest();
      const job = await wireJob();
      const ext = job.external_subs as Json[];
      expect(ext).toHaveLength(1);
      expect(keys(ext[0])).toEqual(keys(contract.external_subs[0]));
      // Le décalage est toujours envoyé (0 par défaut) : jamais de clé absente.
      expect(ext[0].offset_ms).toBe(0);
    }
    // les règles d'audio par défaut ont la forme attendue (enabled / rules / ifNone)
    {
      resetBeforeTest();
      const job = await wireJob();
      const da = job.default_audio as Json;
      expect(keys(da)).toEqual(keys(contract.default_audio));
  
      const rules = da.rules as Json[];
      expect(rules.length).toBeGreaterThan(0);
      for (const r of rules) {
        expect(keys(r)).toEqual(keys(contract.default_audio.rules[0]));
      }
    }
    // reporte les métadonnées HDR de l'analyse dans les champs du job
    {
      resetBeforeTest();
      // Un renommage ici ferait perdre -color_range / les options couleur côté Rust.
      const job = await wireJob();
      expect(job.color_primaries).toBe("bt2020");
      expect(job.color_transfer).toBe("smpte2084");
      expect(job.color_space).toBe("bt2020nc");
      expect(job.hdr_tag).toBe("HDR10");
    }
    // envoie les chemins d'entrée / sortie du fichier tels quels
    {
      resetBeforeTest();
      const job = await wireJob();
      expect(job.input_path).toBe("D:\\in\\Film (2020).mkv");
      expect(job.output_path).toBe("D:\\out\\Film (2020).mkv");
    }
  });
});

describe("métadonnées de sortie (titre + mention encodeur) dans le job", () => {
  it("la fixture n'utilise que des valeurs valides côté front", () => {
    expect(TITLE_MODES).toContain(contract.title_mode);
    expect(ENCODER_TAG_MODES).toContain(contract.encoder_tag);
    expect(typeof contract.cleaned_title).toBe("string");
  });

});

describe("titres des pistes audio et chapitres dans le job", () => {
  it("la fixture exerce des valeurs NON par défaut (un champ renommé ne passerait pas inaperçu)", () => {
    expect(contract.track_title_mode).not.toBe("keep");
    expect(contract.chapters_mode).not.toBe("keep");
  });

});


describe("vérification post-encodage dans le job", () => {
  it("par défaut : comportement historique (vérification désactivée, tolérance ±2 s / ±1 %)", async () => {
    const job = await wireJob();
    expect(job.verify_enabled).toBe(false);
    expect(job.verify_duration_tol_secs).toBe(2);
    expect(job.verify_duration_tol_pct).toBe(1);
  });

});

describe("garde-fou taille de sortie dans le job", () => {
  it("garde-fou taille de sortie dans le job", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      filesStore.clearAll();
      // Les réglages sont globaux : on repart toujours du comportement historique.
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
      prefs.setTrackTitleMode("keep");
      prefs.setChaptersMode("keep");
      prefs.setMetadataMode("keep");
      prefs.setAttachmentsMode("remove");
      prefs.setVerifyEnabled(false);
      prefs.setVerifyDurationTolSecs(2);
      prefs.setVerifyDurationTolPct(1);
      prefs.setSizeGuardMode("off");
      prefs.setSourceAction("keep");
      prefs.setSourceMoveDir("_originals");
      prefs.setQualityMetric("none");
      prefs.setQualityThresholdMode("off");
      prefs.setQualityThreshold(0);
      prefs.setAudioCheckEnabled(false);
    };
    // par défaut : comportement historique (aucun garde-fou)
    {
      resetBeforeTest();
      const job = await wireJob();
      expect(job.size_guard_mode).toBe("off");
    }
    // une valeur inconnue est ignorée : le mode courant est conservé
    {
      resetBeforeTest();
      prefs.setSizeGuardMode("warn");
      prefs.setSizeGuardMode("delete" as never);
      expect((await wireJob()).size_guard_mode).toBe("warn");
    }
  });
});

describe("action sur la source dans le job", () => {
  it("action sur la source dans le job", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      filesStore.clearAll();
      // Les réglages sont globaux : on repart toujours du comportement historique.
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
      prefs.setTrackTitleMode("keep");
      prefs.setChaptersMode("keep");
      prefs.setMetadataMode("keep");
      prefs.setAttachmentsMode("remove");
      prefs.setVerifyEnabled(false);
      prefs.setVerifyDurationTolSecs(2);
      prefs.setVerifyDurationTolPct(1);
      prefs.setSizeGuardMode("off");
      prefs.setSourceAction("keep");
      prefs.setSourceMoveDir("_originals");
      prefs.setQualityMetric("none");
      prefs.setQualityThresholdMode("off");
      prefs.setQualityThreshold(0);
      prefs.setAudioCheckEnabled(false);
    };
    // par défaut : comportement historique (source conservée), dossier _originals
    {
      resetBeforeTest();
      const job = await wireJob();
      expect(job.source_action).toBe("keep");
      expect(job.source_move_dir).toBe("_originals");
    }
    // transmet l'action et le dossier choisis
    {
      resetBeforeTest();
      prefs.setSourceAction("move");
      prefs.setSourceMoveDir("D:\\Archives\\Originaux");
      const job = await wireJob();
      expect(job.source_action).toBe("move");
      expect(job.source_move_dir).toBe("D:\\Archives\\Originaux");
    }
    // une action inconnue est ignorée : l'action courante est conservée
    {
      resetBeforeTest();
      prefs.setSourceAction("move");
      prefs.setSourceAction("delete" as never);
      expect((await wireJob()).source_action).toBe("move");
    }
  });

});

describe("score de qualité dans le job", () => {
  it("score de qualité dans le job", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      filesStore.clearAll();
      // Les réglages sont globaux : on repart toujours du comportement historique.
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
      prefs.setTrackTitleMode("keep");
      prefs.setChaptersMode("keep");
      prefs.setMetadataMode("keep");
      prefs.setAttachmentsMode("remove");
      prefs.setVerifyEnabled(false);
      prefs.setVerifyDurationTolSecs(2);
      prefs.setVerifyDurationTolPct(1);
      prefs.setSizeGuardMode("off");
      prefs.setSourceAction("keep");
      prefs.setSourceMoveDir("_originals");
      prefs.setQualityMetric("none");
      prefs.setQualityThresholdMode("off");
      prefs.setQualityThreshold(0);
      prefs.setAudioCheckEnabled(false);
    };
    // par défaut : comportement historique (aucun calcul)
    {
      resetBeforeTest();
      expect((await wireJob()).quality_metric).toBe("none");
    }
    // transmet la métrique choisie (vmaf)
    {
      resetBeforeTest();
      prefs.setQualityMetric("vmaf");
      expect((await wireJob()).quality_metric).toBe("vmaf");
    }
  });

});

describe("seuil de qualité et volume audio dans le job", () => {
  it("seuil de qualité et volume audio dans le job", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      filesStore.clearAll();
      // Les réglages sont globaux : on repart toujours du comportement historique.
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
      prefs.setTrackTitleMode("keep");
      prefs.setChaptersMode("keep");
      prefs.setMetadataMode("keep");
      prefs.setAttachmentsMode("remove");
      prefs.setVerifyEnabled(false);
      prefs.setVerifyDurationTolSecs(2);
      prefs.setVerifyDurationTolPct(1);
      prefs.setSizeGuardMode("off");
      prefs.setSourceAction("keep");
      prefs.setSourceMoveDir("_originals");
      prefs.setQualityMetric("none");
      prefs.setQualityThresholdMode("off");
      prefs.setQualityThreshold(0);
      prefs.setAudioCheckEnabled(false);
    };
    // par défaut : comportement historique (aucun contrôle)
    {
      resetBeforeTest();
      const job = await wireJob();
      expect(job.quality_threshold_mode).toBe("off");
      expect(job.quality_threshold).toBe(0);
      expect(job.audio_check_enabled).toBe(false);
    }
    // transmet le mode, le seuil et le contrôle audio tels quels
    {
      resetBeforeTest();
      prefs.setQualityThresholdMode("fail");
      prefs.setQualityThreshold(95.5);
      prefs.setAudioCheckEnabled(true);
      const job = await wireJob();
      expect(job.quality_threshold_mode).toBe("fail");
      expect(job.quality_threshold).toBe(95.5);
      expect(job.audio_check_enabled).toBe(true);
    }
    // un seuil négatif ou non fini est ramené à 0 (= seuil par défaut de la métrique)
    {
      resetBeforeTest();
      prefs.setQualityThreshold(-3);
      expect((await wireJob()).quality_threshold).toBe(0);
      prefs.setQualityThreshold(Number.NaN);
      expect((await wireJob()).quality_threshold).toBe(0);
    }
  });
});
