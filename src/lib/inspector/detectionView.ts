// detectionView.ts — logique pure du bloc « Détection » (Inspector › Infos) et de la ligne d'info du menu fichier.
//
// Aucune dépendance Svelte / Tauri / store. Aucune décision de type ici : tout vient de `resolveDetection`
// (type, source, confiance, raisons) et de `detectProfileKey` (libellé « Film d'animation »…). `active` (détection
// distante activée + clé présente) arrive en paramètre : il vient de Paramètres › Détection.

import type { AppFile, DetectionSource, RemoteConfidence, RemoteKindResult } from "#lib/stores/types";
import { resolveDetection } from "#lib/stores/files/resolveDetection";
import { lookupTitleOf } from "#lib/stores/files/remoteLookup";
import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";

export const DETECTION_SOURCE_LABELS: Record<DetectionSource, string> = {
  remote: "Base TMDB",
  heuristic: "Heuristique",
  override: "Forcé manuellement",
};

export const DETECTION_CONFIDENCE_LABELS: Record<RemoteConfidence, string> = {
  exact: "Exacte",
  close: "Proche",
  ambiguous: "Ambiguë",
  none: "Aucun résultat",
};

export const DETECTION_DISABLED_TEXT = "Détection distante désactivée";
/** Détection automatique coupée, mais une fiche obtenue plus tôt (ou à la demande) reste associée au fichier. */
export const DETECTION_DISABLED_KEPT_TEXT = "Détection automatique désactivée · fiche déjà associée";
export const DETECTION_UNREACHABLE_TEXT = "Détection distante indisponible";
export const DETECTION_OVERRIDE_TEXT = "Type forcé manuellement";
/** Le nombre de correspondances n'est pas transmis par le Rust : libellé volontairement sans chiffre. */
export const DETECTION_AMBIGUOUS_TEXT = "Résultat ambigu · plusieurs correspondances";

/** Œuvre reconnue par la base (confiance exacte ou proche seulement). */
export interface RecognisedWork {
  title: string;
  year: number | null;
  /** Identifiant TMDB, `null` si absent. */
  id: number | null;
  /** « Film » / « Série » côté base. */
  kindLabel: string;
  /** Page TMDB de l'œuvre ; `null` sans identifiant ou sans type. */
  url: string | null;
}

export interface DetectionView {
  /** Libellé du type retenu : Animé · Film d'animation · Série d'animation · Série · Film. */
  typeLabel: string;
  source: DetectionSource;
  sourceLabel: string;
  /** Libellé de la confiance du verdict stocké (même ignoré) ; `null` sans verdict utilisable (aucun / injoignable). */
  confidenceLabel: string | null;
  /** Texte « Résultat ambigu » quand la base n'a pas su trancher, sinon `null`. */
  ambiguousNote: string | null;
  work: RecognisedWork | null;
  reasons: string[];
  /** La détection distante est désactivée (ou sans clé) : le bloc est grisé, seul le lien vers les paramètres agit. */
  disabled: boolean;
  /** La base n'a pas répondu pour ce fichier (et la détection est active). */
  unreachable: boolean;
  /** Le type vient d'une correction manuelle (type OU animation). */
  overridden: boolean;
}

/** Page TMDB d'une œuvre (`/movie/<id>` ou `/tv/<id>`), `null` si on ne peut pas la construire. */
export function tmdbUrl(r: Pick<RemoteKindResult, "provider_id" | "media_type">): string | null {
  if (r.provider_id === null || r.provider_id === undefined || !Number.isInteger(r.provider_id) || r.provider_id <= 0) return null;
  if (r.media_type !== "movie" && r.media_type !== "tv") return null;
  return `https://www.themoviedb.org/${r.media_type}/${r.provider_id}`;
}

function workOf(r: RemoteKindResult): RecognisedWork {
  return {
    title: r.title,
    year: r.year,
    id: r.provider_id,
    kindLabel: r.media_type === "tv" ? "Série" : "Film",
    url: tmdbUrl(r),
  };
}

export function detectionView(file: AppFile, active: boolean): DetectionView {
  const d = resolveDetection(file);
  const stored = file.remote_kind && file.remote_state !== "unreachable" ? file.remote_kind : null;
  const showWork = !!stored && (stored.confidence === "exact" || stored.confidence === "close");
  return {
    typeLabel: PROFILE_LABELS[detectProfileKey(file)],
    source: d.source,
    sourceLabel: DETECTION_SOURCE_LABELS[d.source],
    confidenceLabel: d.confidence ? DETECTION_CONFIDENCE_LABELS[d.confidence] : null,
    ambiguousNote: d.confidence === "ambiguous" ? DETECTION_AMBIGUOUS_TEXT : null,
    work: showWork && stored ? workOf(stored) : null,
    reasons: d.reasons,
    disabled: !active,
    unreachable: active && file.remote_state === "unreachable",
    overridden: d.source === "override",
  };
}

/**
 * Ligne d'info du menu contextuel :
 *  « Détecté : Animé · base TMDB » · « Détecté : Série · heuristique » · « Détecté : override manuel » ·
 *  « Détection : indisponible » (base injoignable pour ce fichier).
 */
