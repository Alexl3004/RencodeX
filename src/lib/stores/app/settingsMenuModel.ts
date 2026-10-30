// ─────────────────────────────────────────────────────────────────────────────
// settingsMenuModel.ts — contenu des sous-menus du menu « Paramètres » : « Sauvegardes ▸ », « Notifications ▸ » et
// « Affichage ▸ ». Logique pure, testable (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit l'état des
// réglages et reçoit les lignes à dessiner.
//
// Sauvegardes : « Sauvegarder maintenant » · « Dernière sauvegarde : il y a 3 h » (information, non cliquable) ·
// séparateur · « Exporter la configuration… » · « Exporter avec les chemins locaux… » · « Importer une configuration… » ·
// séparateur · « Gérer les sauvegardes… ». Le retour d'une sauvegarde, d'un export ou d'un import passe par le journal.
// Notifications : 4 cases à cocher + radios « Alerte dans le tableau » + « Notifications… ». Affichage : radios Thème
// (mode courant, plafonnés) et Densité + « Apparence… ». Dans ces deux derniers, un choix ne ferme pas le menu.
// ─────────────────────────────────────────────────────────────────────────────

import type { CodecAlertRow } from "../appearance/codecAlertPrefsModel";
import type { Density } from "../appearance/appearanceModel";
import { buildRadios, type RadioRow } from "./radioMenuModel";

/** Ce que le menu sait de la liste des sauvegardes : lecture en cours, impossible, ou faite. */
export type BackupsLoad = "loading" | "error" | "ready";

export interface BackupStamp {
  /** ms depuis l'epoch. */
  createdAt: number;
}

export interface BackupsMenuModel {
  create: { label: string; /** Sauvegarde déjà en cours : l'entrée n'agit plus. */ disabled: boolean };
  /** Ligne d'information (lecture seule). */
  lastLine: string;
  /** Export (fichier JSON choisi dans un dialogue natif) : sans les chemins locaux, ou avec. */
  exportConfig: { label: string; disabled: boolean };
  exportWithPaths: { label: string; disabled: boolean };
  /** Import d'un fichier JSON (confirmation native avant d'appliquer). */
  importConfig: { label: string; disabled: boolean };
  manageLabel: string;
  /** Valeur courante à droite de « Sauvegardes ▸ » : « il y a 3 h » ou « Aucune » ; `undefined` tant que la liste est inconnue. */
  value: string | undefined;
}

