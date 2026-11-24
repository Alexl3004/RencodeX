// shortcuts.store.svelte.ts
// Source de vérité des raccourcis clavier configurables.
// Lecture : ShortcutManager · Écriture : ShortcutsTab.

import {
  bindingEquals, normKey, normalizeOverrides, parseStoredOverrides,
  type Binding,
} from "./shortcutsModel";

// Défini dans shortcutsModel.ts (logique pure) ; ré-exporté ici : les composants importent toujours depuis le store.
export { bindingEquals };
export type { Binding };

export type ShortcutId =
  | "command-palette"
  | "add-files"
  | "scan-folder"
  | "extract-subs"
  | "focus-search"
  | "start-encoding"
  | "pause-resume"
  | "cycle-preset"
  | "cycle-output"
  | "create-preset"
  | "open-auto-assign"
  | "open-audio-rules"
  | "open-verify"
  | "open-encoding"
  | "open-renaming"
  | "open-stats"
  | "open-help"
  | "goto-settings"
  | "goto-logs"
  | "goto-queue"
  | "goto-presets"
  | "goto-renaming"
  | "goto-stats"
  | "toggle-views"
  | "toggle-inspector"
  | "queue-move-up"
  | "queue-move-down"
  | "queue-next-issue"
  | "queue-prev-issue"
  | "queue-goto-encoding"
  | "queue-toggle-layout"
  | "queue-collapse-all"
  | "queue-expand-all"
  | "queue-clear-done"
  | "rename-file"
  | "select-all"
  | "deselect-all"
  | "delete-selected"
  | "clear-session"
  | "undo"
  | "redo"
  | "file-info"
  | "file-thumbnail"
  | "file-ffmpeg"
  | "file-rename"
  | "file-menu"
  | "file-encode"
  | "file-retry"
  | "file-open-output"
  | "file-expand"
  | "file-chapter-add"
  | "file-config"
  | "open-studio"
  | "file-chapter-import"
  | "file-chapter-export"
  | "sub-play-pause"
  | "sub-back-5s"
  | "sub-forward-5s"
  | "sub-volume-up"
  | "sub-volume-down"
  | "sub-mute"
  | "sub-seek-start"
  | "sub-seek-end"
  | "sub-offset-minus-100"
  | "sub-offset-plus-100"
  | "sub-offset-minus-1s"
  | "sub-offset-plus-1s"
  | "sub-save"
  | "sub-add"
  | "sub-undo"
  | "sub-redo";

/** Groupe des raccourcis de la modale de calage : actifs UNIQUEMENT quand elle est ouverte (écouteur de la modale). */
export const SUBTITLE_MODAL_GROUP = "Sous-titres (modale)";

export type ShortcutDef = {
  id: ShortcutId;
  group: string;
  description: string;
  binding: Binding;
};

const STORAGE_KEY = "rencodex.shortcuts.v1";

