// ─────────────────────────────────────────────────────────────────────────────
// paletteModel.ts — destinations de la palette « Aller à » (Ctrl+K). Logique pure, testable
// (aucune dépendance Svelte / Tauri / DOM).
//
// La palette liste déjà les ACTIONS (raccourcis). Ce modèle ajoute les DESTINATIONS : une SECTION (= une fenêtre,
// un `WindowId`) ou une ligne précise de cette section (ancre). Il n'existe plus de destination « fenêtre
// entière » regroupant plusieurs sections. Il fusionne, sans second index :
//   1. une entrée par `WindowId` (les 23), libellée comme son entrée de menu (MENUS) ; Logs : son bouton du dock ;
//   2. les trois index de recherche existants : ENCODING_INDEX, RENAMING_INDEX, SETTINGS_INDEX (leur `window`).
// La recherche réutilise `searchEntries` (accents et casse ignorés ; tous les mots doivent correspondre).
//
// Les entrées de section passent AVANT les index : à score égal, `searchEntries` départage par ordre d'index,
// donc « audio » ou « discord » renvoie la section avant ses réglages.
// ─────────────────────────────────────────────────────────────────────────────

import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, searchEntries, type SearchableEntry } from "../prefs/settingsIndex";
import { MENUS, WINDOW_IDS, WINDOW_META, menuOf, type WindowId } from "./windowsModel";

/** Où mène une destination. Compatible avec `WindowRequest` : `windows.open(target)` suffit. */
export interface NavTarget {
  /** Section visée (un `WindowId` par section : jamais un groupe). */
  id: WindowId;
  /** Texte de la ligne à retrouver, scrollée et surlignée. Absent → haut de la fenêtre (ou ancre par défaut de l'id). */
  anchor?: string;
  /** Vue Discord (`NAV_ALLOWED.settingsDiscord`), pour `settings-discord`. */
  sub?: string;
  /** La ligne vit dans l'éditeur de préréglage (ouvert avant le scroll). */
  editor?: boolean;
}

export interface NavEntry {
  label: string;
  /** Fil d'Ariane affiché sous le libellé : « Paramètres › Bot Discord › Notifications ». */
  breadcrumb: string;
  /** Recherche seulement : synonymes, anciens libellés (onglets fusionnés ou renommés), termes anglais. */
  keywords: string;
  target: NavTarget;
}

// ─── Sections ────────────────────────────────────────────────────────────────
// Libellés et fil d'Ariane = ceux des menus (MENUS : pas de second vocabulaire). Mots-clés = anciens libellés d'onglets
// (Interface, Animations, Tags, Groupe…) et contenu de la section. Un `WindowId` absent d'ici est un bug (test d'intégrité).

const SECTION_KEYWORDS: Readonly<Record<WindowId, string>> = {
  "encoding-presets": "presets liste préréglages préréglage modifications comparaison comparer encoding",
  "encoding-preset-editor": "créer nouveau preset préréglage éditeur modifier profil conteneur pistes sous-titres langues audio par défaut mkv mp4 codec vidéo crf réglages encodage",
  "encoding-auto-assign": "attribution automatique presets profils type de contenu règles source film série animé résolution codec",
  "encoding-audio": "audio codec aac ac3 eac3 opus débit bitrate",
  "encoding-verify": "vérification contrôle ffprobe intégrité taille source garde-fou",
  "renaming-template": "modèle renommage renaming rename template tags ordre des tags nom libre variables noms fichiers",
  "renaming-langtags": "étiquettes tags de langue langues vf vfq vostfr multi tag produit alias",
  "renaming-format-team": "format et groupe qualité format team groupe casse séparateurs saison épisode codec provider année",
  "renaming-exclusions": "exclusions mots exclus groupes tags providers ignorer liste noire",
  "renaming-preview": "aperçu nom généré résultat simulation",
  "stats-encoding": "stats dashboard tableau de bord graphiques gain taille",
  "stats-extraction": "sous-titres extraits",
  "stats-history": "historique sessions anciens encodages",
  "stats-files": "fichiers liste fichiers encodés détail réglages ancien nom détail fichier",
  "settings-appearance": "réglages settings options configuration interface animations thème couleurs police densité taille mouvement",
  "settings-notifications": "alertes synthèse fin de lot hevc av1 windows toast centre de notifications récapitulatif",
  "settings-ffmpeg": "binaire ffmpeg.exe chemin version",
  "settings-paths": "chemins dossier de sortie destination doublon existe déjà",
  "settings-library": "bibliothèque tri trier ranger classement dossier série saison film animé plex jellyfin emby titre modèle racine organiser médiathèque",
  "settings-detection": "tmdb base de métadonnées clé api type de contenu animation animé cache réseau en ligne",
  "settings-shortcuts": "touches clavier ctrl bindings",
  "settings-discord": "discord bot token salon notifications connexion",
  "settings-backups": "sauvegarde backup restaurer fréquence automatique dossier historique export import configuration json transfert synchroniser machines",
  "help-about": "version rencodex runtime tauri encodeur codec hevc h265 h264 avc nvenc mises à jour update",
  "help-tour": "visite guidée tour découverte bienvenue premier lancement",
  "help-changelog": "changelog nouveautés release notes de version historique des versions",
  // Dock bas : la fenêtre « Logs » porte aussi les anciens noms (journal, console).
  logs: "log journal journaux console événements",
};

