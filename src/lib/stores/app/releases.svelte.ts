// releases.svelte.ts — état de l'espace « Sorties » : liste lue auprès du Worker, copie locale, semaine, filtres et titres suivis.
//
// La liste n'est demandée que si l'espace est ouvert, et au plus une fois par heure. La dernière liste reste affichée
// hors ligne ; une erreur ne l'efface jamais. Les titres suivis restent sur ce PC : rien n'est envoyé au Worker.
// Lecteur et stockage injectables : testable sans réseau.

import { SvelteDate } from "svelte/reactivity";
import {
  CURRENT_WEEK, RELEASES_URL, WEEKS, calendarWeeks, dayKey, groupByDay, isComplete, matchesFilter, parseReleases,
  parseFollowed, searchTitles, searchWords, toFollowed,
  type FollowedTitle, type ReleaseList, type SourceFilter,
} from "./releasesModel";

export const RELEASES_STORAGE_KEY = "rencodex.releases";
export const FOLLOWED_STORAGE_KEY = "rencodex.releases.followed";
export const RELEASES_MAX_AGE_MS = 60 * 60 * 1000;
/** Liste encore incomplète (Worker qui vient de démarrer) ou lecture échouée : nouvel essai plus tôt. */
export const RELEASES_RETRY_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 15_000;

export type ReleasesFetcher = () => Promise<unknown>;

// `no-store` : la fréquence des lectures est réglée ici, pas par le cache du navigateur.
const httpFetcher: ReleasesFetcher = async () => {
  const res = await fetch(RELEASES_URL, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS), credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export class ReleasesStore {
  #list = $state.raw<ReleaseList | null>(null);
  #fetchedAt = 0;
  #triedAt = 0;
  #now = new SvelteDate(0);
  loading = $state(false);
  failed = $state(false);

  /** « list » : Ma liste, à la place de la semaine. */
  view = $state<"week" | "list">("week");
  /** Texte cherché : les résultats prennent la place de `view`, qui revient dès qu'il est effacé. */
  query = $state("");
  readonly shown = $derived<"week" | "list" | "search">(searchWords(this.query).length > 0 ? "search" : this.view);
  week = $state(CURRENT_WEEK);
  source = $state<SourceFilter>("all");
  platform = $state<string | null>(null);

  followed = $state.raw<FollowedTitle[]>([]);
  readonly #followedIds = $derived(new Set(this.followed.map((t) => t.id)));

  readonly today = $derived(dayKey(this.#now.getTime()));
  readonly weeks = $derived(calendarWeeks(this.today));
  /** Sorties des cinq semaines affichées, sans filtre. */
  readonly all = $derived.by(() => {
    const first = this.weeks[0]![0]!;
    const last = this.weeks[WEEKS - 1]![6]!;
    return (this.#list?.entries ?? []).filter((r) => r.day >= first && r.day <= last);
  });
  /** Titres trouvés dans les cinq semaines, sans filtre. */
  readonly found = $derived(searchTitles(this.all, this.query));
  readonly byDay = $derived(groupByDay(this.all.filter((r) => matchesFilter(r, this))));
  /** Sorties suivies par jour, sans filtre : points du calendrier. */
  readonly followedByDay = $derived(groupByDay(this.all.filter((r) => this.#followedIds.has(r.id))));
  readonly days = $derived(this.weeks[this.week]!);

  constructor(
    private readonly fetcher: ReleasesFetcher = httpFetcher,
    private readonly storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage,
    private readonly clock: () => number = Date.now,
  ) {
    this.#now.setTime(this.clock());
    try {
      const saved: unknown = JSON.parse(this.storage?.getItem(RELEASES_STORAGE_KEY) ?? "null");
      this.#list = parseReleases(saved);
      const at = (saved as { fetchedAt?: unknown } | null)?.fetchedAt;
      if (this.#list && isComplete(this.#list) && typeof at === "number" && at <= this.clock()) this.#fetchedAt = at;
    } catch {
      /* stockage indisponible ou JSON invalide : lecture au premier affichage */
    }
    try {
      this.followed = parseFollowed(JSON.parse(this.storage?.getItem(FOLLOWED_STORAGE_KEY) ?? "null"));
    } catch {
      /* idem : aucun titre suivi */
    }
  }

  get loaded(): boolean { return this.#list !== null; }
  get updatedAt(): number | null { return this.#list?.updatedAt ?? null; }
  get now(): number { return this.#now.getTime(); }

  count(day: string): number { return this.byDay.get(day)?.length ?? 0; }

  /** Lit la liste si elle manque ou date. À appeler tant que l'espace est affiché ; fait aussi avancer « aujourd'hui ». */
  async refresh(force = false): Promise<void> {
    const now = this.clock();
    this.#now.setTime(now);
    if (this.loading) return;
    const due = now - this.#fetchedAt >= RELEASES_MAX_AGE_MS && now - this.#triedAt >= RELEASES_RETRY_MS;
    if (!force && !due) return;

    this.loading = true;
    this.#triedAt = now;
    try {
      const list = parseReleases(await this.fetcher());
      if (!list) throw new Error("réponse inattendue");
      this.#list = list;
      this.failed = false;
      this.#updateFollowed();
      // Une liste incomplète s'affiche, mais n'est pas gardée comme à jour.
      this.#fetchedAt = isComplete(list) ? now : 0;
      this.#save();
    } catch (e) {
      console.warn("[sorties] lecture impossible :", e);
      this.failed = true;
    } finally {
      this.loading = false;
    }
  }

  #save(): void {
    try {
      this.storage?.setItem(RELEASES_STORAGE_KEY, JSON.stringify({ ...this.#list, fetchedAt: this.#fetchedAt }));
    } catch {
      /* stockage plein : la liste reste en mémoire */
    }
  }

  isFollowed(id: string): boolean { return this.#followedIds.has(id); }

  /** `known` : titre retiré puis repris, qui n'est peut-être plus au calendrier. */
  toggleFollow(id: string, known?: FollowedTitle): void {
    if (this.isFollowed(id)) {
      this.followed = this.followed.filter((t) => t.id !== id);
    } else {
      const title = toFollowed(id, this.#list?.entries ?? [], known);
      if (!title) return;
      this.followed = [...this.followed, title];
    }
    this.#saveFollowed();
  }

  /** Titre, plateformes et dernière date des titres suivis, repris de la liste qui vient d'être lue. */
  #updateFollowed(): void {
    if (this.followed.length === 0) return;
    this.followed = this.followed.map((t) => toFollowed(t.id, this.#list?.entries ?? [], t) ?? t);
    this.#saveFollowed();
  }

  #saveFollowed(): void {
    try {
      this.storage?.setItem(FOLLOWED_STORAGE_KEY, JSON.stringify(this.followed));
    } catch {
      /* stockage plein : la liste reste en mémoire */
    }
  }

  // Choisir une vue, une semaine ou un filtre efface la recherche.
  #show(view: "week" | "list"): void { this.view = view; this.query = ""; }
  showList(): void { this.#show("list"); }
  showWeek(week: number): void { this.week = Math.min(Math.max(week, 0), WEEKS - 1); this.#show("week"); }
  showSource(source: SourceFilter): void { this.source = source; this.#show("week"); }
  /** Un second clic sur la plateforme choisie retire le filtre. */
  togglePlatform(name: string): void {
    // Depuis Ma liste ou la recherche, le clic ramène à la semaine avec ce filtre, sans le retirer.
    this.platform = this.shown === "week" && this.platform === name ? null : name;
    this.#show("week");
  }
}

export const releases = new ReleasesStore();
