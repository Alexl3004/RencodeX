// fileAlerts.ts — alertes propres à UN fichier (pistes, copie recommandée, erreur, ignoré).
// Partagé par l'onglet Nom de sortie (ApercuTab) et le bandeau « À vérifier » de la fiche détaillée : mêmes règles,
// mêmes textes. Les alertes du lot (disque, collisions) restent dans ApercuTab.

import { contradictedResolution } from "#lib/stores/naming";
import { wrongCodecInName } from "#lib/stores/files/personalVideo";
import type { AppFile } from "#lib/stores/types";
import { encoder } from "#lib/stores/encoder.svelte";
import { appearance } from "#lib/stores/appearance/appearance.svelte";
import { computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
import { trackEnvOf } from "#lib/inspector/fileTracks";
import { buildTrackContext, derivePistesViews } from "#lib/inspector/pistesContext";
import { copyWarningMessage } from "#lib/inspector/infosModel";
import type { ApercuAlert } from "#lib/inspector/apercuModel";
import { explainAnalysisError } from "#lib/stores/encoding/analysisError";
import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
import { failureRaw } from "#lib/stores/encoding/resultSummary";

/** Alerte d'échec avec sa cause courte (même résumé que la colonne Statut et le rapport), pas seulement « a échoué ». */
export function failureAlertText(f: Pick<AppFile, "error_msg" | "result" | "analysis_error"> & Partial<Pick<AppFile, "status" | "path">>): string {
  if (f.status === "error" && f.error_msg === undefined && !f.result) return explainAnalysisError(f.analysis_error, f.path).message;
  const raw = failureRaw(f);
  return raw ? `Échec : ${summarizeFailure(raw).short}` : "Le dernier encodage a échoué (aucun message capturé)";
}

/** Alertes propres à UN fichier : pistes, copie recommandée, erreur, ignoré. */
export function fileAlerts(f: AppFile): ApercuAlert[] {
  const out: ApercuAlert[] = [];
  if (f.status === "error") out.push({ id: "error", tone: "error", text: failureAlertText(f) });
  if (f.status === "skipped" && f.skip_reason) out.push({ id: "skipped", tone: "info", text: f.skip_reason });
  if (f.status !== "ready") return out;

  const settings = encoder.fileSettings(f);
  const alert = appearance.codecAlert.infoBanner ? computeCopyAlert(f, appearance.codecAlert, settings.videoCodec) : NO_COPY_HINT;
  if (alert.codec && alert.suggest && settings.videoMode !== "copy") {
    out.push({
      id: "copy", tone: "warn", text: copyWarningMessage(alert.codec as string, settings.videoCodec),
      trackIndex: f.streams.find((s) => s.codec_type === "video")?.index ?? null,
    });
  }
  const codecText = wrongCodecInName(f.output_name, settings.videoCodec, settings.videoMode);
  if (codecText) out.push({ id: "name-codec", tone: "warn", text: codecText });
  // Nom gardé ou tapé à la main : il n'est pas corrigé, on prévient.
  const real = contradictedResolution(f.output_name, f.streams);
  if (real) out.push({ id: "name-resolution", tone: "warn", text: `Le nom annonce une autre résolution, mais la vidéo est en ${real}` });
  try {
    const { model } = derivePistesViews(buildTrackContext(f, trackEnvOf(f)));
    for (const w of [...model.warnings.audio, ...model.warnings.subtitle]) {
      out.push({ id: `trk-${w.code}-${w.indexes.join(".")}`, tone: "warn", text: w.message, trackIndex: w.indexes[0] ?? null });
    }
  } catch {
    // modèle de pistes indisponible (fichier incomplet) : pas d'alerte de pistes
  }
  return out;
}
