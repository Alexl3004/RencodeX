// modifiedSettings.ts — « Modifiés par rapport aux valeurs par défaut » (Paramètres › Vue d'ensemble). Logique pure :
// à partir d'un instantané des réglages courants, rend les réglages suivis dont la valeur diffère du défaut, avec leur
// emplacement (section + ancre de la ligne, pour scroller et surligner) et les deux valeurs lisibles.
// Liste volontairement courte : les réglages qui changent le comportement d'un lot ou de l'interface et qu'on oublie
// avoir modifiés. Les défauts sont ceux des stores (prefsState, inspectorPrefs, appearanceModel, theme, librarySort).

import { sectionLabel, spaceOf } from "./spacesModel";
import type { WindowId } from "./windowsModel";

export interface SettingsSnapshot {
  themeMode: "dark" | "light" | "system";
  uiScale: number;
  onOutputExists: string;
  librarySortEnabled: boolean;
  verifyEnabled: boolean;
  sourceAction: string;
  startRecapAuto: boolean;
  batchRunAuto: boolean;
  batchSummaryAuto: boolean;
  autoOpenInfos: boolean;
  nativeNotifyBatch: boolean;
  nativeNotifyFile: boolean;
}

export type TrackedSettingId = keyof SettingsSnapshot;

/** Valeurs par défaut des réglages suivis (mêmes valeurs que les stores). */
export const SETTING_DEFAULTS: Readonly<SettingsSnapshot> = {
  themeMode: "dark",
  uiScale: 100,
  onOutputExists: "skip",
  librarySortEnabled: false,
  verifyEnabled: true,
  sourceAction: "keep",
  startRecapAuto: true,
  batchRunAuto: true,
  batchSummaryAuto: true,
  autoOpenInfos: true,
  nativeNotifyBatch: true,
  nativeNotifyFile: true,
};

export interface ModifiedRow {
  id: TrackedSettingId;
  label: string;
  /** Valeur actuelle, lisible. */
  value: string;
  /** Valeur par défaut, lisible. */
  defaultValue: string;
  windowId: WindowId;
  /** Texte de la ligne dans la section (scroll + surlignage), absent = haut de la section. */
  anchor?: string;
  /** Emplacement lisible : « Encodage › Sortie ». */
  where: string;
}

const onOff = (v: unknown) => (v ? "activé" : "désactivé");
const MODE: Record<string, string> = { dark: "Sombre", light: "Clair", system: "Système" };
const EXISTS: Record<string, string> = { skip: "ignorer", overwrite: "écraser", number: "numéroter" };
const SOURCE: Record<string, string> = { keep: "conserver", move: "déplacer", trash: "corbeille" };

interface Tracked {
  id: TrackedSettingId;
  label: string;
  windowId: WindowId;
  anchor?: string;
  fmt: (v: unknown) => string;
}

/** Ordre d'affichage : interface, puis encodage (sortie, résultat, lot), puis notifications. */
const TRACKED: readonly Tracked[] = [
  { id: "themeMode", label: "Mode d'affichage", windowId: "settings-appearance", anchor: "Mode", fmt: (v) => MODE[String(v)] ?? String(v) },
  { id: "uiScale", label: "Taille de l'interface", windowId: "settings-appearance", anchor: "Taille de l'interface", fmt: (v) => `${v} %` },
  { id: "onOutputExists", label: "Si la sortie existe déjà", windowId: "settings-paths", anchor: "Si la sortie existe déjà", fmt: (v) => EXISTS[String(v)] ?? String(v) },
  { id: "librarySortEnabled", label: "Rangement automatique", windowId: "settings-library", anchor: "Types de contenu", fmt: onOff },
  { id: "verifyEnabled", label: "Vérification après l'encodage", windowId: "encoding-verify", fmt: onOff },
  { id: "sourceAction", label: "Source après une vérification réussie", windowId: "encoding-verify", fmt: (v) => SOURCE[String(v)] ?? String(v) },
  { id: "startRecapAuto", label: "Revue avant le lot", windowId: "encoding-batch", anchor: "Revue avant le lot", fmt: onOff },
  { id: "batchRunAuto", label: "Lot en cours au lancement", windowId: "encoding-batch", anchor: "Lot en cours au lancement", fmt: onOff },
  { id: "batchSummaryAuto", label: "Synthèse à la fin d'un lot", windowId: "encoding-batch", anchor: "Synthèse à la fin d'un lot", fmt: onOff },
  { id: "autoOpenInfos", label: "Rapport à la fin d'un fichier", windowId: "encoding-batch", anchor: "Rapport à la fin d'un fichier", fmt: onOff },
  { id: "nativeNotifyBatch", label: "Notification Windows à la fin d'un lot", windowId: "settings-notifications", anchor: "À la fin d'un lot", fmt: onOff },
  { id: "nativeNotifyFile", label: "Notification Windows pour chaque fichier", windowId: "settings-notifications", anchor: "Pour chaque fichier", fmt: onOff },
];

/** Nombre de réglages suivis (phrase de la Vue d'ensemble). */
export const TRACKED_COUNT = TRACKED.length;

/** Emplacement lisible d'une section : « Espace › Section ». */
export function whereOf(id: WindowId): string {
  const space = spaceOf(id)?.label;
  const section = sectionLabel(id);
  return [space, section].filter(Boolean).join(" › ");
}

/** Réglages suivis dont la valeur courante diffère du défaut, dans l'ordre d'affichage. */
export function modifiedSettings(s: SettingsSnapshot, defaults: Readonly<SettingsSnapshot> = SETTING_DEFAULTS): ModifiedRow[] {
  const out: ModifiedRow[] = [];
  for (const t of TRACKED) {
    if (s[t.id] === defaults[t.id]) continue;
    out.push({
      id: t.id,
      label: t.label,
      value: t.fmt(s[t.id]),
      defaultValue: t.fmt(defaults[t.id]),
      windowId: t.windowId,
      ...(t.anchor ? { anchor: t.anchor } : {}),
      where: whereOf(t.windowId),
    });
  }
  return out;
}
