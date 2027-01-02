// ─────────────────────────────────────────────────────────────────────────────
// windowsModel.ts — logique pure des fenêtres d'outils (testable, sans DOM ni Svelte).
//
// UNE FENÊTRE = UNE SECTION (1/2). Chaque section a son propre `WindowId` (« encoding-audio »,
// « settings-ffmpeg »…) : il n'y a plus de fenêtre « Encodage » qui contiendrait plusieurs sections.
//
// Une seule fenêtre est ouverte à la fois, et en ouvrir une SECONDE REMPLACE la première (comme les Paramètres de
// Windows) : la garde de fermeture de la fenêtre remplacée est consultée avant (confirmation si des modifications
// seraient perdues), refus → rien ne change. L'Accueil reste affiché derrière (fenêtres non modales).
// Rouvrir la fenêtre déjà visible est permis : ancre, sous-onglet Discord.
//
// `seq` est une « époque de montage » : elle ne change que si le contenu doit être (re)monté — fenêtre
// différente, ou sous-onglet Discord différent de celui déjà affiché. Rouvrir la même fenêtre ne remonte rien.
//
// UN COMPOSANT PAR FENÊTRE (2/3) : chaque `WindowId` est rendu par SON wrapper (`src/ui/windows/<Id>Window.svelte`), qui
// affiche une seule section, sans barre latérale ni onglets. Les anciennes pages à barre latérale (EncodingSettings,
// RenamingSettings, Dashboard, Settings) n'existent plus.
//
// Ce fichier reste PUR : les composants Svelte ne sont pas importés ici (ils ne se chargent pas sous Vitest).
// `WINDOWS_CONTENT` désigne le composant par une clé ; AppWindow.svelte résout clé → composant.
// ─────────────────────────────────────────────────────────────────────────────

import { NAV_ALLOWED, type NavState } from "./navModel";

export const WINDOW_IDS = [
  "encoding-presets", "encoding-preset-editor", "encoding-auto-assign", "encoding-audio", "encoding-verify", "encoding-batch",
  "renaming-template", "renaming-langtags", "renaming-format-team", "renaming-exclusions", "renaming-preview",
  "releases",
  "stats-encoding", "stats-extraction", "stats-history", "stats-files",
  "settings-home", "settings-appearance", "settings-motion", "settings-notifications", "settings-ffmpeg", "settings-hardware", "settings-paths", "settings-library", "settings-detection", "settings-opensubtitles",
  "settings-shortcuts", "settings-discord", "settings-backups",
  "help-about", "help-tour", "help-setup", "help-glossary", "help-changelog",
  "logs",
] as const;

export type WindowId = (typeof WINDOW_IDS)[number];

/** Les fenêtres Paramètres (accueil compris). La seule garde de fermeture de l'app (Discord › Connexion) est posée par `settings-discord`. */
export const SETTINGS_WINDOW_IDS: readonly WindowId[] = WINDOW_IDS.filter((id) => id.startsWith("settings-"));

export interface WindowRequest {
  id: WindowId;
  /** Ancre (texte de la ligne à retrouver dans la page) : scroll + surlignage après ouverture. Absente → ancre par défaut de la fenêtre (`WINDOW_DEFAULT_ANCHOR`), sinon haut de la fenêtre. */
  anchor?: string;
  /** Sous-vue (`NAV_ALLOWED.settingsDiscord` ou `.settingsNotifications`), seulement pour `settings-discord` et `settings-notifications`. Inconnue → ignorée. */
  sub?: string;
  /** La ligne vit dans l'éditeur de préréglage (`encoding-preset-editor`) : il doit être ouvert avant le scroll. */
  editor?: boolean;
}

export interface WindowsState {
  current: WindowRequest | null;
  /** Époque de montage du contenu (voir en-tête). */
  seq: number;
}

export const INITIAL_WINDOWS_STATE: WindowsState = { current: null, seq: 0 };

export function isWindowId(v: unknown): v is WindowId {
  return typeof v === "string" && (WINDOW_IDS as readonly string[]).includes(v);
}

