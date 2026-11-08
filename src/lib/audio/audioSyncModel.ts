// audioSyncModel.ts — logique pure du calage d'une piste audio (aucun accès DOM ni Tauri).
//
// Convention de signe (identique à `-itsoffset` côté Rust, `audio_delay_ms`) :
//   décalage > 0 → l'audio est joué PLUS TARD que l'image (il « retarde ») ;
//   décalage < 0 → l'audio est joué PLUS TÔT.
// L'aperçu applique la même règle : position audio = position vidéo − décalage.

import { MAX_AUDIO_DELAY_MS, clampDelayMs } from "#lib/stores/encoding/trackEdits";
import type { StreamInfo } from "#lib/stores/types";

export { MAX_AUDIO_DELAY_MS, clampDelayMs };

/** Pas des boutons de réglage fin (ms). */
export const NUDGE_STEPS_MS = [10, 100, 1000] as const;

/** Écart toléré (s) entre l'audio d'aperçu et la position attendue avant de le recaler. */
export const DRIFT_TOLERANCE_SEC = 0.08;

/** Rang de la piste parmi les pistes audio (`-map 0:a:<rang>`), ou `null` si l'index n'est pas une piste audio. */
export function audioRankOf(streams: readonly StreamInfo[], streamIndex: number): number | null {
  const audio = streams.filter((s) => s.codec_type === "audio");
  const rank = audio.findIndex((s) => s.index === streamIndex);
  return rank < 0 ? null : rank;
}

/** Texte saisi → millisecondes. Accepte « 250 », « -1,5 s », « +0.25s », « 120ms ». `null` si illisible. */
export function parseDelayInput(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(",", ".");
  const m = /^([+-]?\d+(?:\.\d+)?)\s*(ms|s)?$/.exec(text);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value)) return null;
  return m[2] === "s" ? Math.round(value * 1000) : Math.round(value);
}

/** « +250 ms », « −1,500 s » : lecture rapide du décalage (signe typographique, secondes au-delà de 1 s). */
export function describeDelay(ms: number): string {
  if (ms === 0) return "Aucun décalage";
  const sign = ms > 0 ? "+" : "−";
  const abs = Math.abs(ms);
  const body = abs >= 1000 ? `${(abs / 1000).toFixed(3).replace(/\.?0+$/, "").replace(".", ",")} s` : `${abs} ms`;
  return `${sign}${body}`;
}

/** Ce que le décalage signifie à l'écoute (infobulle sous le champ). */
export function explainDelay(ms: number): string {
  if (ms === 0) return "L'audio reste calé sur l'image d'origine.";
  return ms > 0
    ? "L'audio est retardé : à utiliser s'il arrive AVANT l'image (voix qui devance les lèvres)."
    : "L'audio est avancé : à utiliser s'il arrive APRÈS l'image (voix en retard sur les lèvres).";
}

/**
 * Position (secondes) où doit se trouver l'audio d'aperçu pour une image affichée à `videoSec`.
 * Négative : l'audio n'a pas encore commencé (le retard dépasse la position courante) → silence.
 */
export function previewAudioTime(videoSec: number, delayMs: number): number {
  return videoSec - delayMs / 1000;
}

export type PreviewAction =
  | { kind: "silent" }                       // audio pas encore démarré, ou fini : on le coupe
  | { kind: "seek"; sec: number }            // dérive trop forte : on recale
  | { kind: "keep" };                        // en phase

/** Décide quoi faire de l'élément audio d'aperçu à un instant donné. `audioSec` / `audioDurationSec` : état de l'élément audio. */
export function planPreviewSync(videoSec: number, delayMs: number, audioSec: number, audioDurationSec: number): PreviewAction {
  const target = previewAudioTime(videoSec, delayMs);
  if (target < 0) return { kind: "silent" };
  if (Number.isFinite(audioDurationSec) && audioDurationSec > 0 && target >= audioDurationSec) return { kind: "silent" };
  if (Math.abs(audioSec - target) > DRIFT_TOLERANCE_SEC) return { kind: "seek", sec: target };
  return { kind: "keep" };
}
