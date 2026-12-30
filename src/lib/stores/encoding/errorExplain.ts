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
  // Option FFmpeg refusée : paramètre du profil inconnu de cette version.
  { test: /unrecognized option|unknown option|option not found|error setting option|error parsing (global )?options/i,
    message: "Une option FFmpeg n'est pas reconnue.",
    hint: "Un paramètre du profil n'existe pas dans cette version de FFmpeg. Mettez FFmpeg à jour, ou simplifiez les réglages avancés du profil." },
  { test: /moov atom not found|invalid data found|could not find codec parameters|end of file|corrupt|truncated/i,
    message: "Le fichier source semble corrompu ou incomplet.",
    hint: "Essayez de le lire dans un lecteur vidéo. S'il est tronqué, retéléchargez-le ou ignorez-le." },
  // Sous-titres incompatibles avec le conteneur (ex. PGS/ASS dans un MP4).
  { test: /subtitle encoding currently only possible|could not find tag for codec (subrip|srt|ass|ssa|webvtt|mov_text|text|\w*subtitle\w*)|(subtitle|subrip|webvtt|mov_text|hdmv_pgs|dvd_subtitle|dvb_subtitle)[^\n]*(not (currently )?supported|incompatible)/i,
    message: "Un format de sous-titres est incompatible avec le conteneur de sortie.",
    hint: "Le MP4 n'accepte que les sous-titres texte (mov_text). Passez la sortie en MKV, ou convertissez/retirez les sous-titres image (PGS, VobSub) dans Encodage › Préréglages d'encodage › Sous-titres." },
  { test: /unknown encoder|encoder.*not found|unknown decoder|unsupported codec|codec not currently supported/i,
    message: "L'encodeur ou le codec demandé n'est pas disponible dans cette version de FFmpeg.",
    hint: "Choisissez un autre codec dans le profil, ou utilisez une version de FFmpeg qui l'inclut." },
  // Options que la carte ne gère pas. Avant les règles H.264 / main10, qui lisent aussi « not supported ».
  { test: /temporal aq not supported/i,
    message: "Votre carte graphique ne gère pas l'AQ temporelle.",
    hint: "Désactivez « AQ temporelle » dans le préréglage, ou choisissez « Équilibré »." },
  // H.264 NVENC : profil 8 bits uniquement (High 4:2:0). Les erreurs de profil / format de pixel y sont propres.
  { test: /h264_nvenc[^\n]*(10.?bit|p010|main10|profile|pix(el)?[ _]?fmt|not supported)|(10.?bit|p010|main10)[^\n]*h264_nvenc/i,
    message: "L'encodeur H.264 (h264_nvenc) refuse ce format vidéo.",
    hint: "NVENC H.264 n'encode qu'en 8 bits (High 4:2:0). Repassez le codec sur H.265 dans le préréglage pour une sortie 10 bits / HDR, ou testez h264_nvenc dans Paramètres › FFmpeg." },
  // NVENC : mêmes causes et mêmes conseils que le test d'encodeur (diagnose, src-tauri/src/commands/encoder_test.rs).
  { test: /cannot load nvcuda|could not dynamically load cuda|no nvenc capable devices/i,
    message: "Aucun GPU NVIDIA compatible NVENC n'a été trouvé, ou le pilote NVIDIA est absent.",
    hint: "Installez ou mettez à jour le pilote NVIDIA. RenCodeX encode uniquement avec NVENC : il faut une carte graphique NVIDIA." },
  { test: /driver does not support the required nvenc api version|minimum required nvidia driver/i,
    message: "Le pilote NVIDIA est trop ancien pour cette version de FFmpeg.",
    hint: "Mettez à jour le pilote NVIDIA (NVIDIA App ou nvidia.com), puis réessayez." },
  // Avant « Mémoire insuffisante » : ici, c'est la mémoire VIDÉO ou le nombre de sessions NVENC.
  { test: /openencodesessionex failed|incompatible client key/i,
    message: "Le GPU refuse d'ouvrir une session d'encodage.",
    hint: "Trop de sessions NVENC ouvertes ou mémoire vidéo saturée : fermez les autres applications qui encodent ou enregistrent (OBS, ShadowPlay, autre encodeur), puis réessayez." },
  { test: /hevc_nvenc[^\n]*main10|main10[^\n]*(profile|not supported)/i,
    message: "Ce GPU ne gère pas l'encodage HEVC 10 bits (main10).",
    hint: "Il faut une carte NVIDIA plus récente pour le 10 bits, ou passez le codec du préréglage en H.264 (8 bits)." },
  { test: /_nvenc[^\n]*(not supported|no capable devices found)/i,
    message: "Votre carte graphique ne gère pas un des réglages de ce préréglage.",
    hint: "Choisissez « Équilibré », ou désactivez les options avancées du préréglage (AQ, multipass)." },
  { test: /cuda|nvenc|hardware|gpu|device.*(not|failed)/i,
    message: "L'encodeur NVENC (GPU) a échoué.",
    hint: "Mettez à jour le pilote NVIDIA, puis testez l'encodeur dans Paramètres › FFmpeg pour connaître la cause exacte." },
  { test: /cannot allocate memory|out of memory|ENOMEM|memory allocation|insufficient memory/i,
    message: "Mémoire insuffisante.",
    hint: "Fermez les autres applications, ou allégez le profil (moins de références/lookahead, résolution plus basse), puis réessayez." },
  // « Invalid argument » côté sortie : nom/chemin refusé ou paramètres incompatibles.
  { test: /(output|encoder|header|filter)[^\n]*invalid argument|invalid argument[^\n]*output|could not write header|error initializing output stream/i,
    message: "FFmpeg refuse la sortie (argument invalide).",
    hint: "Vérifiez le nom et le chemin de sortie (caractères interdits : \\ / : * ? \" < > |, chemin trop long) et la compatibilité des réglages avec le conteneur." },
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

