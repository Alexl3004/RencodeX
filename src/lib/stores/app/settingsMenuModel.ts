// ─────────────────────────────────────────────────────────────────────────────
// settingsMenuModel.ts — contenu des sous-menus du menu « Paramètres » : « Sauvegardes ▸ », « Notifications ▸ » et
// « Affichage ▸ ». Logique pure, testable (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit l'état des
// réglages et reçoit les lignes à dessiner.
//
// Sauvegardes : « Sauvegarder maintenant » · « Dernière sauvegarde : il y a 3 h » (information, non cliquable) ·
// séparateur · « Exporter la configuration… » · « Exporter avec les chemins locaux… » · « Importer une configuration… » ·
// séparateur · « Gérer les sauvegardes… ». Le retour d'une sauvegarde, d'un export ou d'un import passe par le journal.
// Notifications : 4 sous-menus de 2ᵉ niveau (Application · Windows · Alertes codec : cases à cocher ; Alerte dans le tableau :
// radios) + « Notifications… ». Apparence : Thème (mode courant, plafonnés) · case « Couleur d'accent de Windows » ·
// Taille de l'interface · Taille du texte · Densité · Lignes de la liste · Arrondi des coins · Animations (niveau puis
// vitesse) + « Apparence… ». Dans ces deux derniers, un choix ne ferme pas le menu.
// ─────────────────────────────────────────────────────────────────────────────

import type { CodecAlertRow } from "../appearance/codecAlertPrefsModel";
import { DEFAULT_APPEARANCE as D, UI_SCALES, type Density, type FontScale, type ListLines } from "../appearance/appearanceModel";
import type { MotionLevel, MotionSpeed } from "../appearance/motionModel";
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

export type NotificationToggleId =
  | "startRecap" | "batchRun" | "batchSummary" | "autoOpenInfos"
  | "nativeBatch" | "nativeFile"
  | "hevc" | "av1";

/** Sous-menus de 2ᵉ niveau (`sub2` de <Menu>) du sous-menu « Notifications ▸ ». */
export type NotificationGroupId = "notif-app" | "notif-windows" | "notif-codec" | "notif-row";

export interface NotificationsInput {
  startRecapAuto: boolean;
  batchRunAuto: boolean;
  batchSummaryAuto: boolean;
  autoOpenInfos: boolean;
  /** Notifications Windows (centre de notifications) : fin de lot / chaque fichier. */
  nativeBatch: boolean;
  nativeFile: boolean;
  /** Alertes « source déjà en HEVC / AV1 » (`appearance.codecAlert`). */
  hevc: boolean;
  av1: boolean;
  row: CodecAlertRow;
}

export interface NotificationGroup {
  id: NotificationGroupId;
  label: string;
  /** Valeur courante à droite de l'entrée : « 2/3 » réglages actifs. */
  value: string;
  toggles: { id: NotificationToggleId; label: string; checked: boolean }[];
}

export interface NotificationsMenuModel {
  /** Groupes de cases à cocher, chacun dans son sous-menu de 2ᵉ niveau. */
  groups: NotificationGroup[];
  /** « Alerte dans le tableau ▸ » : radios exclusifs, valeur = choix courant. */
  row: { id: "notif-row"; label: string; value: string; radios: RadioRow<CodecAlertRow>[] };
  manageLabel: string;
}

export const CODEC_ALERT_ROW_CHOICES: readonly { id: CodecAlertRow; label: string }[] = [
  { id: "tint", label: "Teinte + badge" },
  { id: "badge", label: "Badge seul" },
  { id: "off", label: "Aucune" },
];

function group(id: NotificationGroupId, label: string, toggles: NotificationGroup["toggles"]): NotificationGroup {
  return { id, label, toggles, value: `${toggles.filter((t) => t.checked).length}/${toggles.length}` };
}

