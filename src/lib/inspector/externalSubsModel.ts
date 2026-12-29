// externalSubsModel.ts — lignes « sous-titres externes » de l'onglet Pistes. Pur : aucun store, aucun Svelte.
// Les sous-titres externes (ajoutés depuis le Studio, onglet Ajouter, par le calage `SubtitleSyncView`) ne sont PAS des flux du fichier :
// ils vivent dans `AppFile.external_subs` et n'entrent pas dans `TrackModel`. On les liste donc à part, sous le tableau.

import type { ExternalSubtitleTrack } from "#lib/stores/types";

export interface ExternalSubRow {
  /** Clé stable (chemin du .srt / .ass). */
  path: string;
  fileName: string;
  codec: "SRT" | "ASS";
  /** Libellé de langue (« Français »), ou le code brut si inconnu. */
  lang: string;
  title: string;
  /** « +1,5 s » / « −0,2 s » ; `null` sans décalage. */
  offset: string | null;
  /** Étoile et drapeau posés à la main. */
  isDefault: boolean;
  isForced: boolean;
}

const baseName = (p: string): string => p.split(/[\\/]/).pop() || p;

/** Décalage lisible : signe explicite, virgule décimale, secondes. `null` pour 0 ou une valeur invalide. */
export function formatOffsetLabel(ms: number | undefined): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  const s = Math.abs(ms) / 1000;
  const txt = Number.isInteger(s) ? String(s) : s.toFixed(3).replace(/0+$/, "").replace(".", ",");
  return `${ms > 0 ? "+" : "−"}${txt} s`;
}

export function externalSubRows(
  subs: readonly ExternalSubtitleTrack[] | undefined,
  langLabel: (code: string) => string,
): ExternalSubRow[] {
  return (subs ?? []).map((s) => ({
    path: s.path,
    fileName: baseName(s.path),
    codec: s.codec === "ass" ? "ASS" : "SRT",
    lang: s.language ? langLabel(s.language) : "—",
    title: s.title?.trim() ?? "",
    offset: formatOffsetLabel(s.offset_ms),
    isDefault: s.default === true,
    isForced: s.forced === true,
  }));
}