// Ordre = ordre d'affichage dans l'onglet (groupes identiques à la palette de commandes).
export const DEFAULTS: ShortcutDef[] = [
  { id: "add-files",       group: "Fichiers",   description: "Ajouter des fichiers",                       binding: { ctrl: true, key: "o" } },
  { id: "scan-folder",     group: "Fichiers",   description: "Scanner un dossier",                         binding: { ctrl: true, shift: true, key: "o" } },
  { id: "extract-subs",    group: "Fichiers",   description: "Extraire les sous-titres (ouvre le panneau d'extraction)", binding: { ctrl: true, key: "e" } },
  { id: "focus-search",    group: "Fichiers",   description: "Rechercher / filtrer (fenêtre ouverte, sinon liste de fichiers)", binding: { ctrl: true, key: "f" } },
  { id: "delete-selected", group: "Fichiers",   description: "Supprimer le(s) fichier(s) sélectionné(s)", binding: { key: "Delete" } },
  { id: "clear-session",    group: "Fichiers",   description: "Vider la session (fichiers, résumé, logs)",   binding: { ctrl: true, shift: true, key: "Delete" } },
  { id: "undo",           group: "Fichiers",   description: "Annuler (suppression, pistes, chapitres, session vidée)", binding: { ctrl: true, key: "z" } },
  { id: "redo",           group: "Fichiers",   description: "Rétablir (Ctrl+Y fonctionne aussi)",         binding: { ctrl: true, shift: true, key: "z" } },
  { id: "rename-file",     group: "Fichiers",   description: "Renommer le fichier focalisé (inline)",      binding: { key: "F2" } },
  { id: "select-all",      group: "Fichiers",   description: "Tout sélectionner (liste de fichiers)",        binding: { ctrl: true, key: "a" } },
  { id: "deselect-all",    group: "Fichiers",   description: "Tout désélectionner",                        binding: { ctrl: true, shift: true, key: "a" } },
  { id: "start-encoding",  group: "Encodage",   description: "Lancer l'encodage",                          binding: { ctrl: true, key: "Enter" } },
  { id: "pause-resume",    group: "Encodage",   description: "Pause / Reprendre",                          binding: { key: " " } },
  { id: "cycle-preset",    group: "Encodage",   description: "Changer de préréglage (suivant)",             binding: { ctrl: true, key: "p" } },
  { id: "cycle-output",    group: "Encodage",   description: "Changer de dossier de sortie (suivant)",      binding: { ctrl: true, shift: true, key: "p" } },
  // Entrées du menu Encodage (affichées en indice dans le menu). Ctrl+N = « Nouveau preset » ; les autres ouvrent leur fenêtre.
  { id: "create-preset",    group: "Encodage",   description: "Créer un preset (ouvre l'assistant)",         binding: { ctrl: true, key: "n" } },
  { id: "open-auto-assign", group: "Encodage",   description: "Ouvrir l'attribution automatique",            binding: { ctrl: true, shift: true, key: "t" } },
  { id: "open-audio-rules", group: "Encodage",   description: "Ouvrir les règles audio",                     binding: { ctrl: true, shift: true, key: "u" } },
  { id: "open-verify",      group: "Encodage",   description: "Ouvrir la vérification des encodages",        binding: { ctrl: true, shift: true, key: "v" } },
  // Navigation : une seule fenêtre d'outil à la fois (voir windowsModel.ts). Ctrl+1…6 et Ctrl+B n'existent plus.
  { id: "open-encoding",   group: "Navigation", description: "Ouvrir Encodage",                            binding: { ctrl: true, shift: true, key: "e" } },
  { id: "open-renaming",   group: "Navigation", description: "Ouvrir Nommage",                             binding: { ctrl: true, shift: true, key: "n" } },
  { id: "open-stats",      group: "Navigation", description: "Ouvrir Statistiques",                        binding: { ctrl: true, shift: true, key: "s" } },
  { id: "goto-settings",   group: "Navigation", description: "Aller aux Paramètres",                       binding: { ctrl: true, key: "," } },
  { id: "open-help",       group: "Navigation", description: "Ouvrir l'Aide",                              binding: { key: "F1" } },
  { id: "goto-logs",       group: "Navigation", description: "Aller aux Logs",                             binding: { ctrl: true, key: "l" } },
  // Vues de la barre de gauche, dans son ordre (Ctrl+chiffre, comme les onglets d'un navigateur).
  { id: "goto-queue",      group: "Navigation", description: "Aller à la File d'attente (ferme la vue ouverte)", binding: { ctrl: true, key: "1" } },
  { id: "goto-presets",    group: "Navigation", description: "Aller à l'espace Encodage",                 binding: { ctrl: true, key: "2" } },
  { id: "goto-renaming",   group: "Navigation", description: "Aller au Nommage",                           binding: { ctrl: true, key: "3" } },
  { id: "goto-stats",      group: "Navigation", description: "Aller aux Statistiques",                     binding: { ctrl: true, key: "4" } },

  { id: "toggle-views",        group: "File d'attente", description: "Replier / déplier la colonne de vues",            binding: { ctrl: true, key: "b" } },
  { id: "toggle-inspector",    group: "File d'attente", description: "Replier / déplier l'inspecteur (replié, hors encodage : Espace ouvre l'aperçu rapide)", binding: { ctrl: true, key: "i" } },
  { id: "queue-move-up",       group: "File d'attente", description: "Monter le fichier dans la file",                  binding: { alt: true, key: "ArrowUp" } },
  { id: "queue-move-down",     group: "File d'attente", description: "Descendre le fichier dans la file",               binding: { alt: true, key: "ArrowDown" } },
  { id: "queue-next-issue",    group: "File d'attente", description: "Fichier suivant à revoir (erreur, ignoré, avertissement)", binding: { key: "F8" } },
  { id: "queue-prev-issue",    group: "File d'attente", description: "Fichier précédent à revoir",                      binding: { shift: true, key: "F8" } },
  { id: "queue-goto-encoding", group: "File d'attente", description: "Aller au fichier en cours d'encodage",            binding: { ctrl: true, key: "j" } },
  { id: "queue-toggle-layout", group: "File d'attente", description: "Basculer liste / vignettes",                      binding: { ctrl: true, key: "g" } },
  { id: "queue-collapse-all",  group: "File d'attente", description: "Replier tous les groupes",                        binding: { ctrl: true, key: "ArrowLeft" } },
  { id: "queue-expand-all",    group: "File d'attente", description: "Déplier tous les groupes",                        binding: { ctrl: true, key: "ArrowRight" } },
  { id: "queue-clear-done",    group: "File d'attente", description: "Retirer les fichiers terminés (annulable)",       binding: { ctrl: true, shift: true, key: "Backspace" } },
  // Actions sur le fichier focalisé de la liste (anciennes touches fixes I / A / R / M).
  { id: "file-info",      group: "Inspecteur", description: "Ouvrir l'onglet Infos",          binding: { key: "i" } },
  { id: "file-thumbnail", group: "Inspecteur", description: "Ouvrir l'onglet Aperçu",          binding: { key: "a" } },
  { id: "file-ffmpeg",    group: "Inspecteur", description: "Ouvrir l'onglet Commande",          binding: { key: "f" } },
  { id: "file-rename",    group: "Sélection clavier (liste de fichiers)", description: "Renommer le fichier (fenêtre)",         binding: { key: "r" } },
  { id: "file-menu",      group: "Sélection clavier (liste de fichiers)", description: "Ouvrir le menu contextuel",            binding: { key: "m" } },
  { id: "file-expand",    group: "Inspecteur", description: "Ouvrir l'onglet Pistes",             binding: { key: "p" } },
  // Onglets de l'inspecteur (E2). L'id « file-chapter-add » est conservé (réglages utilisateur déjà enregistrés).
  { id: "file-chapter-add",    group: "Inspecteur", description: "Ouvrir l'onglet Chapitre",        binding: { key: "c" } },
  { id: "file-config",         group: "Inspecteur", description: "Ouvrir l'onglet Configuration",   binding: { key: "s" } },
  { id: "open-studio",         group: "Inspecteur", description: "Ouvrir le Studio du fichier (calage, chapitres, coupes, pistes)", binding: { key: "t" } },
  // Chapitres du fichier focalisé : import / export (inchangés en E2).
  { id: "file-chapter-import", group: "Sélection clavier (liste de fichiers)", description: "Importer les chapitres depuis un fichier texte", binding: { shift: true, key: "i" } },
  { id: "file-chapter-export", group: "Sélection clavier (liste de fichiers)", description: "Exporter les chapitres vers un fichier texte",   binding: { shift: true, key: "e" } },
  // Actions d'ÉTAT : les mêmes que l'en-tête du menu clic droit, sur le fichier focalisé — ou sur
  // toute la sélection s'il en fait partie. Sans effet quand l'action n'existe pas pour son état.
  // « R » étant déjà « Renommer », « Réessayer » prend Maj+R.
  { id: "file-encode",      group: "Sélection clavier (liste de fichiers)", description: "Encoder / relancer le fichier (ou la sélection)",       binding: { key: "Enter" } },
  { id: "file-retry",       group: "Sélection clavier (liste de fichiers)", description: "Réessayer le fichier en échec (ou la sélection)",       binding: { shift: true, key: "r" } },
  { id: "file-open-output", group: "Sélection clavier (liste de fichiers)", description: "Ouvrir le dossier de destination (fichier ou sélection)", binding: { key: "o" } },
  // Calage des pistes (src/ui/sync) : gérés par les vues de calage (le ShortcutManager les ignore).
  { id: "sub-play-pause",       group: SUBTITLE_MODAL_GROUP, description: "Lecture / pause de la vidéo",       binding: { key: " " } },
  { id: "sub-back-5s",          group: SUBTITLE_MODAL_GROUP, description: "Reculer de 5 s",                    binding: { key: "ArrowLeft" } },
  { id: "sub-forward-5s",       group: SUBTITLE_MODAL_GROUP, description: "Avancer de 5 s",                    binding: { key: "ArrowRight" } },
  { id: "sub-volume-up",        group: SUBTITLE_MODAL_GROUP, description: "Monter le volume",                  binding: { shift: true, key: "ArrowUp" } },
  { id: "sub-volume-down",      group: SUBTITLE_MODAL_GROUP, description: "Baisser le volume",                 binding: { shift: true, key: "ArrowDown" } },
  { id: "sub-mute",             group: SUBTITLE_MODAL_GROUP, description: "Couper / rétablir le son",          binding: { key: "m" } },
  { id: "sub-seek-start",       group: SUBTITLE_MODAL_GROUP, description: "Aller au début",                    binding: { key: "Home" } },
  { id: "sub-seek-end",         group: SUBTITLE_MODAL_GROUP, description: "Aller à la fin",                    binding: { key: "End" } },
  { id: "sub-offset-minus-100", group: SUBTITLE_MODAL_GROUP, description: "Décalage −100 ms",                  binding: { shift: true, key: "ArrowLeft" } },
  { id: "sub-offset-plus-100",  group: SUBTITLE_MODAL_GROUP, description: "Décalage +100 ms",                  binding: { shift: true, key: "ArrowRight" } },
  { id: "sub-offset-minus-1s",  group: SUBTITLE_MODAL_GROUP, description: "Décalage −1 s",                     binding: { ctrl: true, key: "ArrowLeft" } },
  { id: "sub-offset-plus-1s",   group: SUBTITLE_MODAL_GROUP, description: "Décalage +1 s",                     binding: { ctrl: true, key: "ArrowRight" } },
  { id: "sub-save",             group: SUBTITLE_MODAL_GROUP, description: "Enregistrer le sous-titre calé",    binding: { ctrl: true, key: "s" } },
  { id: "sub-add",              group: SUBTITLE_MODAL_GROUP, description: "Ajouter le sous-titre au fichier",  binding: { ctrl: true, key: "Enter" } },
  { id: "sub-undo",             group: SUBTITLE_MODAL_GROUP, description: "Annuler la modification des répliques", binding: { ctrl: true, key: "z" } },
  { id: "sub-redo",             group: SUBTITLE_MODAL_GROUP, description: "Rétablir la modification des répliques", binding: { ctrl: true, key: "y" } },
  { id: "command-palette", group: "Interface",  description: "Palette de commandes",                       binding: { ctrl: true, key: "k" } },
];

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Touche « logique » d'un évènement clavier, indépendante de la disposition.
 * Pour la rangée des chiffres (et le pavé num.), on lit la touche physique :
 * en AZERTY, `e.key` vaut "&", "é"… sans Maj, jamais "1". Utilisée à la fois
 * pour la capture (KeyCapture) et la détection (ShortcutManager) afin que les
 * deux restent cohérents.
 */
