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

/** Texte brut copié : une commande par ligne (une seule en mono). */
export function commandsToPlainText(entries: readonly CommandEntry[]): string {
  return usableCommands(entries).map((e) => e.command).join("\n");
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
 * commande par fichier précédée d'un REM avec le nom source, `pause` final.
 * Pas de BOM : il casserait la première ligne (`@echo off`) sous cmd.
 */
export function exportAsBat(entries: readonly CommandEntry[]): string {
  const lines: string[] = ["@echo off", "chcp 65001 >nul", ""];
  for (const e of usableCommands(entries)) {
    lines.push(remLine(e.file));
    lines.push(escapeForBat(e.command));
    lines.push("");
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
