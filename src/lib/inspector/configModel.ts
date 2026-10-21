// configModel.ts — logique pure de l'onglet « Configuration » en multi-sélection (lot C4a).
//
// Aucune dépendance Svelte / Tauri / store : ce qui dépend de l'état de l'application (réglages d'un
// préréglage, règles automatiques, éligibilité d'un fichier) arrive par `PreviewDeps`, construit par
// ConfigurationTab. C4a n'ÉCRIT RIEN : le brouillon (`PendingConfig`) ne sert qu'à l'aperçu du récapitulatif.
//
// Format « distincts » : on réutilise `summarizeDistinct` de infosModel (C1) — une seule définition,
// donc « HEVC » (1 valeur) ou « 2 distincts (A, B) » / « 5 distincts (A, B, C…) » (+ infobulle).

import type { AppFile, StreamInfo } from "$lib/stores/types";
import { detectProfileKey, PROFILE_LABELS, type ProfileKey } from "$lib/stores/encoding/contentProfiles";
import type { RecapItem } from "$lib/stores/encoding/profileRecap";
import { summarizeDistinct, type DistinctSummary } from "./infosModel";

// ── Brouillon ────────────────────────────────────────────────────────────────

/** Choix du sélecteur « Type de média » : un ProfileKey, ou « auto » (retour à la détection). */
export type TypeChoice = ProfileKey | "auto";

/**
 * Modifications en attente (local à ConfigurationTab, jamais écrit dans un store en C4a).
 * Champ ABSENT = « Conserver par fichier ». `presetOverride: null` = « Par défaut » (réglages globaux).
 * C4b ajoutera `langsOverride`.
 */
export interface PendingConfig {
  typeOverride?: TypeChoice;
  presetOverride?: string | null;
}

export function hasPending(p: PendingConfig): boolean {
  return p.typeOverride !== undefined || p.presetOverride !== undefined;
}

/** Signature d'une sélection : ordre + chemins. Différente → le brouillon est abandonné. */
export function targetsSignature(paths: readonly string[]): string {
  return paths.join("\u0000");
}

// ── Agrégats « valeurs actuelles » ───────────────────────────────────────────

export interface AggregateOf<T> {
  /** Valeurs distinctes, dans l'ordre d'apparition. */
  values: T[];
  /** Libellés correspondants (même ordre). */
  labels: string[];
  /** Plusieurs valeurs distinctes ? */
  isDistinct: boolean;
}

function aggregateBy<T>(files: readonly AppFile[], pick: (f: AppFile) => T, label: (v: T) => string): AggregateOf<T> {
  const values: T[] = [];
  const labels: string[] = [];
  for (const f of files) {
    const v = pick(f);
    if (values.includes(v)) continue;
    values.push(v);
    labels.push(label(v));
  }
  return { values, labels, isDistinct: values.length > 1 };
}

/** Types de média actuels (détection + corrections), tels que le sélecteur mono les lit. */
export function aggregateTypes(files: readonly AppFile[]): AggregateOf<ProfileKey> {
  return aggregateBy(files, (f) => detectProfileKey(f), (k) => PROFILE_LABELS[k]);
}

/**
 * Préréglage propre au fichier ; `null` = « Par défaut » (aucun, ou préréglage disparu → réglages globaux,
 * comme `filePresetCell`). `knownIds` : ids des préréglages existants.
 */
export function ownPresetId(f: AppFile, knownIds: ReadonlySet<string>): string | null {
  return f.preset_id && knownIds.has(f.preset_id) ? f.preset_id : null;
}

/** Préréglages actuels. `labelOf(null)` doit rendre le libellé de « Par défaut ». */
export function aggregatePresets(
  files: readonly AppFile[],
  knownIds: ReadonlySet<string>,
  labelOf: (id: string | null) => string,
): AggregateOf<string | null> {
  return aggregateBy(files, (f) => ownPresetId(f, knownIds), labelOf);
}

/** Texte « distincts » (format C1) pour une liste de libellés. */
export function formatDistinct(labels: readonly string[]): DistinctSummary {
  return summarizeDistinct(labels);
}

// ── Récapitulatif d'encodage agrégé ──────────────────────────────────────────

export interface RecapAggregateRow {
  label: string;
  values: string[];
  isDistinct: boolean;
}

/**
 * Agrège les récapitulatifs (`profileRecap`) d'un récapitulatif PAR FICHIER, ligne par ligne (même libellé).
 * Les libellés gardent l'ordre de première apparition ; un fichier en copie vidéo n'a pas de ligne « Vitesse »,
 * elle est simplement absente pour lui.
 */
