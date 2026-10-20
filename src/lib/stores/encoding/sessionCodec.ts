// sessionCodec.ts — codec à enregistrer dans une session d'encodage (`encode_sessions.video_codec`).
//
// Chaque fichier d'un lot peut avoir son propre préréglage, donc son propre codec. La session
// garde « hevc » ou « h264 » quand tous les fichiers réussis partagent le même, « mixed » sinon :
// une session mixte ne doit alimenter l'estimation d'aucun codec.

import type { EncodeSummary, VideoCodec } from "../types";

export type SessionVideoCodec = VideoCodec | "mixed";

interface JobCodecInfo {
  job_id: string;
  video_mode: string;
  video_codec: VideoCodec;
}

/**
 * Codec de la session d'après les jobs dont le fichier est « ok » (mêmes critères que
 * `stats.recordSummary`). Les jobs en copie vidéo ne comptent pas (leur codec est sans objet) ;
 * lot 100 % copie → on retombe sur le codec des jobs, comme l'historique qui l'inclut déjà.
 * Aucun fichier retenu → « hevc » (défaut de la colonne).
 */
export function sessionVideoCodec(
  jobs: readonly JobCodecInfo[],
  summary: Pick<EncodeSummary, "files">,
): SessionVideoCodec {
  const okIds = new Set(
    summary.files.filter((f) => f.status === "ok" && f.original_mb > 0).map((f) => f.job_id),
  );
  const okJobs = jobs.filter((j) => okIds.has(j.job_id));
  const encoded = okJobs.filter((j) => j.video_mode !== "copy");
  const pool = encoded.length > 0 ? encoded : okJobs;
  const codecs = new Set(pool.map((j) => (j.video_codec === "h264" ? "h264" : "hevc")));
  if (codecs.size === 0) return "hevc";
  if (codecs.size > 1) return "mixed";
  return [...codecs][0] as VideoCodec;
}
