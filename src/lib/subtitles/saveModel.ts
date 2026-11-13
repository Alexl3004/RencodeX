// saveModel.ts — modèle PUR de l'enregistrement disque d'un sous-titre calé (Phase 7) : code de langue, nom de
// sortie et collisions. Aucun accès disque : la liste des fichiers existants est fournie par l'appelant.
// Convention de nommage = celle de l'extraction (`extraction.rs`) : `<base>.<iso639-2>[.forced][.sdh].srt`,
// numérotation `nom.fre.2.srt`, `nom.fre.3.srt`… (reconnue par Plex, Jellyfin, VLC).

export type SaveOutputPath = "next-to-video" | "output-folder" | "custom";

export interface SaveOptions {
  /** Code ISO 639-1/639-2 (« fr », « fre », « fra », « fr-CA »…). Vide → « und ». */
  language: string;
  /** Titre de la piste (affiché dans le lecteur). */
  title: string;
  forced: boolean;
  sdh: boolean;
  outputPath: SaveOutputPath;
  /** Dossier choisi (`outputPath === "custom"`). */
  customDir?: string;
  /** Écraser le fichier existant (sinon numérotation). */
  overwrite: boolean;
}

export interface SavePlan {
  targetPath: string;
  /** `true` si `overwrite` est demandé et que le fichier existe. */
  willOverwrite: boolean;
  /** Numéro de la variante (`nom.fre.2.srt` → 2) quand le nom voulu était pris et que `overwrite` est faux. */
  collisionNumber?: number;
}

/** Contexte facultatif du calcul (le dossier de sortie configuré, le nom de sortie du fichier, les drapeaux). */
export interface SaveContext {
  /** Dossier de sortie configuré (`outputPath === "output-folder"`). */
  outputDir?: string;
  /** Nom de base de sortie (sans extension). Repli : nom de la vidéo. */
  outputName?: string;
  forced?: boolean;
  sdh?: boolean;
  /** Extension écrite : « srt » (défaut) ou « ass » (sous-titre stylé). */
  ext?: "srt" | "ass";
}

/** Nombre de variantes testées par `savePathCandidates` (le premier chemin libre parmi elles est retenu). */
export const SAVE_MAX_VARIANTS = 20;

// 639-1 / 639-2/T → 639-2/B (le code écrit par l'extraction et attendu par FFmpeg).
const TO_B: Record<string, string> = {
  fr: "fre", fra: "fre", en: "eng", ja: "jpn", de: "ger", deu: "ger", es: "spa", it: "ita", pt: "por",
  nl: "dut", nld: "dut", ru: "rus", zh: "chi", zho: "chi", ko: "kor", ar: "ara", pl: "pol", sv: "swe",
  tr: "tur", cs: "cze", ces: "cze", el: "gre", ell: "gre", he: "heb", hi: "hin", hu: "hun", da: "dan",
  fi: "fin", no: "nor", ro: "rum", ron: "rum", uk: "ukr", vi: "vie", th: "tha", id: "ind",
};

/**
 * Code de langue utilisé dans le nom du fichier (minuscules).
 * « fr » / « fra » / « fr-CA » → « fre » ; « ja » → « jpn » ; vide → « und » ; inconnu → tel quel (« xx »).
 * Le tag de langue du NOM DE SORTIE d'encodage (`naming/lang_tags`) est un autre concept : il n'est pas utilisé ici.
 */
export function isoToLangCode(iso: string): string {
  const base = (iso ?? "").trim().toLowerCase().split(/[-_]/)[0].replace(/[^a-z]/g, "");
  if (!base) return "und";
  return TO_B[base] ?? base;
}

