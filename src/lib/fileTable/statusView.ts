// Libellés / tons / alertes affichés dans la colonne Statut — pur.
import type { AppFile } from "#lib/stores/types";
import { computeCopyAlert } from "#lib/stores/files/copyHint";
import { isHdrToH264 } from "#lib/stores/encoding/preflight";
import { DEFAULT_CODEC_ALERT_PREFS, type CodecAlertPrefs } from "#lib/stores/appearance/codecAlertPrefsModel";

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
  videoCodec: string = "hevc",
): { label: string; title: string; tint: boolean } | null {
  if (prefs.row === "off") return null;
  if (videoMode === "copy") return null;
  if (file.status !== "ready" && file.status !== "queued") return null;
  const hint = computeCopyAlert(file, prefs, videoCodec);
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

/**
 * Badge « H.264 » d'une ligne : codec cible du réencodage, visible sans ouvrir le préréglage.
 * `settings` = réglages EFFECTIFS du fichier (préréglage propre ou global). Uniquement pour un
 * fichier pas encore traité (prêt / en file) réencodé en H.264 : HEVC reste le défaut, donc muet.
 * `hdrWarn` : même règle que l'avertissement du préflight (`isHdrToH264`) — source HDR / Dolby
 * Vision réencodée en H.264 8 bits, sortie sans HDR et sans tone-mapping. `null` = aucun badge.
 */
export function getCodecBadge(
  file: AppFile,
  settings: { videoMode: string; videoCodec: string },
): { label: string; title: string; hdrWarn: { label: string; title: string } | null } | null {
  if (file.status !== "ready" && file.status !== "queued") return null;
  if (settings.videoMode === "copy" || settings.videoCodec !== "h264") return null;
  const hdr = isHdrToH264({
    video_mode: settings.videoMode,
    video_codec: settings.videoCodec,
    hdr_tag: file.hdr_format,
    color_transfer: file.color_transfer,
  });
  return {
    label: "H.264",
    title: "Réencodage en H.264 (NVENC, 8 bits) : fichiers plus gros qu'en HEVC, sans HDR ni Dolby Vision.",
    hdrWarn: hdr
      ? {
          label: "HDR perdu",
          title: "Source HDR / Dolby Vision encodée en H.264 : sortie 8 bits sans HDR ni Dolby Vision, sans tone-mapping — couleurs potentiellement ternes. Repassez le codec sur H.265 dans le préréglage pour la conserver.",
        }
      : null,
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
