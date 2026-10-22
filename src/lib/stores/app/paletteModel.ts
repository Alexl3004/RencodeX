// ─────────────────────────────────────────────────────────────────────────────
// paletteModel.ts — destinations de la palette « Aller à » (Ctrl+K). Logique pure, testable
// (aucune dépendance Svelte / Tauri / DOM).
//
// La palette liste déjà les ACTIONS (raccourcis). Ce modèle ajoute les DESTINATIONS : une fenêtre
// d'outil, une de ses sections, ou une ligne précise (ancre). Il fusionne, sans second index :
//   1. les fenêtres (Encodage, Nommage, Statistiques, Paramètres, Logs) ;
//   2. les entrées des menus (MENUS) et, au besoin, les sections de NAV_ALLOWED sans entrée de menu ;
//   3. les trois index de recherche existants : ENCODING_INDEX, RENAMING_INDEX, SETTINGS_INDEX.
// La recherche réutilise `searchEntries` (accents et casse ignorés ; tous les mots doivent correspondre).
//
// Les entrées de fenêtre / section passent AVANT les index : à score égal, `searchEntries` départage par
// ordre d'index, donc « audio » ou « discord » renvoie la section avant ses réglages.
// ─────────────────────────────────────────────────────────────────────────────

import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, searchEntries, type SearchableEntry } from "../prefs/settingsIndex";
import { NAV_ALLOWED } from "./navModel";
import { MENUS, WINDOW_IDS, WINDOW_META, WINDOW_NAV_KEY, type WindowId } from "./windowsModel";

/** Où mène une destination. Compatible avec `WindowRequest` : `windows.open(target)` suffit. */
export interface NavTarget {
  id: WindowId;
  /** Section de la fenêtre (identifiant de `NAV_ALLOWED`). */
  section?: string;
  /** Texte de la ligne à retrouver, scrollée et surlignée. Absent → haut de la fenêtre. */
  anchor?: string;
  /** Sous-onglet Discord (`NAV_ALLOWED.settingsDiscord`). */
  sub?: string;
  /** La ligne vit dans l'éditeur de préréglage (ouvert avant le scroll). */
  editor?: boolean;
}

export interface NavEntry {
  label: string;
  /** Fil d'Ariane affiché sous le libellé : « Paramètres › Discord › Notifications ». */
  breadcrumb: string;
  /** Recherche seulement : synonymes, anciens libellés (onglets fusionnés ou renommés), termes anglais. */
  keywords: string;
  target: NavTarget;
}

// ─── Fenêtres ────────────────────────────────────────────────────────────────

const WINDOW_KEYWORDS: Readonly<Record<WindowId, string>> = {
  encoding: "encoding profil réglages encodage",
  renaming: "renommage renaming rename noms fichiers",
  stats:    "stats dashboard tableau de bord",
  settings: "réglages settings options configuration",
  // Dock bas au lot 4 : la fenêtre « Logs » porte aussi les anciens noms (journal, console).
  logs:     "log journal journaux console événements",
  about:    "version rencodex runtime tauri encodeur codec hevc h265 h264 avc nvenc mises à jour update aide help",
};

/** Fil d'Ariane d'une fenêtre qui n'est pas un outil de premier niveau (ouverte par le menu Aide). */
const WINDOW_BREADCRUMB: Readonly<Partial<Record<WindowId, string>>> = { about: "Aide › À propos" };

/** Mots-clés des entrées du menu Aide (pas de `SECTIONS` : ces entrées n'ont pas de section). */
const HELP_KEYWORDS: Readonly<Record<string, string>> = {
  "Journal des modifications": "changelog nouveautés release notes de version historique des versions",
};

// ─── Sections ────────────────────────────────────────────────────────────────
// Libellés = ceux de la barre latérale (comme MENUS). Mots-clés = anciens libellés d'onglets
// (cf. NAV_LEGACY) et contenu de la section. Une section de NAV_ALLOWED absente d'ici est un bug (test d'intégrité).

