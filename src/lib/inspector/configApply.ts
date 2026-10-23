// configApply.ts — application du brouillon « Configuration » (multi-sélection) aux fichiers ciblés.
//
// Écrit Type, Préréglage (C4c-1), Dossier de sortie, puis Langues et assignation UND (C4c-2), dans cet ordre.
//
// Séparation :
//   · pur   : hasApplicableChanges, canApply
//   · impur : applyConfig (appelle UNIQUEMENT des actions injectées, jamais un store directement)
//
// Undo : pas de snapshot local (le store global couvre aussi fileSelAudio/Subs et audio/subOverrides). Le store global (`encoder.recordHistory`) prend déjà un instantané
// complet de la session (fichiers, overrides de langue, pistes…) ; l'appelant l'invoque UNE fois avant
// `applyConfig`. Une seule entrée d'historique couvre donc tous les fichiers.

import type { AppFile } from "$lib/stores/types";
import { isProfileKey } from "$lib/stores/encoding/contentProfiles";
import { overridesFromProfileKey } from "./profileOverrides";
import { isUndLang, type PendingConfig } from "./configModel";

/** Sous-ensemble des actions du store `encoder` utilisées ici (injecté : testable sans store). */
export interface ConfigApplyActions {
  setContentKind(paths: string[], kind: AppFile["content_kind_override"] | null): unknown;
  setAnimation(paths: string[], value: boolean | null): unknown;
  setFilePreset(paths: string[], presetId: string | null): unknown;
  /** Dossier de sortie propre aux fichiers ; `null` = dossier global. */
  setFileOutputDir(paths: string[], dir: string | null): unknown;
  /** Sélection de langues conservées ; `null` = ne pas toucher ; Set vide = retour à la sélection globale (store). */
  setBatchFileLangSel(paths: string[], audio: Set<string> | null, subs: Set<string> | null): unknown;
  setAudioOverride(path: string, streamIndex: number, lang: string): unknown;
  setSubOverride(path: string, streamIndex: number, lang: string): unknown;
  /** Corrections UND déjà posées piste par piste (lecture seule) : celles-ci ne sont jamais écrasées. */
  readonly audioOverrides: Readonly<Record<string, Record<string, string> | undefined>>;
  readonly subOverrides: Readonly<Record<string, Record<string, string> | undefined>>;
}

/**
 * Vrai si le brouillon contient au moins un changement : Type, Préréglage, Langues (même vide
 * `{audio:[], subs:[]}`, voir la note d'`applyLangs`) ou assignation UND.
 */
export function hasApplicableChanges(pending: PendingConfig): boolean {
  return (
    pending.typeOverride !== undefined
    || pending.presetOverride !== undefined
    || pending.outputDirOverride !== undefined
    || (pending.langsOverride ?? null) !== null
    || !!pending.undAudioLang
    || !!pending.undSubsLang
  );
}

/** Champs réellement écrits par ce brouillon, pour le message de confirmation. */
export function appliedFields(pending: PendingConfig): string[] {
  const out: string[] = [];
  if (pending.typeOverride !== undefined) out.push("type");
  if (pending.presetOverride !== undefined) out.push("préréglage");
  if (pending.outputDirOverride !== undefined) out.push("dossier de sortie");
  if ((pending.langsOverride ?? null) !== null) out.push("langues");
  if (pending.undAudioLang || pending.undSubsLang) out.push("langues indéterminées");
  return out;
}

export type SkipReason = "encoding" | "terminated" | "invalid";

