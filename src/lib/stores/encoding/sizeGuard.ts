// Garde-fou « taille de sortie ≥ source » (helpers purs, sans store ni Tauri).
// Miroir de `services::size_guard` côté Rust : mêmes valeurs.
import type { SizeGuardHit, SizeGuardMode } from "../types";
import { SIZE_GUARD_MODES } from "../types";
import { frNum } from "#lib/utils";

export const DEFAULT_SIZE_GUARD_MODE: SizeGuardMode = "keep";

/** Version du réglage enregistré : 0 = datant du défaut « off », jamais distingué d'un vrai choix. */
export const SIZE_GUARD_VERSION = 1;

/** Réglage d'avant le défaut « keep », à passer une seule fois au nouveau comportement. */
export function needsSizeGuardUpgrade(p: { size_guard_mode?: string; size_guard_version?: number }): boolean {
  return (p.size_guard_version ?? 0) < SIZE_GUARD_VERSION && (p.size_guard_mode ?? "off") === "off";
}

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
  { id: "keep",    label: "Garder la vidéo d'origine", desc: "La vidéo d'origine est copiée sans perte à la place. Le nom, l'audio et les sous-titres suivent vos réglages." },
  { id: "warn",    label: "Avertir",             desc: "Il est gardé et signalé. Ne concerne que les vidéos réencodées." },
  { id: "discard", label: "Supprimer la sortie", desc: "Il est supprimé et marqué « ignoré ». L'original n'est jamais touché." },
  { id: "off",     label: "Ne rien faire",       desc: "Rien n'est signalé. Ne concerne que les vidéos réencodées." },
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

/** Résultat court d'un fichier dont la vidéo d'origine est gardée. */
export const VIDEO_KEPT_LABEL = "Déjà optimisée";

/** Pourquoi la taille n'a pas changé : phrase affichée dans la ligne et dans le Résumé. */
export const videoKeptReason = (hit: SizeGuardHit): string =>
  `Vidéo d'origine gardée, sans perte : réencodée, elle passait de ${fmtMb(hit.original_mb)} à ${fmtMb(hit.encoded_mb)}`;

/** Explication du garde-fou au survol. */
export function sizeGuardTooltip(hit: SizeGuardHit): string {
  if (hit.video_kept) return `Déjà bien compressée : vidéo d'origine gardée, sans perte. Réencodée : ${sizeGuardSizes(hit)}.`;
  return `La sortie n'est pas plus légère que la source (${sizeGuardSizes(hit)}).`;
}

/** Écart de taille pour la table, au format français de l'app : « −35,2 % » (plus léger) ou « +4,1 % » (plus lourd).
 *  Vrai signe moins (U+2212) et espace insécable, comme `formatGain` ; signe d'après la valeur arrondie (« 0,0 % »). */
export function sizeDeltaText(originalMb: number, encodedMb: number): string {
  if (!(originalMb > 0) || !Number.isFinite(encodedMb)) return "—";
  const delta = Math.round(((encodedMb - originalMb) / originalMb) * 1000) / 10;
  return `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${frNum(Math.abs(delta), 1)} %`;
}
