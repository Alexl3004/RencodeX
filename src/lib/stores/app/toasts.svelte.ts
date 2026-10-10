import { explainError, formatExplained } from "../encoding/errorExplain";

export type ToastType = "success" | "error" | "warn" | "info" | "loading";

export interface ToastAction {
  label: string;
  onClick: () => void;
  /** Style du bouton : "primary" = accentué (CTA), "default" = neutre (ex. Annuler). */
  emphasis?: "primary" | "default";
  /** true = le toast reste ouvert après le clic (défaut : il se ferme). */
  keepOpen?: boolean;
}

export interface Toast {
  id:       number;
  type:     ToastType;
  title?:   string;
  message:  string;
  duration: number;      // ms, 0 = persistant
  action?:  ToastAction;
  count:    number;      // nb de fois que ce message a été empilé
  addedAt:  number;      // (ré)armement du timer : sert de clé pour relancer l'animation du compte à rebours
}

export interface ToastOpts {
  title?: string;
  duration?: number;
  action?: ToastAction;
}

let _id = 0;

function defaultDuration(type: ToastType): number {
  switch (type) {
    case "error":   return 6000;
    case "warn":    return 5000;
    case "loading": return 0;
    default:        return 4000;
  }
}

function createToasts() {
  let items = $state<Toast[]>([]);

  // Réglages (Paramètres › Interface › Notifications), poussés par ToastNotif.
  let maxVisible = 5;
  let durationScale = 1;
  const scaled = (ms: number) => (ms > 0 ? Math.max(500, Math.round(ms * durationScale)) : 0);

  // ── Timers : un seul par toast, annulables, avec vraie pause ─────────────
  const timers    = new Map<number, ReturnType<typeof setTimeout>>();
  const startedAt = new Map<number, number>();
  const remaining = new Map<number, number>();

  function disarm(id: number) {
    const t = timers.get(id);
    if (t !== undefined) clearTimeout(t);
    timers.delete(id);
  }

  function arm(id: number, ms: number) {
    disarm(id);
    if (ms <= 0) { startedAt.delete(id); remaining.delete(id); return; }
    startedAt.set(id, Date.now());
    remaining.set(id, ms);
    timers.set(id, setTimeout(() => remove(id), ms));
  }

  /** Survol / focus : fige le compte à rebours (WCAG 2.2.1). */
  function pause(id: number) {
    if (!timers.has(id)) return;
    const left = (remaining.get(id) ?? 0) - (Date.now() - (startedAt.get(id) ?? Date.now()));
    remaining.set(id, Math.max(left, 800)); // laisse toujours ≥ 0,8 s après la reprise
    disarm(id);
  }

  function resume(id: number) {
    const ms = remaining.get(id);
    if (ms === undefined || timers.has(id)) return;
    arm(id, ms);
  }

  function add(type: ToastType, message: string, opts: ToastOpts = {}): number {
    const duration = scaled(opts.duration ?? defaultDuration(type));

    // Dédoublonnage : même (type, message) → on incrémente le compteur et on
    // RÉARME le timer (l'ancien setTimeout est annulé, sinon le toast disparaîtrait
    // à l'échéance d'origine alors que la barre repart de zéro).
    const existing = items.find(t => t.type === type && t.message === message);
    if (existing) {
      existing.count++;
      existing.addedAt = Date.now();
      items = [...items];
      arm(existing.id, existing.duration);
      return existing.id;
    }

    const id = ++_id;
    const toast: Toast = {
      id, type, message, duration,
      title:   opts.title,
      action:  opts.action,
      count:   1,
      addedAt: Date.now(),
    };

    // Plafond : on éjecte d'abord le plus ancien toast NON persistant
    // (une erreur persistante ne doit pas disparaître silencieusement).
    let next = items;
    while (next.length >= maxVisible) {
      const victim = next.find(t => t.duration > 0) ?? next[0];
      disarm(victim.id);
      startedAt.delete(victim.id);
      remaining.delete(victim.id);
      next = next.filter(t => t.id !== victim.id);
    }
    items = [...next, toast];

    arm(id, duration);
    return id;
  }

  function remove(id: number) {
    disarm(id);
    startedAt.delete(id);
    remaining.delete(id);
    items = items.filter(t => t.id !== id);
  }

  function clear() {
    for (const id of [...timers.keys()]) disarm(id);
    startedAt.clear();
    remaining.clear();
    items = [];
  }

  /** Transforme un toast existant (ex. loading → success/error). */
  function update(id: number, patch: Partial<Pick<Toast, "type" | "title" | "message" | "action">> & { duration?: number }) {
    const t = items.find(x => x.id === id);
    if (!t) return;
    if (patch.type !== undefined)    t.type = patch.type;
    if (patch.title !== undefined)   t.title = patch.title;
    if (patch.message !== undefined) t.message = patch.message;
    if ("action" in patch)           t.action = patch.action;
    t.duration = scaled(patch.duration ?? defaultDuration(t.type));
    t.count = 1;
    t.addedAt = Date.now();
    items = [...items];
    arm(id, t.duration);
  }

  return {
    get items() { return items; },

    success(message: string, opts?: ToastOpts) { return add("success", message, opts); },
    error(message: string, opts?: ToastOpts)   { return add("error", message, { duration: 0, ...opts }); },
    /** Erreur brute → toast actionnable (cause + que faire). Renvoie le texte d'origine pour le journal. */
    fail(err: unknown, opts?: ToastOpts) {
      const x = explainError(err);
      add("error", formatExplained(x), { duration: 0, ...opts });
      return x.raw;
    },
    warn(message: string, opts?: ToastOpts) { return add("warn", message, opts); },
    info(message: string, opts?: ToastOpts) { return add("info", message, opts); },
    /** Opération en cours (persistant). Terminer avec toasts.update(id, { type: "success", message }). */
    loading(message: string, opts?: ToastOpts) { return add("loading", message, { duration: 0, ...opts }); },
    update,
    /** Plafond de toasts visibles (3 / 5 / 8). */
    setMaxVisible(n: number) { maxVisible = Math.max(1, Math.round(n)); },
    /** Échelle des durées FINIES (0,6 / 1 / 1,7) ; les toasts persistants ne changent pas. */
    setDurationScale(f: number) { durationScale = f > 0 ? f : 1; },
    pause,
    resume,
    remove,
    clear,
  };
}

export const toasts = createToasts();
