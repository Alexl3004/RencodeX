// shortcuts.store.svelte.ts
// Source de vérité des raccourcis clavier configurables.
// Lecture : ShortcutManager · Écriture : ShortcutsTab.

export type Binding = { ctrl?: boolean; shift?: boolean; alt?: boolean; key: string };

export type ShortcutId =
  | "toggle-modal"
  | "add-files"
  | "scan-folder"
  | "start-encoding"
  | "pause-resume"
  | "goto-settings"
  | "goto-logs"
  | "select-all"
  | "deselect-all"
  | "delete-selected";

export type ShortcutDef = {
  id: ShortcutId;
  group: string;
  description: string;
  binding: Binding;
};

const STORAGE_KEY = "rencodex.shortcuts.v1";

// Ordre = ordre d'affichage dans l'onglet (groupes identiques à la ShortcutsModal).
export const DEFAULTS: ShortcutDef[] = [
  { id: "add-files",       group: "Fichiers",   description: "Ajouter des fichiers",                       binding: { ctrl: true, key: "o" } },
  { id: "scan-folder",     group: "Fichiers",   description: "Scanner un dossier",                         binding: { ctrl: true, shift: true, key: "o" } },
  { id: "delete-selected", group: "Fichiers",   description: "Supprimer le(s) fichier(s) sélectionné(s)", binding: { key: "Delete" } },
  { id: "select-all",      group: "Fichiers",   description: "Tout sélectionner (onglet Accueil)",         binding: { ctrl: true, key: "a" } },
  { id: "deselect-all",    group: "Fichiers",   description: "Tout désélectionner",                        binding: { ctrl: true, shift: true, key: "a" } },
  { id: "start-encoding",  group: "Encodage",   description: "Lancer l'encodage",                          binding: { ctrl: true, key: "Enter" } },
  { id: "pause-resume",    group: "Encodage",   description: "Pause / Reprendre",                          binding: { key: " " } },
  { id: "goto-settings",   group: "Navigation", description: "Aller aux Paramètres",                       binding: { ctrl: true, key: "," } },
  { id: "goto-logs",       group: "Navigation", description: "Aller aux Logs",                             binding: { ctrl: true, key: "l" } },
  { id: "toggle-modal",    group: "Interface",  description: "Afficher / masquer la liste des raccourcis", binding: { ctrl: true, key: ":" } },
];

// ── Helpers ────────────────────────────────────────────────────────────────

const normKey = (k: string) => (k.length === 1 ? k.toLowerCase() : k);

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