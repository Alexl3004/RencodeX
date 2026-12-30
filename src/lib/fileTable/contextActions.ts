// Actions du menu clic droit qui dépendent de l'ÉTAT du fichier (pures, sans store ni Tauri).
// Le menu affiche en tête les actions utiles à ce moment précis : relancer un fichier annulé,
// ouvrir la destination d'un fichier terminé, mettre en pause un fichier en cours, etc.
// Quand le fichier fait partie d'une sélection multiple, « Encoder / Réessayer / Ouvrir la destination »
// portent sur toute la sélection, avec le nombre de fichiers dans le libellé.
import type { AppFile } from "#lib/stores/types";
import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
import { isUnreadable } from "#lib/stores/encoding/analysisError";
import { reencodeAdvice, reencodeBlockedReason } from "#lib/stores/encoding/reencode";

export type StateActionId =
  | "encode"        // ready / annulé / passé à la main : lancer CE fichier seul
  | "retry"         // échec d'encodage ou sortie déjà existante
  | "move-first"    // en file : passer en tête
  | "pause" | "resume" | "skip-current" | "cancel-all"   // fichier en cours
  | "open-output"   // terminé : ouvrir le dossier de destination
  | "copy-output-path"
  | "report"        // terminé avec rapport de vérification
  | "reencode"      // terminé mais en défaut : rapport (bloc « Ré-encoder »)
  | "reencode-same" // terminé : relancer avec les réglages actuels (sortie remplacée au succès seulement)
  | "retry-analysis" // fichier illisible : relire le fichier
  | "error-view" | "error-copy";

export interface StateAction {
  id: StateActionId;
  label: string;
  /** Infobulle. */
  hint?: string;
  /** Raison d'indisponibilité ; absent = utilisable. */
  disabled?: string;
  danger?: boolean;
  /** Fichiers visés quand l'action porte sur la sélection multiple ; absent = le fichier seul. */
  paths?: string[];
}

/** Ce que les actions de lot lisent d'un fichier. */
export type BatchFile = Pick<AppFile, "path" | "status" | "error_msg" | "skip_reason" | "result" | "video_copy">;

export interface StateActionCtx {
  /** Un lot est en cours. */
  encoding: boolean;
  paused: boolean;
  /** Le fichier peut passer en tête de la file. */
  canMoveFirst: boolean;
  /** Fichiers de la sélection multiple (le fichier visé inclus). Moins de 2 = pas de sélection multiple. */
  batch?: readonly BatchFile[];
}

/** Actions qui savent porter sur plusieurs fichiers (les autres restent propres au fichier visé). */
export const BATCHABLE_ACTIONS: readonly StateActionId[] = ["encode", "retry", "retry-analysis", "open-output", "reencode-same"];

/** Raccourci configurable de chaque action d'état (affiché dans le menu, déclenché au clavier). */
export const STATE_ACTION_SHORTCUT: Partial<Record<StateActionId, ShortcutId>> = {
  encode: "file-encode",
  retry: "file-retry",
  "reencode-same": "file-encode",
  "open-output": "file-open-output",
};

/** Action que ce raccourci déclenche parmi celles du fichier ou de la sélection : la première possible, dans l'ordre du menu. */
export function stateActionOfShortcut(id: ShortcutId, actions: readonly StateAction[]): StateAction | null {
  return actions.find((a) => STATE_ACTION_SHORTCUT[a.id] === id && !a.disabled) ?? null;
}

const BUSY = "Indisponible pendant un encodage";

/** Le fichier peut-il être lancé seul (sans passer par « Encoder » du lot) ? */
export function canEncodeOnly(f: Pick<AppFile, "status" | "skip_reason">): boolean {
  return f.status === "ready" || f.status === "cancelled" || (f.status === "skipped" && f.skip_reason === undefined);
}

type StateFile = Pick<AppFile, "status" | "error_msg" | "skip_reason" | "result" | "video_copy">;