export const BACKUPS_CREATE_LABEL = "Sauvegarder maintenant";
export const BACKUPS_MANAGE_LABEL = "Gérer les sauvegardes…";
export const BACKUPS_EXPORT_LABEL = "Exporter la configuration…";
export const BACKUPS_EXPORT_PATHS_LABEL = "Exporter avec les chemins locaux…";
export const BACKUPS_IMPORT_LABEL = "Importer une configuration…";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Date relative courte : « à l'instant », « il y a 12 min », « il y a 3 h », « il y a 5 j », puis date « 03/09/2026 ». */
export function relativeAgo(ts: number, now: number): string {
  const diff = now - ts;
  if (diff < MINUTE) return "à l'instant"; // inclut une horloge légèrement en avance (diff < 0)
  if (diff < HOUR) return `il y a ${Math.floor(diff / MINUTE)} min`;
  if (diff < DAY) return `il y a ${Math.floor(diff / HOUR)} h`;
  if (diff < 30 * DAY) return `il y a ${Math.floor(diff / DAY)} j`;
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `le ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Horodatage de la sauvegarde la plus récente (toutes raisons confondues : manuelle, auto, de sécurité), `null` s'il n'y en a pas. */
export function lastBackupAt(list: readonly BackupStamp[]): number | null {
  return list.length === 0 ? null : list.reduce((m, b) => Math.max(m, b.createdAt), 0);
}

/**
 * `transferring` : un export / import est en cours. Les trois entrées de transfert et « Sauvegarder maintenant » n'agissent
 * plus (un import écrit la configuration, une sauvegarde en même temps lirait un état à moitié appliqué).
 */
export function buildBackupsMenu(
  load: BackupsLoad, list: readonly BackupStamp[], now: number, creating: boolean, transferring = false,
): BackupsMenuModel {
  const last = load === "ready" ? lastBackupAt(list) : null;
  const ago = last !== null ? relativeAgo(last, now) : null;
  let lastLine: string;
  if (load === "loading") lastLine = "Dernière sauvegarde : lecture…";
  else if (load === "error") lastLine = "Liste des sauvegardes illisible";
  else lastLine = ago !== null ? `Dernière sauvegarde : ${ago}` : "Aucune sauvegarde";

  return {
    create: { label: creating ? "Sauvegarde en cours…" : BACKUPS_CREATE_LABEL, disabled: creating || transferring },
    lastLine,
    exportConfig: { label: BACKUPS_EXPORT_LABEL, disabled: transferring || creating },
    exportWithPaths: { label: BACKUPS_EXPORT_PATHS_LABEL, disabled: transferring || creating },
    importConfig: { label: BACKUPS_IMPORT_LABEL, disabled: transferring || creating },
    manageLabel: BACKUPS_MANAGE_LABEL,
    value: load !== "ready" ? undefined : (ago ?? "Aucune"),
  };
}

// ─── Notifications ▸ ─────────────────────────────────────────────────────────

export type NotificationToggleId = "startRecap" | "batchSummary" | "autoOpenInfos" | "hevc" | "av1";

export interface NotificationsInput {
  startRecapAuto: boolean;
  batchSummaryAuto: boolean;
  autoOpenInfos: boolean;
  /** Alertes « source déjà en HEVC / AV1 » (`appearance.codecAlert`). */
  hevc: boolean;
  av1: boolean;
  row: CodecAlertRow;
}

export interface NotificationsMenuModel {
  toggles: { id: NotificationToggleId; label: string; checked: boolean }[];
  /** En-tête (lecture seule) des radios qui suivent. */
  rowHeading: string;
  rowRadios: RadioRow<CodecAlertRow>[];
  manageLabel: string;
}

export const CODEC_ALERT_ROW_CHOICES: readonly { id: CodecAlertRow; label: string }[] = [
  { id: "tint", label: "Teinte + badge" },
  { id: "badge", label: "Badge seul" },
  { id: "off", label: "Aucune" },
];

export function buildNotificationsMenu(i: NotificationsInput): NotificationsMenuModel {
  return {
    toggles: [
      { id: "startRecap", label: "Récapitulatif avant l'encodage", checked: i.startRecapAuto },
      { id: "batchSummary", label: "Synthèse à la fin d'un lot", checked: i.batchSummaryAuto },
      { id: "autoOpenInfos", label: "Onglet Infos à la fin d'un fichier", checked: i.autoOpenInfos },
      { id: "hevc", label: "Alerter pour les sources HEVC", checked: i.hevc },
      { id: "av1", label: "Alerter pour les sources AV1", checked: i.av1 },
    ],
    rowHeading: "Alerte dans le tableau",
    rowRadios: buildRadios(CODEC_ALERT_ROW_CHOICES, i.row),
    manageLabel: "Notifications…",
  };
}

// ─── Affichage ▸ ─────────────────────────────────────────────────────────────

export interface ThemeLite {
  id: string;
  label: string;
  dark: boolean;
  bg: string;
  accent: string;
}

export interface DisplayInput {
  themes: readonly ThemeLite[];
  /** Couleurs actuellement appliquées (thème « actif » = celui qui les porte toutes, comme dans la fenêtre Apparence). */
  current: { bg: string; accent: string; dark: boolean };
  density: Density;
}

export interface DisplayMenuModel {
  themeHeading: string;
  /** Thèmes du mode courant (clair ou sombre), plafonnés à `MAX_MENU_THEMES` ; le thème actif y figure toujours. */
  themes: RadioRow[];
  /** Ligne d'information « +3 autres… » quand la liste est plafonnée, sinon `null`. */
  moreLabel: string | null;
  densityHeading: string;
  densities: RadioRow<Density>[];
  manageLabel: string;
  /** Valeur courante à droite de « Affichage ▸ » : nom du thème actif, ou « Personnalisé ». */
  value: string;
}

export const MAX_MENU_THEMES = 8;
export const CUSTOM_THEME_LABEL = "Personnalisé";

export const DENSITY_CHOICES: readonly { id: Density; label: string }[] = [
  { id: "compact", label: "Compact" },
  { id: "normal", label: "Normal" },
  { id: "comfortable", label: "Confortable" },
];

const sameColors = (t: ThemeLite, c: DisplayInput["current"]): boolean =>
  t.bg.toLowerCase() === c.bg.toLowerCase() && t.accent.toLowerCase() === c.accent.toLowerCase() && t.dark === c.dark;

export function buildDisplayMenu(i: DisplayInput): DisplayMenuModel {
  const sameMode = i.themes.filter((t) => t.dark === i.current.dark);
  const active = sameMode.find((t) => sameColors(t, i.current));

  let shown = sameMode.slice(0, MAX_MENU_THEMES);
  if (active && !shown.some((t) => t.id === active.id)) shown = [...shown.slice(0, MAX_MENU_THEMES - 1), active];
  const hidden = sameMode.length - shown.length;

  return {
    themeHeading: "Thème",
    themes: buildRadios(shown, active?.id ?? ""),
    moreLabel: hidden > 0 ? `+ ${hidden} autre${hidden > 1 ? "s" : ""} dans Apparence…` : null,
    densityHeading: "Densité",
    densities: buildRadios(DENSITY_CHOICES, i.density),
    manageLabel: "Apparence…",
    value: active?.label ?? CUSTOM_THEME_LABEL,
  };
}