/** Message sur 1–2 lignes : cause, puis « → action ». */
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

/** Réglage refusé par la carte : la cause est ici, les erreurs qui suivent n'en sont que la conséquence. */
const NVENC_REFUSAL = /_nvenc @[^\]]*\].*(not supported|no capable devices found)/i;
/** Sous-titres refusés par le conteneur : même chose, suivi de « Terminating thread… (Invalid argument) » sans rapport. */
const SUBTITLE_REFUSAL = /could not find tag for codec \w+ in stream|subtitle encoding currently only possible/i;

/**
 * Extrait de la sortie stderr FFmpeg la ligne la plus parlante : un réglage
 * refusé par la carte ou le conteneur (le premier), sinon la dernière qui ressemble à une erreur, sinon la dernière ligne utile. Chaîne vide si
 * rien d'exploitable.
 */
export function summarizeFfmpegError(raw: string, max = 160): string {
  const lines = raw
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !FFMPEG_NOISE.test(l));
  if (lines.length === 0) return "";
  let line = lines.find((l) => NVENC_REFUSAL.test(l) || SUBTITLE_REFUSAL.test(l)) ?? [...lines].reverse().find((l) => FFMPEG_SIGNAL.test(l)) ?? lines[lines.length - 1];
  line = line.replace(/\s*@\s*0x[0-9a-f]+/gi, "").replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export interface FailureSummary {
  /** Texte court pour la ligne du tableau. */
  short: string;
  /** Texte complet pour l'infobulle (cause, ligne FFmpeg, action suggérée). */
  detail: string;
}

/** Message de l'app (pas de FFmpeg, non lancé) : dossier de sortie refusé avant l'encodage (`output_dir.rs`). */
const OUTPUT_DIR_MESSAGE = /^Dossier de sortie « /;

/** Même chose pour un nom de sortie refusé. */
const OUTPUT_NAME_MESSAGE = /^Nom de sortie « /;

/** Résumé d'un échec d'encodage à partir du stderr FFmpeg (ou d'un message d'app). */
export function summarizeFailure(raw?: string | null): FailureSummary {
  const text = (raw ?? "").trim();
  if (OUTPUT_DIR_MESSAGE.test(text)) {
    return {
      short: "Dossier de sortie inutilisable",
      detail: `${text}\n→ Choisissez un autre dossier de sortie (« Changer… » dans la revue avant encodage).`,
    };
  }
  if (OUTPUT_NAME_MESSAGE.test(text)) {
    return { short: "Nom de sortie impossible", detail: `${text}\n→ Corrigez le nom dans la fiche du fichier, puis réessayez.` };
  }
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

// ─── Ligne de journal d'un échec ─────────────────────────────────────────────

export interface FailureLog {
  /** Ligne courte pour le journal : `✗ nom — échec : <dernière erreur FFmpeg>`. */
  msg: string;
  /** stderr FFmpeg complet, à replier sous la ligne (absent si rien n'a été capturé). */
  detail?: string;
}

/**
 * Journal d'un échec d'encodage : une ligne lisible, et le stderr complet à part
 * (au lieu de recopier toute la bannière FFmpeg dans la ligne).
 */
export function formatFailureLog(name: string, raw?: string | null): FailureLog {
  const full = (raw ?? "").replace(/\r\n?/g, "\n").trim();
  const line = summarizeFfmpegError(full);
  return {
    msg: `✗ ${name} — échec${line ? ` : ${line}` : ""}`,
    detail: full || undefined,
  };
}