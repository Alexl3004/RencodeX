// ─────────────────────────────────────────────────────────────────────────────
// namingMenuModel.ts — contenu des sous-menus du menu « Nommage » : « Modèle ▸ », « Format ▸ », « Team ▸ » et
// « Aperçu ▸ ». Logique pure, testable (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit l'état des réglages
// et reçoit les lignes à dessiner.
//
// Modèle : case « Utiliser le modèle personnalisé » (bascule tags ↔ gabarit sans ouvrir l'éditeur) + gabarit actif en
// lecture seule + « Modèle du nom… ». Format : radios Titre / Résolution / Séparateur / Année + « Format, qualité et
// team… ». Team : team courante en lecture seule, « Aucune team », dernières utilisées + « Nom de la team… ».
// Aperçu : copier le(s) nom(s) généré(s) du fichier sélectionné, régénérer les noms + « Aperçu des noms générés… ».
// Tags de langue : une case par règle (activer / désactiver sans ouvrir l'éditeur) + « Tags de langue… ».
// Dans ces sous-menus, un choix ne ferme pas le menu (comme « Apparence ▸ »).
// ─────────────────────────────────────────────────────────────────────────────

import type { LangTagWhen, MediaKind, ResolutionCase, TagSeparator, TitleCaseMode, YearFormat } from "../types";
import { buildRadios, type RadioChoice, type RadioRow } from "./radioMenuModel";

// ─── Format ▸ ────────────────────────────────────────────────────────────────

export type FormatGroupId = "title" | "resolution" | "separator" | "year";

export interface FormatInput {
  titleCase: TitleCaseMode;
  resolutionCase: ResolutionCase;
  tagSeparator: TagSeparator;
  yearFormat: YearFormat;
}

export interface FormatGroup {
  id: FormatGroupId;
  heading: string;
  radios: RadioRow[];
}

export interface FormatMenuModel {
  groups: FormatGroup[];
  manageLabel: string;
}

// Mêmes libellés que la fenêtre « Format, qualité et team » (FormatTab).
export const TITLE_CASE_CHOICES: readonly RadioChoice<TitleCaseMode>[] = [
  { id: "original", label: "Original" },
  { id: "upper", label: "MAJUSCULES" },
  { id: "lower", label: "minuscules" },
  { id: "title", label: "Titre" },
];
export const RESOLUTION_CASE_CHOICES: readonly RadioChoice<ResolutionCase>[] = [
  { id: "upper", label: "1080P" },
  { id: "lower", label: "1080p" },
];
export const TAG_SEPARATOR_CHOICES: readonly RadioChoice<TagSeparator>[] = [
  { id: " ", label: "Espace" },
  { id: ".", label: "Point" },
  { id: "_", label: "Underscore" },
];
export const YEAR_FORMAT_CHOICES: readonly RadioChoice<YearFormat>[] = [
  { id: "parentheses", label: "(2024)" },
  { id: "plain", label: "2024" },
];

export const FORMAT_MANAGE_LABEL = "Format, qualité et team…";

export function buildFormatMenu(i: FormatInput): FormatMenuModel {
  return {
    groups: [
      { id: "title", heading: "Casse du titre", radios: buildRadios(TITLE_CASE_CHOICES, i.titleCase) },
      { id: "resolution", heading: "Casse de la résolution", radios: buildRadios(RESOLUTION_CASE_CHOICES, i.resolutionCase) },
      { id: "separator", heading: "Séparateur de tags", radios: buildRadios(TAG_SEPARATOR_CHOICES, i.tagSeparator) },
      { id: "year", heading: "Année (films)", radios: buildRadios(YEAR_FORMAT_CHOICES, i.yearFormat) },
    ],
    manageLabel: FORMAT_MANAGE_LABEL,
  };
}

// ─── Modèle ▸ ────────────────────────────────────────────────────────────────

export interface TemplateInput {
  useTemplate: boolean;
  templates: Readonly<Record<MediaKind, string>>;
  /** Type de contenu du fichier sélectionné (un seul), `null` sinon : tous les gabarits sont alors listés. */
  activeKind: MediaKind | null;
}

