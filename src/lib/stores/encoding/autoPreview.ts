// autoPreview.ts — aperçu de l'attribution automatique sur les fichiers chargés (Préréglages › Attribution automatique).
// Pur : mêmes règles que `pickAutoPreset` (première règle active qui correspond et dont le préréglage existe), plus
// l'index de la règle gagnante pour l'afficher. Un préréglage choisi à la main n'est jamais remplacé.
import type { EncodePreset, StreamInfo } from "#lib/stores/types";
import type { ProfileKey } from "./contentProfiles";
import { ruleMatches, sourceInfo, type AutoPresetRule } from "./autoPreset";

export interface PreviewFile {
  path: string;
  filename: string;
  streams: readonly StreamInfo[];
  preset_id?: string | null;
  preset_auto?: boolean;
}

export type AssignOutcome =
  | { kind: "manual"; presetId: string }
  | { kind: "rule"; ruleIndex: number; presetId: string }
  | { kind: "fallback" };

export interface AssignPreview {
  path: string;
  filename: string;
  outcome: AssignOutcome;
}

/** Ce que chaque fichier recevrait avec ces règles (`rulesOn` = false : tout le monde suit le préréglage global). */
export function previewAssignments(
  files: readonly PreviewFile[],
  rules: readonly AutoPresetRule[],
  presets: readonly Pick<EncodePreset, "id">[],
  keyOf: (f: PreviewFile) => ProfileKey | null,
  rulesOn: boolean,
): AssignPreview[] {
  const known = new Set(presets.map((p) => p.id));
  return files.map((f) => {
    if (f.preset_id && !f.preset_auto) return { path: f.path, filename: f.filename, outcome: { kind: "manual", presetId: f.preset_id } };
    if (!rulesOn) return { path: f.path, filename: f.filename, outcome: { kind: "fallback" } };
    const info = sourceInfo(f.streams, keyOf(f));
    const i = rules.findIndex((r) => r.enabled && known.has(r.presetId) && ruleMatches(r, info));
    return { path: f.path, filename: f.filename, outcome: i >= 0 ? { kind: "rule", ruleIndex: i, presetId: rules[i].presetId } : { kind: "fallback" } };
  });
}
