// errorExplain.ts — transforme une erreur brute (ffmpeg, système de fichiers,
// commande Tauri…) en message actionnable : ce qui a échoué, pourquoi, que faire.
// Logique pure, sans dépendance → testable seule.

export interface ExplainedError {
  /** Cause en une phrase. */
  message: string;
  /** Action suggérée (peut être absente si on ne sait pas). */
  hint?: string;
  /** Texte d'origine, conservé pour le journal. */
  raw: string;
}

interface Rule { test: RegExp; message: string; hint: string }

const RULES: Rule[] = [
  { test: /no space left|not enough space|disk full|espace insuffisant|ENOSPC/i,
    message: "Espace disque insuffisant.",
    hint: "Libérez de la place sur le disque de sortie ou choisissez un autre dossier de sortie." },
  { test: /permission denied|access is denied|accès refusé|EACCES|EPERM|os error 5\b/i,
    message: "Accès refusé au fichier ou au dossier.",
    hint: "Vérifiez les droits d'écriture du dossier de sortie, et que le fichier n'est pas ouvert dans un autre programme." },
  { test: /no such file|not found.*(file|path)|cannot find the (file|path)|introuvable|ENOENT|os error 2\b/i,
    message: "Fichier ou dossier introuvable.",
    hint: "Le fichier a peut-être été déplacé, renommé ou supprimé. Retirez-le de la liste et ajoutez-le à nouveau." },
  { test: /ffmpeg.*(not found|introuvable|not recognized)|ffprobe.*(not found|introuvable)/i,
    message: "FFmpeg est introuvable.",
    hint: "Vérifiez le chemin de FFmpeg dans les paramètres ou réinstallez l'application." },
  { test: /moov atom not found|invalid data found|could not find codec parameters|end of file|corrupt|truncated/i,
    message: "Le fichier source semble corrompu ou incomplet.",
    hint: "Essayez de le lire dans un lecteur vidéo. S'il est tronqué, retéléchargez-le ou ignorez-le." },
  { test: /unknown encoder|encoder.*not found|unknown decoder|unsupported codec|codec not currently supported/i,
    message: "L'encodeur ou le codec demandé n'est pas disponible dans cette version de FFmpeg.",
    hint: "Choisissez un autre codec dans le profil, ou utilisez une version de FFmpeg qui l'inclut." },
  { test: /cuda|nvenc|qsv|amf|vaapi|hardware|gpu|device.*(not|failed)/i,
    message: "L'accélération matérielle (GPU) a échoué.",
    hint: "Mettez à jour le pilote graphique, ou passez le profil en encodage logiciel (CPU)." },
  { test: /already exists|existe déjà|EEXIST/i,
    message: "Un fichier du même nom existe déjà en sortie.",
    hint: "Renommez le fichier de sortie ou choisissez un autre dossier." },
  { test: /subtitle|sous-titre|stream.*not found|no (audio|subtitle) stream/i,
    message: "La piste demandée est absente du fichier.",
    hint: "Vérifiez la sélection des pistes audio et sous-titres pour ce fichier." },
  { test: /timed? ?out|timeout|délai/i,
    message: "L'opération a pris trop de temps.",
    hint: "Réessayez. Si le fichier est sur un disque réseau, copiez-le d'abord en local." },
  { test: /network|connection|ECONN|dns|offline|réseau/i,
    message: "Problème de connexion réseau.",
    hint: "Vérifiez votre connexion internet, puis réessayez." },
];

/** Texte lisible quelle que soit la forme de l'erreur (Error, string, objet Tauri…). */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e.trim();
  if (e instanceof Error) return e.message.trim();
  if (e && typeof e === "object") {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string") return m.trim();
    try { return JSON.stringify(e); } catch { /* ignore */ }
  }
  return String(e ?? "").trim();
}

export function explainError(e: unknown): ExplainedError {
  const raw = errorText(e);
  const rule = RULES.find((r) => r.test.test(raw));
  if (rule) return { message: rule.message, hint: rule.hint, raw };
  // Cause inconnue : on garde le texte d'origine (tronqué) plutôt que d'inventer.
  const short = raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
  return { message: short || "Erreur inconnue.", raw };
}

/** Message de toast sur 1–2 lignes : cause, puis « → action ». */
export function formatExplained(x: ExplainedError): string {
  return x.hint ? `${x.message}\n→ ${x.hint}` : x.message;
}
