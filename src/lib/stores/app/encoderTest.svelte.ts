// encoderTest.svelte.ts — test de l'encodeur NVENC (1 s d'encodage par codec, commande `test_encoder` existante).
// Partagé par Paramètres › FFmpeg, Paramètres › Matériel et la carte « Encodeur NVENC » de la Vue d'ensemble : un seul
// résultat pour tous. En mémoire seulement (rien n'est persisté). Seule la page Matériel le lance d'elle-même, à sa
// première ouverture et hors encodage.
import { invoke } from "@tauri-apps/api/core";

export type EncoderTestResult = { ok: boolean; durationMs: number; hint: string | null; detail: string; /** La carte n'encode pas dans ce codec. */ unsupported?: boolean };
export const NVENC_ENCODERS = [
  { codec: "hevc", name: "hevc_nvenc", label: "H.265" },
  { codec: "h264", name: "h264_nvenc", label: "H.264" },
] as const;
/** Page Matériel : AV1 en plus, pour information (l'app n'encode pas en AV1). */
export const HARDWARE_ENCODERS = [...NVENC_ENCODERS, { codec: "av1", name: "av1_nvenc", label: "AV1" }] as const;
export type TestCodec = (typeof HARDWARE_ENCODERS)[number]["codec"];

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));

class EncoderTestStore {
  /** Codec en cours de test (un seul à la fois : NVENC est lancé sur le même GPU). */
  testing = $state<TestCodec | null>(null);
  results = $state<Record<TestCodec, EncoderTestResult | null>>({ hevc: null, h264: null, av1: null });
  errors = $state<Record<TestCodec, string | null>>({ hevc: null, h264: null, av1: null });

  async test(codec: TestCodec, path: string): Promise<void> {
    if (this.testing) return;
    this.testing = codec;
    this.results[codec] = null;
    this.errors[codec] = null;
    try {
      this.results[codec] = await invoke<EncoderTestResult>("test_encoder", { path, codec });
    } catch (e) {
      this.errors[codec] = errText(e);
    } finally {
      this.testing = null;
    }
  }

  /** Teste H.265 puis H.264 (carte de la Vue d'ensemble). */
  async testAll(path: string): Promise<void> {
    for (const e of NVENC_ENCODERS) await this.test(e.codec, path);
  }

  /** Page Matériel : essaie les encodeurs sans résultat, avec le FFmpeg enregistré. */
  async testMissing(): Promise<void> {
    for (const e of HARDWARE_ENCODERS) if (!this.results[e.codec]) await this.test(e.codec, "");
  }

  /** Page Matériel : refait tous les essais. */
  async retestAll(): Promise<void> {
    for (const e of HARDWARE_ENCODERS) await this.test(e.codec, "");
  }
}

export const encoderTest = new EncoderTestStore();