export function detectionSummaryLine(file: AppFile, active: boolean): string {
  const v = detectionView(file, active);
  if (v.overridden) return "Détecté : override manuel";
  if (v.unreachable) return "Détection : indisponible";
  return `Détecté : ${v.typeLabel} · ${v.source === "remote" ? "base TMDB" : "heuristique"}`;
}

/** Résumé d'une sélection multiple : « 3 base TMDB · 1 heuristique · 1 forcé manuellement ». `null` si vide. */
export function detectionMixSummary(files: readonly AppFile[], active: boolean): string | null {
  if (files.length === 0) return null;
  const n: Record<DetectionSource, number> = { remote: 0, heuristic: 0, override: 0 };
  for (const f of files) n[detectionView(f, active).source]++;
  const parts: string[] = [];
  if (n.remote) parts.push(`${n.remote} base TMDB`);
  if (n.heuristic) parts.push(`${n.heuristic} heuristique`);
  if (n.override) parts.push(`${n.override} forcé${n.override > 1 ? "s" : ""} manuellement`);
  return parts.join(" · ");
}

/** Fichiers dont le type peut encore être recalculé (même règle que la correction manuelle du type). */
export function refreshableFiles(files: readonly AppFile[], canSet: (f: AppFile) => boolean): AppFile[] {
  return files.filter((f) => canSet(f));
}

/** Bouton « Détecter » (détection forcée, interrupteur coupé) : « (N) » dès que plusieurs fichiers sont visés. */
export function detectLabel(count: number): string {
  return count > 1 ? `Détecter la sélection (${count})` : "Détecter ce fichier";
}

/** Libellé du bouton / de l'entrée « Actualiser » : « (N) » dès que plusieurs fichiers sont visés. */
export function refreshLabel(count: number): string {
  return count > 1 ? `Actualiser les métadonnées (${count})` : "Actualiser les métadonnées";
}

// ── Suivi de la requête (Inspector › Infos › Détection) ───────────────────────

export type RequestState = "disabled" | "no-title" | "pending" | "unreachable" | "answered" | "idle";

export interface RequestView {
  state: RequestState;
  /** « En cours… », « Réponse reçue », « Base injoignable »… */
  statusLabel: string;
  /** Ce qui part vers TMDB : titre normalisé + année. `null` si aucun titre exploitable. Jamais de chemin. */
  sent: string | null;
  /** Réponse reçue (confiance · origine · heure) ; `null` sans réponse. */
  answer: string | null;
}

function yearOfFile(f: Pick<AppFile, "cleaned">): number | null {
  const m = /\d{4}/.exec(f.cleaned?.year ?? "");
  return m ? Number(m[0]) : null;
}

function timeOf(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** État de la requête TMDB d'un fichier : envoyée ? en cours ? réponse ? (aucune décision de type ici). */
export function requestView(file: AppFile, active: boolean, pending: boolean): RequestView {
  const title = lookupTitleOf(file);
  const year = yearOfFile(file);
  const sent = title ? `« ${title} »${year ? ` · ${year}` : ""}` : null;
  if (pending) return { state: "pending", statusLabel: "Requête envoyée · en attente de la réponse…", sent, answer: null };
  if (!active && !file.remote_kind && file.remote_state !== "unreachable") {
    return { state: "disabled", statusLabel: "Aucune requête (détection désactivée)", sent, answer: null };
  }
  if (file.remote_state === "unreachable") return { state: "unreachable", statusLabel: "Base injoignable · pas de réponse", sent, answer: null };
  const r = file.remote_kind;
  if (r) {
    const origin = r.stale ? "cache périmé (hors ligne)" : r.from_cache ? "depuis le cache" : "depuis TMDB";
    const at = timeOf(String(r.fetched_at));
    const answer = [DETECTION_CONFIDENCE_LABELS[r.confidence], origin, at ? `à ${at}` : null].filter(Boolean).join(" · ");
    return { state: "answered", statusLabel: active ? "Réponse reçue" : "Réponse reçue (détection forcée)", sent, answer };
  }
  if (!title) return { state: "no-title", statusLabel: "Aucune requête (titre inexploitable)", sent: null, answer: null };
  return { state: "idle", statusLabel: "Pas encore envoyée", sent, answer: null };
}

/**
 * « Chercher sur TMDB » (aucune œuvre reconnue) : page de recherche TMDB pré-remplie. Texte cherché : le titre extrait
 * du nom (le même que celui envoyé à la base) + l'année ; sinon le nom du fichier sans extension. Rien ne quitte
 * l'application tant que l'utilisateur ne clique pas.
 */
export function tmdbSearchQuery(file: Pick<AppFile, "cleaned" | "path" | "filename">): string {
  const title = lookupTitleOf(file);
  if (title) {
    const year = yearOfFile(file);
    return year ? `${title} ${year}` : title;
  }
  return file.filename.replace(/\.[^.]+$/, "").replace(/[._]+/g, " ").trim();
}
export function tmdbSearchUrl(file: Pick<AppFile, "cleaned" | "path" | "filename">, mediaType: "tv" | "movie"): string {
  return `https://www.themoviedb.org/search/${mediaType}?query=${encodeURIComponent(tmdbSearchQuery(file))}`;
}
