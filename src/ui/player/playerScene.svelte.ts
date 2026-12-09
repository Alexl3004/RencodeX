// playerScene.svelte.ts — mesure de la qualité d'une scène du lecteur (MediaPlayer.svelte) : VMAF, sinon SSIM, sur ~10 s
// autour de l'image comparée, sortie face à la source (`measure_scene_quality`). À la demande (maintien de la comparaison,
// ou menu de l'image), jamais enregistrée ; une seule à la fois côté Rust. Résultats gardés en mémoire (cache borné).

import { invoke } from "@tauri-apps/api/core";
import type { AppFile } from "#lib/stores/types";
import { formatQualityShort, qualityVerdict } from "#lib/stores/encoding/qualityMetric";

type SceneDone = { key: string; status: "done"; metric?: string; score?: number };
type SceneState = { key: string; status: "running" | "done" | "error"; metric?: string; score?: number; message?: string };

/** Mesures de scène déjà faites : « sortie|début|durée » → résultat. Mémoire seulement (jamais enregistrées). */
const SCENES_MAX = 40;
const sceneCache = new Map<string, SceneDone>();
function putScene(key: string, v: SceneDone) {
  sceneCache.delete(key);
  sceneCache.set(key, v);
  if (sceneCache.size > SCENES_MAX) sceneCache.delete(sceneCache.keys().next().value as string);
}

const SCENE_SECS = 10;

/** Ce que la mesure lit dans le lecteur. Relu à chaque calcul. */
export interface PlayerSceneCtx {
  readonly file: AppFile;
  /** Sortie du fichier terminé, sinon null (rien à mesurer). */
  readonly outPath: string | null;
  /** Seconde de l'image comparée. */
  readonly stillSec: number;
  readonly playing: boolean;
}

export class PlayerScene {
  private state = $state<SceneState | null>(null);

  constructor(private readonly ctx: PlayerSceneCtx) {}

  /** Fenêtre mesurée : ~10 s centrées sur l'image, sans sortir du fichier. */
  readonly window = $derived.by(() => {
    const dur = this.ctx.file.duration_secs > 0 ? this.ctx.file.duration_secs : 0;
    const len = dur > 0 ? Math.min(SCENE_SECS, dur) : SCENE_SECS;
    let start = Math.max(0, this.ctx.stillSec - len / 2);
    if (dur > 0) start = Math.min(start, Math.max(0, dur - len));
    return { start: Math.round(start * 10) / 10, len };
  });
  private readonly key = $derived.by(() => (this.ctx.outPath ? `${this.ctx.outPath}|${this.window.start}|${this.window.len}` : ""));
  /** Mesure de la scène affichée (même fenêtre, lecture à l'arrêt), sinon null. */
  readonly now = $derived.by(() => (this.state && this.state.key === this.key && !this.ctx.playing ? this.state : null));
  private readonly sourceSize = $derived.by(() => {
    const v = this.ctx.file.streams.find((s) => s.codec_type === "video");
    return v?.width && v?.height ? { w: v.width, h: v.height } : null;
  });

  /** Ligne de la mesure de scène (sous le grand libellé). */
  readonly label = $derived.by<string | null>(() => {
    const s = this.now;
    if (!s) return null;
    if (s.status === "running") return "Mesure de la scène…";
    if (s.status === "error") return "Mesure de la scène impossible";
    const verdict = qualityVerdict(s.metric, s.score);
    return `${formatQualityShort(s.metric, s.score)} sur la scène${verdict ? ` · ${verdict}` : ""}`;
  });

  measure(force = false) {
    const key = this.key;
    const out = this.ctx.outPath;
    if (!out || !key) return;
    const cached = sceneCache.get(key);
    if (cached && !force) { this.state = cached; return; }
    if (this.state?.key === key && this.state.status === "running") return;
    this.state = { key, status: "running" };
    const w = this.window;
    const size = this.sourceSize;
    invoke<{ metric: string; score: number }>("measure_scene_quality", {
      output: out, source: this.ctx.file.path, startSecs: w.start, durationSecs: w.len,
      refWidth: size?.w ?? null, refHeight: size?.h ?? null,
    }).then(
      (r) => {
        const done = { key, status: "done" as const, metric: r.metric, score: r.score };
        putScene(key, done);
        if (this.state?.key === key) this.state = done;
      },
      (e) => {
        const message = String(e);
        if (this.state?.key !== key) return;
        // Arrêtée parce qu'une autre mesure a pris la place (ou fichier changé) : rien à signaler.
        this.state = message.includes("interrompue") ? null : { key, status: "error", message };
      },
    );
  }

  cancel() {
    if (this.state?.status === "running") void invoke("cancel_scene_quality").catch(() => {});
    this.state = null;
  }
}
