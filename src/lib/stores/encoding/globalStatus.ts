// globalStatus.ts — état global affiché dans la barre du haut :
// « 1 en cours · 2 en attente · 3 terminés ». Logique pure, testable seule.

export type GlobalKind = "idle" | "ready" | "encoding" | "paused" | "done" | "error";

export interface GlobalStatus {
  kind: GlobalKind;
  /** Texte court affiché dans la pastille. */
  label: string;
}

interface FileLike { status: string; size_mb?: number }

export interface GlobalInput {
  files: readonly FileLike[];
  encoding: boolean;
  paused: boolean;
  extracting: boolean;
  /** Pourcentage du fichier en cours (0–100), si connu. */
  percent?: number | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function summarizeGlobalStatus(i: GlobalInput): GlobalStatus {
  let running = 0, queued = 0, ready = 0, done = 0, errors = 0;
  for (const f of i.files) {
    if (f.status === "encoding") running++;
    else if (f.status === "queued") queued++;
    else if (f.status === "ready") ready++;
    else if (f.status === "done") done++;
    else if (f.status === "error") errors++;
  }
  const errPart = errors > 0 ? plural(errors, "erreur") : null;
  const join = (parts: (string | null | false)[]) => parts.filter(Boolean).join(" · ");

  if (i.encoding) {
    const pct = i.percent != null && Number.isFinite(i.percent) ? `${Math.floor(i.percent)} %` : null;
    // Pendant l'encodage, le fichier courant peut ne pas encore être marqué « encoding » : au moins 1.
    const n = Math.max(running, 1);
    const head = i.paused ? "En pause" : `${n} en cours`;
    return {
      kind: i.paused ? "paused" : "encoding",
      label: join([head, !i.paused && pct, queued > 0 && `${queued} en attente`, errPart]),
    };
  }
  if (i.extracting) {
    return i.paused
      ? { kind: "paused", label: "Extraction en pause" }
      : { kind: "encoding", label: "Extraction des sous-titres" };
  }

  if (i.files.length === 0) return { kind: "idle", label: "Inactif" };

  if (done > 0 && done === i.files.length) {
    return { kind: "done", label: `${plural(done, "terminé")}` };
  }
  if (ready === 0 && queued === 0 && errors > 0) {
    return { kind: "error", label: join([done > 0 && plural(done, "terminé"), errPart]) };
  }
  return {
    kind: "ready",
    label: join([
      plural(ready, "prêt"),
      queued > 0 && `${queued} en attente`,
      done > 0 && plural(done, "terminé"),
      errPart,
    ]),
  };
}