/** Fenêtres qui ont des sous-vues, et la clé de `NAV_ALLOWED` qui liste les vues valides de chacune. */
const SUB_NAV_KEY: Partial<Record<WindowId, keyof NavState>> = {
  "settings-discord": "settingsDiscord",
  "settings-notifications": "settingsNotifications",
};

/** Sous-vue demandée si elle est valide pour cette fenêtre, sinon `undefined`. */
export function resolveSub(
  id: WindowId,
  sub: string | undefined,
  allowed: Readonly<Record<keyof NavState, readonly string[]>> = NAV_ALLOWED,
): string | undefined {
  const key = SUB_NAV_KEY[id];
  if (!key || !sub) return undefined;
  return allowed[key].includes(sub) ? sub : undefined;
}

/** Ancre effective d'une demande : celle demandée, sinon l'ancre par défaut de la fenêtre (ex. Journal des modifications). */
export function resolveAnchor(req: WindowRequest): string | undefined {
  return req.anchor ?? WINDOW_DEFAULT_ANCHOR[req.id];
}

/**
 * Ouvre `req.id`. Retourne le MÊME objet d'état quand rien ne change, et dans ces cas :
 *   - id inconnu ;
 *   - fenêtre-recouvrement (`help-tour` : la visite n'est pas une fenêtre, voir `isOverlayWindow`) ;
 *   - la même fenêtre est déjà affichée, sans nouvelle ancre ni nouveau sous-onglet.
 * Une AUTRE fenêtre est déjà ouverte → elle est REMPLACÉE (contenu remonté : `seq` change). Le store consulte avant
 * sa garde de fermeture (`discardsCurrent`).
 * `shownSub` = sous-vue actuellement affichée (par défaut : celui de la demande précédente) ; il sert
 * à décider d'un remontage.
 */
export function openWindow(state: WindowsState, req: WindowRequest, shownSub?: string): WindowsState {
  if (!isWindowId(req.id) || isOverlayWindow(req.id)) return state;
  const cur = state.current;

  const sub = resolveSub(req.id, req.sub);
  const anchor = resolveAnchor(req);

  if (cur && cur.id !== req.id) return { current: { id: req.id, anchor, sub }, seq: state.seq + 1 };
  if (cur) {
    const remount = sub !== undefined && sub !== (shownSub ?? cur.sub);
    if (!remount && anchor === cur.anchor) return state;
    return { current: { id: req.id, anchor, sub: sub ?? cur.sub }, seq: remount ? state.seq + 1 : state.seq };
  }
  return { current: { id: req.id, anchor, sub }, seq: state.seq + 1 };
}

/**
 * L'ouverture `next` fait-elle PERDRE le contenu actuellement affiché ? Oui quand une autre fenêtre la remplace, ou
 * que la même fenêtre est remontée (autre sous-onglet Discord) : la garde de la fenêtre courante doit être
 * consultée avant d'appliquer `next`. Ouvrir sans rien changer (`next === state`) ou naviguer à l'intérieur de la
 * page déjà montée (ancre seule) ne perd rien.
 */
export function discardsCurrent(state: WindowsState, next: WindowsState): boolean {
  const cur = state.current;
  if (!cur || next === state) return false;
  return next.current?.id !== cur.id || next.seq !== state.seq;
}

// ─── Gardes de fermeture ─────────────────────────────────────────────────────

/** `true` = la fenêtre peut être fermée / remplacée ; `false` = l'utilisateur reste (rien n'est perdu). */
export type CloseGuard = () => Promise<boolean>;

/**
 * Registre des gardes, une par fenêtre. Une fenêtre sans garde se ferme toujours. Une garde qui lève une
 * exception ne bloque pas la fermeture (une fenêtre impossible à fermer serait pire) : l'erreur est journalisée.
 */
