// liveDisk.ts — espace libre des disques écrits, pendant le lot (vue « Lot en cours », carte Bilan en direct).
// Pur : met en forme le rapport de `check_disk_space` calculé sur les fichiers pas encore terminés. Le fichier en cours y
// est compté en entier alors qu'une partie est déjà écrite : la lecture est un peu pessimiste, jamais optimiste.

import { formatBytes, type DiskCheckReport } from "#lib/stores/encoding/diskSpace";

export type LiveDiskTone = "ok" | "warn" | "err";

export interface LiveDiskView {
  /** « D: 120 Go » ou « C: 40 Go · D: 120 Go ». */
  text: string;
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
  const text = vols.map((v) => `${v.volume} ${formatBytes(v.free_bytes!)}`).join(" · ");
  const title = vols
    .map((v) => `${v.volume} (${v.dir}) : ${formatBytes(v.free_bytes!)} libres, ≈ ${formatBytes(v.expected_bytes)} encore à écrire (jusqu'à ${formatBytes(v.worst_bytes)})`)
    .join("\n");
  const short = vols.filter((v) => v.level === "insufficient").map((v) => v.volume);
  const tight = vols.filter((v) => v.level === "tight").map((v) => v.volume);
  const list = (xs: string[]) => xs.join(", ");
  if (short.length) {
    return { text, title, tone: "err", alert: { title: `L'espace risque de manquer sur ${list(short)} avant la fin du lot.`, detail: "Libérez de la place ou mettez le lot en pause." } };
  }
  if (tight.length) {
    return { text, title, tone: "warn", alert: { title: `Espace juste sur ${list(tight)}.`, detail: "Le lot passe en moyenne, mais pas dans le pire des cas." } };
  }
  return { text, title, tone: "ok", alert: null };
}
