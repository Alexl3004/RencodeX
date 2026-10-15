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
import {
  QUALITY_METRICS,
  QUALITY_THRESHOLD_MODES,
  ATTACHMENTS_MODES,
  SIZE_GUARD_MODES,
  SOURCE_ACTIONS,
  CHAPTERS_MODES,
  ENCODER_TAG_MODES,
  METADATA_MODES,
  TITLE_MODES,
  TRACK_TITLE_MODES,
} from "../types";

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
  it("a exactement les mêmes clés que la fixture (ni champ manquant, ni champ en trop)", async () => {
    const job = await wireJob();
    expect(keys(job)).toEqual(keys(contract));
  });

  it("chaque champ a le même type que dans la fixture", async () => {
    const job = await wireJob();
    const fx = contract as unknown as Json;
    for (const k of Object.keys(fx)) {
      expect(kind(job[k]), `type du champ « ${k} »`).toBe(kind(fx[k]));
    }
  });

  it("les règles par piste sont { action, targetCodec } (camelCase attendu par Rust)", async () => {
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
  });

  it("transmet les sous-titres externes avec les clés attendues", async () => {
    const job = await wireJob();
    const ext = job.external_subs as Json[];
    expect(ext).toHaveLength(1);
    expect(keys(ext[0])).toEqual(keys(contract.external_subs[0]));
    // Le décalage est toujours envoyé (0 par défaut) : jamais de clé absente.
    expect(ext[0].offset_ms).toBe(0);
  });

  it("les règles d'audio par défaut ont la forme attendue (enabled / rules / ifNone)", async () => {
    const job = await wireJob();
    const da = job.default_audio as Json;
    expect(keys(da)).toEqual(keys(contract.default_audio));

    const rules = da.rules as Json[];
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      expect(keys(r)).toEqual(keys(contract.default_audio.rules[0]));
    }
  });

  it("reporte les métadonnées HDR de l'analyse dans les champs du job", async () => {
    // Un renommage ici ferait perdre -color_range / les options couleur côté Rust.
    const job = await wireJob();
    expect(job.color_primaries).toBe("bt2020");
    expect(job.color_transfer).toBe("smpte2084");
    expect(job.color_space).toBe("bt2020nc");
    expect(job.hdr_tag).toBe("HDR10");
  });

  it("envoie les chemins d'entrée / sortie du fichier tels quels", async () => {
    const job = await wireJob();
    expect(job.input_path).toBe("D:\\in\\Film (2020).mkv");
    expect(job.output_path).toBe("D:\\out\\Film (2020).mkv");
  });
});

describe("métadonnées de sortie (titre + mention encodeur) dans le job", () => {
  it("la fixture n'utilise que des valeurs valides côté front", () => {
    expect(TITLE_MODES).toContain(contract.title_mode);
    expect(ENCODER_TAG_MODES).toContain(contract.encoder_tag);
    expect(typeof contract.cleaned_title).toBe("string");
  });

  it("par défaut : comportement historique (titre conservé, encodeur laissé à FFmpeg)", async () => {
    const job = await wireJob();
    expect(job.title_mode).toBe("keep");
    expect(job.encoder_tag).toBe("ffmpeg");
  });

  it("transmet les réglages globaux", async () => {
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("none");
    const job = await wireJob();
    expect(job.title_mode).toBe("clear");
    expect(job.encoder_tag).toBe("none");
  });

  it("envoie le nom nettoyé du fichier (sans extension) pour le mode « cleaned »", async () => {
    prefs.setTitleMode("cleaned");
    const job = await wireJob();
    expect(job.title_mode).toBe("cleaned");
    expect(job.cleaned_title).toBe("Film (2020)");
    // le chemin de sortie porte l'extension, pas le titre
    expect(job.output_path).toBe("D:\\out\\Film (2020).mkv");
  });

  it("le titre suit le nom de sortie modifié (renommage manuel) et est assaini", async () => {
    invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
    prefs.setTitleMode("cleaned");
    const f = { ...makeFile(), output_name: "  Mon\nFilm FRENCH 1080p " } as AppFile;
    await encodingStore.previewCommand(f, "D:\\out");

    const call = invokeMock.mock.calls.find((c) => c[0] === "preview_ffmpeg_command")!;
    const job = (call[1] as { job: Json }).job;
    expect(job.cleaned_title).toBe("MonFilm FRENCH 1080p");
  });

  it("un préréglage propre au fichier qui embarque les métadonnées l'emporte sur les réglages globaux", async () => {
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("rencodex");
    const preset = prefs.saveEncodePreset("Meta contrat", { includeMetadata: true })!;

    prefs.setTitleMode("keep");
    prefs.setEncoderTag("ffmpeg");

    invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
    await encodingStore.previewCommand({ ...makeFile(), preset_id: preset.id } as AppFile, "D:\\out");
    const withPreset = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(withPreset.title_mode).toBe("clear");
    expect(withPreset.encoder_tag).toBe("rencodex");

    // Même fichier sans préréglage propre : réglages globaux.
    await encodingStore.previewCommand(makeFile(), "D:\\out");
    const without = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(without.title_mode).toBe("keep");
    expect(without.encoder_tag).toBe("ffmpeg");

    prefs.deleteEncodePreset(preset.id);
  });
});

