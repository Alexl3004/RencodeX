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
import { MENUS, WINDOW_ALIASES, WINDOW_IDS, WINDOW_META, menuOf, type WindowId } from "./windowsModel";
import { spaceOf } from "./spacesModel";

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
  "encoding-preset-editor": "créer nouveau préréglage préréglage éditeur modifier profil conteneur pistes sous-titres langues audio par défaut mkv mp4 codec vidéo réglages encodage",
  "encoding-auto-assign": "attribution automatique presets profils type de contenu règles source film série animé résolution codec",
  "encoding-audio": "audio codec aac ac3 eac3 opus débit bitrate",
  "encoding-verify": "vérification contrôle ffprobe intégrité taille source garde-fou",
  "renaming-template": "modèle renommage renaming rename template gabarit nom de sortie nom d'origine plex jellyfin tags nom libre variables noms fichiers",
  "renaming-langtags": "étiquettes tags de langue langues vf vfq vostfr multi tag produit alias",
  "renaming-format-team": "format et groupe qualité format team groupe casse séparateurs saison épisode codec provider année",
  "renaming-exclusions": "exclusions mots exclus groupes tags providers ignorer liste noire",
  "renaming-preview": "aperçu nom généré résultat simulation",
  "releases": "calendrier sorties streaming anime série film épisode semaine netflix crunchyroll prime disney canal planning date suivre suivis ma liste rechercher titre début fin saison masquer masqués plateforme",
  "stats-encoding": "stats dashboard tableau de bord graphiques gain taille",
  "stats-extraction": "sous-titres extraits",
  "stats-history": "historique sessions anciens encodages",
  "stats-files": "fichiers liste fichiers encodés détail réglages ancien nom détail fichier",
  "settings-home": "réglages settings options configuration vue d'ensemble état services accueil paramètres",
  "settings-appearance": "réglages settings options configuration interface thème couleurs police densité taille",
  "settings-motion": "réglages animations mouvement transitions vitesse défilement fluide survol fondu zoom réduire accessibilité motion",
  "settings-notifications": "alertes synthèse fin de lot hevc av1 windows toast centre de notifications récapitulatif",
  "settings-ffmpeg": "binaire ffmpeg.exe chemin version",
  "settings-hardware": "matériel processeur cpu carte graphique gpu nvidia pilote vram ram mémoire disque stockage encodeur nvenc h264 h265 hevc av1 windows système configuration",
  "settings-paths": "sortie chemins dossiers et chemins dossier de sortie destination doublon existe déjà",
  "encoding-batch": "déroulement du lot revue récapitulatif avant le lot synthèse fin de lot rapport fin de fichier onglet infos",
  "settings-library": "rangement bibliothèque tri trier ranger classement dossier série saison film animé plex jellyfin emby titre modèle racine organiser médiathèque",
  "settings-detection": "tmdb base de métadonnées clé api type de contenu animation animé cache réseau en ligne",
  "settings-opensubtitles": "opensubtitles sous-titres srt recherche télécharger clé api identifiants mot de passe quota langues",
  "settings-shortcuts": "touches clavier ctrl bindings",
  "settings-discord": "discord bot token salon notifications connexion",
  "settings-backups": "sauvegarde backup restaurer fréquence automatique dossier historique export import configuration json transfert synchroniser machines",
  "help-about": "version rencodex runtime tauri encodeur codec hevc h265 h264 avc nvenc mises à jour update",
  "help-tour": "visite guidée tour découverte bienvenue premier lancement",
  "help-setup": "assistant configuration premier lancement bienvenue ffmpeg langues",
  "help-glossary": "lexique glossaire définitions vocabulaire mots techniques signification",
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
    if (menuOf(id) || WINDOW_ALIASES[id]) continue; // Logs : seule fenêtre sans menu ; un alias ouvre sa cible, déjà listée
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
    // Fil d'Ariane de l'espace qui affiche la section : Sortie, Rangement et Déroulement du lot sont sous Encodage.
    breadcrumb: crumb(spaceOf(e.window)?.label ?? "Paramètres", e.section),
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
 * garde son comportement d'avant (liste des actions seule). Quand la recherche par mots ne remplit pas la
 * liste, on complète par une correspondance approchée sur le libellé (« dtc » → Détection).
 */
export function searchNav(query: string, limit = 8): NavEntry[] {
  if (limit <= 0) return [];
  const exact = searchEntries(query, indexed(), limit).map((i) => i.entry);
  if (exact.length >= limit || !query.trim()) return exact;
  const seen = new Set(exact);
  const fuzzy = fuzzyRank(query, buildNavCache(), (e) => e.label).filter((e) => !seen.has(e));
  return [...exact, ...fuzzy].slice(0, limit);
}

function buildNavCache(): NavEntry[] {
  return indexed().map((i) => i.entry);
}

// ─── Correspondance approchée ────────────────────────────────────────────────