export function createGuardRegistry() {
  const guards = new Map<WindowId, CloseGuard>();
  return {
    register(id: WindowId, fn: CloseGuard): void { guards.set(id, fn); },
    /** Avec `fn` : ne retire que sa propre garde (un remontage qui a déjà réenregistré la sienne n'est pas touché). */
    unregister(id: WindowId, fn?: CloseGuard): void {
      if (fn === undefined || guards.get(id) === fn) guards.delete(id);
    },
    has: (id: WindowId): boolean => guards.has(id),
    async check(id: WindowId): Promise<boolean> {
      const guard = guards.get(id);
      if (!guard) return true;
      try {
        return (await guard()) !== false;
      } catch (e) {
        console.error(`[windows] garde « ${id} » en erreur, fermeture autorisée :`, e);
        return true;
      }
    },
  };
}

export type GuardRegistry = ReturnType<typeof createGuardRegistry>;

/** Ferme la fenêtre courante (ou seulement `id` s'il est donné et correspond). */
export function closeWindow(state: WindowsState, id?: WindowId): WindowsState {
  if (!state.current) return state;
  if (id !== undefined && state.current.id !== id) return state;
  return { current: null, seq: state.seq };
}

export const anyOpen = (s: WindowsState): boolean => s.current !== null;
export const isOpen = (s: WindowsState, id: WindowId): boolean => s.current?.id === id;

// ─── Fenêtres : titre et dimensions par défaut ───────────────────────────────

export interface WindowMeta {
  title: string;
  /** Dimensions par défaut en px (plafonnées à la fenêtre de l'app). */
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
}

const TOOL: Omit<WindowMeta, "title"> = { width: 860, height: 520, minWidth: 560, minHeight: 320 };
const HELP: Omit<WindowMeta, "title"> = { width: 640, height: 520, minWidth: 480, minHeight: 320 };

// Titre = « Groupe › Section » (même fil d'Ariane que la palette). Dimensions inchangées par ce lot (à ajuster au 3/3).
export const WINDOW_META: Readonly<Record<WindowId, WindowMeta>> = {
  "encoding-presets":     { title: "Encodage › Bibliothèque des préréglages", ...TOOL },
  "encoding-preset-editor": { title: "Encodage › Créer / modifier un préréglage", ...TOOL },
  "encoding-auto-assign": { title: "Encodage › Attribution automatique", ...TOOL },
  "encoding-audio":       { title: "Encodage › Règles audio",           ...TOOL },
  "encoding-verify":      { title: "Encodage › Vérification des encodages",    ...TOOL },
  "encoding-batch":       { title: "Encodage › Déroulement du lot",        ...TOOL },
  "renaming-template":    { title: "Nommage › Nom de sortie",              ...TOOL },
  "renaming-langtags":    { title: "Nommage › Langues",       ...TOOL },
  "renaming-format-team": { title: "Nommage › Nom de sortie", ...TOOL },  // alias : ouvre « renaming-template »
  "renaming-exclusions":  { title: "Nommage › Mots exclus",       ...TOOL },
  "renaming-preview":     { title: "Nommage › Banc d'essai",           ...TOOL },
  "releases":             { title: "Calendrier", ...TOOL },
  "stats-encoding":       { title: "Statistiques › Encodage",    ...TOOL },
  "stats-extraction":     { title: "Statistiques › Extraction",  ...TOOL },
  "stats-history":        { title: "Statistiques › Historique des encodages",  ...TOOL },
  "stats-files":          { title: "Statistiques › Historique par fichier", ...TOOL },
  "settings-home":          { title: "Paramètres",                 ...TOOL },
  "settings-appearance":    { title: "Paramètres › Apparence",     ...TOOL },
  "settings-motion":        { title: "Paramètres › Animations",    ...TOOL },
  "settings-notifications": { title: "Paramètres › Notifications et Windows", ...TOOL },
  "settings-ffmpeg":        { title: "Paramètres › FFmpeg",        ...TOOL },
  "settings-hardware":      { title: "Paramètres › Matériel",      ...TOOL },
  "settings-paths":         { title: "Encodage › Sortie",                ...TOOL },
  "settings-library":       { title: "Encodage › Rangement",       ...TOOL },
  "settings-detection":     { title: "Paramètres › Détection (TMDB)",  ...TOOL },
  "settings-opensubtitles": { title: "Paramètres › OpenSubtitles", ...TOOL },
  "settings-shortcuts":     { title: "Paramètres › Raccourcis",    ...TOOL },
  "settings-discord":       { title: "Paramètres › Bot Discord",       ...TOOL },
  "settings-backups":       { title: "Paramètres › Sauvegardes et réinitialisation",   ...TOOL },
  "help-about":     { title: "Aide › À propos",                    ...HELP },
  "help-tour":      { title: "Aide › Visite guidée",               ...HELP },
  "help-setup":     { title: "Aide › Assistant de configuration",  ...HELP },
  "help-glossary":  { title: "Aide › Lexique",                      ...HELP },
  "help-changelog": { title: "Aide › Journal des modifications",   ...HELP },
  logs:             { title: "Activité", width: 440, height: 440, minWidth: 340, minHeight: 280 },
};

