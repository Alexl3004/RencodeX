// configApply.ts — application du brouillon « Configuration » (multi-sélection) aux fichiers ciblés.
//
// Écrit Type, Préréglage (C4c-1), puis Langues et assignation UND (C4c-2), dans cet ordre.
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
  if ((pending.langsOverride ?? null) !== null) out.push("langues");
  if (pending.undAudioLang || pending.undSubsLang) out.push("langues indéterminées");
  return out;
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
      result.failed.push({ file: f, error });
    }
  }
  return result;
}
