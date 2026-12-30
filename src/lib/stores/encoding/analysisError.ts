// analysisError.ts — fichier que l'app n'a pas pu lire à l'ajout (échec de `analyze_file`) : cause en langage clair et
// marche à suivre. À ne pas confondre avec un échec d'ENCODAGE (`error_msg`, voir errorExplain) : ici rien n'a été
// lancé, le fichier n'a donc ni pistes ni sortie, et c'est l'analyse qu'on peut réessayer.
import type { AppFile } from "#lib/stores/types";
import { errorText, summarizeFailure, type FailureSummary } from "./errorExplain";

type FailedFile = Pick<AppFile, "status" | "error_msg" | "analysis_error">;

export interface AnalysisProblem {
  /** Ce qui empêche la lecture, en une phrase. */
  message: string;
  /** Quoi faire. */
  hint: string;
  /** Message d'origine de l'outil d'analyse ; vide s'il est inconnu (ancienne session). */
  raw: string;
}

const DEFAULT_HINT = "Essayez de l'ouvrir dans un lecteur vidéo. Si elle ne s'ouvre pas, téléchargez-la ou copiez-la à nouveau.";

const RULES: { test: RegExp; message: string; hint: string }[] = [
  { test: /^ffprobe error/i,
    message: "L'outil d'analyse (ffprobe) n'a pas pu démarrer.",
    hint: "Vérifiez l'emplacement de FFmpeg dans Paramètres › FFmpeg, puis réessayez." },
  { test: /permission denied|access is denied|accès refusé|being used by another process|os error (5|32)\b/i,
    message: "Windows refuse l'accès à cette vidéo.",
    hint: "Elle est peut-être ouverte dans un autre programme, ou encore en cours de téléchargement. Attendez ou fermez ce programme, puis réessayez." },
  { test: /no such file|cannot find the (file|path)|introuvable|os error [23]\b/i,
    message: "Ce fichier est introuvable.",
    hint: "Il a été déplacé, renommé ou supprimé, ou son disque est débranché." },
  { test: /moov atom not found|end of file|truncated/i,
    message: "Cette vidéo est incomplète.",
    hint: "Son enregistrement ou son téléchargement a sans doute été interrompu. Récupérez-la à nouveau." },
  { test: /invalid data found|aucun flux|corrupt|could not find codec/i,
    message: "Cette vidéo est abîmée, ou ce fichier n'en est pas une.",
    hint: DEFAULT_HINT },
];

/** Fichier introuvable : rien à dire de son contenu. */
const MISSING = RULES[2];
/** L'app n'a fait que le lire. */
const UNTOUCHED = "RenCodeX ne l'a pas modifiée.";

/** Le fichier n'a pas pu être lu (à distinguer d'un encodage raté, qui a toujours un `error_msg`). */
export function isUnreadable(f: Pick<AppFile, "status" | "error_msg">): boolean {
  return f.status === "error" && f.error_msg === undefined;
}

/**
 * Cause d'un échec d'analyse. Le chemin du fichier, repris par ffprobe dans son message, est retiré avant de chercher
 * la cause : un nom de dossier ne doit pas être pris pour elle.
 */
export function explainAnalysisError(raw: unknown, path = ""): AnalysisProblem {
  const text = errorText(raw ?? "");
  const cause = path ? text.split(path).join("") : text;
  const rule = RULES.find((r) => r.test.test(cause));
  const hint = rule?.hint ?? DEFAULT_HINT;
  return { message: rule?.message ?? "Cette vidéo n'a pas pu être lue.", hint: rule === MISSING ? hint : `${hint} ${UNTOUCHED}`, raw: text };
}

/** Raison courte et détail d'un fichier en erreur, quelle qu'en soit l'origine ; null hors erreur. */
export function fileFailure(f: FailedFile & Pick<AppFile, "path">): FailureSummary | null {
  if (f.status !== "error") return null;
  if (!isUnreadable(f)) return summarizeFailure(f.error_msg);
  const p = explainAnalysisError(f.analysis_error, f.path);
  return { short: p.message, detail: p.raw ? `${p.hint}\n${p.raw}` : p.hint };
}

/** « 2 fichiers illisibles ne seront pas encodés » (revue) ; vide s'il n'y en a pas. */
export function unreadableNotice(count: number): string {
  if (count <= 0) return "";
  return count > 1 ? `${count} fichiers illisibles ne seront pas encodés` : "1 fichier illisible ne sera pas encodé";
}