const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Score d'une correspondance « sous-séquence » : les lettres de `query` apparaissent dans `text` dans l'ordre
 * (accents et casse ignorés). Bonus pour un début de mot et pour des lettres consécutives, malus pour les trous.
 * `null` = aucune correspondance. Les espaces de la requête sont ignorés.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = fold(query).replace(/\s+/g, "");
  if (!q) return null;
  const t = fold(text);
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    const at = t.indexOf(ch, ti);
    if (at === -1) return null;
    const wordStart = at === 0 || /[\s:/›\-_(]/.test(t[at - 1]);
    score += 1;
    if (wordStart) score += 3;
    if (at === prev + 1) score += 2;
    score -= Math.min(at - ti, 3) * 0.25;
    prev = at;
    ti = at + 1;
  }
  return score - t.length * 0.01; // à score égal, le libellé le plus court d'abord
}

/** Éléments qui correspondent à `query` (sous-séquence), du meilleur au moins bon ; ordre d'origine à égalité. */
export function fuzzyRank<T>(query: string, items: readonly T[], textOf: (item: T) => string): T[] {
  const scored: { item: T; score: number; i: number }[] = [];
  items.forEach((item, i) => {
    const score = fuzzyScore(query, textOf(item));
    if (score !== null) scored.push({ item, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.item);
}

// ─── Préfixes de requête et récents ──────────────────────────────────────────

export type PaletteMode = "all" | "actions" | "nav";

/** `>` = actions seules, `@` = destinations seules (comme VS Code) ; sans préfixe : les deux. */
export function parsePaletteQuery(raw: string): { mode: PaletteMode; text: string } {
  const t = raw.trimStart();
  if (t.startsWith(">")) return { mode: "actions", text: t.slice(1).trim() };
  if (t.startsWith("@")) return { mode: "nav", text: t.slice(1).trim() };
  return { mode: "all", text: raw.trim() };
}

/** Nombre d'actions récentes mémorisées. */
export const PALETTE_RECENTS_MAX = 5;

/** Ajoute `id` en tête des récents (sans doublon), au plus `max`. Ne modifie pas `recents`. */
export function pushRecent(recents: readonly string[], id: string, max = PALETTE_RECENTS_MAX): string[] {
  return [id, ...recents.filter((r) => r !== id)].slice(0, max);
}

/** Lecture tolérante d'une valeur enregistrée : tableau de chaînes, sinon vide. */
export function sanitizeRecents(raw: unknown, max = PALETTE_RECENTS_MAX): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length > 0))].slice(0, max);
}

// ─── Fusion actions + destinations ───────────────────────────────────────────

export type PaletteItem<A> =
  | { kind: "action"; action: A }
  | { kind: "toggle"; toggle: ToggleItem }
  | { kind: "nav"; entry: NavEntry };

/** Actions d'abord (déjà filtrées par l'appelant), puis réglages basculables, puis destinations : une commande exacte prime sur « aller à ». */
export function mergePaletteItems<A>(
  actions: readonly A[],
  destinations: readonly NavEntry[],
  toggles: readonly ToggleItem[] = [],
): PaletteItem<A>[] {
  return [
    ...actions.map((action): PaletteItem<A> => ({ kind: "action", action })),
    ...toggles.map((toggle): PaletteItem<A> => ({ kind: "toggle", toggle })),
    ...destinations.map((entry): PaletteItem<A> => ({ kind: "nav", entry })),
  ];
}

/** Qualité d'une correspondance, de la meilleure (0) à l'approchée (4). */
export function matchTier(query: string, label: string, hay: string): number {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const split = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const inLabel = split(label);
  const inHay = split(hay);
  if (terms.every((t) => inLabel.includes(t))) return 0;
  if (terms.every((t) => inLabel.some((w) => w.startsWith(t)))) return 1;
  if (terms.every((t) => inLabel.includes(t) || inHay.includes(t))) return 2;
  return terms.every((t) => fold(`${label} ${hay}`).includes(t)) ? 3 : 4;
}

/**
 * Classe les résultats d'une recherche : Entrée lance le premier, il doit donc être le bon. Les blocs (actions, réglages,
 * destinations) restent entiers, celui qui contient la meilleure correspondance passe devant. Les correspondances
 * approchées ne servent que si rien d'autre ne correspond. Requête vide : ordre inchangé.
 */
export function rankPaletteItems<A>(query: string, items: readonly PaletteItem<A>[], actionText: (a: A) => { label: string; hay: string }): PaletteItem<A>[] {
  if (!query.trim()) return [...items];
  const tierOf = (it: PaletteItem<A>): number => {
    if (it.kind === "toggle") return matchTier(query, it.toggle.label, `${it.toggle.breadcrumb} ${it.toggle.keywords}`);
    if (it.kind === "nav") return matchTier(query, it.entry.label, `${it.entry.breadcrumb} ${it.entry.keywords}`);
    const t = actionText(it.action);
    return matchTier(query, t.label, t.hay);
  };
  const scored = items.map((it, i) => ({ it, i, tier: tierOf(it) }));
  const kept = scored.some((x) => x.tier < 4) ? scored.filter((x) => x.tier < 4) : scored;
  const best = new Map<string, number>();
  for (const x of kept) best.set(x.it.kind, Math.min(best.get(x.it.kind) ?? 9, x.tier));
  const order = ["action", "toggle", "nav"];
  return kept
    .sort((a, b) => best.get(a.it.kind)! - best.get(b.it.kind)! || order.indexOf(a.it.kind) - order.indexOf(b.it.kind) || a.tier - b.tier || a.i - b.i)
    .map((x) => x.it);
}