export function eventKey(e: KeyboardEvent): string {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  if (m) return m[1];
  return normKey(e.key);
}

const KEY_LABELS: Record<string, string> = {
  " ": "Espace",
  Enter: "↵",
  Escape: "Échap",
  Delete: "Del",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

/** ["Ctrl", "⇧", "O"] — prêt pour une boucle de <kbd>. */
export function bindingLabel(b: Binding): string[] {
  const out: string[] = [];
  if (b.ctrl) out.push("Ctrl");
  if (b.alt) out.push("Alt");
  if (b.shift) out.push("⇧");
  out.push(KEY_LABELS[b.key] ?? (b.key.length === 1 ? b.key.toUpperCase() : b.key));
  return out;
}

// ── Store ──────────────────────────────────────────────────────────────────

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const defaultStorage = (): StorageLike | null => (typeof localStorage !== "undefined" ? localStorage : null);

export class ShortcutsStore {
  #overrides = $state<Partial<Record<ShortcutId, Binding>>>({});
  #storage: StorageLike | null;

  /** true pendant qu'un <KeyCapture> écoute : le ShortcutManager doit se taire. */
  capturing = $state(false);

  constructor(storage: StorageLike | null = defaultStorage()) {
    this.#storage = storage;
    let text: string | null = null;
    try {
      text = storage?.getItem(STORAGE_KEY) ?? null;
    } catch {
      /* stockage indisponible → defaults */
    }
    // Relecture tolérante : JSON corrompu → defaults ; ids supprimés (goto-tab-*, toggle-sidebar…) ou mal formés
    // ignorés — jamais d'exception, jamais de raccourci fantôme. Le stockage est alors réécrit nettoyé.
    const { overrides, dropped } = parseStoredOverrides(text, DEFAULTS);
    this.#overrides = overrides as Partial<Record<ShortcutId, Binding>>;
    if (dropped.length > 0) this.#persist();
  }

  /** Defaults fusionnés avec les overrides. */
  shortcuts = $derived(
    DEFAULTS.map((d) => ({ ...d, binding: this.#overrides[d.id] ?? d.binding })),
  );

  #persist() {
    try {
      this.#storage?.setItem(STORAGE_KEY, JSON.stringify(this.#overrides));
    } catch {
      /* quota / indisponible : on garde l'état en mémoire */
    }
  }

  set(id: ShortcutId, binding: Binding) {
    this.#overrides = { ...this.#overrides, [id]: { ...binding, key: normKey(binding.key) } };
    this.#persist();
  }

  /** Raccourcis personnalisés (écarts par rapport aux défauts) — pour l'export de config. */
  exportOverrides(): Partial<Record<ShortcutId, Binding>> {
    return JSON.parse(JSON.stringify(this.#overrides));
  }

  /** Remplace les raccourcis personnalisés (import de config). Entrées inconnues/invalides ignorées. */
  importOverrides(raw: unknown) {
    this.#overrides = normalizeOverrides(raw, DEFAULTS).overrides as Partial<Record<ShortcutId, Binding>>;
    this.#persist();
  }

  /** Sans argument : tout réinitialiser. */
  reset(id?: ShortcutId) {
    if (id) {
      const { [id]: _, ...rest } = this.#overrides;
      this.#overrides = rest;
    } else {
      this.#overrides = {};
    }
    this.#persist();
  }

  conflict(binding: Binding, excludeId?: ShortcutId): ShortcutDef | undefined {
    return this.shortcuts.find((s) => s.id !== excludeId && bindingEquals(s.binding, binding));
  }
}

export const shortcutsStore = new ShortcutsStore();

// ── Libellés texte (infobulles, menus) ─────────────────
// Les raccourcis étant configurables, ces helpers lisent TOUJOURS le store :
// appelés dans un template/$derived, ils se mettent à jour dès qu'un raccourci
// est modifié (ou réinitialisé) dans l'onglet Raccourcis.

const TEXT_KEY_LABELS: Record<string, string> = {
  " ": "Espace",
  Enter: "Entrée",
  Escape: "Échap",
  Delete: "Suppr",
  Backspace: "Retour arrière",
  Tab: "Tab",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

/** Binding → touches séparées, prêtes pour une boucle de <kbd> : ["Ctrl", "Maj", "O"]. */
export function bindingParts(b: Binding): string[] {
  const parts: string[] = [];
  if (b.ctrl) parts.push("Ctrl");
  if (b.alt) parts.push("Alt");
  if (b.shift) parts.push("Maj");
  parts.push(TEXT_KEY_LABELS[b.key] ?? (b.key.length === 1 ? b.key.toUpperCase() : b.key));
  return parts;
}

/** Binding → texte brut lisible : « Ctrl+Maj+O », « F2 », « Suppr ». */
export function bindingText(b: Binding): string {
  return bindingParts(b).join("+");
}

/** Touches actuelles (défaut ou personnalisé) d'une action, ou null si l'action n'a pas de raccourci. */
export function shortcutKeys(id: ShortcutId): string[] | null {
  const s = shortcutsStore.shortcuts.find((d) => d.id === id);
  return s ? bindingParts(s.binding) : null;
}

/** Raccourci actuel (défaut ou personnalisé) d'une action, ou null si inconnu. */
export function shortcutLabel(id: ShortcutId): string | null {
  const s = shortcutsStore.shortcuts.find((d) => d.id === id);
  return s ? bindingText(s.binding) : null;
}

/**
 * Ajoute le(s) raccourci(s) actuel(s) à un libellé d'infobulle :
 *   withShortcut("Ajouter des fichiers", "add-files") → "Ajouter des fichiers (Ctrl+O)"
 * Plusieurs ids → « (Ctrl+, / Ctrl+L) » (doublons retirés). Sans raccourci → libellé inchangé.
 */
export function withShortcut(text: string, ...ids: ShortcutId[]): string {
  const labels = [...new Set(ids.map(shortcutLabel).filter((l): l is string => !!l))];
  return labels.length ? `${text} (${labels.join(" / ")})` : text;
}