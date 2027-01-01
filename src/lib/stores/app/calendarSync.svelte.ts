// calendarSync.svelte.ts — envoie au Worker Discord les animes du calendrier, qu'il ne lit plus lui-même, et « Ma liste ».
//
// Seul le PC relié (`npm run lier`, dossier release-calendar) envoie : ailleurs, rien ne part et rien n'est lu en plus.
// Chaque nouvelle lecture d'AniList est envoyée une fois. Un envoi raté est retenté au tour suivant, même après un
// redémarrage ; en attendant, le Worker garde le calendrier précédent.

import { invoke } from "@tauri-apps/api/core";
import { encodingStore } from "../encoding/encoding.store.svelte";
import { RELEASES_RETRY_MS, releases } from "./releases.svelte";
import type { Release } from "./releasesModel";

export const CALENDAR_SENT_STORAGE_KEY = "rencodex.releases.sentAt";

export interface CalendarSource {
  refresh(): Promise<void>;
  /** Moment de la dernière lecture réussie des animes (ms), 0 avant la première. */
  readonly animeAt: number;
  readonly anime: readonly Release[];
}

export class CalendarSync {
  #busy = false;
  #failing = false;

  constructor(
    private readonly source: CalendarSource,
    private readonly send: (anime: readonly Release[]) => Promise<unknown>,
    private readonly storage: Pick<Storage, "getItem" | "setItem">,
    private readonly log: (message: string, type: "success" | "warn") => void,
  ) {}

  /** Relit les animes s'ils datent, puis les envoie s'ils ne l'ont pas encore été. */
  async run(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      await this.source.refresh();
      const at = this.source.animeAt;
      if (at === 0 || String(at) === this.storage.getItem(CALENDAR_SENT_STORAGE_KEY)) return;
      await this.send(this.source.anime);
      this.storage.setItem(CALENDAR_SENT_STORAGE_KEY, String(at));
      if (this.#failing) this.log("Calendrier Discord : animes envoyés.", "success");
      this.#failing = false;
    } catch (e) {
      // Une ligne par panne, pas une par essai.
      if (!this.#failing) this.log(`Calendrier Discord : envoi des animes impossible, nouvel essai toutes les 10 minutes (${e})`, "warn");
      this.#failing = true;
    } finally {
      this.#busy = false;
    }
  }
}

export const FOLLOWED_SENT_STORAGE_KEY = "rencodex.releases.followedSent";

/** Envoie « Ma liste » dès qu'elle change. Seuls les identifiants publics des titres partent. */
export class FollowedSync {
  #busy = false;
  #failing = false;

  constructor(
    private readonly ids: () => string[],
    private readonly send: (ids: string[]) => Promise<unknown>,
    private readonly storage: Pick<Storage, "getItem" | "setItem">,
    private readonly log: (message: string, type: "success" | "warn") => void,
  ) {}

  async run(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      // La liste peut encore changer pendant un envoi : on recommence jusqu'à ce que le Worker ait la dernière.
      for (;;) {
        const ids = this.ids();
        const wanted = JSON.stringify([...ids].sort());
        if (wanted === (this.storage.getItem(FOLLOWED_SENT_STORAGE_KEY) ?? "[]")) break;
        await this.send(ids);
        this.storage.setItem(FOLLOWED_SENT_STORAGE_KEY, wanted);
      }
      if (this.#failing) this.log("Calendrier Discord : Ma liste envoyée.", "success");
      this.#failing = false;
    } catch (e) {
      if (!this.#failing) this.log(`Calendrier Discord : envoi de Ma liste impossible, nouvel essai toutes les 10 minutes (${e})`, "warn");
      this.#failing = true;
    } finally {
      this.#busy = false;
    }
  }
}

/** Suivre plusieurs titres à la suite ne fait qu'un envoi. */
const FOLLOWED_DELAY_MS = 2_000;

/** À appeler une fois au démarrage. Renvoie l'arrêt. */
export function startCalendarSync(): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  let unwatch: (() => void) | undefined;
  let stopped = false;
  void invoke<boolean>("calendar_sync_enabled").then((enabled) => {
    if (!enabled || stopped) return;
    const sync = new CalendarSync(releases, (entries) => invoke("push_calendar_anime", { entries }), localStorage, (m, t) => encodingStore.log(m, t));
    const list = new FollowedSync(() => releases.followed.map((t) => t.id), (ids) => invoke("push_followed", { ids }), localStorage, (m, t) => encodingStore.log(m, t));
    void sync.run();
    timer = setInterval(() => { void sync.run(); void list.run(); }, RELEASES_RETRY_MS);
    unwatch = $effect.root(() => {
      $effect(() => {
        void releases.followed;
        const wait = setTimeout(() => void list.run(), FOLLOWED_DELAY_MS);
        return () => clearTimeout(wait);
      });
    });
  }).catch((e) => console.warn("[calendrier] envoi indisponible :", e));
  return () => { stopped = true; clearInterval(timer); unwatch?.(); };
}
