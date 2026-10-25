// ─────────────────────────────────────────────────────────────────────────────
// encodingMenuModel.ts — contenu des sous-menus « Règles audio ▸ » et « Vérification ▸ » du menu « Encodage ». Logique
// pure, testable (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit l'état des réglages et reçoit les lignes
// à dessiner. Même principe que « Notifications ▸ » (settingsMenuModel.ts) : de simples bascules sur des réglages
// existants, le menu reste ouvert pour en changer plusieurs, et la dernière ligne ouvre la fenêtre complète.
//
// Règles audio : radios « Profil » (préréglages audio, + une ligne « Personnalisé » quand les règles ont été modifiées à
// la main) et radios « Débit de réencodage ». Les règles PAR CODEC restent dans la fenêtre : un tableau n'a pas sa
// place dans un menu.
// Vérification : 2 cases (vérification, volume audio), radios « Score de qualité », « Si la sortie est plus lourde »
// et « Fichier source ». Tolérances de durée, sévérité par critère et seuil de qualité restent dans la fenêtre.
// ─────────────────────────────────────────────────────────────────────────────

import type { AudioCodecRules, QualityMetric, SizeGuardMode, SourceAction } from "../types";
import { activeAudioPresetId, anyReencode } from "../encoding/audioCodecTable";
import { QUALITY_OPTIONS } from "../encoding/qualityMetric";
import { SIZE_GUARD_OPTIONS } from "../encoding/sizeGuard";
import { DEFAULT_SOURCE_MOVE_DIR, SOURCE_ACTION_OPTIONS } from "../encoding/sourceAction";
import { buildRadios, type RadioRow } from "./radioMenuModel";

/** Libellé de la ligne d'état quand les règles audio ne correspondent à aucun préréglage. */
export const CUSTOM_AUDIO_LABEL = "Personnalisé";

// ─── Règles audio ▸ ──────────────────────────────────────────────────────────

/** Débits proposés (kbps) : les mêmes que le sélecteur de la fenêtre Règles audio. */
export const AUDIO_BITRATE_CHOICES: readonly { id: string; label: string }[] =
  [128, 192, 256, 320].map((n) => ({ id: String(n), label: `${n} kbps` }));

export interface AudioPresetLite {
  id: string;
  label: string;
  rules: AudioCodecRules;
}

export interface AudioMenuInput {
  /** `encoder.allAudioPresets()` : intégrés, puis personnalisés. */
  presets: readonly AudioPresetLite[];
  /** Règles audio courantes (`encoder.audioCodecRules`). */
  rules: AudioCodecRules;
  bitrate: number;
}

export interface AudioMenuModel {
  presetHeading: string;
  /** Radios des préréglages ; aucun n'est coché si les règles sont « Personnalisé ». */
  presets: RadioRow[];
  /** « Personnalisé » (information, non cliquable) quand aucun préréglage ne correspond, sinon `null`. */
  customLine: string | null;
  bitrateHeading: string;
  /** Radios du débit ; id = nombre en texte (« 192 »). */
  bitrates: RadioRow[];
  /** Aucun codec n'est réencodé : le débit n'a aucun effet (même grisage que la fenêtre). */
  bitrateDisabled: boolean;
  manageLabel: string;
  /** Valeur à droite de « Règles audio ▸ » : préréglage actif ou « Personnalisé ». */
  value: string;
}

export function buildAudioMenu(i: AudioMenuInput): AudioMenuModel {
  const activeId = activeAudioPresetId(i.presets, i.rules);
  const active = i.presets.find((p) => p.id === activeId);
  return {
    presetHeading: "Profil",
    presets: buildRadios(i.presets.map((p) => ({ id: p.id, label: p.label })), activeId ?? ""),
    customLine: activeId === null ? CUSTOM_AUDIO_LABEL : null,
    bitrateHeading: "Débit de réencodage",
    bitrates: buildRadios(AUDIO_BITRATE_CHOICES, String(i.bitrate)),
    bitrateDisabled: !anyReencode(i.rules),
    manageLabel: "Règles audio…",
    value: active?.label ?? CUSTOM_AUDIO_LABEL,
  };
}

// ─── Vérification ▸ ──────────────────────────────────────────────────────────

export type VerifyToggleId = "verifyEnabled" | "audioCheck";

export interface VerifyMenuInput {
  enabled: boolean;
  audioCheck: boolean;
  quality: QualityMetric;
  sizeGuard: SizeGuardMode;
  sourceAction: SourceAction;
  /** Dossier de déplacement saisi dans la fenêtre (peut être vide : Rust retombe sur le défaut). */
  sourceMoveDir: string;
}

export interface VerifyMenuModel {
  toggles: { id: VerifyToggleId; label: string; checked: boolean }[];
  qualityHeading: string;
  qualityRadios: RadioRow<QualityMetric>[];
  /** Rappel du coût du calcul quand une métrique est choisie (la fenêtre l'affiche en note), sinon `null`. */
  qualityNote: string | null;
  sizeHeading: string;
  sizeRadios: RadioRow<SizeGuardMode>[];
  sourceHeading: string;
  sourceRadios: RadioRow<SourceAction>[];
  /** L'action sur la source exige la vérification : sans elle, les radios n'agissent plus (comme la fenêtre). */
  sourceDisabled: boolean;
  /** Précision sous les radios : pourquoi ils sont inactifs, ou le dossier de déplacement ; `null` sinon. */
  sourceLine: string | null;
  manageLabel: string;
  /** Valeur à droite de « Vérification ▸ ». */
  value: string;
}

export const QUALITY_SLOW_NOTE = "Calcul lent : plusieurs minutes par fichier";
export const SOURCE_NEEDS_VERIFY_LINE = "Nécessite la vérification activée";

export function buildVerifyMenu(i: VerifyMenuInput): VerifyMenuModel {
  const moveDir = i.sourceMoveDir.trim() || DEFAULT_SOURCE_MOVE_DIR;
  return {
    toggles: [
      { id: "verifyEnabled", label: "Vérifier après l'encodage", checked: i.enabled },
      { id: "audioCheck", label: "Contrôler le volume audio", checked: i.audioCheck },
    ],
    qualityHeading: "Score de qualité",
    qualityRadios: buildRadios(QUALITY_OPTIONS, i.quality),
    qualityNote: i.quality === "none" ? null : QUALITY_SLOW_NOTE,
    sizeHeading: "Sortie plus lourde que la source",
    sizeRadios: buildRadios(SIZE_GUARD_OPTIONS, i.sizeGuard),
    sourceHeading: "Fichier source (vérification OK)",
    sourceRadios: buildRadios(SOURCE_ACTION_OPTIONS, i.sourceAction),
    sourceDisabled: !i.enabled,
    sourceLine: !i.enabled ? SOURCE_NEEDS_VERIFY_LINE : i.sourceAction === "move" ? `Dossier : ${moveDir}` : null,
    manageLabel: "Vérification des encodages…",
    value: i.enabled ? "Activée" : "Désactivée",
  };
}
