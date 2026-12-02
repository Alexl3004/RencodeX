// renameOnly.ts — mode « renommage seul » : la source prend son nom de sortie, sur place, sans copie ni encodage.
// Logique pure (testable) : le plan avant / après. L'extension de la source est conservée (rien n'est remuxé).

import { baseName, dirName } from "../encoding/libraryReview";

export type RenameStatus = "ok" | "same" | "conflict" | "empty";

export interface RenameRow {
  from: string;
  to: string;
  status: RenameStatus;
}

const ext = (p: string) => baseName(p).match(/\.[^.]+$/)?.[0] ?? "";

/** Chemin cible : même dossier, nom de sortie + extension de la source. */
export function renameTarget(path: string, outputName: string): string {
  const dir = dirName(path);
  const name = `${outputName.trim()}${ext(path)}`;
  return dir ? `${dir}\\${name}` : name;
}

/**
 * Plan de renommage. `same` : déjà au bon nom (rien à faire) ; `conflict` : deux fichiers du lot visent le même nom
 * (insensible à la casse, comme Windows) ; `empty` : pas de nom de sortie. L'existence sur le disque est vérifiée
 * par le backend au moment du renommage (jamais d'écrasement).
 */
export function planRename(files: readonly { path: string; output_name: string }[]): RenameRow[] {
  const rows = files.map((f): RenameRow => {
    if (!f.output_name.trim()) return { from: f.path, to: f.path, status: "empty" };
    const to = renameTarget(f.path, f.output_name);
    return { from: f.path, to, status: to === f.path ? "same" : "ok" };
  });
  const seen = new Map<string, number>();
  for (const r of rows) {
    if (r.status !== "ok") continue;
    const k = r.to.toLowerCase();
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  // Une cible prise par un autre fichier du lot, ou par un fichier du lot qui ne bouge pas.
  const keep = new Set(rows.filter((r) => r.status !== "ok").map((r) => r.from.toLowerCase()));
  return rows.map((r) =>
    r.status === "ok" && ((seen.get(r.to.toLowerCase()) ?? 0) > 1 || keep.has(r.to.toLowerCase()))
      ? { ...r, status: "conflict" }
      : r,
  );
}
