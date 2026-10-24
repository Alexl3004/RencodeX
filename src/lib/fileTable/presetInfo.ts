// presetInfo.ts — segment « codec · CRF » de la barre d'outils (lecture seule). Pur → testable seul.
//
// Sémantique (vérifiée dans le code) : `encoder.assignMode` vaut « none » (un préréglage global, réglages
// globaux = ce préréglage) ou « profiles » / « rules » (chaque fichier reçoit son préréglage : il n'y a
// donc pas UN CRF, mais une distribution sur la liste). Le tag « Auto » de la barre = « mode d'attribution
// automatique », pas « préréglage choisi automatiquement ».
// Le CRF affiché est celui du préréglage résolu, tel qu'enregistré : `crfScale` (bandes de qualité par codec)
// n'entre PAS dans le calcul.

import { presetCodecBadge } from "#lib/stores/encoding/filePreset";
import type { EncodeSettings } from "#lib/stores/encoding/filePreset";

export type AssignMode = "none" | "profiles" | "rules";
export type VideoInfo = Pick<EncodeSettings, "videoMode" | "videoCodec" | "crf">;

/** Plage de CRF au-delà de laquelle la fourchette n'est plus lisible. */
export const MAX_CRF_SPREAD = 8;
/** Nombre maximal de codecs distincts affichés. */
export const MAX_CODECS = 2;

export interface CrfRangeInfo {
  /**
   * fixed : une valeur · range : fourchette (ou valeur commune à 2 codecs) · variable : illisible ·
   * hidden : rien à agréger · copy : aucun réencodage (« Copie vidéo »).
   */
  kind: "fixed" | "range" | "variable" | "hidden" | "copy";
  /** Codec unique (fixed, range ou variable à un seul codec). */
  codec?: string;
  /** Codecs distincts, triés (« H.264 » avant « H.265 »). */
  codecs?: string[];
  crfMin?: number;
  crfMax?: number;
}

const HIDDEN: CrfRangeInfo = { kind: "hidden" };

/** Résumé du segment pour ces réglages vidéo résolus (un par fichier en mode auto, un seul en mode « none »). */
export function computeCrfRange(items: readonly VideoInfo[], mode: AssignMode): CrfRangeInfo {
  const list = mode === "none" ? items.slice(0, 1) : items;
  if (list.length === 0) return HIDDEN;

  const encoded = list.filter((v) => v.videoMode !== "copy");
  if (encoded.length === 0) return { kind: "copy" };

  const codecs = [...new Set(encoded.map((v) => presetCodecBadge(v) as string))].sort();
  const crfs = encoded.map((v) => v.crf);
  const crfMin = Math.min(...crfs);
  const crfMax = Math.max(...crfs);

  if (codecs.length > MAX_CODECS) return { kind: "variable", codecs };
  if (crfMax - crfMin > MAX_CRF_SPREAD) {
    return { kind: "variable", codecs, ...(codecs.length === 1 ? { codec: codecs[0] } : {}) };
  }
  if (codecs.length === 1 && crfMin === crfMax) return { kind: "fixed", codec: codecs[0], codecs, crfMin, crfMax };
  return { kind: "range", codecs, crfMin, crfMax, ...(codecs.length === 1 ? { codec: codecs[0] } : {}) };
}

/** Texte du segment ; vide si `hidden`. */
export function formatCrfSegment(info: CrfRangeInfo): string {
  switch (info.kind) {
    case "hidden": return "";
    case "copy": return "Copie vidéo";
    case "variable":
      return info.codecs?.length === 1 ? `${info.codecs[0]} · CRF variable` : "Variable";
    case "fixed":
      return `${info.codec} · CRF ${info.crfMin}`;
    case "range": {
      const codec = (info.codecs ?? []).join("/");
      const crf = info.crfMin === info.crfMax ? `${info.crfMin}` : `${info.crfMin}–${info.crfMax}`;
      return `${codec} · CRF ${crf}`;
    }
  }
}

/** Infobulle : valeurs distinctes réelles (« H.265 : 20, 22, 24 · H.264 : 23 »), plus les fichiers en copie. */
export function describeCrfValues(items: readonly VideoInfo[], mode: AssignMode): string {
  const list = mode === "none" ? items.slice(0, 1) : items;
  const byCodec = new Map<string, Set<number>>();
  let copies = 0;
  for (const v of list) {
    if (v.videoMode === "copy") { copies++; continue; }
    const c = presetCodecBadge(v) as string;
    byCodec.set(c, (byCodec.get(c) ?? new Set()).add(v.crf));
  }
  const parts = [...byCodec]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([c, set]) => `${c} : ${[...set].sort((a, b) => a - b).join(", ")}`);
  if (copies > 0) parts.push(`Copie vidéo : ${copies} fichier${copies > 1 ? "s" : ""}`);
  return parts.join(" · ");
}
