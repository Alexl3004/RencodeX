// fileEvents.ts — effets des événements d'encodage et des changements d'état de lot sur la
// liste de fichiers. Fonctions pures : chacune prend la liste et renvoie la nouvelle.

import type { AppFile } from "../types";
import { sizeGuardSkipReason } from "./sizeGuard";
import type { FileDonePayload } from "./batchOutcome";

/** `encode-progress` : seul le fichier actif passe « en cours », les autres restent « en file ». */
export function applyProgress(files: AppFile[], activePath: string | undefined): AppFile[] {
  return files.map((f) =>
    f.status === "queued" || f.status === "encoding"
      ? { ...f, status: f.path === activePath ? "encoding" : "queued" }
      : f,
  );
}

/** `encode-file-done` : statut, résultat, message d'erreur et raison d'ignorance du fichier. */
export function applyFileDone(
  files: AppFile[],
  targetPath: string,
  p: FileDonePayload,
  isCopy: boolean,
): AppFile[] {
  return files.map((f) => {
    if (f.path !== targetPath) return f;
    const newStatus =
      p.status === "ok"        ? "done" :
      p.status === "skipped"   ? "skipped" :
      p.status === "cancelled" ? "cancelled" :
                                 "error";
    const updated = { ...f, status: newStatus } as AppFile;
    if (p.status === "ok") {
      updated.result = p as any;
      delete updated.replaces_output;
    }
    // Garde le message FFmpeg sur la ligne (sinon il faut passer par les logs).
    // Défini même s'il est vide : c'est ce qui rend l'échec « rejouable ».
    updated.error_msg = newStatus === "error" ? String(p.error_msg ?? "") : undefined;
    // Garde-fou taille (mode « supprimer ») : la raison rend le fichier « rejouable »
    // (voir isRetryable) et s'affiche sur la ligne ; sinon pas de raison.
    updated.skip_reason =
      p.status === "skipped" && p.size_guard?.discarded
        ? sizeGuardSkipReason(p.size_guard as any)
        : undefined;
    updated.video_copy = p.status === "ok" && (isCopy || p.size_guard?.video_kept) ? true : undefined;
    return updated;
  });
}

/** `output-collision` : déjà présente → « ignoré » ; doublon dans le lot → erreur. */
export function applyOutputCollision(
  files: AppFile[],
  targetPath: string,
  onlyExists: boolean,
  message: string,
): AppFile[] {
  return files.map((f) => {
    if (f.path !== targetPath) return f;
    return onlyExists
      ? { ...f, status: "skipped" as const, error_msg: undefined, skip_reason: "Sortie déjà existante" }
      : { ...f, status: "error" as const, error_msg: message };
  });
}

/** `output-renamed` : le tableau affiche le nom réellement utilisé (sans extension). */
export function applyOutputRenamed(files: AppFile[], targetPath: string, name: string): AppFile[] {
  const stem = name.replace(/\.[^./\\]+$/, "");
  return files.map((f) => (f.path === targetPath ? { ...f, output_name: stem } : f));
}

/** Fichiers « en file » ou « en cours » → `status` (annulation, Discord). */
export function settlePending(files: AppFile[], status: "ready" | "cancelled"): AppFile[] {
  return files.map((f) => (f.status === "queued" || f.status === "encoding" ? { ...f, status } : f));
}

/** Passe en « en file » les fichiers prêts du lot. */
export function markQueued(files: AppFile[], targetPaths: Set<string>): AppFile[] {
  return files.map((f) =>
    targetPaths.has(f.path) && f.status === "ready" ? { ...f, status: "queued" } : f,
  );
}

/** Un fichier peut-il être relancé par « Réessayer » ? (échec d'encodage ou sortie déjà existante) */
export function isRetryable(f: Pick<AppFile, "status" | "error_msg" | "skip_reason">): boolean {
  return (
    (f.status === "error" && f.error_msg !== undefined) ||
    (f.status === "skipped" && f.skip_reason !== undefined)
  );
}

/** Pistes modifiables : fichier prêt, ou encodage échoué (pour corriger les pistes avant de réessayer). */
export function tracksEditable(f: Pick<AppFile, "status" | "error_msg">): boolean {
  return f.status === "ready" || (f.status === "error" && f.error_msg !== undefined);
}

/** Remet les fichiers `paths` à « ready » en effaçant erreur et raison d'ignorance. */
export function resetToReady(files: AppFile[], paths: Set<string>): AppFile[] {
  return files.map((f) =>
    paths.has(f.path)
      ? { ...f, status: "ready" as const, error_msg: undefined, skip_reason: undefined }
      : f,
  );
}

export interface SavedRetryState {
  status: AppFile["status"];
  error_msg: AppFile["error_msg"];
  skip_reason: AppFile["skip_reason"];
}

/** Rétablit l'état d'avant d'une relance non démarrée (uniquement les fichiers restés « ready »). */
export function restoreRetryState(files: AppFile[], saved: Map<string, SavedRetryState>): AppFile[] {
  return files.map((f) => {
    const prev = saved.get(f.path);
    return prev && f.status === "ready"
      ? { ...f, status: prev.status, error_msg: prev.error_msg, skip_reason: prev.skip_reason }
      : f;
  });
}

/** Prépare UN fichier déjà encodé pour un ré-encodage (CQ et/ou préréglage propres). */
export function prepareReencode(
  f: AppFile,
  opts: { crf?: number | null; presetId?: string | null },
): AppFile {
  const { result: _r, error_msg: _e, skip_reason: _s, ...rest } = f;
  const next: AppFile = { ...rest, status: "ready" };
  if (f.result?.output_path) next.replaces_output = f.result.output_path;
  if (opts.crf !== undefined && opts.crf !== null) next.crf_override = opts.crf;
  // Autre préréglage : choix manuel → le fichier sort du pilotage automatique (comme setFilePreset).
  if (opts.presetId !== undefined) {
    delete next.preset_auto;
    delete next.encode_settings;
    if (opts.presetId) next.preset_id = opts.presetId; else delete next.preset_id;
  }
  return next;
}