interface SectionDef { label: string; keywords: string }

const SECTIONS: Readonly<Partial<Record<WindowId, Readonly<Record<string, SectionDef>>>>> = {
  encoding: {
    presets: { label: "Préréglages",  keywords: "profil profils conteneur pistes sous-titres langues audio par défaut éditeur mkv mp4 codec vidéo crf" },
    audio:   { label: "Audio",        keywords: "codec aac ac3 eac3 opus débit bitrate" },
    verify:  { label: "Vérification", keywords: "contrôle ffprobe intégrité taille source garde-fou" },
  },
  renaming: {
    template: { label: "Modèle",     keywords: "template tags ordre des tags nom libre variables" },
    langtags: { label: "Étiquettes", keywords: "langues vf vfq vostfr multi tag produit alias" },
    format:   { label: "Format et groupe", keywords: "format team groupe casse séparateurs saison épisode codec provider année" },
    groups:   { label: "Exclusions", keywords: "groupes tags providers ignorer liste noire" },
    preview:  { label: "Aperçu",     keywords: "nom généré résultat simulation" },
  },
  stats: {
    encodage:   { label: "Encodage",   keywords: "dashboard graphiques gain taille" },
    extraction: { label: "Extraction", keywords: "sous-titres extraits" },
    historique: { label: "Historique", keywords: "sessions anciens encodages" },
    fichiers:   { label: "Historique par fichier", keywords: "fichiers liste fichiers encodés détail réglages ancien nom détail fichier" },
  },
  settings: {
    appearance:    { label: "Apparence",     keywords: "interface animations thème couleurs police densité taille mouvement" },
    notifications: { label: "Notifications", keywords: "alertes synthèse fin de lot hevc av1" },
    ffmpeg:        { label: "FFmpeg",        keywords: "binaire ffmpeg.exe chemin version" },
    presets:       { label: "Chemins",       keywords: "dossier de sortie destination doublon existe déjà" },
    shortcuts:     { label: "Raccourcis",    keywords: "touches clavier ctrl bindings" },
    discord:       { label: "Discord",       keywords: "bot token salon notifications connexion" },
    transfer:      { label: "Transfert",     keywords: "export import configuration sauvegarde backup" },
  },
};

// ─── Construction ────────────────────────────────────────────────────────────

function windowEntries(): NavEntry[] {
  return WINDOW_IDS.map((id) => ({
    label: WINDOW_META[id].title,
    breadcrumb: WINDOW_BREADCRUMB[id] ?? WINDOW_META[id].title,
    keywords: WINDOW_KEYWORDS[id],
    target: { id },
  }));
}

/** Entrées de menu (une par fenêtre/section) puis sections sans entrée de menu : chaque section est joignable. */
function sectionEntries(): NavEntry[] {
  const out: NavEntry[] = [];
  const seen = new Set<string>();

  for (const menu of MENUS) {
    for (const entry of menu.entries) {
      if (entry.action.kind !== "window") continue; // « Visite guidée » : une action, pas une destination
      const { id, section, anchor } = entry.action;
      if (!section && !anchor) continue; // fenêtre entière (ex. À propos) : déjà couverte par windowEntries()
      const def = section ? SECTIONS[id]?.[section] : undefined;
      seen.add(`${id}|${section ?? ""}`);
      out.push({
        label: entry.label,
        breadcrumb: `${menu.label} › ${entry.label}`,
        keywords: [def?.keywords, menu.id === "help" ? `aide help ${HELP_KEYWORDS[entry.label] ?? ""}` : ""].filter(Boolean).join(" "),
        target: { id, section, ...(anchor ? { anchor } : {}) },
      });
    }
  }

  for (const id of WINDOW_IDS) {
    const key = WINDOW_NAV_KEY[id];
    if (!key) continue;
    for (const section of NAV_ALLOWED[key]) {
      const def = SECTIONS[id]?.[section];
      if (!def || seen.has(`${id}|${section}`)) continue;
      out.push({
        label: def.label,
        breadcrumb: `${WINDOW_META[id].title} › ${def.label}`,
        keywords: def.keywords,
        target: { id, section },
      });
    }
  }
  return out;
}