export interface TemplateMenuModel {
  toggle: { label: string; checked: boolean };
  /** En-tête (lecture seule) des lignes de gabarit. */
  heading: string;
  /** Gabarits en lecture seule (texte tronqué pour le menu). */
  lines: { kind: MediaKind; label: string }[];
  manageLabel: string;
  /** Valeur à droite de « Modèle ▸ » : mode de nommage actif. */
  value: string;
}

export const TEMPLATE_TOGGLE_LABEL = "Utiliser le modèle personnalisé";
export const TEMPLATE_MANAGE_LABEL = "Modèle du nom…";
export const TEMPLATE_KIND_LABELS: Readonly<Record<MediaKind, string>> = { movie: "Film", series: "Série", anime: "Anime" };
const TEMPLATE_KINDS: readonly MediaKind[] = ["movie", "series", "anime"];
export const MENU_TEXT_MAX = 44;

/** Tronque pour une ligne de menu : « {title} {year} {se} {edition}… ». */
export function ellipsize(text: string, max = MENU_TEXT_MAX): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export function buildTemplateMenu(i: TemplateInput): TemplateMenuModel {
  const kinds = i.activeKind ? [i.activeKind] : TEMPLATE_KINDS;
  const base = i.activeKind ? `Gabarit ${TEMPLATE_KIND_LABELS[i.activeKind].toLowerCase()}` : "Gabarits";
  return {
    toggle: { label: TEMPLATE_TOGGLE_LABEL, checked: i.useTemplate },
    heading: i.useTemplate ? base : `${base} (inactif)`,
    lines: kinds.map((kind) => ({
      kind,
      label: i.activeKind ? ellipsize(i.templates[kind]) : `${TEMPLATE_KIND_LABELS[kind]} : ${ellipsize(i.templates[kind], MENU_TEXT_MAX - 9)}`,
    })),
    manageLabel: TEMPLATE_MANAGE_LABEL,
    value: i.useTemplate ? "Gabarit" : "Tags",
  };
}

// ─── Team ▸ ──────────────────────────────────────────────────────────────────

export const MAX_RECENT_TEAMS = 6;
export const TEAM_MANAGE_LABEL = "Nom de la team…";
export const NO_TEAM_LABEL = "Aucune team";

const sameTeam = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Ajoute `team` en tête des dernières utilisées (casse ignorée, vide refusé, plafonné). Renvoie la même liste si rien ne change. */
export function pushRecentTeam(list: readonly string[], team: string, max = MAX_RECENT_TEAMS): string[] {
  const t = team.trim();
  if (!t) return [...list];
  return [t, ...list.filter((x) => !sameTeam(x, t))].slice(0, max);
}

/** Relit une liste enregistrée : seulement des textes non vides, sans doublon, plafonnée. */
export function sanitizeRecentTeams(raw: unknown, max = MAX_RECENT_TEAMS): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === "string" && x.trim() !== "")
    .reduceRight<string[]>((acc, x) => pushRecentTeam(acc, x, Infinity), [])
    .slice(0, max);
}

export interface TeamMenuModel {
  /** « Team actuelle : SubsPlease » ou « Aucune team définie » (lecture seule). */
  currentLine: string;
  none: RadioRow;
  /** En-tête des radios de teams, `null` sans team à proposer. */
  recentHeading: string | null;
  /** Team courante en tête (cochée), puis les dernières utilisées. `id` = nom de la team. */
  teams: RadioRow[];
  manageLabel: string;
  /** Valeur à droite de « Team ▸ ». */
  value: string;
}

export function buildTeamMenu(current: string, recents: readonly string[]): TeamMenuModel {
  const cur = current.trim();
  const others = recents.filter((t) => !cur || !sameTeam(t, cur));
  const names = (cur ? [current, ...others] : others).slice(0, MAX_RECENT_TEAMS);
  return {
    currentLine: cur ? `Team actuelle : ${current}` : "Aucune team définie",
    none: { id: "", label: NO_TEAM_LABEL, checked: !cur },
    recentHeading: names.length > 0 ? "Dernières utilisées" : null,
    teams: names.map((t) => ({ id: t, label: t, checked: !!cur && sameTeam(t, cur) })),
    manageLabel: TEAM_MANAGE_LABEL,
    value: cur || "Aucune",
  };
}

