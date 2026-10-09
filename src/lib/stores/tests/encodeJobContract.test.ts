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
      { index: 1, codec_type: "audio", codec_name: "eac3", language: "jpn", title: "Japonais" },
      { index: 2, codec_type: "audio", codec_name: "ac3", language: "fre", title: "Français (VFF)", region: "FR" },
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
