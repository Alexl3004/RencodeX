// ─────────────────────────────────────────────────────────────────────────────
// namingMenuModel.ts — contenu des sous-menus du menu « Nommage » : « Modèle ▸ », « Format ▸ », « Team ▸ » et
// « Aperçu ▸ ». Logique pure, testable (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit l'état des réglages
// et reçoit les lignes à dessiner.
//
// Modèle : case « Utiliser le modèle personnalisé » (bascule tags ↔ gabarit sans ouvrir l'éditeur), gabarits prêts à
// l'emploi (radios), gabarit actif en lecture seule, « Copier le gabarit » + « Modèle du nom… ». Format : radios Titre /
// Saison-épisode / Résolution / Codec / Plateforme / Séparateur / Année, cases « Tags affichés » + « Format, qualité et
// team… ». Team : team courante en lecture seule, « Aucune team », dernières utilisées + « Nom de la team… ».
// Aperçu : copier le(s) nom(s) généré(s) du fichier sélectionné, régénérer les noms + « Aperçu des noms générés… ».
// Tags de langue : une case par règle (activer / désactiver sans ouvrir l'éditeur) + « Tags de langue… ».
// Dans ces sous-menus, un choix ne ferme pas le menu (comme « Apparence ▸ »).
// ─────────────────────────────────────────────────────────────────────────────

import type {
  CodecFormat, LangTagWhen, MediaKind, ProviderCase, ResolutionCase, SeasonEpisodeFormat, TagId, TagSeparator,
  TitleCaseMode, YearFormat,
} from "../types";
import { DEFAULT_TEMPLATES, TAG_LABELS } from "../naming";
import { buildRadios, type RadioChoice, type RadioRow } from "./radioMenuModel";

// ─── Format ▸ ────────────────────────────────────────────────────────────────

export type FormatGroupId = "title" | "se" | "resolution" | "codec" | "provider" | "separator" | "year";

export interface FormatInput {
  titleCase: TitleCaseMode;
  seasonEpisodeFormat: SeasonEpisodeFormat;
  resolutionCase: ResolutionCase;
  codecFormat: CodecFormat;
  providerCase: ProviderCase;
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
  { id: "title_small", label: "Titre (petits mots)" },
];
export const SE_FORMAT_CHOICES: readonly RadioChoice<SeasonEpisodeFormat>[] = [
  { id: "S01E01", label: "S01E01" },
  { id: "S1E01", label: "S1E01" },
  { id: "S1 E01", label: "S1 E01" },
  { id: "1x01", label: "1x01" },
];
export const CODEC_FORMAT_CHOICES: readonly RadioChoice<CodecFormat>[] = [
  { id: "H265", label: "H265" },
  { id: "H.265", label: "H.265" },
  { id: "HEVC", label: "HEVC" },
];
export const PROVIDER_CASE_CHOICES: readonly RadioChoice<ProviderCase>[] = [
  { id: "original", label: "Original" },
  { id: "upper", label: "MAJUSCULES" },
  { id: "lower", label: "minuscules" },
  { id: "hidden", label: "Masquée" },
];
export const RESOLUTION_CASE_CHOICES: readonly RadioChoice<ResolutionCase>[] = [
  { id: "upper", label: "1080P" },
  { id: "lower", label: "1080p" },
];
export const TAG_SEPARATOR_CHOICES: readonly RadioChoice<TagSeparator>[] = [
  { id: " ", label: "Espace" },
  { id: ".", label: "Point" },
  { id: "_", label: "Underscore" },
  { id: "-", label: "Tiret" },
];
export const YEAR_FORMAT_CHOICES: readonly RadioChoice<YearFormat>[] = [
  { id: "parentheses", label: "(2024)" },
  { id: "plain", label: "2024" },
  { id: "brackets", label: "[2024]" },
];

export const FORMAT_MANAGE_LABEL = "Format, qualité et team…";

export function buildFormatMenu(i: FormatInput): FormatMenuModel {
  return {
    groups: [
      { id: "title", heading: "Casse du titre", radios: buildRadios(TITLE_CASE_CHOICES, i.titleCase) },
      { id: "se", heading: "Saison / épisode", radios: buildRadios(SE_FORMAT_CHOICES, i.seasonEpisodeFormat) },
      { id: "resolution", heading: "Casse de la résolution", radios: buildRadios(RESOLUTION_CASE_CHOICES, i.resolutionCase) },
      // H.264 suit la même variante (H264 / H.264 / AVC) : voir `computeVideoCodecTag`.
      { id: "codec", heading: "Codec vidéo", radios: buildRadios(CODEC_FORMAT_CHOICES, i.codecFormat) },
      { id: "provider", heading: "Plateforme (NF, AMZN…)", radios: buildRadios(PROVIDER_CASE_CHOICES, i.providerCase) },
      { id: "separator", heading: "Séparateur de tags", radios: buildRadios(TAG_SEPARATOR_CHOICES, i.tagSeparator) },
      { id: "year", heading: "Année (films)", radios: buildRadios(YEAR_FORMAT_CHOICES, i.yearFormat) },
    ],
    manageLabel: FORMAT_MANAGE_LABEL,
  };
}