/** Même règle que `sanitize_component` (extraction.rs) : caractères interdits Windows, espaces, points finaux. */
export function sanitizeComponent(s: string): string {
  const cleaned = s.replace(/[<>:"/\\|?*]/g, " ").replace(/[\u0000-\u001f]/g, " ");
  return cleaned.split(/\s+/).filter(Boolean).join(" ").replace(/^[. ]+|[. ]+$/g, "");
}

const sepOf = (p: string): string => (p.includes("\\") || /^[a-z]:/i.test(p) ? "\\" : "/");

function splitPath(p: string): { dir: string; name: string } {
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i < 0 ? { dir: "", name: p } : { dir: p.slice(0, i), name: p.slice(i + 1) };
}

const stem = (name: string): string => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
};

function joinDir(dir: string, name: string): string {
  if (!dir) return name;
  return /[\\/]$/.test(dir) ? dir + name : dir + sepOf(dir) + name;
}

/** Chemin voulu avant toute résolution de collision. */
export function desiredPath(
  videoPath: string,
  language: string,
  outputPath: SaveOutputPath,
  customDir: string | undefined,
  ctx: SaveContext = {},
): string {
  const video = splitPath(videoPath);
  let dir = video.dir;
  let base = stem(video.name);
  if (outputPath === "output-folder") {
    if (!ctx.outputDir?.trim()) throw new Error("Aucun dossier de sortie n'est configuré.");
    dir = ctx.outputDir.trim();
    base = ctx.outputName?.trim() || base;
  } else if (outputPath === "custom") {
    if (!customDir?.trim()) throw new Error("Aucun dossier n'a été choisi.");
    dir = customDir.trim();
    base = ctx.outputName?.trim() || base;
  }
  base = sanitizeComponent(base) || "subtitles";
  let name = `${base}.${isoToLangCode(language)}`;
  if (ctx.forced) name += ".forced";
  if (ctx.sdh) name += ".sdh";
  return joinDir(dir, `${name}.${ctx.ext ?? "srt"}`);
}

/** `nom.fre.srt` → `nom.fre.2.srt`. */
export function numberedPath(path: string, n: number): string {
  const { dir, name } = splitPath(path);
  const s = stem(name);
  const ext = name.slice(s.length); // « .srt »
  return joinDir(dir, `${s}.${n}${ext}`);
}

/** Chemins à tester sur le disque : le nom voulu puis ses variantes numérotées (pour `check_paths_exist`). */
export function savePathCandidates(
  videoPath: string,
  language: string,
  outputPath: SaveOutputPath,
  customDir: string | undefined,
  ctx: SaveContext = {},
): string[] {
  const base = desiredPath(videoPath, language, outputPath, customDir, ctx);
  const out = [base];
  for (let n = 2; n <= SAVE_MAX_VARIANTS; n++) out.push(numberedPath(base, n));
  return out;
}

/**
 * Plan d'enregistrement. `existingFiles` : chemins complets déjà présents (comparaison insensible à la casse).
 * - Nom libre → tel quel.
 * - Pris et `overwrite` → même chemin, `willOverwrite`.
 * - Pris et pas `overwrite` → première variante libre (`.2`, `.3`…), `collisionNumber`.
 */
export function buildSavePlan(
  videoPath: string,
  language: string,
  outputPath: SaveOutputPath,
  customDir: string | undefined,
  existingFiles: string[],
  overwrite: boolean,
  ctx: SaveContext = {},
): SavePlan {
  const taken = new Set(existingFiles.map((f) => f.toLowerCase()));
  const base = desiredPath(videoPath, language, outputPath, customDir, ctx);
  if (!taken.has(base.toLowerCase())) return { targetPath: base, willOverwrite: false };
  if (overwrite) return { targetPath: base, willOverwrite: true };
  for (let n = 2; ; n++) {
    const cand = numberedPath(base, n);
    if (!taken.has(cand.toLowerCase())) return { targetPath: cand, willOverwrite: false, collisionNumber: n };
  }
}

/** Nom de fichier d'un chemin (pour les messages). */
export const fileNameOf = (path: string): string => splitPath(path).name;
/** Dossier d'un chemin (pour « Afficher dans l'Explorateur »). */
export const dirOf = (path: string): string => splitPath(path).dir;
