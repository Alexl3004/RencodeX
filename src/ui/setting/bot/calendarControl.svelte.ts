// calendarControl.svelte.ts — état et contrôle du calendrier publié sur Discord par le Worker (`release-calendar/`).
// Le Worker publie seul, même PC éteint : ici on lit son état et on lui demande d'agir. PC relié seulement (`npm run lier`).

import { invoke } from "@tauri-apps/api/core";

export interface CalendarState {
  paused: boolean;
  /** Dernier passage du Worker (ms) et son erreur éventuelle. */
  passAt: number | null;
  error: string | null;
  /** Dernière modification du message du jour (ms) ; `null` : pas encore connue. */
  publishedAt: number | null;
  /** Dernière lecture réussie des séries ou des films (ms). */
  updatedAt: number | null;
  /** L'application est connectée au relais des commandes. */
  relay: boolean;
  /** Le calendrier utilise le bot de l'application. */
  sameBot: boolean;
}

export type CalendarBusy = "load" | "refresh" | "republish" | "pause" | "resume";
type Call = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Séries, films, épisodes à venir : une demande par source, la limite gratuite du Worker l'impose. */
const REFRESH_STEPS = [1, 2, 3];

export class CalendarControl {
  linked = $state(false);
  state = $state.raw<CalendarState | null>(null);
  busy = $state<CalendarBusy | null>(null);
  /** Échec de la dernière demande ; distinct de l'erreur du dernier passage (`state.error`). */
  failure = $state<string | null>(null);

  constructor(private readonly call: Call = invoke) {}

  async init(): Promise<void> {
    this.linked = !!(await this.call("calendar_sync_enabled").catch(() => false));
    if (this.linked) await this.load();
  }

  load = () => this.#run("load", [undefined]);
  refresh = () => this.#run("refresh", REFRESH_STEPS.map((step) => ({ action: "refresh", step })));
  republish = () => this.#run("republish", [{ action: "republish" }]);
  togglePause = () => {
    const action = this.state?.paused ? "resume" : "pause";
    return this.#run(action, [{ action }]);
  };

  async #run(kind: CalendarBusy, requests: ({ action: string; step?: number } | undefined)[]): Promise<void> {
    if (this.busy) return;
    this.busy = kind;
    this.failure = null;
    try {
      for (const request of requests) this.state = (await this.call("calendar_control", { request })) as CalendarState;
    } catch (e) {
      this.failure = String(e);
      // L'action a pu réussir en partie (reprise faite, envoi refusé) : l'écran montre l'état réel, avec l'erreur.
      if (kind !== "load") this.state = (await this.call("calendar_control", { request: undefined }).catch(() => this.state)) as CalendarState | null;
    } finally {
      this.busy = null;
    }
  }
}

/** Résumé de la case « Calendrier des sorties ». */
export function calendarSummary(c: Pick<CalendarControl, "state" | "failure">): { text: string; tone?: "warn" | "error" } {
  if (c.failure) return { text: "État inconnu ou action échouée", tone: "error" };
  if (!c.state) return { text: "Lecture de l'état…" };
  if (c.state.paused) return { text: "En pause", tone: "warn" };
  if (c.state.error) return { text: "Erreur au dernier passage", tone: "error" };
  return { text: "Publié chaque jour, même PC éteint" };
}