// ─── Aperçu ▸ ────────────────────────────────────────────────────────────────

export interface PreviewInput {
  /** Noms de sortie des fichiers ciblés (sélection ou fichier focalisé), dans l'ordre de la file. */
  targetNames: readonly string[];
  /** Fichiers dont le nom peut être recalculé (analysés, ni en cours d'encodage ni encodés). */
  regenerableCount: number;
}

export interface PreviewMenuModel {
  copy: { label: string; disabled: boolean };
  /** Nom du fichier ciblé (lecture seule), `null` si zéro ou plusieurs cibles. */
  nameLine: string | null;
  regenerate: { label: string; disabled: boolean };
  manageLabel: string;
}

export const PREVIEW_MANAGE_LABEL = "Aperçu des noms générés…";

/** Texte placé dans le presse-papiers : un nom par ligne. */
export const namesToClipboard = (names: readonly string[]): string => names.join("\n");

export function buildPreviewMenu(i: PreviewInput): PreviewMenuModel {
  const n = i.targetNames.length;
  return {
    copy: { label: n > 1 ? `Copier les ${n} noms générés` : "Copier le nom généré", disabled: n === 0 },
    nameLine: n === 1 ? ellipsize(i.targetNames[0], MENU_TEXT_MAX + 16) : null,
    regenerate: {
      label: i.regenerableCount > 1 ? `Régénérer ${i.regenerableCount} noms d'après le modèle` : "Régénérer le nom d'après le modèle",
      disabled: i.regenerableCount === 0,
    },
    manageLabel: PREVIEW_MANAGE_LABEL,
  };
}

// ─── Tags de langue ▸ ────────────────────────────────────────────────────────

export interface LangTagRuleLite {
  id: string;
  enabled: boolean;
  when: LangTagWhen;
  tag: string;
}

export interface LangTagsMenuModel {
  /** Une case par règle, dans l'ordre d'évaluation (la première qui correspond gagne). */
  toggles: { id: string; label: string; checked: boolean }[];
  /** Aucune règle : ligne d'information à la place des cases. */
  emptyLine: string | null;
  manageLabel: string;
  /** Valeur à droite de « Tags de langue ▸ » : « 3/5 actives ». */
  value: string;
}

/** Condition d'une règle en clair, courte : « audio fre-CA · 1 audio · ST eng ». Sans condition : « toujours ». */
export function describeLangTagWhen(w: LangTagWhen): string {
  const parts: string[] = [];
  if (w.audioLang) parts.push(`audio ${w.audioLang}${w.audioRegion ? `-${w.audioRegion}` : ""}`);
  else if (w.audioRegion) parts.push(`audio ${w.audioRegion}`);
  if (w.audioCount) parts.push(w.audioCount === "one" ? "1 audio" : "multi-audio");
  if (w.subsInclude?.length) parts.push(`ST ${w.subsInclude.join(", ")}`);
  if (w.subsCount) parts.push(w.subsCount === "none" ? "sans ST" : w.subsCount === "one" ? "1 ST" : "plusieurs ST");
  return parts.length ? parts.join(" · ") : "toujours";
}

export function buildLangTagsMenu(rules: readonly LangTagRuleLite[]): LangTagsMenuModel {
  const active = rules.filter((r) => r.enabled).length;
  return {
    toggles: rules.map((r) => ({
      id: r.id,
      label: `${r.tag.trim() || "Sans tag"} — ${describeLangTagWhen(r.when)}`,
      checked: r.enabled,
    })),
    emptyLine: rules.length === 0 ? "Aucune règle" : null,
    manageLabel: "Tags de langue…",
    value: rules.length === 0 ? "Aucune" : `${active}/${rules.length} active${active > 1 ? "s" : ""}`,
  };
}