// ─── Contenu : WindowId → composant ──────────────────────────────────────────

/**
 * Composant affiché par une fenêtre, désigné par une CLÉ (ce fichier ne peut pas importer de `.svelte` : voir en-tête).
 * Une clé = un wrapper `src/ui/windows/<Clé>.svelte`, jamais partagée entre deux ids. Exceptions assumées :
 *   - `LogConsole` : la console de logs, inchangée (`src/ui/Log/LogConsole.svelte`) ;
 *   - `tour`       : pas de fenêtre mais un recouvrement lancé par le store : la visite guidée (`help-tour`, TourOverlay)
 *                    ou l'assistant de configuration (`help-setup`, OnboardingModal).
 */
export type WindowContentKey =
  | "EncodingPresetsWindow" | "EncodingPresetEditorWindow" | "EncodingAutoAssignWindow" | "EncodingAudioWindow" | "EncodingVerifyWindow" | "EncodingBatchWindow"
  | "RenamingTemplateWindow" | "RenamingLangtagsWindow" | "RenamingExclusionsWindow" | "RenamingPreviewWindow"
  | "ReleasesWindow"
  | "StatsEncodingWindow" | "StatsExtractionWindow" | "StatsHistoryWindow" | "StatsFilesWindow"
  | "SettingsHomeWindow" | "SettingsAppearanceWindow" | "SettingsMotionWindow" | "SettingsNotificationsWindow" | "SettingsFfmpegWindow" | "SettingsHardwareWindow" | "SettingsPathsWindow" | "SettingsLibraryWindow"
  | "SettingsDetectionWindow" | "SettingsOpenSubtitlesWindow" | "SettingsShortcutsWindow" | "SettingsDiscordWindow" | "SettingsBackupsWindow"
  | "HelpAboutWindow" | "HelpGlossaryWindow" | "HelpChangelogWindow"
  | "LogConsole" | "tour";

export const WINDOWS_CONTENT: Readonly<Record<WindowId, WindowContentKey>> = {
  "encoding-presets": "EncodingPresetsWindow", "encoding-preset-editor": "EncodingPresetEditorWindow", "encoding-auto-assign": "EncodingAutoAssignWindow",
  "encoding-audio": "EncodingAudioWindow", "encoding-verify": "EncodingVerifyWindow", "encoding-batch": "EncodingBatchWindow",
  "renaming-template": "RenamingTemplateWindow", "renaming-langtags": "RenamingLangtagsWindow",
  "renaming-format-team": "RenamingTemplateWindow", /* alias, jamais monté (WINDOW_ALIASES) */ "renaming-exclusions": "RenamingExclusionsWindow", "renaming-preview": "RenamingPreviewWindow",
  "releases": "ReleasesWindow",
  "stats-encoding": "StatsEncodingWindow", "stats-extraction": "StatsExtractionWindow", "stats-history": "StatsHistoryWindow", "stats-files": "StatsFilesWindow",
  "settings-home": "SettingsHomeWindow", "settings-appearance": "SettingsAppearanceWindow", "settings-motion": "SettingsMotionWindow", "settings-notifications": "SettingsNotificationsWindow", "settings-ffmpeg": "SettingsFfmpegWindow", "settings-hardware": "SettingsHardwareWindow",
  "settings-paths": "SettingsPathsWindow", "settings-library": "SettingsLibraryWindow", "settings-detection": "SettingsDetectionWindow", "settings-opensubtitles": "SettingsOpenSubtitlesWindow", "settings-shortcuts": "SettingsShortcutsWindow", "settings-discord": "SettingsDiscordWindow",
  "settings-backups": "SettingsBackupsWindow",
  "help-about": "HelpAboutWindow", "help-glossary": "HelpGlossaryWindow", "help-changelog": "HelpChangelogWindow",
  "help-tour": "tour", "help-setup": "tour",
  logs: "LogConsole",
};

