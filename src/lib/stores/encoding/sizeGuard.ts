// Garde-fou « taille de sortie ≥ source » (helpers purs, sans store ni Tauri).
// Miroir de `services::size_guard` côté Rust : mêmes valeurs, même défaut ("off").
import type { SizeGuardHit, SizeGuardMode } from "../types";
import { SIZE_GUARD_MODES } from "../types";
import { frNum } from "#lib/utils";

/** Défaut = comportement historique : aucun garde-fou. */
export const DEFAULT_SIZE_GUARD_MODE: SizeGuardMode = "off";

export function isSizeGuardMode(v: unknown): v is SizeGuardMode {
  return typeof v === "string" && (SIZE_GUARD_MODES as readonly string[]).includes(v);
}

/** Valeur lue d'une config (absente / inconnue → défaut). */
export function sanitizeSizeGuardMode(v: unknown): SizeGuardMode {
  return isSizeGuardMode(v) ? v : DEFAULT_SIZE_GUARD_MODE;
}

export interface SizeGuardOption {
  id: SizeGuardMode;
  label: string;
  desc: string;
}

export const SIZE_GUARD_OPTIONS: readonly SizeGuardOption[] = [
  { id: "off",     label: "Désactivé",           desc: "Aucun contrôle (comportement actuel)." },
  { id: "warn",    label: "Avertir",             desc: "Garde la sortie et signale qu'elle n'est pas plus légère que la source." },
  { id: "discard", label: "Supprimer la sortie", desc: "Supprime la sortie et marque le fichier « ignoré ». La source n'est jamais touchée." },
];

const fmtMb = (v: number) => `${v.toFixed(1).replace(".", ",")} Mo`;

/** « 100,0 Mo → 120,0 Mo, +20,0 % » */
export function sizeGuardSizes(hit: SizeGuardHit): string {
  const growth = hit.original_mb > 0 ? (100 * (hit.encoded_mb - hit.original_mb)) / hit.original_mb : 0;
  return `${fmtMb(hit.original_mb)} → ${fmtMb(hit.encoded_mb)}, ${growth >= 0 ? "+" : ""}${growth.toFixed(1).replace(".", ",")} %`;
}

/** Raison affichée sur la ligne d'un fichier dont la sortie a été supprimée. */
export function sizeGuardSkipReason(hit: SizeGuardHit): string {
  return `Sortie plus lourde que la source (${sizeGuardSizes(hit)}) : supprimée, source conservée`;
}

/** Infobulle du badge « plus lourd » (mode avertir). */
export function sizeGuardTooltip(hit: SizeGuardHit): string {
  return `La sortie n'est pas plus légère que la source (${sizeGuardSizes(hit)}).`;
}

/** Écart de taille pour la table, au format français de l'app : « −35,2 % » (plus léger) ou « +4,1 % » (plus lourd).
 *  Vrai signe moins (U+2212) et espace insécable, comme `formatGain` ; signe d'après la valeur arrondie (« 0,0 % »). */
export function sizeDeltaText(originalMb: number, encodedMb: number): string {
  if (!(originalMb > 0) || !Number.isFinite(encodedMb)) return "—";
  const delta = Math.round(((encodedMb - originalMb) / originalMb) * 1000) / 10;
  return `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${frNum(Math.abs(delta), 1)} %`;
}
