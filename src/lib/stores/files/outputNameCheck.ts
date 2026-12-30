// outputNameCheck.ts — un nom de sortie est-il possible sous Windows ? Seule règle de l'interface : champ Nom, renommage
// et revue avant encodage. Même contrôle côté Rust juste avant FFmpeg (`services::output_dir::output_name_problem`).
// Sans lui, « Vacances : le retour » écrivait la vidéo dans un flux NTFS caché, et « ..\x » sortait du dossier choisi.

/** Longueur maximale d'un nom de fichier Windows, moins le « .part » du fichier en cours d'écriture. */
export const MAX_NAME = 250;
/** Longueur maximale d'un chemin complet (MAX_PATH sans le zéro final). */
export const MAX_PATH = 259;

// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\s*(\.|$)/i;

export interface NameContext {
  /** Extension ajoutée au nom, point compris (« .mkv »). */
  ext?: string;
  /** Dossier de sortie, pour la longueur du chemin complet. */
  dir?: string | null;
}

/** Pourquoi ce nom (sans extension) est impossible ; `null` = nom valide. */
export function outputNameProblem(name: string, { ext = "", dir = null }: NameContext = {}): string | null {
  if (name.trim() === "") return "Le nom est vide.";
  if (FORBIDDEN.test(name)) return 'Windows interdit ces caractères dans un nom : < > : " / \\ | ? *';
  if (!ext && /[. ]$/.test(name)) return "Un nom ne peut pas finir par un point ou une espace.";
  if (RESERVED.test(name)) return `« ${name.split(".")[0].trim()} » est un nom réservé par Windows.`;
  if ((name + ext).length > MAX_NAME) return `Nom trop long : ${(name + ext).length} caractères, ${MAX_NAME} au plus.`;
  if (dir && fullLength(name, ext, dir) > MAX_PATH) return `Chemin trop long avec ce dossier : ${fullLength(name, ext, dir)} caractères, ${MAX_PATH} au plus.`;
  return null;
}

const fullLength = (name: string, ext: string, dir: string) => dir.replace(/[\\/]+$/, "").length + 1 + name.length + ext.length;

/** Même nom rendu valide : « Vacances : le retour » → « Vacances - le retour ». Vide si rien n'est récupérable. */
export function fixOutputName(name: string, { ext = "", dir = null }: NameContext = {}): string {
  let out = name
    .replace(/^(?:\.{1,2}[\\/]+)+/, "")
    .replace(/\s*:\s*/g, " - ")
    .replace(/\s*[\\/|]\s*/g, "-")
    .replace(/"/g, "'")
    // eslint-disable-next-line no-control-regex
    .replace(/[<>?*\u0000-\u001f]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s-]+|[\s.-]+$/g, "");
  if (RESERVED.test(out)) out = out.replace(/^[a-z0-9]+/i, (m) => `${m}_`);
  const room = Math.min(MAX_NAME - ext.length, dir ? MAX_PATH - ext.length - 1 - dir.replace(/[\\/]+$/, "").length : MAX_NAME);
  if (out.length > room) out = out.slice(0, Math.max(0, room)).replace(/[\s.-]+$/, "");
  return out;
}
