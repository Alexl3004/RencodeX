// shortcuts.store.svelte.ts
// Source de vérité des raccourcis clavier configurables.
// Lecture : ShortcutManager · Écriture : ShortcutsTab.

import { sanitizeShortcutOverrides } from "./configTransfer";

export type Binding = { ctrl?: boolean; shift?: boolean; alt?: boolean; key: string };

export type ShortcutId =
  | "command-palette"
  | "toggle-sidebar"
  | "add-files"
  | "scan-folder"
  | "extract-subs"
  | "focus-search"
  | "start-encoding"
  | "pause-resume"
  | "cycle-preset"
  | "cycle-output"
  | "goto-settings"
  | "goto-logs"
  | "goto-tab-1"
  | "goto-tab-2"
  | "goto-tab-3"
  | "goto-tab-4"
  | "goto-tab-5"
  | "goto-tab-6"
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
  | "file-chapter-import"
  | "file-chapter-export";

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
  { id: "focus-search",    group: "Fichiers",   description: "Rechercher / filtrer (champ de l'onglet actif)",  binding: { ctrl: true, key: "f" } },
  { id: "delete-selected", group: "Fichiers",   description: "Supprimer le(s) fichier(s) sélectionné(s)", binding: { key: "Delete" } },
  { id: "clear-session",    group: "Fichiers",   description: "Vider la session (fichiers, résumé, logs)",   binding: { ctrl: true, shift: true, key: "Delete" } },
  { id: "undo",           group: "Fichiers",   description: "Annuler (suppression, pistes, chapitres, session vidée)", binding: { ctrl: true, key: "z" } },
  { id: "redo",           group: "Fichiers",   description: "Rétablir (Ctrl+Y fonctionne aussi)",         binding: { ctrl: true, shift: true, key: "z" } },
  { id: "rename-file",     group: "Fichiers",   description: "Renommer le fichier focalisé (inline)",      binding: { key: "F2" } },
  { id: "select-all",      group: "Fichiers",   description: "Tout sélectionner (onglet Accueil)",         binding: { ctrl: true, key: "a" } },
  { id: "deselect-all",    group: "Fichiers",   description: "Tout désélectionner",                        binding: { ctrl: true, shift: true, key: "a" } },
  { id: "start-encoding",  group: "Encodage",   description: "Lancer l'encodage",                          binding: { ctrl: true, key: "Enter" } },
  { id: "pause-resume",    group: "Encodage",   description: "Pause / Reprendre",                          binding: { key: " " } },
  { id: "cycle-preset",    group: "Encodage",   description: "Changer de préréglage (suivant)",             binding: { ctrl: true, key: "p" } },
  { id: "cycle-output",    group: "Encodage",   description: "Changer de dossier de sortie (suivant)",      binding: { ctrl: true, shift: true, key: "p" } },
  { id: "goto-settings",   group: "Navigation", description: "Aller aux Paramètres",                       binding: { ctrl: true, key: "," } },
  { id: "goto-logs",       group: "Navigation", description: "Aller aux Logs",                             binding: { ctrl: true, key: "l" } },
  { id: "goto-tab-1",      group: "Navigation", description: "Aller à l'onglet Accueil",                   binding: { ctrl: true, key: "1" } },
  { id: "goto-tab-2",      group: "Navigation", description: "Aller à l'onglet Encodage",                  binding: { ctrl: true, key: "2" } },
  { id: "goto-tab-3",      group: "Navigation", description: "Aller à l'onglet Nommage",                   binding: { ctrl: true, key: "3" } },
  { id: "goto-tab-4",      group: "Navigation", description: "Aller à l'onglet Statistiques",              binding: { ctrl: true, key: "4" } },
  { id: "goto-tab-5",      group: "Navigation", description: "Aller à l'onglet Logs",                      binding: { ctrl: true, key: "5" } },
  { id: "goto-tab-6",      group: "Navigation", description: "Aller à l'onglet Paramètres",                binding: { ctrl: true, key: "6" } },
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
  // Chapitres du fichier focalisé : import / export (inchangés en E2).
  { id: "file-chapter-import", group: "Sélection clavier (liste de fichiers)", description: "Importer les chapitres depuis un fichier texte", binding: { shift: true, key: "i" } },
  { id: "file-chapter-export", group: "Sélection clavier (liste de fichiers)", description: "Exporter les chapitres vers un fichier texte",   binding: { shift: true, key: "e" } },
  // Actions d'ÉTAT : les mêmes que l'en-tête du menu clic droit, sur le fichier focalisé — ou sur
  // toute la sélection s'il en fait partie. Sans effet quand l'action n'existe pas pour son état.
  // « R » étant déjà « Renommer », « Réessayer » prend Maj+R.
  { id: "file-encode",      group: "Sélection clavier (liste de fichiers)", description: "Encoder / relancer le fichier (ou la sélection)",       binding: { key: "Enter" } },
  { id: "file-retry",       group: "Sélection clavier (liste de fichiers)", description: "Réessayer le fichier en échec (ou la sélection)",       binding: { shift: true, key: "r" } },
  { id: "file-open-output", group: "Sélection clavier (liste de fichiers)", description: "Ouvrir le dossier de destination (fichier ou sélection)", binding: { key: "o" } },
  { id: "command-palette", group: "Interface",  description: "Palette de commandes",                       binding: { ctrl: true, key: "k" } },
  { id: "toggle-sidebar",  group: "Interface",  description: "Réduire / déplier le menu latéral",          binding: { ctrl: true, key: "b" } },
];

