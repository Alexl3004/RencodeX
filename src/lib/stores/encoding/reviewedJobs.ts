// reviewedJobs.ts — derniers jobs validés à la revue, pour relancer un fichier annulé sans la rouvrir (ALE-161).
//
// Un fichier annulé repart directement si rien n'a changé : mêmes réglages qu'à la validation, et aucun point d'attention
// au contrôle refait maintenant. Il repart avec le job VALIDÉ, donc avec les choix « ce lot seulement » de la revue
// (dossier, sort de l'original, vérification). Au moindre doute, `find` rend `null` : la revue s'ouvre. Pur.

import type { EncodeJob } from "../types";
import type { StartExtras } from "./startRecapFlow";

/** Empreinte d'un job sans son identifiant, qui change à chaque lancement. */
const keyOf = (j: EncodeJob): string => JSON.stringify({ ...j, job_id: "" });
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class ReviewedJobs {
  private seen = new Map<string, { key: string; job: EncodeJob; policy: string }>();
  private extras: StartExtras = {};

  /** `asked` : jobs d'après les réglages au moment de la validation ; `approved` : les mêmes, choix de la revue compris. */
  remember(asked: readonly EncodeJob[], approved: readonly EncodeJob[], policy: string, extras: StartExtras): void {
    const keys = new Map(asked.map((j) => [j.input_path, keyOf(j)]));
    this.seen = new Map(approved.flatMap((j) => {
      const key = keys.get(j.input_path);
      return key ? [[j.input_path, { key, job: copy(j), policy }] as const] : [];
    }));
    this.extras = extras;
  }

  /** Jobs validés correspondant à ceux-ci (identifiants du nouveau lot), ou `null` si l'un d'eux est nouveau ou modifié. */
  find(jobs: readonly EncodeJob[], policy: string): { jobs: EncodeJob[]; extras: StartExtras } | null {
    const out: EncodeJob[] = [];
    for (const j of jobs) {
      const s = this.seen.get(j.input_path);
      if (!s || s.policy !== policy || s.key !== keyOf(j)) return null;
      out.push({ ...copy(s.job), job_id: j.job_id });
    }
    return out.length > 0 ? { jobs: out, extras: this.extras } : null;
  }
}