/** `true` pour les ids qui ne sont pas des fenêtres mais des recouvrements (visite guidée, assistant). */
export const isOverlayWindow = (id: WindowId): boolean => WINDOWS_CONTENT[id] === "tour";

/**
 * Fenêtres-alias : leur ouverture affiche une autre fenêtre (windows.svelte.ts) et elles ne sont pas une section de leur
 * espace (spacesModel.ts). « Créer / modifier un préréglage » vit désormais dans la fiche de la Bibliothèque des préréglages :
 * l'entrée reste (menus, palette, recherche) mais ouvre la bibliothèque, l'éditeur en création ou en modification.
 */
/**
 * Fenêtres-alias : l'id reste valide (raccourcis, mémoire des espaces, anciennes ancres) mais ouvre sa cible.
 * « Mise en forme » a fusionné dans « Nom de sortie » (`renaming-template`).
 */
export const WINDOW_ALIASES: Partial<Record<WindowId, WindowId>> = {
  "encoding-preset-editor": "encoding-presets",
  "renaming-format-team": "renaming-template",
};

/** Ancre appliquée quand la demande n'en porte pas. Le Journal est désormais sa propre fenêtre : l'ancre ne fait plus que surligner son titre. */
export const WINDOW_DEFAULT_ANCHOR: Readonly<Partial<Record<WindowId, string>>> = {
  "help-changelog": "Journal des modifications",
};

// ─── Barre de menus ──────────────────────────────────────────────────────────

export type MenuId = "file" | "encoding" | "renaming" | "releases" | "stats" | "settings" | "help";

/**
 * Sous-menus d'un menu de la barre. « presets » : sous-menu déroulant d'Encodage. « presets-actions » : fenêtres
 * ouvertes par un élément dédié du menu (« Créer un préréglage… », « Attribution automatique… ») : référencées ici pour
 * la palette et les tests, mais jamais listées comme entrées génériques.
 * « backups » (Paramètres › Sauvegardes ▸ : sauvegarde, export, import), « about » (Aide › À propos ▸), « notifications » et « display » (Paramètres ›
 * Notifications ▸ / Affichage ▸), « opensubtitles » (Paramètres › OpenSubtitles ▸), « naming-template » / « naming-format » / « naming-team » / « naming-preview » (Nommage › Modèle ▸ / Format ▸ /
 * Team ▸ / Aperçu ▸), « encoding-audio » / « encoding-verify » (Encodage › Règles audio ▸ / Vérification ▸) : sous-menus « en ligne » (voir
 * `INLINE_SUBMENUS`) : l'entrée qui les porte devient le déclencheur du sous-menu, à sa place dans le menu, et
 * sa fenêtre s'ouvre par la dernière ligne du sous-menu (« Gérer les sauvegardes… », « Ouvrir À propos… »).
 */
export type SubmenuId = "presets" | "presets-actions" | InlineSubmenuId;

/** Sous-menus « en ligne » : portés par une entrée qui devient leur déclencheur (voir `INLINE_SUBMENUS`). */
export type InlineSubmenuId =
  | "backups" | "about" | "notifications" | "display" | "motion" | "discord" | "detection" | "opensubtitles"
  | "naming-template" | "naming-preview"
  | "encoding-audio" | "encoding-verify" | "library" | "output" | "ffmpeg" | "naming-langtags";

