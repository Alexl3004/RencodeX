// notice.svelte.ts — retour d'action transitoire (« Chemin copié », « 3 fichiers retirés · Annuler »).
// Un seul message à la fois, affiché par NoticeBar au-dessus de la barre d'état : un nouveau message
// remplace le précédent. Pas de file d'attente : ce sont des confirmations, pas des alertes (celles-ci
// restent dans DockAlerts et le journal).

export interface NoticeAction {
  label: string;
  run: () => void;
}

export interface Notice {
  id: number;
  text: string;
  action: NoticeAction | null;
}

export interface NoticeOptions {
  action?: NoticeAction;
  /** Durée d'affichage en ms (4 s par défaut ; 8 s quand une action est proposée). */
  ms?: number;
}

export const NOTICE_MS = 4000;
export const NOTICE_ACTION_MS = 8000;

let current = $state<Notice | null>(null);
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function clearTimer() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

export const notice = {
  get current(): Notice | null {
    return current;
  },
  show(text: string, opts: NoticeOptions = {}): void {
    clearTimer();
    const id = ++seq;
    current = { id, text, action: opts.action ?? null };
    const ms = opts.ms ?? (opts.action ? NOTICE_ACTION_MS : NOTICE_MS);
    timer = setTimeout(() => {
      if (current?.id === id) current = null;
      timer = null;
    }, ms);
  },
  dismiss(): void {
    clearTimer();
    current = null;
  },
  /** Lance l'action du message affiché, puis le ferme. */
  runAction(): void {
    const a = current?.action;
    this.dismiss();
    a?.run();
  },
};
