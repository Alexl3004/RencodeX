// calendarControl.svelte.ts — état et contrôle du calendrier publié sur Discord par le Worker (`release-calendar/`).
// Le Worker publie seul, même PC éteint : ici on lit son état et on lui demande d'agir. PC relié seulement (`npm run lier`).
// Les réglages affichés (`draft`) ne partent qu'à l'enregistrement de la page, comme ceux du bot.

import { invoke } from "@tauri-apps/api/core";
import type { SentMessage } from "./botHistory";

export type CalendarSourceId = "anime" | "series" | "movies";
/** Alertes de « Ma liste ». */
export interface ListOptions { release: boolean; postpone: boolean; weekly: boolean; mention: boolean; /** Personne à mentionner (Encodage), vide si aucune. */ userId: string }
export interface CalendarSettings {
  channel: string;
  /** Heure de Paris à partir de laquelle le nouveau jour est publié (0 à 23). */
  hour: number;
  sources: Record<CalendarSourceId, boolean>;
  list: ListOptions;
}
export interface CalendarEntry { id: string; source: CalendarSourceId; title: string; detail: string; platforms: string[]; pop: number; ts?: number }

export interface CalendarState {
  paused: boolean;
  /** Dernier passage du Worker (ms) et son erreur éventuelle. */
  passAt: number | null;
  error: string | null;
  /** Dernière modification du message du jour (ms) ; `null` : pas encore connue. */
  publishedAt: number | null;
  /** Dernière lecture réussie des séries ou des films (ms). */
  updatedAt: number | null;
  /** Dernier envoi des animes par l'application (ms). */
  animeAt?: number | null;
  /** L'application est connectée au relais des commandes. */
  relay: boolean;
  /** Le calendrier utilise le bot de l'application. */
  sameBot: boolean;
  // Absents d'un Worker pas encore redéployé.
  settings?: CalendarSettings;
  /** Jour du message (AAAA-MM-JJ) et ses sorties, toutes sources. */
  day?: string;
  today?: CalendarEntry[];
  history?: SentMessage[];
}

export type CalendarDraft = CalendarSettings & { paused: boolean };
export type CalendarBusy = "load" | "refresh" | "republish" | "save" | "test";
type Request = { action: string; step?: number; channel?: string; paused?: boolean; settings?: CalendarSettings };
type Call = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Séries, films, épisodes à venir : une demande par source, la limite gratuite du Worker l'impose. */
const REFRESH_STEPS = [1, 2, 3];

const draftOf = (s: CalendarState | null): CalendarDraft | null =>
  s?.settings ? { paused: s.paused, channel: s.settings.channel, hour: s.settings.hour, sources: { ...s.settings.sources }, list: { ...s.settings.list } } : null;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class CalendarControl {
  linked = $state(false);
  state = $state.raw<CalendarState | null>(null);
  /** Réglages affichés ; `null` tant que l'état n'est pas lu, ou si le Worker est trop ancien. */
  draft = $state<CalendarDraft | null>(null);
  busy = $state<CalendarBusy | null>(null);
  /** Échec de la dernière demande ; distinct de l'erreur du dernier passage (`state.error`). */
  failure = $state<string | null>(null);
  /** Résultat du dernier message d'essai. */
  tested = $state(false);

  /** Personne choisie dans Encodage ; `null` tant que la configuration n'est pas lue. */
  mentionUser = $state<string | null>(null);

  // La personne à mentionner suit l'onglet Encodage : la changer là-bas suffit.
  readonly dirty = $derived(this.draft !== null && (!same(this.draft, draftOf(this.state))
    || (this.draft.list.mention && this.mentionUser !== null && this.mentionUser !== this.draft.list.userId)));
  /** Le Worker en ligne ne connaît pas encore les réglages. */
  readonly outdated = $derived(this.state !== null && !this.state.settings);

  constructor(private readonly call: Call = invoke) {}

  async init(): Promise<void> {
    this.linked = !!(await this.call("calendar_sync_enabled").catch(() => false));
    if (this.linked) await this.load();
  }

  load = () => this.#run("load", [undefined]);
  refresh = () => this.#run("refresh", REFRESH_STEPS.map((step) => ({ action: "refresh", step })));
  republish = () => this.#run("republish", [{ action: "republish" }]);

  /** Message d'essai dans le salon affiché, même non enregistré. */
  test = async () => {
    this.tested = false;
    if (!this.draft) return;
    this.tested = await this.#run("test", [{ action: "test", channel: this.draft.channel }]);
  };

  /** Enregistre les réglages affichés ; le message du jour suit tout de suite. */
  save = async (): Promise<boolean> => {
    if (!this.draft) return true;
    const { paused, ...settings } = $state.snapshot(this.draft);
    if (this.mentionUser !== null) settings.list.userId = this.mentionUser;
    return this.#run("save", [{ action: "settings", paused, settings }]);
  };

  discard = () => { this.draft = draftOf(this.state); this.failure = null; };

  #receive(next: CalendarState | null, reset = false): void {
    // Une modification en cours survit à une actualisation.
    if (reset || !this.dirty) this.draft = draftOf(next);
    this.state = next;
  }

  async #run(kind: CalendarBusy, requests: (Request | undefined)[]): Promise<boolean> {
    if (this.busy) return false;
    this.busy = kind;
    this.failure = null;
    try {
      for (const request of requests) this.#receive((await this.call("calendar_control", { request })) as CalendarState, kind === "save");
      return true;
    } catch (e) {
      this.failure = String(e);
      // L'action a pu réussir en partie : l'écran montre l'état réel, avec l'erreur.
      if (kind !== "load") this.#receive((await this.call("calendar_control", { request: undefined }).catch(() => this.state)) as CalendarState | null);
      return false;
    } finally {
      this.busy = null;
    }
  }
}

export const hourLabel = (hour: number): string => `${String(hour).padStart(2, "0")}:05`;
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: hourLabel(hour) }));

const SOURCE_ORDER: CalendarSourceId[] = ["anime", "series", "movies"];
/** Sorties du message, avec les sources choisies : même ordre que sur Discord. */
export function shownEntries(state: CalendarState | null, sources: Record<CalendarSourceId, boolean> | undefined): CalendarEntry[] {
  return (state?.today ?? []).filter((e) => sources?.[e.source] ?? true)
    .sort((a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || (a.ts ?? 0) - (b.ts ?? 0) || b.pop - a.pop);
}