/** Sous-menus dont le déclencheur remplace, à sa position, l'entrée qui les porte (contenu : `helpMenuModel`, `settingsMenuModel`). */
export const INLINE_SUBMENUS: readonly InlineSubmenuId[] = [
  "backups", "about", "notifications", "display", "motion", "discord", "detection", "opensubtitles",
  "naming-template", "naming-preview",
  "encoding-audio", "encoding-verify", "library", "output", "ffmpeg", "naming-langtags",
];

/**
 * Libellé de chaque sous-menu en ligne : texte du déclencheur ET nom accessible du panneau latéral. Il peut différer de
 * l'entrée qui le porte (ex. « Team ▸ » ouvre la section Assemblage de « Mise en forme »).
 */
export const INLINE_SUBMENU_LABELS: Readonly<Record<InlineSubmenuId, string>> = {
  backups: "Sauvegardes",
  about: "À propos",
  notifications: "Notifications",
  display: "Apparence",
  motion: "Animations",
  discord: "Bot Discord",
  detection: "Détection",
  opensubtitles: "OpenSubtitles",
  "naming-template": "Nom de sortie",
  "naming-preview": "Banc d'essai",
  "encoding-audio": "Règles audio",
  "encoding-verify": "Vérification",
  library: "Rangement",
  output: "Dossier de sortie",
  ffmpeg: "FFmpeg",
  "naming-langtags": "Langues",
};

export interface MenuEntry {
  label: string;
  /** Section (ou fenêtre d'Aide) ouverte par l'entrée. */
  windowId: WindowId;
  /** Absent : l'entrée est au niveau du menu. Présent : elle est rangée dans ce sous-menu (après ses entrées dynamiques). */
  parent?: SubmenuId;
  /** Un trait sépare cette entrée de la précédente (groupes d'entrées simples). */
  separatorBefore?: true;
}

export interface MenuDef {
  id: MenuId;
  label: string;
  /** Valeur de `data-tour` du déclencheur (la visite guidée pointe encore ces noms jusqu'au lot 6). */
  dataTour?: string;
  entries: MenuEntry[];
}

const item = (label: string, windowId: WindowId, parent?: SubmenuId): MenuEntry =>
  parent ? { label, windowId, parent } : { label, windowId };
/** Même entrée, précédée d'un trait. */
const afterSeparator = (e: MenuEntry): MenuEntry => ({ ...e, separatorBefore: true });

/** Libellé du sous-menu « Préréglages » (1re entrée du menu Encodage). Son contenu est dynamique : voir presetsMenuModel.ts. */
export const PRESETS_SUBMENU_LABEL = "Préréglages";

