// releaseSheet.svelte.ts — fiche ouverte dans l'espace « Sorties » : sortie affichée, voisines (‹ ›) et détails lus à la demande.
//
// Les détails ne sont lus qu'à l'ouverture d'une fiche, puis gardés en mémoire jusqu'à la fermeture de l'app.
// Lecteur, attente et calendrier injectables : testable sans réseau.

import { SvelteMap } from "svelte/reactivity";
import { releases, type ReleasesStore } from "./releases.svelte";
import { releaseKey, type Release } from "./releasesModel";
import { frenchOverview } from "./frenchOverview";
import { ANILIST_QUERY, ANILIST_URL, anilistWork, detailsKey, detailsUrl, parseAnilistDetails, parseWorkerDetails, type ReleaseDetails } from "./releaseSheetModel";

const TIMEOUT_MS = 15_000;
/** Feuilleter vite avec ‹ › ne doit pas interroger AniList à chaque fiche survolée (30 à 90 lectures par minute). */
const SETTLE_MS = 150;

export type DetailsFetcher = (release: Release) => Promise<ReleaseDetails | null>;

const httpFetcher: DetailsFetcher = async (release) => {
  const anime = release.source === "anime";
  const options: RequestInit = { signal: AbortSignal.timeout(TIMEOUT_MS), credentials: "omit", referrerPolicy: "no-referrer" };
  const res = anime
    ? await fetch(ANILIST_URL, {
      ...options, method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: ANILIST_QUERY, variables: { id: Number(release.id.split(":")[1]) } }),
    })
    : await fetch(detailsUrl(release), options);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  if (!anime) return parseWorkerDetails(body);
  const details = parseAnilistDetails(body);
  const work = anilistWork(body);
  const french = details && work && await frenchOverview(work);
  return french ? { ...details, overview: french, overviewFrom: "tmdb" } : details;
};

export class ReleaseSheetStore {
  current = $state.raw<Release | null>(null);
  /** Liste d'où la fiche a été ouverte ; `null` : la semaine affichée, qui suit l'épisode choisi. */
  #from = $state.raw<readonly Release[] | null>(null);
  #details = new SvelteMap<string, ReleaseDetails | "loading" | "failed">();

  readonly siblings = $derived.by(() => this.#from ?? this.calendar.days.flatMap((day) => this.calendar.byDay.get(day) ?? []));
  readonly index = $derived.by(() => {
    const r = this.current;
    if (!r) return -1;
    const at = this.siblings.findIndex((s) => releaseKey(s) === releaseKey(r));
    // Autre épisode d'un titre de la liste : on garde la place du titre.
    return at >= 0 ? at : this.siblings.findIndex((s) => s.id === r.id);
  });
  readonly details = $derived.by(() => {
    const found = this.current && this.#details.get(detailsKey(this.current));
    return found && typeof found === "object" ? found : null;
  });
  readonly failed = $derived(this.current !== null && this.#details.get(detailsKey(this.current)) === "failed");
  /** Toutes les sorties de ce titre au calendrier. */
  readonly episodes = $derived.by(() =>
    this.calendar.period.filter((r) => r.id === this.current?.id).sort((a, b) => a.day.localeCompare(b.day)),
  );

  constructor(
    private readonly fetcher: DetailsFetcher = httpFetcher,
    private readonly wait: () => Promise<unknown> = () => new Promise((done) => setTimeout(done, SETTLE_MS)),
    private readonly calendar: ReleasesStore = releases,
  ) {}

  open(release: Release, from: readonly Release[] | null = null): void {
    this.#from = from;
    this.current = release;
    void this.#load(release);
  }

  close(): void { this.current = null; this.#from = null; }

  step(by: number): void {
    const next = this.siblings[this.index + by];
    if (this.index < 0 || !next) return;
    this.current = next;
    void this.#load(next, true);
  }

  /** Autre épisode du même titre ; ouverte depuis la semaine, la fiche emmène aussi le calendrier. */
  showEpisode(release: Release): void {
    this.current = release;
    if (!this.#from) this.calendar.showWeek(this.calendar.weeks.findIndex((week) => week.includes(release.day)));
    void this.#load(release);
  }

  retry(): void { if (this.current) void this.#load(this.current); }

  async #load(release: Release, settle = false): Promise<void> {
    const key = detailsKey(release);
    const wanted = () => this.current !== null && detailsKey(this.current) === key;
    if (settle) await this.wait();
    const known = this.#details.get(key);
    if (!wanted() || (known && known !== "failed")) return;
    this.#details.set(key, "loading");
    try {
      const details = await this.fetcher(release);
      if (!details) throw new Error("réponse inattendue");
      this.#details.set(key, details);
    } catch (e) {
      console.warn("[sorties] fiche illisible :", e);
      this.#details.set(key, "failed");
    }
  }
}

export const releaseSheet = new ReleaseSheetStore();
