// configApply.ts — application du brouillon « Configuration » (multi-sélection) aux fichiers ciblés.
//
// C4c-1 : SEULS Type (typeOverride) et Préréglage (presetOverride) sont écrits. langsOverride /
// undAudioLang / undSubsLang restent dans le brouillon, sans effet (C4c-2).
//
// Séparation :
//   · pur   : hasApplicableChanges, canApply
//   · impur : applyConfig (appelle UNIQUEMENT des actions injectées, jamais un store directement)
//
// Undo : pas de snapshot local. Le store global (`encoder.recordHistory`) prend déjà un instantané
// complet de la session (fichiers, overrides de langue, pistes…) ; l'appelant l'invoque UNE fois avant
// `applyConfig`. Une seule entrée d'historique couvre donc tous les fichiers.

import type { AppFile } from "$lib/stores/types";
import { isProfileKey } from "$lib/stores/encoding/contentProfiles";
import { overridesFromProfileKey } from "./profileOverrides";
import type { PendingConfig } from "./configModel";

/** Sous-ensemble des actions du store `encoder` utilisées ici (injecté : testable sans store). */
export interface ConfigApplyActions {
  setContentKind(paths: string[], kind: AppFile["content_kind_override"] | null): unknown;
  setAnimation(paths: string[], value: boolean | null): unknown;
  setFilePreset(paths: string[], presetId: string | null): unknown;
}

/** Vrai si le brouillon contient au moins un changement applicable en C4c-1 (Type ou Préréglage). */
export function hasApplicableChanges(pending: PendingConfig): boolean {
  return pending.typeOverride !== undefined || pending.presetOverride !== undefined;
}

export interface CanApplyResult {
  ok: boolean;
  /** Raison du refus (infobulle du bouton) ; absente si ok. */
  reason?: string;
  countEncoding: number;
  countTerminated: number;
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/**
 * Priorité des refus : brouillon vide, puis en cours d'encodage, puis terminés.
 * « En file d'attente » est rangé avec « en cours » (même règle que `canSetFilePreset` du store).
 */
export function canApply(files: readonly AppFile[], pending: PendingConfig): CanApplyResult {
  let countEncoding = 0;
  let countTerminated = 0;
  for (const f of files) {
    if (f.status === "encoding" || f.status === "queued") countEncoding++;
    else if (f.status === "done") countTerminated++;
  }
  const base = { countEncoding, countTerminated };
  if (!hasApplicableChanges(pending)) return { ok: false, reason: "Aucune modification à appliquer", ...base };
  if (countEncoding > 0) {
    return {
      ok: false,
      reason: `${countEncoding} ${plural(countEncoding, "fichier en cours d'encodage", "fichiers en cours d'encodage")} — attendez la fin`,
      ...base,
    };
  }
  if (countTerminated > 0) {
    return {
      ok: false,
      reason: `${countTerminated} ${plural(countTerminated, "fichier terminé", "fichiers terminés")} — non ${plural(countTerminated, "modifiable", "modifiables")}`,
      ...base,
    };
  }
  return { ok: true, ...base };
}

export interface ApplyResult {
  applied: AppFile[];
  failed: { file: AppFile; error: unknown }[];
}

/**
 * Écrit Type puis Préréglage, fichier par fichier (une exception sur un fichier n'arrête pas les autres).
 * Ordre voulu : le Type rejoue les règles automatiques, le Préréglage forcé passe ensuite et gagne.
 * Les fichiers que le store refuse silencieusement (ex. non analysés pour le Type) comptent comme appliqués :
 * leur comptage « ignorés » est l'objet de C4c-3.
 */
export function applyConfig(
  files: readonly AppFile[],
  pending: PendingConfig,
  actions: ConfigApplyActions,
): ApplyResult {
  const result: ApplyResult = { applied: [], failed: [] };
  for (const f of files) {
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
      result.applied.push(f);
    } catch (error) {
      result.failed.push({ file: f, error });
    }
  }
  return result;
}
