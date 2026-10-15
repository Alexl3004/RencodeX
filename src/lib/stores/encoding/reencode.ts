// Ré-encodage ciblé depuis le rapport de vérification (helpers purs, sans store ni Tauri).
//
// Quand un fichier échoue à un critère de qualité (score sous le seuil) ou de taille (sortie pas plus
// légère que la source), le rapport propose de le relancer avec d'autres réglages — sans repasser par
// les réglages globaux. Ce module décide : quel critère est en cause, dans quel sens bouger le CRF,
// et si le ré-encodage est possible.
import type { AppFile, FileResult, VerifyCheck } from "../types";
import { isSourceGone } from "./sourceAction";

/** Bornes du CRF (`-cq` NVENC). */
export const CRF_MIN = 1;
export const CRF_MAX = 51;
/** Pas de la suggestion : assez grand pour changer réellement le résultat, assez petit pour ne pas sauter une bande. */
export const CRF_STEP = 2;

/**
 * Pourquoi le fichier est en défaut :
 * - `quality` : score de qualité sous le seuil → il faut PLUS de débit, donc un CRF plus BAS ;
 * - `size`    : sortie pas plus légère que la source → il faut MOINS de débit, donc un CRF plus HAUT.
 */
export type ReencodeReason = "quality" | "size";

export interface ReencodeAdvice {
  /** Critères en cause (peut en contenir deux : ils tirent le CRF en sens contraire). */
  reasons: ReencodeReason[];
  /** Raison qui décide du sens de la suggestion (la qualité prime : un score faible est le défaut le plus grave). */
  primary: ReencodeReason;
  /** Sens de la suggestion : −1 = CRF plus bas, +1 = CRF plus haut. */
  direction: -1 | 1;
}

/** Borne un CRF à la plage valide ; une valeur non numérique donne `null`. */
export function clampCrf(v: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.min(CRF_MAX, Math.max(CRF_MIN, Math.round(v)));
}

/** CRF suggéré à partir du CRF actuel ; reste dans les bornes. */
export function suggestCrf(current: number, direction: -1 | 1): number {
  return clampCrf(current + direction * CRF_STEP) ?? current;
}

/** La suggestion a-t-elle encore de la marge ? (CRF déjà au plancher / plafond → rien à proposer.) */
export function canMoveCrf(current: number, direction: -1 | 1): boolean {
  return suggestCrf(current, direction) !== current;
}

function qualityCheck(result: FileResult): VerifyCheck | undefined {
  return result.verify?.checks.find((c) => c.id === "quality");
}

/**
 * Analyse un fichier encodé et dit s'il mérite une relance — `null` si tout va bien.
 * `video_copy` : un remux ne change pas de taille par le CRF, on ne propose rien côté taille.
 */
export function reencodeAdvice(
  file: Pick<AppFile, "video_copy"> | null | undefined,
  result: FileResult | null | undefined,
): ReencodeAdvice | null {
  if (!result || result.status !== "ok" || file?.video_copy) return null;

  const reasons: ReencodeReason[] = [];
  const q = qualityCheck(result);
  if (q && q.status !== "ok") reasons.push("quality");
  const heavier =
    !!result.size_guard || (result.original_mb > 0 && result.encoded_mb >= result.original_mb);
  if (heavier) reasons.push("size");
  if (reasons.length === 0) return null;

  const primary = reasons[0]; // « quality » est poussé en premier
  return { reasons, primary, direction: primary === "quality" ? -1 : 1 };
}

/**
 * Pourquoi le ré-encodage est indisponible (infobulle) ; `null` = possible.
 * Il faut une source encore là (sinon rien à ré-encoder) et aucun lot en cours.
 */
export function reencodeBlockedReason(
  result: FileResult | null | undefined,
  encoding: boolean,
): string | null {
  if (encoding) return "Un encodage est en cours : attendez la fin du lot.";
  if (isSourceGone(result)) {
    return "La source a été déplacée ou mise à la corbeille : il n'y a plus rien à ré-encoder.";
  }
  return null;
}

/** Libellé du bouton rapide : « CRF 24 → 22 ». */
export function crfShift(current: number, next: number): string {
  return `CRF ${current} → ${next}`;
}

/** Libellé court d'un critère en cause. */
export const REENCODE_REASON_LABEL: Record<ReencodeReason, string> = {
  quality: "Qualité sous le seuil",
  size: "Sortie plus lourde que la source",
};
