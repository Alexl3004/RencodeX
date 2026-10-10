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

// ─── Résumé d'un échec FFmpeg (affiché dans la ligne du fichier) ─────────────

/** Lignes de bruit FFmpeg : progression, bannière, résumé des flux, etc. */
const FFMPEG_NOISE =
  /^(frame=|size=|video:|audio:|subtitle:|\[out#|\[in#|stream mapping|press \[q\]|ffmpeg version|built with|configuration:|lib\w+\s+\d|input #|output #|metadata:|duration:|stream #|chapters:|conversion failed|\d+\s+frames?\b)/i;
/** Lignes qui portent probablement la cause de l'échec. */
const FFMPEG_SIGNAL =
  /error|invalid|unable|cannot|can't|could not|failed|no such|not found|unknown|unsupported|permission|denied|incorrect|does not|not enough|no space|moov|corrupt|not supported|impossible|introuvable/i;

/**
 * Extrait de la sortie stderr FFmpeg la ligne la plus parlante : la dernière
 * qui ressemble à une erreur, sinon la dernière ligne utile. Chaîne vide si
 * rien d'exploitable.
 */
export function summarizeFfmpegError(raw: string, max = 160): string {
  const lines = raw
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !FFMPEG_NOISE.test(l));
  if (lines.length === 0) return "";
  let line = [...lines].reverse().find((l) => FFMPEG_SIGNAL.test(l)) ?? lines[lines.length - 1];
  line = line.replace(/\s*@\s*0x[0-9a-f]+/gi, "").replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export interface FailureSummary {
  /** Texte court pour la ligne du tableau. */
  short: string;
  /** Texte complet pour l'infobulle (cause, ligne FFmpeg, action suggérée). */
  detail: string;
}

/** Résumé d'un échec d'encodage à partir du stderr FFmpeg (ou d'un message d'app). */
export function summarizeFailure(raw?: string | null): FailureSummary {
  const line = summarizeFfmpegError(raw ?? "");
  if (!line) {
    return {
      short: "Échec de l'encodage",
      detail: "Aucun message FFmpeg n'a été capturé — voir les logs pour le détail.",
    };
  }
  const x = explainError(line);
  if (x.hint) {
    return { short: x.message, detail: `${x.message}\nFFmpeg : ${line}\n→ ${x.hint}` };
  }
  return { short: line, detail: `FFmpeg : ${line}` };
}