export function aggregateEncodingRecap(perFile: readonly (readonly RecapItem[])[]): RecapAggregateRow[] {
  const rows = new Map<string, string[]>();
  for (const items of perFile) {
    for (const it of items) {
      const vals = rows.get(it.label) ?? [];
      if (it.value && !vals.includes(it.value)) vals.push(it.value);
      rows.set(it.label, vals);
    }
  }
  return [...rows].map(([label, values]) => ({ label, values, isDistinct: values.length > 1 }));
}

// ── Aperçu avec brouillon ────────────────────────────────────────────────────

export interface PreviewDeps {
  /** Récapitulatif du préréglage `presetId` (null = réglages globaux) — `profileRecap(settingsFor(id))`. */
  recapFor(presetId: string | null): RecapItem[];
  /** Règles automatiques — `prefs.autoPresetFor`. Lecture seule. */
  autoPresetFor(streams: StreamInfo[], key: ProfileKey | null): string | null;
  /** Le type du fichier peut-il encore être corrigé ? (`canSetContentKind`) */
  canSetType(f: AppFile): boolean;
  /** Le préréglage du fichier peut-il encore changer ? (`canSetFilePreset`) */
  canSetPreset(f: AppFile): boolean;
}

/** Profil détecté SANS correction manuelle (« Auto »). */
function autoKeyOf(f: AppFile): ProfileKey {
  return detectProfileKey({ ...f, content_kind_override: null, animation_override: null });
}

/**
 * Préréglage (id ou null = global) que le fichier aurait après application du brouillon.
 * Mêmes règles que `assignContentKind` / `assignFilePreset` :
 *  · « Forcer préréglage » gagne (fichier éligible) ;
 *  · « Forcer type » rejoue les règles automatiques, sauf si le préréglage a été choisi à la main ;
 *  · fichier non éligible → inchangé.
 */
export function previewPresetId(f: AppFile, pending: PendingConfig, deps: PreviewDeps): string | null {
  const current = f.preset_id ?? null;
  if (pending.presetOverride !== undefined) {
    return deps.canSetPreset(f) ? pending.presetOverride : current;
  }
  if (pending.typeOverride !== undefined && deps.canSetType(f)) {
    if (f.preset_id && !f.preset_auto) return current; // choix manuel : jamais touché
    const key = pending.typeOverride === "auto" ? autoKeyOf(f) : pending.typeOverride;
    return deps.autoPresetFor(f.streams, key);
  }
  return current;
}

/** Récapitulatif agrégé « résultat du brouillon » (aperçu avant application). */
export function applyPendingToRecap(
  files: readonly AppFile[],
  pending: PendingConfig,
  deps: PreviewDeps,
): RecapAggregateRow[] {
  return aggregateEncodingRecap(files.map((f) => deps.recapFor(previewPresetId(f, pending, deps))));
}

// ── États ────────────────────────────────────────────────────────────────────

/** Fichier dont le récapitulatif existe : analysé (sinon pas encore de préréglage attribué). */
export function isAnalysed(f: AppFile): boolean {
  return f.status !== "pending" && f.status !== "analysing";
}

export interface LockedSummary {
  encoding: number;
  queued: number;
  done: number;
  total: number;
}

/** Fichiers dont le préréglage ne peut plus changer (en cours, en file, terminés). */
export function lockedSummary(files: readonly AppFile[]): LockedSummary {
  const s: LockedSummary = { encoding: 0, queued: 0, done: 0, total: 0 };
  for (const f of files) {
    if (f.status === "encoding") s.encoding++;
    else if (f.status === "queued") s.queued++;
    else if (f.status === "done") s.done++;
    else continue;
    s.total++;
  }
  return s;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 2 fichiers en cours d'encodage, 1 terminé — non modifiables en multi » ; vide si aucun. */
export function lockedText(s: LockedSummary): string {
  const parts: string[] = [];
  if (s.encoding) parts.push(plural(s.encoding, "fichier en cours d'encodage", "fichiers en cours d'encodage"));
  if (s.queued) parts.push(plural(s.queued, "fichier en file d'attente", "fichiers en file d'attente"));
  if (s.done) parts.push(plural(s.done, "fichier terminé", "fichiers terminés"));
  return parts.length ? `${parts.join(", ")} — non modifiable${s.total > 1 ? "s" : ""} en multi` : "";
}