describe("titres des pistes audio et chapitres dans le job", () => {
  it("la fixture n'utilise que des valeurs valides côté front", () => {
    expect(TRACK_TITLE_MODES).toContain(contract.track_title_mode);
    expect(CHAPTERS_MODES).toContain(contract.chapters_mode);
  });

  it("la fixture exerce des valeurs NON par défaut (un champ renommé ne passerait pas inaperçu)", () => {
    expect(contract.track_title_mode).not.toBe("keep");
    expect(contract.chapters_mode).not.toBe("keep");
  });

  it("les pistes audio de la fixture portent le nombre de canaux (titre « normalisé »)", () => {
    const audio = contract.streams.filter((s) => s.codec_type === "audio");
    expect(audio.length).toBeGreaterThan(0);
    for (const s of audio) expect(typeof (s as { channels?: number }).channels).toBe("number");
  });

  it("par défaut : comportement historique (titres conservés, chapitres conservés)", async () => {
    const job = await wireJob();
    expect(job.track_title_mode).toBe("keep");
    expect(job.chapters_mode).toBe("keep");
  });

  it("transmet les réglages globaux", async () => {
    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    const job = await wireJob();
    expect(job.track_title_mode).toBe("normalize");
    expect(job.chapters_mode).toBe("remove");
  });

  it("transmet le nombre de canaux des pistes audio tel que reçu de l'analyse", async () => {
    const job = await wireJob();
    const streams = job.streams as Json[];
    expect(streams.find((s) => s.index === 1)!.channels).toBe(2);
    expect(streams.find((s) => s.index === 2)!.channels).toBe(6);
  });

  it("un préréglage propre au fichier qui embarque les métadonnées l'emporte sur les réglages globaux", async () => {
    prefs.setTrackTitleMode("clear");
    prefs.setChaptersMode("remove");
    const preset = prefs.saveEncodePreset("Pistes contrat", { includeMetadata: true })!;

    prefs.setTrackTitleMode("keep");
    prefs.setChaptersMode("keep");

    invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
    await encodingStore.previewCommand({ ...makeFile(), preset_id: preset.id } as AppFile, "D:\\out");
    const withPreset = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(withPreset.track_title_mode).toBe("clear");
    expect(withPreset.chapters_mode).toBe("remove");

    await encodingStore.previewCommand(makeFile(), "D:\\out");
    const without = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(without.track_title_mode).toBe("keep");
    expect(without.chapters_mode).toBe("keep");

    prefs.deleteEncodePreset(preset.id);
  });
});

describe("tags globaux et pièces jointes dans le job", () => {
  it("la fixture n'utilise que des valeurs valides côté front", () => {
    expect(METADATA_MODES).toContain(contract.metadata_mode);
    expect(ATTACHMENTS_MODES).toContain(contract.attachments_mode);
    expect(typeof contract.source_title).toBe("string");
  });

  it("la fixture exerce des valeurs NON par défaut (un champ renommé ne passerait pas inaperçu)", () => {
    expect(contract.metadata_mode).not.toBe("keep");
    expect(contract.attachments_mode).not.toBe("remove");
    expect(contract.source_title).not.toBe("");
  });

  it("par défaut : comportement historique (tags conservés, pièces jointes non reprises)", async () => {
    const job = await wireJob();
    expect(job.metadata_mode).toBe("keep");
    expect(job.attachments_mode).toBe("remove");
  });

  it("transmet les réglages globaux", async () => {
    prefs.setMetadataMode("title_only");
    prefs.setAttachmentsMode("keep");
    const job = await wireJob();
    expect(job.metadata_mode).toBe("title_only");
    expect(job.attachments_mode).toBe("keep");
  });

  it("source_title = tag « title » de la source (clé insensible à la casse), vide sans tag", async () => {
    expect((await wireJob()).source_title).toBe("Film (source)");

    invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
    await encodingStore.previewCommand({ ...makeFile(), format_tags: undefined } as AppFile, "D:\\out");
    const job = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(job.source_title).toBe("");
  });

  it("un préréglage propre au fichier qui embarque les métadonnées l'emporte sur les réglages globaux", async () => {
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    const preset = prefs.saveEncodePreset("Tags contrat", { includeMetadata: true })!;

    prefs.setMetadataMode("keep");
    prefs.setAttachmentsMode("remove");

    invokeMock.mockResolvedValue({ command: "", multiline: "", warning: null });
    await encodingStore.previewCommand({ ...makeFile(), preset_id: preset.id } as AppFile, "D:\\out");
    const withPreset = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(withPreset.metadata_mode).toBe("clear");
    expect(withPreset.attachments_mode).toBe("keep");

    await encodingStore.previewCommand(makeFile(), "D:\\out");
    const without = (invokeMock.mock.calls.at(-1)![1] as { job: Json }).job;
    expect(without.metadata_mode).toBe("keep");
    expect(without.attachments_mode).toBe("remove");

    prefs.deleteEncodePreset(preset.id);
  });
});

