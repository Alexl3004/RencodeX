// notice.svelte.ts — retour d'action transitoire (« Chemin copié », « 3 fichiers retirés · Annuler »).
// Un seul message à la fois, affiché par NoticeBar au-dessus de la barre d'état : un nouveau message
// remplace le précédent. Pas de file d'attente : ce sont des confirmations, pas des alertes (celles-ci
// restent dans DockAlerts et le journal).

import { DEFAULT_NOTICE_PREFS, noticeAllowed, noticeDuration, type NoticePrefs } from "../appearance/noticePrefsModel";

export interface NoticeAction {
  label: string;
  run: () => void;
}

export interface Notice {
  id: number;
  text: string;
  action: NoticeAction | null;
  /** « warn » : quelque chose s'est mal passé (icône d'avertissement). */
  tone: "default" | "warn";
}

export interface NoticeOptions {
  action?: NoticeAction;
  tone?: "default" | "warn";
  /** Durée d'affichage en ms (4 s par défaut ; 8 s quand une action est proposée). */
  ms?: number;
}

export const NOTICE_MS = 4000;
export const NOTICE_ACTION_MS = 15000;
/** Temps minimal restant à la reprise : on laisse le temps de relire / d'annuler après avoir quitté le message. */
export const NOTICE_RESUME_MIN_MS = 2000;

/** Raisons de suspendre le minuteur (cumulables) : pointeur sur le message, focus clavier dedans, fenêtre inactive. */
export type NoticePauseReason = "hover" | "focus" | "window";

let current = $state<Notice | null>(null);
/** Réglages utilisateur (Paramètres › Notifications et Windows › Messages de l'app), fournis par NoticeBar ; défauts sinon. */
let readPrefs: () => NoticePrefs = () => DEFAULT_NOTICE_PREFS;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
// Minuteur suspendu : temps restant du message courant (décompté seulement quand aucune raison de pause n'est active).
const pauses = new Set<NoticePauseReason>();
let remaining = 0;
let deadline = 0;

function clearTimer() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

function startTimer(ms: number | null) {
  clearTimer();
  const id = current?.id;
  if (id === undefined || ms === null) return; // `null` : reste affiché jusqu'à fermeture
  remaining = ms;
  if (pauses.size > 0) return; // reprendra à la levée de la dernière pause
  deadline = Date.now() + ms;
  timer = setTimeout(() => {
    if (current?.id === id) current = null;
    timer = null;
  }, ms);
}

export const notice = {
  get current(): Notice | null {
    return current;
  },
  /** Branche les réglages utilisateur (appelé une fois par NoticeBar). */
  configure(read: () => NoticePrefs): void {
    readPrefs = read;
  },
  get prefs(): NoticePrefs {
    return readPrefs();
  },
  show(text: string, opts: NoticeOptions = {}): void {
    const p = readPrefs();
    if (!noticeAllowed(p, !!opts.action)) return;
    current = { id: ++seq, text, action: opts.action ?? null, tone: opts.tone ?? "default" };
    startTimer(noticeDuration(p, !!opts.action, opts.ms));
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
  /** Suspend la disparition automatique (survol, focus, fenêtre inactive). Sans effet visible s'il n'y a pas de message. */
  pause(reason: NoticePauseReason): void {
    if (pauses.has(reason)) return;
    if ((reason === "hover" || reason === "focus") && !readPrefs().pauseOnHover) return;
    const wasRunning = pauses.size === 0 && timer !== null;
    pauses.add(reason);
    if (wasRunning) {
      remaining = Math.max(0, deadline - Date.now());
      clearTimer();
    }
  },
  /** Lève une raison de pause ; à la dernière, le décompte reprend (au moins NOTICE_RESUME_MIN_MS). */
  resume(reason: NoticePauseReason): void {
    if (!pauses.delete(reason) || pauses.size > 0 || !current) return;
    startTimer(Math.max(remaining, NOTICE_RESUME_MIN_MS));
  },
};

/** Retour d'une suppression : « Règle 3 supprimée · Annuler » (8 s). On supprime sans demander, on peut revenir. */
export function showUndo(text: string, undo: () => void): void {
  notice.show(text, { action: { label: "Annuler", run: undo } });
}