/** Actions du fichier seul, dans l'ordre d'affichage. */
function singleStateActions(f: StateFile, ctx: StateActionCtx): StateAction[] {
  const busy = ctx.encoding ? BUSY : undefined;
  switch (f.status) {
    case "ready":
      return [{ id: "encode", label: "Encoder ce fichier", hint: "Lance uniquement ce fichier", disabled: busy }];

    case "cancelled":
      return [{ id: "encode", label: "Relancer ce fichier", hint: "Annulé : le remet en file et le relance", disabled: busy }];

    case "queued":
      return ctx.canMoveFirst ? [{ id: "move-first", label: "Passer en tête de file" }] : [];

    case "encoding":
      return [
        ctx.paused
          ? { id: "resume", label: "Reprendre l'encodage" }
          : { id: "pause", label: "Mettre en pause" },
        {
          id: "skip-current", label: "Passer ce fichier",
          hint: "Abandonne ce fichier et passe au suivant",
          disabled: ctx.paused ? "Reprenez d'abord l'encodage" : undefined,
        },
        { id: "cancel-all", label: "Annuler l'encodage", hint: "Arrête tout le lot en cours", danger: true },
      ];

    case "done": {
      const out: StateAction[] = [];
      const path = f.result?.path;
      if (path) out.push({ id: "open-output", label: "Ouvrir le dossier de destination" });
      // Relancer un fichier terminé avec les réglages actuels : avant, seul Maj+R… ne le faisait pas (réservé aux échecs).
      out.push({
        id: "reencode-same", label: "Réencoder ce fichier",
        hint: "Relance l'encodage avec les réglages actuels ; la sortie actuelle n'est remplacée qu'en cas de succès",
        disabled: reencodeBlockedReason(f.result, ctx.encoding) ?? undefined,
      });
      if (f.result?.verify) {
        out.push({ id: "report", label: "Voir le rapport de vérification" });
        if (reencodeAdvice(f, f.result)) {
          out.push({ id: "reencode", label: "Ré-encoder avec d'autres réglages…", hint: "Ouvre le rapport : CQ plus bas / plus haut, autre préréglage" });
        }
      }
      if (path) out.push({ id: "copy-output-path", label: "Copier le chemin du fichier encodé" });
      return out;
    }

    case "error":
      // Illisible à l'ajout : aucun encodage n'a été tenté, c'est la lecture du fichier qu'on refait.
      if (isUnreadable(f)) {
        return [
          { id: "retry-analysis", label: "Réessayer l'analyse", hint: "Relit ce fichier, par exemple une fois son téléchargement terminé" },
          { id: "error-view", label: "Voir pourquoi il est illisible…" },
        ];
      }
      return [
        { id: "retry", label: "Réessayer ce fichier", hint: "Relance l'encodage de ce fichier uniquement", disabled: busy },
        { id: "error-view", label: "Voir l'erreur FFmpeg complète" },
        { id: "error-copy", label: "Copier l'erreur" },
      ];

    case "skipped":
      if (f.skip_reason !== undefined) {
        return [{
          id: "retry", label: "Réessayer ce fichier",
          hint: "Relance ce fichier (supprimez d'abord la sortie existante, ou choisissez Écraser / Numéroter dans Encodage › Sortie)",
          disabled: busy,
        }];
      }
      // Passé à la main : on peut le remettre en jeu.
      return [{ id: "encode", label: "Encoder ce fichier", hint: "Ignoré : le remet en file et le lance", disabled: busy }];

    default:
      return [];
  }
}

// ─── Sélection multiple ─────────────────────────────────────────────────────

/** Actions de lot, une par catégorie de fichiers présente dans la sélection (ordre : encoder, réessayer, ouvrir). */
export function batchStateActions(batch: readonly BatchFile[], ctx: StateActionCtx): StateAction[] {
  const busy = ctx.encoding ? BUSY : undefined;
  const alone = { ...ctx, batch: undefined };
  const having = (id: StateActionId) => batch.filter((f) => singleStateActions(f, alone).some((a) => a.id === id));
  const out: StateAction[] = [];

  const enc = having("encode");
  if (enc.length > 0) {
    const ready = enc.filter((f) => f.status === "ready").length;
    const verb = ready === enc.length ? "Encoder" : ready === 0 ? "Relancer" : "Encoder / relancer";
    out.push({
      id: "encode", label: `${verb} la sélection (${enc.length})`, disabled: busy,
      hint: "Lance uniquement ces fichiers : prêts, annulés ou passés à la main",
      paths: enc.map((f) => f.path),
    });
  }

  const retry = having("retry");
  if (retry.length > 0) {
    out.push({
      id: "retry", label: `Réessayer (${retry.length})`, disabled: busy,
      hint: "Relance l'encodage de ces fichiers uniquement",
      paths: retry.map((f) => f.path),
    });
  }

  // Sources encore là seulement ; aucune : l'action reste visible, avec la raison.
  const done = having("reencode-same");
  const again = done.filter((f) => reencodeBlockedReason(f.result, false) === null);
  if (done.length > 0) {
    out.push({
      id: "reencode-same", label: again.length > 1 ? `Réencoder les ${again.length} fichiers` : "Réencoder le fichier terminé",
      disabled: busy ?? (again.length === 0 ? reencodeBlockedReason(done[0].result, false) ?? undefined : undefined),
      hint: "Relance les fichiers terminés de la sélection ; les sorties actuelles ne sont remplacées qu'en cas de succès",
      paths: again.map((f) => f.path),
    });
  }

  const unread = having("retry-analysis");
  if (unread.length > 0) {
    out.push({
      id: "retry-analysis", label: `Réessayer l'analyse (${unread.length})`,
      hint: "Relit les fichiers illisibles de la sélection",
      paths: unread.map((f) => f.path),
    });
  }

  const opened = having("open-output");
  if (opened.length > 0) {
    out.push({
      id: "open-output", label: `Ouvrir la destination (${opened.length})`,
      hint: "Ouvre le dossier de chaque fichier encodé, une seule fois par dossier",
      paths: opened.map((f) => f.path),
    });
  }
  return out;
}

