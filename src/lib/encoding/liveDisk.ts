// liveDisk.ts — espace libre des disques écrits, pendant le lot (vue « Lot en cours », panneau latéral, Stockage).
// Pur : choisit les fichiers à contrôler (`liveDiskJobs`) et met en forme le rapport de `check_disk_space`.

import { formatBytes, type DiskCheckReport } from "#lib/stores/encoding/diskSpace";
import type { AppFile, EncodeJob } from "#lib/stores/types";

type FileStatus = AppFile["status"];

/**
 * Fichiers du lot à passer au contrôle, avec la part déjà écrite de chacun :
 * - en file : 0 (tout reste à écrire) ;
 * - en cours : sa progression (l'espace libre en tient déjà compte) ;
 * - terminé, tant que le lot tourne : 1. Rien de plus sur le disque d'écriture, mais en validation « après » le
 *   déplacement vers une bibliothèque d'un autre disque reste à faire (Rust le compte, et seulement dans ce cas) ;
 * - en échec, ignoré ou annulé : exclu (aucune sortie).
 */
export function liveDiskJobs(
  jobs: readonly EncodeJob[],
  statusOf: ReadonlyMap<string, FileStatus>,
  runningPercent: number | null,
  batchRunning: boolean,
): { jobs: EncodeJob[]; written: Map<string, number> } {
  const out: EncodeJob[] = [];
  const written = new Map<string, number>();
  for (const j of jobs) {
    const st = statusOf.get(j.input_path);
    if (st === undefined || st === "error" || st === "skipped" || st === "cancelled") continue;
    if (st === "done") {
      if (!batchRunning) continue;
      written.set(j.input_path, 1);
    } else if (st === "encoding") {
      const pct = runningPercent !== null && Number.isFinite(runningPercent) ? runningPercent : 0;
      written.set(j.input_path, Math.min(1, Math.max(0, pct / 100)));
    }
    out.push(j);
  }
  return { jobs: out, written };
}

export type LiveDiskTone = "ok" | "warn" | "err";

export interface LiveDiskVolume {
  /** « D: ». */
  name: string;
  /** « 41 Go libres sur 931 Go » (sans le total s'il est illisible). */
  text: string;
  /** Part occupée du disque, 0–100 ; `null` = capacité illisible (pas de barre). */
  usedPct: number | null;
  tone: LiveDiskTone;
}

export interface LiveDiskView {
  /** Un élément par disque écrit. */
  volumes: LiveDiskVolume[];
  /** Une ligne par disque : dossier, espace libre, espace encore nécessaire. */
  title: string;
  tone: LiveDiskTone;
  /** Alerte à afficher sous les cartes (disque juste ou insuffisant) ; `null` = rien à signaler. */
  alert: { title: string; detail: string } | null;
}

/** Vue de l'espace libre ; `null` = rapport indisponible ou sans disque lisible (la ligne affiche « — »). */
export function liveDiskView(report: DiskCheckReport | null): LiveDiskView | null {
  const vols = (report?.volumes ?? []).filter((v) => v.free_bytes !== null);
  if (!report || vols.length === 0) return null;
  const volumes = vols.map((v): LiveDiskVolume => {
    const free = v.free_bytes!;
    const total = v.total_bytes || null;
    return {
      name: v.volume,
      text: `${formatBytes(free)} libres${total ? ` sur ${formatBytes(total)}` : ""}`,
      usedPct: total ? Math.min(100, Math.max(0, (1 - free / total) * 100)) : null,
      tone: v.level === "insufficient" ? "err" : v.level === "tight" ? "warn" : "ok",
    };
  });
  const title = vols
    .map((v) => `${v.volume} (${v.dir}) : ${formatBytes(v.free_bytes!)} libres, ≈ ${formatBytes(v.expected_bytes)} encore à écrire (jusqu'à ${formatBytes(v.worst_bytes)})`)
    .join("\n");
  const short = vols.filter((v) => v.level === "insufficient").map((v) => v.volume);
  const tight = vols.filter((v) => v.level === "tight").map((v) => v.volume);
  const list = (xs: string[]) => xs.join(", ");
  if (short.length) {
    return { volumes, title, tone: "err", alert: { title: `L'espace risque de manquer sur ${list(short)} avant la fin du lot.`, detail: "Libérez de la place ou mettez le lot en pause." } };
  }
  if (tight.length) {
    return { volumes, title, tone: "warn", alert: { title: `Espace juste sur ${list(tight)}.`, detail: "Le lot passe en moyenne, mais pas dans le pire des cas." } };
  }
  return { volumes, title, tone: "ok", alert: null };
}