// Libellés des sections : un seul vocabulaire, repris par la palette (paletteModel.ts) et les titres de fenêtre.
export const MENUS: readonly MenuDef[] = [
  // « Fichier » : aucune fenêtre d'outil, ses entrées sont des actions (ouvrir, dossiers récents…) rendues par MenuBar.
  { id: "file", label: "Fichier", dataTour: "menu-file", entries: [] },
  {
    id: "encoding", label: "Encodage",
    entries: [
      item("Bibliothèque des préréglages…", "encoding-presets", "presets"),
      item("Créer un préréglage…", "encoding-preset-editor", "presets-actions"),
      item("Attribution automatique…", "encoding-auto-assign", "presets-actions"),
      item("Règles audio", "encoding-audio", "encoding-audio"),
      item("Vérification des encodages", "encoding-verify", "encoding-verify"),
      // Tout ce qui concerne le résultat d'un lot vit dans l'espace Encodage (un seul endroit où chercher) :
      // « Sortie » (ex-« Fichier › Dossiers et chemins ») et « Rangement » (ex-« Paramètres › Bibliothèque »).
      item("Sortie", "settings-paths", "output"),
      item("Rangement", "settings-library", "library"),
      item("Déroulement du lot", "encoding-batch"),
    ],
  },
  {
    id: "renaming", label: "Nommage",
    entries: [
      // Une seule page « Nom de sortie » (structure, mise en forme, team) et un seul sous-menu rapide : modèles, puis
      // mise en forme et team en second niveau (trois entrées ouvraient la même page).
      item("Nom de sortie", "renaming-template", "naming-template"),
      item("Langues", "renaming-langtags", "naming-langtags"),
      item("Mots exclus", "renaming-exclusions"),
      item("Banc d'essai", "renaming-preview", "naming-preview"),
    ],
  },
  // Calendrier des sorties en streaming : une seule section, avec sa propre colonne (semaines et filtres).
  { id: "releases", label: "Calendrier", entries: [item("Calendrier", "releases")] },
  {
    id: "stats", label: "Statistiques",
    entries: [
      item("Encodage", "stats-encoding"),
      item("Extraction", "stats-extraction"),
      afterSeparator(item("Historique des encodages", "stats-history")),
      item("Historique par fichier", "stats-files"),
    ],
  },
  {
    id: "settings", label: "Paramètres",
    entries: [
      item("Vue d'ensemble", "settings-home"),
      afterSeparator(item("Apparence", "settings-appearance", "display")),
      item("Animations", "settings-motion", "motion"),
      item("Notifications et Windows", "settings-notifications", "notifications"),
      item("FFmpeg", "settings-ffmpeg", "ffmpeg"),
      item("Matériel", "settings-hardware"),
      item("Détection (TMDB)", "settings-detection", "detection"),
      item("OpenSubtitles", "settings-opensubtitles", "opensubtitles"),
      item("Raccourcis", "settings-shortcuts"),
      item("Bot Discord", "settings-discord", "discord"),
      item("Sauvegardes", "settings-backups", "backups"),
    ],
  },
  {
    id: "help", label: "Aide",
    entries: [
      item("À propos", "help-about", "about"),
      item("Visite guidée", "help-tour"),
      item("Assistant de configuration", "help-setup"),
      item("Lexique", "help-glossary"),
      item("Journal des modifications", "help-changelog"),
    ],
  },
];

/** Entrées posées directement dans le menu / rangées dans un sous-menu. */
export const topEntries = (m: MenuDef): MenuEntry[] => m.entries.filter((e) => !e.parent);
export const submenuEntries = (m: MenuDef, sub: SubmenuId): MenuEntry[] => m.entries.filter((e) => e.parent === sub);

/** Ligne d'un menu, dans l'ordre : entrée simple, ou déclencheur d'un sous-menu en ligne (l'entrée porte la fenêtre à ouvrir). */
export type MenuRow =
  | { kind: "entry"; entry: MenuEntry }
  | { kind: "submenu"; sub: InlineSubmenuId; entry: MenuEntry };

const isInline = (sub: SubmenuId | undefined): sub is InlineSubmenuId => sub !== undefined && (INLINE_SUBMENUS as readonly SubmenuId[]).includes(sub);

/**
 * Lignes génériques d'un menu, dans l'ordre de `entries`. Les entrées des sous-menus « presets » / « presets-actions »
 * en sont exclues (rendues par leurs éléments dédiés, voir MenuBar) ; une entrée d'un sous-menu en ligne donne un déclencheur.
 */
export function menuRows(m: MenuDef): MenuRow[] {
  const rows: MenuRow[] = [];
  for (const entry of m.entries) {
    if (!entry.parent) rows.push({ kind: "entry", entry });
    else if (isInline(entry.parent)) rows.push({ kind: "submenu", sub: entry.parent, entry });
  }
  return rows;
}

/** Sépare « Groupe › Section » en `{ head, rest }` (premier séparateur seulement) ; `null` si le titre n'a pas de fil d'Ariane. */
export function splitCrumb(title: string): { head: string; rest: string } | null {
  const i = title.indexOf(" › ");
  return i > 0 ? { head: title.slice(0, i), rest: title.slice(i + 3) } : null;
}

/** Menu qui porte `id` (Logs : aucun, il s'ouvre par son bouton du dock). */
export function menuOf(id: WindowId): MenuDef | null {
  return MENUS.find((m) => m.entries.some((e) => e.windowId === id)) ?? null;
}