/** Groupes de la barre latérale (Encodage : Profil, Contrôle · Nommage : Règles, Résultat) : retirés du fil d'Ariane. */
const SIDEBAR_GROUP = /^(Profil|Contrôle|Règles|Résultat) › /;
const crumb = (windowId: WindowId, section: string): string =>
  `${WINDOW_META[windowId].title} › ${section.replace(SIDEBAR_GROUP, "")}`;

function indexEntries(): NavEntry[] {
  // `anchor ?? label` : même règle que goToEntry des pages (l'ancre par défaut est le libellé).
  const enc = ENCODING_INDEX.map<NavEntry>((e) => ({
    label: e.label,
    breadcrumb: crumb("encoding", e.section),
    keywords: e.keywords ?? "",
    target: { id: "encoding", section: e.tab, anchor: e.anchor ?? e.label, ...(e.editor ? { editor: true } : {}) },
  }));
  const ren = RENAMING_INDEX.map<NavEntry>((e) => ({
    label: e.label,
    breadcrumb: crumb("renaming", e.section),
    keywords: e.keywords ?? "",
    target: { id: "renaming", section: e.tab, anchor: e.anchor ?? e.label },
  }));
  const set = SETTINGS_INDEX.map<NavEntry>((e) => ({
    label: e.label,
    breadcrumb: `${WINDOW_META.settings.title} › ${e.section}`,
    keywords: e.keywords ?? "",
    target: { id: "settings", section: e.tab, ...(e.sub ? { sub: e.sub } : {}), anchor: e.anchor ?? e.label },
  }));
  const about: NavEntry = {
    label: "Mises à jour",
    breadcrumb: "Aide › À propos › Mises à jour",
    keywords: "update vérifier version téléchargement installer",
    target: { id: "about", anchor: "Mises à jour" },
  };
  return [...enc, ...ren, ...set, about];
}

/** Toutes les destinations, dans l'ordre de départage de la recherche : fenêtres, sections, puis réglages. */
export function buildNavEntries(): NavEntry[] {
  return [...windowEntries(), ...sectionEntries(), ...indexEntries()];
}

// ─── Recherche ───────────────────────────────────────────────────────────────

/** Forme attendue par `searchEntries` : `section` = fil d'Ariane (donc cherché lui aussi). */
type Indexed = SearchableEntry & { entry: NavEntry };

let cache: Indexed[] | null = null;
function indexed(): Indexed[] {
  return (cache ??= buildNavEntries().map((entry) => ({
    label: entry.label,
    section: entry.breadcrumb,
    keywords: entry.keywords,
    entry,
  })));
}

/**
 * Destinations correspondant à `query` (au plus `limit`). Requête vide → aucune destination : la palette
 * garde son comportement d'avant (liste des actions seule).
 */
export function searchNav(query: string, limit = 8): NavEntry[] {
  if (limit <= 0) return [];
  return searchEntries(query, indexed(), limit).map((i) => i.entry);
}

// ─── Fusion actions + destinations ───────────────────────────────────────────

export type PaletteItem<A> =
  | { kind: "action"; action: A }
  | { kind: "nav"; entry: NavEntry };

/** Actions d'abord (déjà filtrées par l'appelant), puis destinations : une commande exacte prime sur « aller à ». */
export function mergePaletteItems<A>(actions: readonly A[], destinations: readonly NavEntry[]): PaletteItem<A>[] {
  return [
    ...actions.map((action): PaletteItem<A> => ({ kind: "action", action })),
    ...destinations.map((entry): PaletteItem<A> => ({ kind: "nav", entry })),
  ];
}