export function buildNotificationsMenu(i: NotificationsInput): NotificationsMenuModel {
  const rowRadios = buildRadios(CODEC_ALERT_ROW_CHOICES, i.row);
  return {
    groups: [
      group("notif-app", "Application", [
        { id: "startRecap", label: "Revue avant l'encodage", checked: i.startRecapAuto },
        { id: "batchRun", label: "Lot en cours au lancement", checked: i.batchRunAuto },
        { id: "batchSummary", label: "Synthèse à la fin d'un lot", checked: i.batchSummaryAuto },
        { id: "autoOpenInfos", label: "Rapport à la fin d'un fichier", checked: i.autoOpenInfos },
      ]),
      group("notif-windows", "Windows", [
        { id: "nativeBatch", label: "À la fin d'un lot", checked: i.nativeBatch },
        { id: "nativeFile", label: "Pour chaque fichier", checked: i.nativeFile },
      ]),
      group("notif-codec", "Alertes codec", [
        { id: "hevc", label: "Sources HEVC", checked: i.hevc },
        { id: "av1", label: "Sources AV1", checked: i.av1 },
      ]),
    ],
    row: {
      id: "notif-row",
      label: "Alerte dans le tableau",
      value: rowRadios.find((r) => r.checked)?.label ?? "",
      radios: rowRadios,
    },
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
  /** Réglages de taille et d'animation (valeurs par défaut de l'app si absents). */
  uiScale?: number;
  fontScale?: FontScale;
  listLines?: ListLines;
  radius?: number;
  motionLevel?: MotionLevel;
  motionSpeed?: MotionSpeed;
  /** Accent suivi depuis Windows (case cochée). */
  systemAccent?: boolean;
}

export interface DisplayMenuModel {
  themeHeading: string;
  /** Thèmes du mode courant (clair ou sombre), plafonnés à `MAX_MENU_THEMES` ; le thème actif y figure toujours. */
  themes: RadioRow[];
  /** Ligne d'information « +3 autres… » quand la liste est plafonnée, sinon `null`. */
  moreLabel: string | null;
  densityHeading: string;
  densities: RadioRow<Density>[];
  systemAccent: { label: string; checked: boolean };
  uiScaleHeading: string;
  uiScales: RadioRow[];
  fontScaleHeading: string;
  fontScales: RadioRow<FontScale>[];
  listLinesHeading: string;
  listLines: RadioRow<ListLines>[];
  radiusHeading: string;
  radii: RadioRow[];
  /** Valeur à droite de « Arrondi des coins ▸ » : préréglage coché, sinon le rayon en px. */
  radiusValue: string;
  motionHeading: string;
  motionLevels: RadioRow<MotionLevel>[];
  motionSpeedHeading: string;
  motionSpeeds: RadioRow<MotionSpeed>[];
  /** Niveau « Aucun » : la vitesse n'a plus d'effet (radios grisés). */
  motionSpeedDisabled: boolean;
  /** Entrée « ouvrir la page » du sous-menu Paramètres › Animations ▸. */
  motionManageLabel: string;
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

export const FONT_SCALE_CHOICES: readonly { id: FontScale; label: string }[] = [
  { id: "small", label: "Petit" },
  { id: "normal", label: "Normal" },
  { id: "large", label: "Grand" },
  { id: "xlarge", label: "Très grand" },
];

export const LIST_LINES_CHOICES: readonly { id: ListLines; label: string }[] = [
  { id: "one", label: "Une ligne" },
  { id: "two", label: "Deux lignes" },
];

/** Préréglages d'arrondi (mêmes valeurs que Paramètres › Apparence › Interface). */
export const RADIUS_PRESETS: readonly { v: number; label: string }[] = [
  { v: 0, label: "Carré" }, { v: 3, label: "Net" }, { v: 6, label: "Standard" },
  { v: 10, label: "Arrondi" }, { v: 14, label: "Très arrondi" },
];

export const MOTION_LEVEL_CHOICES: readonly { id: MotionLevel; label: string }[] = [
  { id: "full", label: "Complet" },
  { id: "reduced", label: "Réduit" },
  { id: "none", label: "Aucun" },
];

export const MOTION_SPEED_CHOICES: readonly { id: MotionSpeed; label: string }[] = [
  { id: "fast", label: "Rapide" },
  { id: "normal", label: "Normale" },
  { id: "slow", label: "Lente" },
];

const sameColors = (t: ThemeLite, c: DisplayInput["current"]): boolean =>
  t.bg.toLowerCase() === c.bg.toLowerCase() && t.accent.toLowerCase() === c.accent.toLowerCase() && t.dark === c.dark;

export function buildDisplayMenu(i: DisplayInput): DisplayMenuModel {
  const sameMode = i.themes.filter((t) => t.dark === i.current.dark);
  const active = sameMode.find((t) => sameColors(t, i.current));

  let shown = sameMode.slice(0, MAX_MENU_THEMES);
  if (active && !shown.some((t) => t.id === active.id)) shown = [...shown.slice(0, MAX_MENU_THEMES - 1), active];
  const hidden = sameMode.length - shown.length;
  const radius = i.radius ?? D.radius;
  const radii = buildRadios(RADIUS_PRESETS.map((p) => ({ id: String(p.v), label: p.label })), String(radius));

  return {
    themeHeading: "Thème",
    themes: buildRadios(shown, active?.id ?? ""),
    moreLabel: hidden > 0 ? `+ ${hidden} autre${hidden > 1 ? "s" : ""} dans Apparence…` : null,
    densityHeading: "Densité",
    densities: buildRadios(DENSITY_CHOICES, i.density),
    systemAccent: { label: "Couleur d'accent de Windows", checked: i.systemAccent ?? false },
    uiScaleHeading: "Taille de l'interface",
    uiScales: buildRadios(UI_SCALES.map((v) => ({ id: String(v), label: `${v} %` })), String(i.uiScale ?? D.uiScale)),
    fontScaleHeading: "Taille du texte",
    fontScales: buildRadios(FONT_SCALE_CHOICES, i.fontScale ?? D.fontScale),
    listLinesHeading: "Lignes de la liste",
    listLines: buildRadios(LIST_LINES_CHOICES, i.listLines ?? D.listLines),
    radiusHeading: "Arrondi des coins",
    radii,
    radiusValue: radii.find((r) => r.checked)?.label ?? `${radius} px`,
    motionHeading: "Animations",
    motionLevels: buildRadios(MOTION_LEVEL_CHOICES, i.motionLevel ?? "full"),
    motionSpeedHeading: "Vitesse",
    motionSpeeds: buildRadios(MOTION_SPEED_CHOICES, i.motionSpeed ?? "normal"),
    motionSpeedDisabled: (i.motionLevel ?? "full") === "none",
    motionManageLabel: "Animations…",
    manageLabel: "Apparence…",
    value: active?.label ?? CUSTOM_THEME_LABEL,
  };
}
