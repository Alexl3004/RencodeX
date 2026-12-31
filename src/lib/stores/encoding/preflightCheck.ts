// preflightCheck.ts — collecte asynchrone des « contrôles avant encodage » (voir preflight.ts, pur).
// Ne bloque jamais : toute erreur technique donne « rien à signaler » plutôt qu'une fausse alerte.
import { invoke } from "@tauri-apps/api/core";
import { fetchDiskReport } from "./diskSpace";
import {
  buildPreflight, collisionItems, outputDirOf,
  type OutputCollisionReport, type OutputDirReport, type PreflightItem, type PreflightReport,
} from "./preflight";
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

/** État des dossiers de sortie du lot (commande `check_output_dirs`). `null` si indisponible. */
export async function fetchOutputDirs(jobs: EncodeJob[]): Promise<OutputDirReport[] | null> {
  if (jobs.length === 0) return null;
  try {
    const dirs = [...new Set(jobs.map((j) => outputDirOf(j.output_path)))];
    const r = await invoke<OutputDirReport[]>("check_output_dirs", { dirs });
    return Array.isArray(r) ? r : null;
  } catch (e) {
    console.warn("[check_output_dirs]", e);
    return null;
  }
}

export async function collectPreflight(jobs: EncodeJob[], policy: OutputExistsPolicy, queuePaths?: readonly string[]): Promise<PreflightReport | null> {
  return (await collectPreflightWithCollisions(jobs, policy, queuePaths))?.report ?? null;
}

/**
 * Comme `collectPreflight`, avec en plus `collisionsFor` : les constats de collision recalculés pour une autre politique
 * à partir des collisions déjà relevées (la revue s'en sert quand l'utilisateur change « Si la sortie existe »).
 */
export async function collectPreflightWithCollisions(
  jobs: EncodeJob[],
  policy: OutputExistsPolicy,
  queuePaths?: readonly string[],
): Promise<{ report: PreflightReport; collisionsFor: (p: OutputExistsPolicy) => PreflightItem[] } | null> {
  if (jobs.length === 0) return null;
  const [disk, collisions, outputDirs] = await Promise.all([fetchDiskReport(jobs), fetchCollisions(jobs), fetchOutputDirs(jobs)]);
  return {
    report: buildPreflight({ disk, collisions, jobs, policy, outputDirs, queuePaths }),
    collisionsFor: (p) => collisionItems(collisions, jobs, p, queuePaths),
  };
}
