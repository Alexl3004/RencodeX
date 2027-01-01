// queueHead.ts — textes de l'en-tête de la file (QueueBar) et chiffres d'une œuvre (GroupHeader, WorkSheet). Logique pure.

import type { AppFile } from "#lib/stores/types";
import type { FileEstimate } from "./outputEstimate";
import type { StatusCounts } from "./sortFilter";
import { compactSize } from "./gridModel";

const MB = 1024 * 1024;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export interface QueueHeadInput {
  counts: StatusCounts;
  /** Fichiers encore en analyse. */
  analysing: number;
  /** Poids de toute la liste (Mo). */
  totalMb: number;
  /** Fichiers prêts : octets d'aujourd'hui et octets attendus (`null` = pas d'estimation). */
  estimate: { source_bytes: number; expected_bytes: number | null } | null;
  /** « ≈ 2 h 40 », ou null. */
  timeLabel: string | null;
}

export interface QueueHead {
  title: string;
  detail: string;
  tone: "neutral" | "success" | "warning" | "danger" | "accent";
}

/** Titre, précision et couleur d'état : ce qui est prêt, ce que le lot fera gagner, ce qui demande un regard. */
export function queueHead({ counts: c, analysing, totalMb, estimate, timeLabel }: QueueHeadInput): QueueHead {
  if (c.all === 0) {
    return analysing > 0
      ? { title: "Analyse des fichiers…", detail: "Ils s'afficheront dès la fin de l'analyse.", tone: "accent" }
      : { title: "La file est vide", detail: "Ajoutez des vidéos pour commencer.", tone: "neutral" };
  }
  const title = c.encoding > 0 ? "Encodage en cours"
    : c.ready > 0 ? `${plural(c.ready, "fichier prêt", "fichiers prêts")} à encoder`
    : analysing > 0 ? "Analyse des fichiers…"
    : c.done > 0 && c.done + c.check === c.all ? plural(c.all, "fichier terminé", "fichiers terminés")
    : "Aucun fichier prêt";

  const parts: string[] = [];
  const src = estimate?.source_bytes ?? 0;
  const out = estimate?.expected_bytes ?? null;
  if (src > 0 && out !== null) {
    parts.push(`${compactSize(src / MB)} → ≈ ${compactSize(out / MB)}`);
    if (src - out > 0.02 * src) parts.push(`${compactSize((src - out) / MB)} à gagner`);
  } else if (totalMb > 0) parts.push(compactSize(totalMb));
  if (timeLabel) parts.push(timeLabel.replace(/^≈\s*(?=\d)/, "environ ").replace(/^≈\s*/, ""));
  const look = [
    c.check > 0 ? `${plural(c.check, "fichier")} à vérifier` : "",
    c.error > 0 ? plural(c.error, "échec") : "",
    analysing > 0 ? `${analysing} en analyse` : "",
  ].filter(Boolean).join(", ");
  if (look) parts.push(look);

  const tone = c.error > 0 ? "danger" : c.check > 0 ? "warning" : c.encoding > 0 ? "accent" : c.ready > 0 || c.done > 0 ? "success" : "neutral";
  return { title, detail: parts.join(" · "), tone };
}

export interface WorkSizes {
  /** Poids des sources (Mo). */
  before: number;
  /** Poids après encodage (Mo) : résultat des fichiers terminés, estimation des autres ; `null` si rien n'est estimable. */
  after: number | null;
  /** Une partie du total est estimée (« ≈ »). */
  approx: boolean;
  /** « −56 % », vide sans estimation. */
  gain: string;
  secs: number;
}

/** Un fichier sans résultat ni estimation (échec, analyse) compte pour sa taille actuelle. */
export function workSizes(
  files: readonly Pick<AppFile, "status" | "size_mb" | "duration_secs" | "result">[],
  estimateOf: (i: number) => FileEstimate | null,
): WorkSizes {
  let before = 0, after = 0, secs = 0, known = false, approx = false;
  files.forEach((f, i) => {
    const mb = f.size_mb > 0 ? f.size_mb : 0;
    secs += f.duration_secs > 0 ? f.duration_secs : 0;
    if (f.status === "done" && f.result && f.result.encoded_mb > 0) {
      before += f.result.original_mb; after += f.result.encoded_mb; known = true;
      return;
    }
    before += mb;
    const e = estimateOf(i);
    if (e?.kind === "encode") { after += e.expectedMb; known = true; approx = true; }
    else after += mb;
  });
  const pct = before > 0 ? Math.round((1 - after / before) * 100) : 0;
  return { before, after: known ? after : null, approx, secs, gain: known ? `${pct >= 0 ? "−" : "+"}${Math.abs(pct)} %` : "" };
}