export interface CanApplyResult {
  ok: boolean;
  /** Raison du refus (infobulle du bouton) ; absente si ok. */
  reason?: string;
  /** Application partielle possible : « N fichiers seront ignorés » (affiché à côté du bouton). */
  warning?: string;
  countEncoding: number;
  countTerminated: number;
  countInvalid: number;
  countEligible: number;
  countSkipped: number;
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/** Signature de la sélection : ordre + chemins (stable pour une même sélection). */
export function signatureOf(files: readonly AppFile[]): string {
  return files.map((f) => f.path).join("|");
}

const RETIRED = (s: AppFile["status"]) => s === "pending" || s === "analysing";
/** Hors préréglage, rien ne s'écrit sur un fichier non analysé (le store refuse le Type ; pas de pistes). */
const onlyPreset = (p: PendingConfig) =>
  p.typeOverride === undefined && (p.langsOverride ?? null) === null && !p.undAudioLang && !p.undSubsLang;

/** Raison pour laquelle ce fichier est ignoré, ou null s'il est éligible. */
export function skipReasonOf(f: AppFile, pending: PendingConfig): SkipReason | null {
  if (f.status === "encoding" || f.status === "queued") return "encoding";
  if (f.status === "done") return "terminated";
  if (RETIRED(f.status) && !onlyPreset(pending)) return "invalid";
  return null;
}

/**
 * Autorisé dès qu'AU MOINS UN fichier est éligible (les autres seront ignorés, voir `warning`).
 * Refus : brouillon vide, puis aucun éligible (message selon la cause dominante : en cours, terminé, non analysé).
 */
export function canApply(files: readonly AppFile[], pending: PendingConfig): CanApplyResult {
  let countEncoding = 0, countTerminated = 0, countInvalid = 0, countEligible = 0;
  for (const f of files) {
    const r = skipReasonOf(f, pending);
    if (r === "encoding") countEncoding++;
    else if (r === "terminated") countTerminated++;
    else if (r === "invalid") countInvalid++;
    else countEligible++;
  }
  const countSkipped = countEncoding + countTerminated + countInvalid;
  const base = { countEncoding, countTerminated, countInvalid, countEligible, countSkipped };
  if (!hasApplicableChanges(pending)) return { ok: false, reason: "Aucune modification à appliquer", ...base };
  if (countEligible === 0) {
    const reason =
      countEncoding > 0
        ? `${countEncoding} ${plural(countEncoding, "fichier en cours d'encodage", "fichiers en cours d'encodage")} — attendez la fin`
        : countTerminated > 0
          ? `${countTerminated} ${plural(countTerminated, "fichier terminé", "fichiers terminés")} — non ${plural(countTerminated, "modifiable", "modifiables")}`
          : `${countInvalid} ${plural(countInvalid, "fichier non analysé", "fichiers non analysés")} — attendez l'analyse`;
    return { ok: false, reason, ...base };
  }
  const warning = countSkipped > 0
    ? `${countSkipped} ${plural(countSkipped, "fichier sera ignoré", "fichiers seront ignorés")}`
    : undefined;
  return { ok: true, warning, ...base };
}

export interface ApplyResult {
  applied: AppFile[];
  skipped: { file: AppFile; reason: SkipReason }[];
  failed: { file: AppFile; error: string }[];
}

export const SKIP_LABELS: Record<SkipReason, string> = {
  encoding: "en cours d'encodage ou en file",
  terminated: "terminé",
  invalid: "non analysé",
};

/** Index des pistes `kind` sans langue (« und » ou vide) et pas déjà corrigées une à une. */
function undStreamIndexes(f: AppFile, kind: "audio" | "subtitle", done: Record<string, string> | undefined): number[] {
  const out: number[] = [];
  for (const st of f.streams ?? []) {
    if (st.codec_type !== kind || !isUndLang(st.language)) continue;
    if (typeof st.index !== "number" || !Number.isInteger(st.index) || st.index < 0) continue; // index invalide : ignoré
    if (done?.[st.index]) continue;
    out.push(st.index);
  }
  return out;
}

/**
 * Écrit Type → Préréglage → Langues → UND, fichier par fichier (une exception sur un fichier n'arrête pas les autres).
 * Ordre voulu : le Type rejoue les règles automatiques, le Préréglage forcé passe ensuite et gagne.
 * Les fichiers inéligibles sont rangés dans `skipped` (avec raison) sans être touchés. Pas de rollback en cas
 * d'échec partiel : les écritures déjà faites restent, l'undo global les défait avec le reste du lot.
 * UND doublon : assigné quand même (deux pistes « fre » sur un fichier sont légitimes).
 */
export function applyConfig(
  files: readonly AppFile[],
  pending: PendingConfig,
  actions: ConfigApplyActions,
): ApplyResult {
  const result: ApplyResult = { applied: [], skipped: [], failed: [] };
  for (const f of files) {
    // Éligibilité tranchée AVANT toute écriture sur ce fichier.
    const skip = skipReasonOf(f, pending);
    if (skip) { result.skipped.push({ file: f, reason: skip }); continue; }
    const paths = [f.path];
    try {
      const t = pending.typeOverride;
      if (t === "auto") {
        actions.setContentKind(paths, null);
        actions.setAnimation(paths, null);
      } else if (t !== undefined && isProfileKey(t)) {
        const o = overridesFromProfileKey(t);
        actions.setContentKind(paths, o.content_kind_override);
        actions.setAnimation(paths, o.animation_override);
      }
      if (pending.presetOverride !== undefined) actions.setFilePreset(paths, pending.presetOverride);
      if (pending.outputDirOverride !== undefined) actions.setFileOutputDir(paths, pending.outputDirOverride);
      // Langues : REMPLACE la sélection du fichier. Attention : pour le store, un Set vide n'est pas
      // « aucune piste » mais « plus de sélection propre au fichier » (retour à la sélection globale).
      const l = pending.langsOverride ?? null;
      if (l) actions.setBatchFileLangSel(paths, new Set(l.audio), new Set(l.subs));
      if (pending.undAudioLang) {
        for (const i of undStreamIndexes(f, "audio", actions.audioOverrides[f.path])) {
          actions.setAudioOverride(f.path, i, pending.undAudioLang);
        }
      }
      if (pending.undSubsLang) {
        for (const i of undStreamIndexes(f, "subtitle", actions.subOverrides[f.path])) {
          actions.setSubOverride(f.path, i, pending.undSubsLang);
        }
      }
      result.applied.push(f);
    } catch (error) {
      result.failed.push({ file: f, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
