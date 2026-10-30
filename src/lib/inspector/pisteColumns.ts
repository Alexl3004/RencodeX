// pisteColumns.ts — cellules SUPPLÉMENTAIRES du tableau de pistes (PisteTable), affichées seulement quand
// l'inspecteur est large (container query « inspector », voir PisteTable). Pur : aucun store, aucun Svelte.
//
// Le modèle `TrackView` (tracksModel.ts) reste inchangé : ces valeurs viennent directement de la source
// (`StreamInfo` + `StreamExtra`), par index de flux, et ne dépendent d'aucune correction manuelle.

import type { StreamExtra, StreamInfo } from "#lib/stores/types";
import { formatBitrate, formatSampleRate } from "#lib/stores/encoding/trackEdits";
import { CHANNELS, videoResolutionLabel } from "#lib/stores/encoding/trackTitles";

/** Texte des colonnes « Canaux », « Débit » et « Détails » d'une piste (« — » quand l'information manque). */
export interface PisteExtraCells {
  /** Audio : « 5.1 » ; vidéo : « 1080p » ; sous-titres : « — ». */
  channels: string;
  /** Débit de la piste (« 640 kb/s », « 4,2 Mb/s »). */
  bitrate: string;
  /** Audio : « 48 kHz · LC » ; vidéo : « 10 bits · Main 10 » ; sinon « — ». */
  detail: string;
}

export const NO_VALUE = "—";

const join = (parts: readonly (string | null | undefined | false)[]): string =>
  parts.filter((p): p is string => typeof p === "string" && p !== "").join(" · ") || NO_VALUE;

export function channelsText(s: Pick<StreamInfo, "codec_type" | "channels" | "width" | "height">, x?: StreamExtra): string {
  if (s.codec_type === "video") return videoResolutionLabel(s.width, s.height) ?? NO_VALUE;
  if (s.codec_type !== "audio") return NO_VALUE;
  const n = s.channels ?? x?.channels ?? 0;
  if (!n || n <= 0) return NO_VALUE;
  return CHANNELS[n] ?? `${n} ch`;
}

export function pisteExtraCells(s: StreamInfo, x?: StreamExtra): PisteExtraCells {
  const detail =
    s.codec_type === "video"
      ? join([x?.bit_depth ? `${x.bit_depth} bits` : null, x?.profile])
      : s.codec_type === "audio"
        ? join([formatSampleRate(x?.sample_rate), x?.profile])
        : NO_VALUE;
  return { channels: channelsText(s, x), bitrate: formatBitrate(x?.bit_rate) ?? NO_VALUE, detail };
}

/** Cellules de toutes les pistes d'un fichier, par index de flux. */
export function pisteExtrasOf(
  streams: readonly StreamInfo[],
  extras: readonly StreamExtra[] | undefined,
): Map<number, PisteExtraCells> {
  const byIndex = new Map((extras ?? []).map((e) => [e.index, e]));
  return new Map(streams.map((s) => [s.index, pisteExtraCells(s, byIndex.get(s.index))]));
}