/** Mots-clés communs aux entrées du menu Aide (comme avant : « aide help » est cherchable). */
const HELP_COMMON = "aide help";

// ─── Construction ────────────────────────────────────────────────────────────

/** Une entrée par `WindowId`, dans l'ordre des menus puis Logs. */
function sectionEntries(): NavEntry[] {
  const out: NavEntry[] = [];
  for (const menu of MENUS) {
    for (const entry of menu.entries) {
      out.push({
        label: entry.label,
        breadcrumb: `${menu.label} › ${entry.label}`,
        keywords: [SECTION_KEYWORDS[entry.windowId], menu.id === "help" ? HELP_COMMON : ""].filter(Boolean).join(" "),
        target: { id: entry.windowId },
      });
    }
  }
  for (const id of WINDOW_IDS) {
    if (menuOf(id)) continue; // Logs : seule fenêtre sans menu
    out.push({
      label: WINDOW_META[id].title,
      breadcrumb: WINDOW_META[id].title,
      keywords: SECTION_KEYWORDS[id],
      target: { id },
    });
  }
  return out;
}

/** Fil d'Ariane d'une ligne d'index : « Encodage › Préréglages d'encodage › Conteneur ». */
const crumb = (prefix: string, section: string): string => `${prefix} › ${section}`;

function indexEntries(): NavEntry[] {
  // `anchor ?? label` : l'ancre par défaut est le libellé (même règle que `anchorOf`, windowSearch.ts).
  const enc = ENCODING_INDEX.map<NavEntry>((e) => ({
    label: e.label,
    breadcrumb: crumb("Encodage", e.section),
    keywords: e.keywords ?? "",
    target: { id: e.window, anchor: e.anchor ?? e.label, ...(e.editor ? { editor: true } : {}) },
  }));
  const ren = RENAMING_INDEX.map<NavEntry>((e) => ({
    label: e.label,
    breadcrumb: crumb("Nommage", e.section),
    keywords: e.keywords ?? "",
    target: { id: e.window, anchor: e.anchor ?? e.label },
  }));
  const set = SETTINGS_INDEX.map<NavEntry>((e) => ({
    label: e.label,
    breadcrumb: `Paramètres › ${e.section}`,
    keywords: e.keywords ?? "",
    target: { id: e.window, ...(e.sub ? { sub: e.sub } : {}), anchor: e.anchor ?? e.label },
  }));
  const about: NavEntry = {
    label: "Mises à jour",
    breadcrumb: "Aide › À propos › Mises à jour",
    keywords: "update vérifier version téléchargement installer",
    target: { id: "help-about", anchor: "Mises à jour" },
  };
  return [...enc, ...ren, ...set, about];
}

/** Toutes les destinations, dans l'ordre de départage de la recherche : sections, puis réglages. */
export function buildNavEntries(): NavEntry[] {
  return [...sectionEntries(), ...indexEntries()];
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