// ── Helpers ────────────────────────────────────────────────────────────────

const normKey = (k: string) => (k.length === 1 ? k.toLowerCase() : k);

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

export function bindingEquals(a: Binding, b: Binding): boolean {
  return (
    !!a.ctrl === !!b.ctrl &&
    !!a.shift === !!b.shift &&
    !!a.alt === !!b.alt &&
    normKey(a.key) === normKey(b.key)
  );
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

class ShortcutsStore {
  #overrides = $state<Partial<Record<ShortcutId, Binding>>>({});

  /** true pendant qu'un <KeyCapture> écoute : le ShortcutManager doit se taire. */
  capturing = $state(false);

  constructor() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      if (raw) this.#overrides = JSON.parse(raw);
    } catch {
      /* JSON corrompu → defaults */
    }
  }

  /** Defaults fusionnés avec les overrides. */
  shortcuts = $derived(
    DEFAULTS.map((d) => ({ ...d, binding: this.#overrides[d.id] ?? d.binding })),
  );

  #persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.#overrides));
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
    this.#overrides = sanitizeShortcutOverrides(
      raw,
      new Set(DEFAULTS.map((d) => d.id)),
    ) as Partial<Record<ShortcutId, Binding>>;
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

/** Binding → texte brut lisible : « Ctrl+Maj+O », « F2 », « Suppr ». */
export function bindingText(b: Binding): string {
  const parts: string[] = [];
  if (b.ctrl) parts.push("Ctrl");
  if (b.alt) parts.push("Alt");
  if (b.shift) parts.push("Maj");
  parts.push(TEXT_KEY_LABELS[b.key] ?? (b.key.length === 1 ? b.key.toUpperCase() : b.key));
  return parts.join("+");
}

/** Raccourci actuel (défaut ou personnalisé) d'une action, ou null si inconnu. */
export function shortcutLabel(id: ShortcutId): string | null {
  const s = shortcutsStore.shortcuts.find((d) => d.id === id);
  return s ? bindingText(s.binding) : null;
}

/**
 * Ajoute le(s) raccourci(s) actuel(s) à un libellé d'infobulle :
 *   withShortcut("Ajouter des fichiers", "add-files") → "Ajouter des fichiers (Ctrl+O)"
 * Plusieurs ids → « (Ctrl+5 / Ctrl+L) » (doublons retirés). Sans raccourci → libellé inchangé.
 */
export function withShortcut(text: string, ...ids: ShortcutId[]): string {
  const labels = [...new Set(ids.map(shortcutLabel).filter((l): l is string => !!l))];
  return labels.length ? `${text} (${labels.join(" / ")})` : text;
}