describe("vérification post-encodage dans le job", () => {
  it("la fixture n'utilise que des valeurs valides", () => {
    expect(typeof contract.verify_enabled).toBe("boolean");
    expect(Number.isFinite(contract.verify_duration_tol_secs)).toBe(true);
    expect(Number.isFinite(contract.verify_duration_tol_pct)).toBe(true);
    expect(contract.verify_duration_tol_secs).toBeGreaterThanOrEqual(0);
    expect(contract.verify_duration_tol_pct).toBeGreaterThanOrEqual(0);
  });

  it("la fixture exerce des valeurs NON par défaut (un champ renommé ne passerait pas inaperçu)", () => {
    expect(contract.verify_enabled).toBe(true);
    expect(contract.verify_duration_tol_secs).not.toBe(2);
    expect(contract.verify_duration_tol_pct).not.toBe(1);
  });

  it("par défaut : comportement historique (vérification désactivée, tolérance ±2 s / ±1 %)", async () => {
    const job = await wireJob();
    expect(job.verify_enabled).toBe(false);
    expect(job.verify_duration_tol_secs).toBe(2);
    expect(job.verify_duration_tol_pct).toBe(1);
  });

  it("transmet les réglages globaux", async () => {
    prefs.setVerifyEnabled(true);
    prefs.setVerifyDurationTolSecs(5);
    prefs.setVerifyDurationTolPct(0.5);
    const job = await wireJob();
    expect(job.verify_enabled).toBe(true);
    expect(job.verify_duration_tol_secs).toBe(5);
    expect(job.verify_duration_tol_pct).toBe(0.5);
  });
});

describe("garde-fou taille de sortie dans le job", () => {
  it("la fixture n'utilise qu'une valeur valide, NON par défaut", () => {
    expect(SIZE_GUARD_MODES).toContain(contract.size_guard_mode);
    expect(contract.size_guard_mode).not.toBe("off");
  });

  it("par défaut : comportement historique (aucun garde-fou)", async () => {
    const job = await wireJob();
    expect(job.size_guard_mode).toBe("off");
  });

  it("transmet le réglage global (discard)", async () => {
    prefs.setSizeGuardMode("discard");
    expect((await wireJob()).size_guard_mode).toBe("discard");
  });

  it("transmet le réglage global (warn)", async () => {
    prefs.setSizeGuardMode("warn");
    expect((await wireJob()).size_guard_mode).toBe("warn");
  });

  it("une valeur inconnue est ignorée : le mode courant est conservé", async () => {
    prefs.setSizeGuardMode("warn");
    prefs.setSizeGuardMode("delete" as never);
    expect((await wireJob()).size_guard_mode).toBe("warn");
  });
});

