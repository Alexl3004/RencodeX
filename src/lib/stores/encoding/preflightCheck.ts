// preflightCheck.ts — collecte asynchrone des « contrôles avant encodage » (voir preflight.ts, pur).
// Ne bloque jamais : toute erreur technique donne « rien à signaler » plutôt qu'une fausse alerte.
import { invoke } from "@tauri-apps/api/core";
import { fetchDiskReport } from "./diskSpace";
import { buildPreflight, type OutputCollisionReport, type PreflightReport } from "./preflight";
import type { EncodeJob, OutputExistsPolicy } from "../types";

/** Collisions de noms de sortie (commande `check_output_collisions`). `null` si indisponible. */
export async function fetchCollisions(jobs: EncodeJob[]): Promise<OutputCollisionReport[] | null> {
  if (jobs.length === 0) return null;
  try {
    const r = await invoke<OutputCollisionReport[]>("check_output_collisions", {
      jobs: jobs.map((j) => ({ job_id: j.job_id, output_path: j.output_path })),
    });
    return Array.isArray(r) ? r : null;
  } catch (e) {
    // Ancien backend sans la commande, ou erreur d'E/S : on n'affirme rien.
    console.warn("[check_output_collisions]", e);
    return null;
  }
}

export async function collectPreflight(jobs: EncodeJob[], policy: OutputExistsPolicy): Promise<PreflightReport | null> {
  if (jobs.length === 0) return null;
  const [disk, collisions] = await Promise.all([fetchDiskReport(jobs), fetchCollisions(jobs)]);
  return buildPreflight({ disk, collisions, jobs, policy });
}
