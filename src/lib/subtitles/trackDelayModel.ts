// trackDelayModel.ts — logique pure du calage d'un sous-titre INTERNE (aucun accès DOM ni Tauri).
//
// Même convention de signe que l'audio et que `-itsoffset` côté Rust (`sub_delay_ms`) :
//   décalage > 0 → les répliques s'affichent PLUS TARD ;
//   décalage < 0 → elles s'affichent PLUS TÔT.
// Le stockage (`setTrackDelay`, `trackDelayMs`), la saisie (`parseDelayInput`) et l'affichage (`describeDelay`)
// sont ceux du calage audio ; seuls le rang de piste et les textes d'aide sont propres aux sous-titres.

import type { StreamInfo } from "#lib/stores/types";

export { MAX_AUDIO_DELAY_MS as MAX_SUB_DELAY_MS, clampDelayMs, describeDelay, parseDelayInput, NUDGE_STEPS_MS } from "#lib/audio/audioSyncModel";

/** Rang de la piste parmi les sous-titres (`-map 0:s:<rang>`), ou `null` si l'index n'est pas un sous-titre. */
export function subtitleRankOf(streams: readonly StreamInfo[], streamIndex: number): number | null {
  const subs = streams.filter((s) => s.codec_type === "subtitle");
  const rank = subs.findIndex((s) => s.index === streamIndex);
  return rank < 0 ? null : rank;
}

/** Ce que le décalage signifie à l'écran (texte sous le champ). */
export function explainSubtitleDelay(ms: number): string {
  if (ms === 0) return "Les sous-titres restent calés sur leur minutage d'origine.";
  return ms > 0
    ? "Les sous-titres sont retardés : à utiliser s'ils s'affichent AVANT la parole."
    : "Les sous-titres sont avancés : à utiliser s'ils s'affichent APRÈS la parole.";
}