describe("action sur la source dans le job", () => {
  it("la fixture n'utilise que des valeurs valides, NON par défaut", () => {
    expect(SOURCE_ACTIONS).toContain(contract.source_action);
    expect(contract.source_action).not.toBe("keep");
    expect(contract.source_move_dir).not.toBe("_originals");
  });

  it("par défaut : comportement historique (source conservée), dossier _originals", async () => {
    const job = await wireJob();
    expect(job.source_action).toBe("keep");
    expect(job.source_move_dir).toBe("_originals");
  });

  it("transmet l'action et le dossier choisis", async () => {
    prefs.setSourceAction("move");
    prefs.setSourceMoveDir("D:\\Archives\\Originaux");
    const job = await wireJob();
    expect(job.source_action).toBe("move");
    expect(job.source_move_dir).toBe("D:\\Archives\\Originaux");
  });

  it("transmet la corbeille", async () => {
    prefs.setSourceAction("trash");
    expect((await wireJob()).source_action).toBe("trash");
  });

  it("une action inconnue est ignorée : l'action courante est conservée", async () => {
    prefs.setSourceAction("move");
    prefs.setSourceAction("delete" as never);
    expect((await wireJob()).source_action).toBe("move");
  });

  it("le dossier est rogné dans le job (pas à la saisie)", async () => {
    prefs.setSourceMoveDir("  _done  ");
    expect(prefs.sourceMoveDir).toBe("  _done  ");
    expect((await wireJob()).source_move_dir).toBe("_done");
  });

  it("l'action est indépendante de la vérification : le job transporte les deux tels quels", async () => {
    prefs.setSourceAction("trash");
    prefs.setVerifyEnabled(false);
    const job = await wireJob();
    expect(job.source_action).toBe("trash");
    expect(job.verify_enabled).toBe(false); // c'est Rust qui refuse d'agir sans vérification
  });
});

describe("score de qualité dans le job", () => {
  it("la fixture n'utilise qu'une valeur valide, NON par défaut", () => {
    expect(QUALITY_METRICS).toContain(contract.quality_metric);
    expect(contract.quality_metric).not.toBe("none");
  });

  it("par défaut : comportement historique (aucun calcul)", async () => {
    expect((await wireJob()).quality_metric).toBe("none");
  });

  it("transmet la métrique choisie (vmaf)", async () => {
    prefs.setQualityMetric("vmaf");
    expect((await wireJob()).quality_metric).toBe("vmaf");
  });

  it("transmet la métrique choisie (ssim)", async () => {
    prefs.setQualityMetric("ssim");
    expect((await wireJob()).quality_metric).toBe("ssim");
  });

  it("revenir sur « none » désactive le calcul", async () => {
    prefs.setQualityMetric("vmaf");
    prefs.setQualityMetric("none");
    expect((await wireJob()).quality_metric).toBe("none");
  });

  it("une valeur inconnue est ignorée : la métrique courante est conservée", async () => {
    prefs.setQualityMetric("ssim");
    prefs.setQualityMetric("psnr" as never);
    expect((await wireJob()).quality_metric).toBe("ssim");
  });

  it("est indépendant de la vérification : le job transporte les deux tels quels", async () => {
    prefs.setQualityMetric("vmaf");
    prefs.setVerifyEnabled(false);
    const job = await wireJob();
    expect(job.quality_metric).toBe("vmaf");
    expect(job.verify_enabled).toBe(false);
  });
});

describe("seuil de qualité et volume audio dans le job", () => {
  it("la fixture n'utilise que des valeurs valides, NON par défaut", () => {
    expect(QUALITY_THRESHOLD_MODES).toContain(contract.quality_threshold_mode);
    expect(contract.quality_threshold_mode).not.toBe("off");
    expect(contract.quality_threshold).toBeGreaterThan(0);
    expect(contract.audio_check_enabled).toBe(true);
  });

  it("par défaut : comportement historique (aucun contrôle)", async () => {
    const job = await wireJob();
    expect(job.quality_threshold_mode).toBe("off");
    expect(job.quality_threshold).toBe(0);
    expect(job.audio_check_enabled).toBe(false);
  });

  it("transmet le mode, le seuil et le contrôle audio tels quels", async () => {
    prefs.setQualityThresholdMode("fail");
    prefs.setQualityThreshold(95.5);
    prefs.setAudioCheckEnabled(true);
    const job = await wireJob();
    expect(job.quality_threshold_mode).toBe("fail");
    expect(job.quality_threshold).toBe(95.5);
    expect(job.audio_check_enabled).toBe(true);
  });

  it("un mode inconnu est ignoré : le mode courant est conservé", async () => {
    prefs.setQualityThresholdMode("warn");
    prefs.setQualityThresholdMode("abort" as never);
    expect((await wireJob()).quality_threshold_mode).toBe("warn");
  });

  it("un seuil négatif ou non fini est ramené à 0 (= seuil par défaut de la métrique)", async () => {
    prefs.setQualityThreshold(-3);
    expect((await wireJob()).quality_threshold).toBe(0);
    prefs.setQualityThreshold(Number.NaN);
    expect((await wireJob()).quality_threshold).toBe(0);
  });
});
