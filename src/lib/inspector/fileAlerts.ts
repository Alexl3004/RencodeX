// fileAlerts.ts — alertes propres à UN fichier (pistes, copie recommandée, erreur, ignoré).
// Partagé par l'onglet Nom de sortie (ApercuTab) et le bandeau « À vérifier » de la fiche détaillée : mêmes règles,
// mêmes textes. Les alertes du lot (disque, collisions) restent dans ApercuTab.

import type { AppFile } from "#lib/stores/types";
import { encoder } from "#lib/stores/encoder.svelte";
import { appearance } from "#lib/stores/appearance/appearance.svelte";
import { langName } from "#lib/stores/naming";
import { computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
import { buildTrackContext, derivePistesViews, type TrackEnv } from "#lib/inspector/pistesContext";
import { copyWarningMessage } from "#lib/inspector/infosModel";
import type { ApercuAlert } from "#lib/inspector/apercuModel";
import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
import { failureRaw } from "#lib/stores/encoding/resultSummary";

/** Contexte de pistes d'un fichier (mêmes réglages que l'onglet Pistes). */
export function trackEnvOf(f: AppFile): TrackEnv {
  return {
    edits: encoder.trackEdits[f.path],
    audioLangOv: encoder.audioOverrides[f.path],
    subLangOv: encoder.subOverrides[f.path],
    audioSel: encoder.audioSelFor(f),
    subSel: encoder.subSelFor(f),
    settings: encoder.settingsFor(f.preset_id),
    subtitleCodecRules: encoder.subtitleCodecRules,
    langLabel: langName,
  };
}

/** Alerte d'échec avec sa cause courte (même résumé que la colonne Statut et le rapport), pas seulement « a échoué ». */
export function failureAlertText(f: Pick<AppFile, "error_msg" | "result">): string {
  const raw = failureRaw(f);
  return raw ? `Échec : ${summarizeFailure(raw).short}` : "Le dernier encodage a échoué (aucun message capturé)";
}

/** Alertes propres à UN fichier : pistes, copie recommandée, erreur, ignoré. */
export function fileAlerts(f: AppFile): ApercuAlert[] {
  const out: ApercuAlert[] = [];
  if (f.status === "error") out.push({ id: "error", tone: "error", text: failureAlertText(f) });
  if (f.status === "skipped" && f.skip_reason) out.push({ id: "skipped", tone: "info", text: f.skip_reason });
  if (f.status !== "ready") return out;

  const settings = encoder.settingsFor(f.preset_id);
  const alert = appearance.codecAlert.infoBanner ? computeCopyAlert(f, appearance.codecAlert, settings.videoCodec) : NO_COPY_HINT;
  if (alert.codec && alert.suggest && settings.videoMode !== "copy") {
    out.push({
      id: "copy", tone: "warn", text: copyWarningMessage(alert.codec as string, settings.videoCodec),
      trackIndex: f.streams.find((s) => s.codec_type === "video")?.index ?? null,
    });
  }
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