/**
 * Actions propres à l'état du fichier, dans l'ordre d'affichage. Vide = rien de spécifique.
 * Avec une sélection multiple (`ctx.batch`), les actions de lot passent en tête et remplacent
 * leurs équivalents « ce fichier » ; les autres (pause, rapport, copie…) restent celles du fichier visé.
 */
export function fileStateActions(f: StateFile, ctx: StateActionCtx): StateAction[] {
  const single = singleStateActions(f, ctx);
  if (!ctx.batch || ctx.batch.length < 2) return single;
  return [
    ...batchStateActions(ctx.batch, ctx),
    ...single.filter((a) => !BATCHABLE_ACTIONS.includes(a.id)),
  ];
}

/**
 * Fichiers visés par une action de la liste : la sélection multiple (réunion des ensembles
 * donnés) si le fichier visé en fait partie, sinon aucun lot (tableau vide = le fichier seul).
 */
export function batchOf<T extends { path: string }>(
  file: T,
  files: readonly T[],
  ...selections: ReadonlySet<string>[]
): T[] {
  const paths = new Set<string>();
  for (const sel of selections) for (const p of sel) paths.add(p);
  if (!paths.has(file.path)) return [];
  const list = files.filter((x) => paths.has(x.path));
  return list.length >= 2 ? list : [];
}

/**
 * Clic droit sur un fichier HORS de la sélection alors que des fichiers sont cochés : « Encoder la sélection (N) »
 * reste proposé (en plus des actions du fichier cliqué), pour ne pas devoir viser un fichier coché.
 * Null si le fichier fait partie de la sélection (c'est alors `batchStateActions` qui s'en charge) ou si rien n'est lançable.
 */
export function outsideSelectionEncode(
  file: Pick<BatchFile, "path">,
  files: readonly BatchFile[],
  ctx: Pick<StateActionCtx, "encoding">,
  ...selections: ReadonlySet<string>[]
): StateAction | null {
  const paths = new Set<string>();
  for (const sel of selections) for (const p of sel) paths.add(p);
  if (paths.size === 0 || paths.has(file.path)) return null;
  const list = files.filter((f) => paths.has(f.path) && canEncodeOnly(f));
  if (list.length === 0) return null;
  return {
    id: "encode", label: `Encoder la sélection (${list.length})`, disabled: ctx.encoding ? BUSY : undefined,
    hint: "Lance uniquement les fichiers cochés (sans celui-ci)",
    paths: list.map((f) => f.path),
  };
}

/** Nombre maximal de fenêtres d'explorateur ouvertes d'un coup. */
export const REVEAL_MAX_FOLDERS = 5;

/**
 * Chemins à révéler dans l'explorateur : un seul fichier par dossier de destination (même dossier =
 * une fenêtre), plafonné à `max`. `skipped` = dossiers non ouverts à cause du plafond.
 */
export function revealTargets(paths: readonly string[], max = REVEAL_MAX_FOLDERS): { targets: string[]; skipped: number } {
  const seen = new Set<string>();
  const targets: string[] = [];
  let skipped = 0;
  for (const p of paths) {
    const folder = p.replace(/[\\/][^\\/]*$/, "").replace(/\//g, "\\").toLowerCase();
    if (seen.has(folder)) continue;
    seen.add(folder);
    if (targets.length < max) targets.push(p); else skipped++;
  }
  return { targets, skipped };
}