// ─── Format › Tags affichés ▸ ────────────────────────────────────────────────

export interface TagsMenuModel {
  heading: string;
  /** Une case par tag, dans l'ordre du nom. L'ID TMDB a son propre réglage (fenêtre) : il n'y figure pas. */
  toggles: { id: TagId; label: string; checked: boolean }[];
  /** Mode gabarit actif : les cases n'ont pas d'effet (le gabarit choisit lui-même ses variables). */
  inactiveNote: string | null;
}

export const TAGS_MENU_HEADING = "Tags affichés";

export function buildTagsMenu(order: readonly TagId[], disabled: ReadonlySet<TagId>, useTemplate: boolean): TagsMenuModel {
  return {
    heading: TAGS_MENU_HEADING,
    toggles: order.filter((id) => id !== "tmdbid").map((id) => ({ id, label: TAG_LABELS[id], checked: !disabled.has(id) })),
    inactiveNote: useTemplate ? "Sans effet : le modèle personnalisé est utilisé" : null,
  };
}

// ─── Modèle ▸ ────────────────────────────────────────────────────────────────

export interface TemplateInput {
  useTemplate: boolean;
  templates: Readonly<Record<MediaKind, string>>;
  /** Gabarits personnalisés mis de côté par le choix d'un modèle prêt (session), pour pouvoir y revenir. */
  savedCustom?: Readonly<Record<MediaKind, string>> | null;
  /** Type de contenu du fichier sélectionné (un seul), `null` sinon : tous les gabarits sont alors listés. */
  activeKind: MediaKind | null;
}

/** Gabarits prêts à l'emploi (les trois types d'un coup). */
export interface TemplatePreset {
  id: string;
  label: string;
  templates: Readonly<Record<MediaKind, string>>;
}

export const TEMPLATE_PRESETS: readonly TemplatePreset[] = [
  { id: "full", label: "Complet (par défaut)", templates: DEFAULT_TEMPLATES },
  {
    id: "compact", label: "Compact",
    templates: {
      movie: "{title} {year} {audio} {resolution} {codec} {team}",
      series: "{title} {se} {audio} {resolution} {codec} {team}",
      anime: "{title} {se} {audio} {resolution} {codec} {team}",
    },
  },
  {
    id: "plex", label: "Plex / Jellyfin",
    templates: { movie: "{title} ({year})", series: "{title} {se}", anime: "{title} {se}" },
  },
];

/** Identifiant de la ligne « Personnalisé » (gabarits qui ne correspondent à aucun modèle prêt). */
export const CUSTOM_TEMPLATE_ID = "__custom__";

const sameTemplates = (a: Readonly<Record<MediaKind, string>>, b: Readonly<Record<MediaKind, string>>) =>
  TEMPLATE_KINDS.every((k) => a[k].trim() === b[k].trim());

/** Modèle prêt correspondant aux gabarits actuels, ou `null` (personnalisé). */
export function matchTemplatePreset(templates: Readonly<Record<MediaKind, string>>): TemplatePreset | null {
  return TEMPLATE_PRESETS.find((p) => sameTemplates(p.templates, templates)) ?? null;
}

/** Texte copié par « Copier le gabarit » : celui du type actif, sinon les trois (« Film : … » par ligne). */
export function templatesToClipboard(templates: Readonly<Record<MediaKind, string>>, activeKind: MediaKind | null): string {
  return activeKind
    ? templates[activeKind]
    : TEMPLATE_KINDS.map((k) => `${TEMPLATE_KIND_LABELS[k]} : ${templates[k]}`).join("\n");
}

export interface TemplateMenuModel {
  toggle: { label: string; checked: boolean };
  /** Modèles prêts (radios) ; la ligne « Personnalisé » n'apparaît que si les gabarits ne correspondent à aucun. */
  presetsHeading: string;
  presets: { id: string; label: string; checked: boolean }[];
  copyLabel: string;
  /** En-tête (lecture seule) des lignes de gabarit. */
  heading: string;
  /** Gabarits en lecture seule (texte tronqué pour le menu). */
  lines: { kind: MediaKind; label: string }[];
  manageLabel: string;
  /** Valeur à droite de « Modèle ▸ » : mode de nommage actif. */
  value: string;
}

export const TEMPLATE_TOGGLE_LABEL = "Utiliser le modèle personnalisé";
export const TEMPLATE_PRESETS_HEADING = "Modèles prêts à l'emploi";
export const TEMPLATE_COPY_LABEL = "Copier le gabarit";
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
  const match = matchTemplatePreset(i.templates);
  const showCustom = match === null || (i.savedCustom != null && matchTemplatePreset(i.savedCustom) === null);
  return {
    toggle: { label: TEMPLATE_TOGGLE_LABEL, checked: i.useTemplate },
    presetsHeading: TEMPLATE_PRESETS_HEADING,
    presets: [
      ...TEMPLATE_PRESETS.map((p) => ({ id: p.id, label: p.label, checked: match?.id === p.id })),
      ...(showCustom ? [{ id: CUSTOM_TEMPLATE_ID, label: "Personnalisé", checked: match === null }] : []),
    ],
    copyLabel: i.activeKind ? TEMPLATE_COPY_LABEL : "Copier les gabarits",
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
