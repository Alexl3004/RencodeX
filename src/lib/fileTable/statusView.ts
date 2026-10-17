// Libellés / tons / alertes affichés dans la colonne Statut — pur.
import type { AppFile } from "$lib/stores/types";
import { computeCopyAlert } from "$lib/stores/files/copyHint";
import { DEFAULT_CODEC_ALERT_PREFS, type CodecAlertPrefs } from "$lib/stores/appearance/codecAlertPrefsModel";

export type Tone = "accent" | "success" | "danger" | "warn" | "muted";

const STATUS_TONE: Record<string, Tone> = {
  analysing: "accent", encoding: "accent", paused: "warn", queued: "muted",
  ready: "success", pending: "muted", done: "success", skipped: "muted",
  error: "danger", cancelled: "warn",
};

export function getStatusLabel(status: AppFile["status"], paused: boolean, pending: boolean): string {
  if (status === "analysing") return "Analyse";
  if (status === "encoding") return paused ? "En pause" : "En cours";
  if (status === "queued") return paused ? "En pause" : "En file";
  if (status === "ready") return pending ? "En file" : "Prêt";
  if (status === "done") return "Terminé";
  if (status === "skipped") return "Ignoré";
  if (status === "cancelled") return "Annulé";
  if (status === "error") return "Erreur";
  return "—";
}

export function getStatusTone(status: AppFile["status"], paused: boolean, pending: boolean): Tone {
  if (status === "queued" || status === "encoding") return paused ? "warn" : STATUS_TONE[status];
  if (status === "ready" && pending) return STATUS_TONE.pending;
  return STATUS_TONE[status] ?? "muted";
}

/**
 * Alerte « pas en copie » : source déjà en AV1/HEVC mais le profil actif réencode.
 * Uniquement pour les fichiers pas encore traités. `null` = aucune alerte.
 * `prefs` (Paramètres › Notifications) filtre les codecs / la portée et choisit l'affichage :
 * `tint` = la ligne est aussi teintée, sinon seul le badge s'affiche.
 */
export function getCopyWarning(
  file: AppFile,
  videoMode: string,
  prefs: CodecAlertPrefs = DEFAULT_CODEC_ALERT_PREFS,
): { label: string; title: string; tint: boolean } | null {
  if (prefs.row === "off") return null;
  if (videoMode === "copy") return null;
  if (file.status !== "ready" && file.status !== "queued") return null;
  const hint = computeCopyAlert(file, prefs);
  if (!hint.codec) return null;
  const tint = prefs.row === "tint";
  return hint.suggest
    ? { label: "Mode copie", title: `Copie conseillée — ${hint.reason}`, tint }
    : {
        label: `${hint.codec} hors copie`,
        title: `Source déjà en ${hint.codec} : le profil actuel réencode la vidéo.`,
        tint,
      };
}

export function getSubExtractStatus(file: AppFile): { label: string; color: string } {
  switch (file.sub_extract_status) {
    case "paused":
      return { label: "Extraction en pause", color: "text-[var(--color-warning)]" };
    case "done":
      return { label: "Extraits", color: "text-[var(--color-success)]" };
    case "error":
      return { label: "Erreur extraction", color: "text-[var(--color-danger)]" };
    default:
      return { label: "", color: "" };
  }
}
