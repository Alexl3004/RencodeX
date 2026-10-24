// commandModel.ts — logique pure de l'onglet « Commande » de l'inspecteur (lot B1).
//
// L'API réelle est ASYNCHRONE : `encoder.previewFfmpegCommand(file)` appelle la commande Tauri
// `preview_ffmpeg_command` et renvoie { command, multiline, warning }. Le modèle reste pur : la
// fonction d'aperçu est injectée (`PreviewFn`), les tests passent un faux.
//
// Aucune nouvelle commande backend. L'export .bat est du texte pur ; l'écriture sur disque est
// dans batExport.ts (dialogue Tauri existant).

import type { AppFile } from "$lib/stores/types";

export interface CommandPreview {
  /** Ligne unique, collable telle quelle. */
  command: string;
  /** Une option par ligne (affichage). */
  multiline: string;
  warning: string | null;
}

export type PreviewFn = (file: AppFile) => Promise<CommandPreview>;

export interface CommandEntry {
  path: string;
  /** Nom du fichier source (titre au-dessus de la commande en multi). */
  file: string;
  command: string;
  multiline: string;
  warning: string | null;
  /** Message d'échec de la génération pour CE fichier (les autres restent exploitables). */
  error: string | null;
}

/** Commande d'un fichier. Ne rejette jamais : l'échec est porté par `error`. */
export async function buildFfmpegCommand(file: AppFile, preview: PreviewFn): Promise<CommandEntry> {
  try {
    const res = await preview(file);
    return {
      path: file.path,
      file: file.filename,
      command: res.command,
      multiline: res.multiline,
      warning: res.warning ?? null,
      error: null,
    };
  } catch (e) {
    return {
      path: file.path,
      file: file.filename,
      command: "",
      multiline: "",
      warning: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Commandes de tous les fichiers, dans l'ordre reçu. */
export function commandsToBatch(files: readonly AppFile[], preview: PreviewFn): Promise<CommandEntry[]> {
  return Promise.all(files.map((f) => buildFfmpegCommand(f, preview)));
}

/** Entrées exploitables (commande non vide, pas d'erreur). */
export function usableCommands(entries: readonly CommandEntry[]): CommandEntry[] {
  return entries.filter((e) => !e.error && e.command);
}

/** Un fichier en erreur : « # nom — erreur » (copie) / « REM nom — erreur » (.bat). */
const errorMark = (e: CommandEntry) => `${e.file} — erreur`;

/**
 * Texte brut copié. Mono : la commande seule, sur une ligne. Multi : un bloc par fichier,
 * « # nom » puis la commande, séparés par une ligne vide ; un fichier en erreur est remplacé par
 * « # nom — erreur » (sa commande n'existe pas).
 */
export function commandsToPlainText(entries: readonly CommandEntry[]): string {
  if (entries.length <= 1) return usableCommands(entries).map((e) => e.command).join("\n");
  const comment = (text: string) => `# ${text.replace(/[\r\n]+/g, " ")}`;
  return entries
    .filter((e) => e.error || e.command)
    .map((e) => (e.error ? comment(errorMark(e)) : `${comment(e.file)}\n${e.command}`))
    .join("\n\n");
}

// ── Export .bat ──────────────────────────────────────────────────────────────

/**
 * Échappe UNE ligne de commande pour cmd.exe (fichier .bat).
 *  - `%` → `%%` partout (sinon `%PATH%` ou `%1` seraient développés) ;
 *  - hors guillemets, `^ & | < > ( )` sont précédés de `^` ;
 *  - cmd bascule son état « entre guillemets » à CHAQUE `"`, y compris un `\"` (cmd ne connaît pas
 *    l'antislash) : le suivi d'état fait de même.
 * `quote_arg` (Rust) met déjà entre guillemets tout argument contenant `& | < > ( )` : en pratique
 * seul `^` nu et `%` demandent un traitement.
 * Limite connue : `!` n'est pas touché (sans effet tant que l'expansion retardée est désactivée,
 * ce qui est le défaut de cmd et de ce .bat).
 */
export function escapeForBat(line: string): string {
  let inQuotes = false;
  let out = "";
  for (const ch of line) {
    if (ch === '"') {
      inQuotes = !inQuotes;
      out += ch;
    } else if (ch === "%") {
      out += "%%";
    } else if (!inQuotes && "^&|<>()".includes(ch)) {
      out += `^${ch}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Une ligne de commentaire `REM` sûre : sans retour à la ligne, `%` doublé. */
function remLine(text: string): string {
  return `REM ${text.replace(/[\r\n]+/g, " ").replace(/%/g, "%%")}`;
}

/**
 * Contenu d'un .bat : UTF-8 (`chcp 65001`, pour les noms accentués), fins de ligne CRLF, une
 * commande par fichier précédée d'un REM avec le nom source (« REM nom — erreur » à la place de la
 * commande d'un fichier dont la génération a échoué), `pause` final.
 * Pas de BOM : il casserait la première ligne (`@echo off`) sous cmd.
 */
export function exportAsBat(entries: readonly CommandEntry[]): string {
  const lines: string[] = ["@echo off", "chcp 65001 >nul", ""];
  for (const e of entries) {
    if (e.error) {
      // Pas de commande pour ce fichier : trace dans le script plutôt qu'un silence.
      lines.push(remLine(errorMark(e)), "");
    } else if (e.command) {
      lines.push(remLine(e.file), escapeForBat(e.command), "");
    }
  }
  lines.push("pause", "");
  return lines.join("\r\n");
}

/** Nom proposé au dialogue « Enregistrer » : celui du fichier en mono, sinon un nom générique. */
export function batFilename(entries: readonly CommandEntry[]): string {
  if (entries.length === 1) {
    const base = entries[0].file.replace(/\.[^./\\]+$/, "").replace(/[<>:"/\\|?*]+/g, "_").trim();
    return `${base || "commande"}.bat`;
  }
  return "rencodex-commandes.bat";
}

// ── Sections lisibles (affichage repliable) ──────────────────────────────────

export type CommandSectionId = "input" | "map" | "video" | "audio" | "subs" | "meta" | "output";

export interface CommandSection {
  id: CommandSectionId;
  label: string;
  /** Lignes d'options (une option + sa valeur par ligne), dans l'ordre d'origine. */
  lines: string[];
}

const SECTION_LABELS: Record<CommandSectionId, string> = {
  input: "Entrée",
  map: "Mappage des pistes",
  video: "Vidéo",
  audio: "Audio",
  subs: "Sous-titres",
  meta: "Métadonnées et chapitres",
  output: "Sortie",
};
const SECTION_ORDER: CommandSectionId[] = ["input", "map", "video", "audio", "subs", "meta", "output"];

/** Titres des 7 familles, dans l'ordre d'affichage : le fantôme (aucune cible) les reprend tels quels. */
export const COMMAND_SECTION_TITLES: readonly string[] = SECTION_ORDER.map((id) => SECTION_LABELS[id]);

/** Section d'une option ffmpeg (`-c:v`, `-b:a`…) d'après son nom. */
export function optionSection(option: string): CommandSectionId {
  const o = option.toLowerCase();
  if (/^-(map_metadata|map_chapters|metadata(:|$)|disposition(:|$)|id3v2_version)/.test(o)) return "meta";
  if (/^-map(:|$)/.test(o)) return "map";
  if (/^-(i|y|n|hide_banner|loglevel|stats|progress|nostdin|hwaccel\w*|ss|t|to|analyzeduration|probesize|ffmpeg)$/.test(o)) return "input";
  if (/:s(:|$)|^-sn$/.test(o)) return "subs";
  if (/:a(:|$)|^-(ac|ar|af|an)$/.test(o)) return "audio";
  if (/:v(:|$)|^-(crf|preset|vf|pix_fmt|tune|profile|level|r|g|maxrate|bufsize|x26\dparams|x26\d-params|vsync|fps_mode|vn|color\w*)$/.test(o)) return "video";
  return "output";
}

/**
 * Découpe la commande « une option par ligne » en sections nommées, dans un ordre fixe
 * (entrée → mappage → vidéo → audio → sous-titres → métadonnées → sortie). La première ligne
 * (le programme) rejoint « Entrée ». Sections vides omises. Texte vide → [].
 */
export function commandSections(multiline: string): CommandSection[] {
  const lines = multiline.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "");
  if (lines.length === 0) return [];
  const buckets = new Map<CommandSectionId, string[]>();
  lines.forEach((line, i) => {
    const token = line.trim().split(/\s+/)[0] ?? "";
    const id: CommandSectionId = i === 0 ? "input" : token.startsWith("-") ? optionSection(token) : "output";
    buckets.set(id, [...(buckets.get(id) ?? []), line.trim()]);
  });
  return SECTION_ORDER.filter((id) => buckets.has(id)).map((id) => ({ id, label: SECTION_LABELS[id], lines: buckets.get(id)! }));
}
