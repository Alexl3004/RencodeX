// ─────────────────────────────────────────────────────────────────────────────
// presetImportModel.ts — contenu de la modale « Importer un préréglage » : le préréglage du fichier, l'éventuel conflit de nom
// avec un préréglage existant, ce que donne chaque choix (nom final, réglages qui changent) et le libellé du bouton.
// Logique pure, testable (aucune dépendance Svelte / Tauri / DOM) ; la modale (PresetImportModal) ne fait que dessiner.
//
// Le résultat de chaque choix vient de `planPresetImport` (presetTransfer.ts), la même fonction que l'import réel : ce
// qui est annoncé ici est exactement ce qui sera enregistré.
// ─────────────────────────────────────────────────────────────────────────────

import type { EncodePreset } from "../types";
import { audioSummary, comparePresets, type CompareRow } from "../encoding/presetCompare";
import {
  planPresetImport, toExisting, type PresetConflict, type PresetImportPlan, type PresetImportStrategy,
} from "./presetTransfer";

export interface PresetImportInput {
  /** Presets actuels (`encoder.allEncodePresets()`), intégrés compris. */
  presets: readonly EncodePreset[];
  /** Preset lu dans le fichier. */
  incoming: EncodePreset;
  /** « Exporté le 03/09/2026 14:32 · schéma v1 », déjà formaté. */
  sourceLine?: string;
}

export interface StrategyChoice {
  id: PresetImportStrategy;
  label: string;
  /** Résultat annoncé : « Importé sous le nom « Nom (2) » » / « « Nom » sera remplacé ». */
  result: string;
  checked: boolean;
  /** Choix impossible (remplacer un préréglage intégré) : montré grisé avec sa raison dans `result`. */
  disabled: boolean;
}

export interface PresetImportModel {
  title: string;
  sourceLine: string | null;
  /** Nom du préréglage du fichier. */
  name: string;
  /** « CQ 22 · P5 · H.265 · Audio AAC 192k ». */
  summary: string;
  /** Phrase qui décrit le conflit, ou `null` s'il n'y en a pas. */
  conflictText: string | null;
  /** Choix proposés (vide sans conflit). */
  choices: StrategyChoice[];
  /** Annonce quand il n'y a aucun conflit (« Aucun conflit : ajouté sous le nom « X » »), sinon `null`. */
  noConflictText: string | null;
  /** Réglages qui diffèrent entre le préréglage remplacé (A) et celui du fichier (B) : seulement si « Remplacer » est choisi. */
  diff: { targetLabel: string; rows: CompareRow[] } | null;
  confirmLabel: string;
  cancelLabel: string;
}

const CHOICE_LABELS: Record<PresetImportStrategy, string> = {
  rename: "Conserver les deux",
  overwrite: "Remplacer le préréglage existant",
};

/** Résumé d'une ligne d'un préréglage : « CQ 22 · P5 · H.265 · Audio AAC 192k » (copie vidéo : « Vidéo copiée · … »). */
export function presetSummary(p: EncodePreset): string {
  const audio = audioSummary(p.audioCodecRules, p.audioBitrate);
  if (p.videoMode === "copy") return `Vidéo copiée · ${audio}`;
  return `CQ ${p.crf} · ${p.preset.toUpperCase()} · ${p.videoCodec === "h264" ? "H.264" : "H.265"} · ${audio}`;
}

const q = (s: string) => `« ${s} »`;

function conflictSentence(c: PresetConflict, incomingName: string): string | null {
  if (c.kind === "none") return null;
  const w = c.with;
  const kind = w.builtin ? "le préréglage intégré" : "votre préréglage";
  if (c.kind === "name") return `Un préréglage de même nom existe déjà : ${kind} ${q(w.label)}.`;
  // Même identifiant, nom différent : c'est probablement une version (renommée) du même preset.
  return w.label === incomingName
    ? `Ce préréglage est déjà présent : ${kind} ${q(w.label)}.`
    : `Ce préréglage semble déjà présent sous un autre nom : ${kind} ${q(w.label)}.`;
}

function resultText(plan: PresetImportPlan, strategy: PresetImportStrategy): string {
  if (plan.action === "overwrite") {
    return plan.renamedFrom
      ? `${q(plan.replaces!.label)} est remplacé, sous le nom ${q(plan.preset.label)} (${q(plan.renamedFrom)} est déjà pris).`
      : `${q(plan.replaces!.label)} est remplacé par le préréglage du fichier ; son identifiant est conservé.`;
  }
  if (strategy === "overwrite") return "Impossible : un préréglage intégré ne se remplace pas."; // choix grisé
  return plan.renamedFrom
    ? `Importé sous le nom ${q(plan.preset.label)} ; ${q(plan.conflict.kind === "none" ? plan.preset.label : plan.conflict.with.label)} reste inchangé.`
    : `Importé sous le nom ${q(plan.preset.label)}.`;
}

export function buildPresetImportModel(input: PresetImportInput, strategy: PresetImportStrategy): PresetImportModel {
  const existing = toExisting(input.presets);
  let n = 0;
  const previewId = () => `__preview_${n++}`; // id libre fictif : l'id final n'est pas montré
  const plans = {
    rename: planPresetImport(existing, input.incoming, "rename", previewId),
    overwrite: planPresetImport(existing, input.incoming, "overwrite", previewId),
  } satisfies Record<PresetImportStrategy, PresetImportPlan>;

  const conflict = plans.rename.conflict;
  const hasConflict = conflict.kind !== "none";
  const canOverwrite = hasConflict && plans.overwrite.action === "overwrite";
  // Un choix grisé ne peut pas rester sélectionné : on retombe sur « Conserver les deux ».
  const effective: PresetImportStrategy = strategy === "overwrite" && canOverwrite ? "overwrite" : "rename";
  const plan = plans[effective];

  const choices: StrategyChoice[] = hasConflict
    ? (["rename", "overwrite"] as const).map((id) => ({
        id,
        label: CHOICE_LABELS[id],
        result: resultText(plans[id], id),
        checked: id === effective,
        disabled: id === "overwrite" && !canOverwrite,
      }))
    : [];

  let diff: PresetImportModel["diff"] = null;
  if (effective === "overwrite" && plan.replaces) {
    const target = input.presets.find((p) => p.id === plan.replaces!.id);
    if (target) diff = { targetLabel: target.label, rows: comparePresets(target, input.incoming).filter((r) => r.diff) };
  }

  return {
    title: "Importer un préréglage",
    sourceLine: input.sourceLine ?? null,
    name: input.incoming.label,
    summary: presetSummary(input.incoming),
    conflictText: conflictSentence(conflict, input.incoming.label),
    choices,
    noConflictText: hasConflict ? null : `Aucun conflit : le préréglage sera ajouté sous le nom ${q(plan.preset.label)}.`,
    diff,
    confirmLabel: !hasConflict ? "Importer" : effective === "overwrite" ? "Remplacer" : "Importer les deux",
    cancelLabel: "Annuler",
  };
}