// ─── Réglages basculables ────────────────────────────────────────────────────

/** Réglages Oui/Non proposés dans la palette : les mêmes que les bascules du menu Paramètres (pas de nouveau réglage). */
export type ToggleId = "lightMode" | "verifyEnabled" | "startRecap" | "batchRun" | "batchSummary" | "autoOpenInfos" | "nativeBatch" | "nativeFile";

export interface ToggleDef {
  id: ToggleId;
  label: string;
  /** Recherche seulement : synonymes. */
  keywords: string;
  /** Fil d'Ariane affiché sous le libellé. */
  breadcrumb: string;
}

export const PALETTE_TOGGLES: readonly ToggleDef[] = [
  { id: "lightMode", label: "Mode clair", keywords: "apparence thème sombre clair dark light nuit jour mode d'affichage", breadcrumb: "Paramètres › Apparence" },
  { id: "verifyEnabled", label: "Vérifier chaque fichier après l'encodage", keywords: "vérification contrôle ffprobe intégrité verify", breadcrumb: "Encodage › Vérification" },
  { id: "startRecap", label: "Revue avant l'encodage", keywords: "récapitulatif confirmation lancer démarrer résumé recap", breadcrumb: "Encodage › Déroulement du lot" },
  { id: "batchRun", label: "Lot en cours au lancement", keywords: "progression avancement rendu encodage en cours tableau du lot afficher lancement", breadcrumb: "Encodage › Déroulement du lot" },
  { id: "batchSummary", label: "Synthèse à la fin d'un lot", keywords: "fin de lot résumé bilan terminé summary", breadcrumb: "Encodage › Déroulement du lot" },
  { id: "autoOpenInfos", label: "Rapport à la fin d'un fichier", keywords: "inspecteur ouverture automatique fichier terminé infos onglet", breadcrumb: "Encodage › Déroulement du lot" },
  { id: "nativeBatch", label: "Notification Windows à la fin d'un lot", keywords: "notification native centre de notifications toast fin de lot windows", breadcrumb: "Paramètres › Notifications et Windows" },
  { id: "nativeFile", label: "Notification Windows pour chaque fichier", keywords: "notification native centre de notifications toast fichier windows", breadcrumb: "Paramètres › Notifications et Windows" },
];

export type ToggleValues = Readonly<Record<ToggleId, boolean>>;

/** Un réglage proposé, avec sa valeur actuelle. */
export interface ToggleItem extends ToggleDef {
  on: boolean;
}

/** « Oui » / « Non » : le libellé de la valeur actuelle, affiché à droite de la ligne. */
export const toggleValueLabel = (on: boolean): string => (on ? "Oui" : "Non");

/**
 * Réglages correspondant à `query` (tous les mots présents dans libellé, fil d'Ariane ou mots-clés ; sinon sous-séquence
 * sur le libellé). Requête vide → aucun : la liste vide de la palette reste celle des actions.
 */
export function searchToggles(query: string, values: ToggleValues, limit = 3): ToggleItem[] {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || limit <= 0) return [];
  const items = PALETTE_TOGGLES.map<ToggleItem>((d) => ({ ...d, on: values[d.id] }));
  const hay = (t: ToggleItem) => fold(`${t.label} ${t.breadcrumb} ${t.keywords}`);
  const exact = items.filter((t) => tokens.every((w) => hay(t).includes(w)));
  const seen = new Set(exact);
  const fuzzy = fuzzyRank(query, items, (t) => t.label).filter((t) => !seen.has(t));
  return [...exact, ...fuzzy].slice(0, limit);
}

// ─── Actions indisponibles ───────────────────────────────────────────────────

/** État qui décide de la disponibilité d'une action (le même que celui des gardes de ShortcutManager). */
export interface PaletteContext {
  encoding: boolean;
  extractingSubs: boolean;
}

const WHILE_ENCODING: ReadonlySet<string> = new Set(["extract-subs", "cycle-preset", "create-preset", "open-studio"]);

/**
 * Raison pour laquelle une action de la palette est indisponible, ou `null` si elle l'est. Reprend les gardes de
 * ShortcutManager (qui refusent l'action en silence au clavier) : la palette les affiche au lieu de les cacher.
 */
export function disabledReason(id: string, ctx: PaletteContext): string | null {
  if (WHILE_ENCODING.has(id)) return ctx.encoding ? "Indisponible pendant l'encodage" : null;
  if (id === "clear-session") return ctx.encoding || ctx.extractingSubs ? "Indisponible pendant un traitement" : null;
  if (id === "pause-resume") return ctx.encoding || ctx.extractingSubs ? null : "Aucun traitement en cours";
  return null;
}
