// subtitleFinder.svelte.ts — fenêtre « Rechercher des sous-titres » : œuvre et épisode corrigeables, un choix par
// fichier, validation groupée.
//
// Aucun téléchargement avant `validate` (ou « Prévisualiser », « Enregistrer sous » sur un résultat) : chacun compte
// dans le quota du jour. Les corrections et les choix sont gardés pendant la session : rouvrir la fenêtre ne
// redemande que ce qui a changé. Dépendances injectables : testable sans Tauri.

import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { encoder } from "#lib/stores/encoder.svelte";
import { notice } from "#lib/stores/app/notice.svelte";
import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
import type { AppFile, ExternalSubtitleTrack } from "#lib/stores/types";
import {
  prepareResults, resultLanguages, targetOf,
  type SearchStatus, type SearchTarget, type SearchWork, type SubtitleSearchResult,
} from "./searchModel";
import { affordable, applySpread, autoPick, groupKey, hasLanguage, spreadOf, type Spread } from "./finderModel";
import { subtitleSearch } from "./searchStore.svelte";
import { attachSubtitle, saveSubtitleAs, trackOf } from "./subtitleActions";

/** `has` : la langue voulue y est déjà · `none` : l'utilisateur ne veut rien · `choose` : des résultats, aucun sûr. */
export type RowState = "searching" | "error" | "picked" | "added" | "locked" | "none" | "has" | "choose" | "empty";

export interface FinderRow {
  file: AppFile;
  target: SearchTarget;
  group: string;
  status: SearchStatus;
  error: string | null;
  /** Résultats visibles avec les filtres. */
  results: SubtitleSearchResult[];
  chosen: SubtitleSearchResult | null;
  /** Langue déjà présente (état `has`). */
  language: string | null;
  state: RowState;
}

export interface FinderApi {
  files(): readonly AppFile[];
  languages(): readonly string[];
  search: Pick<typeof subtitleSearch, "forFile" | "startSearches" | "searchAgain" | "cancelSearch" | "download" | "downloads" | "quota" | "quotaExhausted" | "refreshQuota">;
  attach(path: string, track: ExternalSubtitleTrack): void;
}

const app: FinderApi = {
  files: () => encoder.files,
  languages: () => openSubtitlesSettings.languages,
  search: subtitleSearch,
  attach: attachSubtitle,
};

const workKey = (w: SearchWork | null) => (w ? `${w.type}:${w.id}` : "");
const sameTarget = (a: SearchTarget, b: SearchTarget) => workKey(a.work) === workKey(b.work) && a.season === b.season && a.episode === b.episode;

export class SubtitleFinder {
  #paths = $state.raw<string[]>([]);
  index = $state(0);
  /** Code de langue, ou « all ». */
  language = $state("all");
  hearingImpairedOnly = $state(false);
  hideMachineTranslated = $state(true);
  /** Recherche de l'œuvre affichée à la place des résultats. */
  pickingWork = $state(false);
  spread = $state<Spread | null>(null);
  /** Ajout en cours : fichiers traités sur le total. */
  progress = $state<{ done: number; total: number } | null>(null);
  message = $state<string | null>(null);

  #edits = new SvelteMap<string, SearchTarget>();
  #choices = new SvelteMap<string, number | "none">();
  #added = new SvelteSet<string>();
  /** Dernière demande faite pour chaque fichier. */
  #asked = new Map<string, string>();
  #stop = false;

  readonly isOpen = $derived(this.#paths.length > 0);
  readonly files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(this.api.files().map((f) => [f.path, f]));
    return this.#paths.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  readonly rows = $derived(this.files.map((f) => this.#row(f)));
  readonly current = $derived<FinderRow | null>(this.rows[this.index] ?? this.rows[0] ?? null);
  /** Fichiers de la même œuvre que le fichier affiché. */
  readonly group = $derived(this.rows.filter((r) => r.group === this.current?.group));
  readonly languages = $derived.by<string[]>(() => {
    const preferred = this.api.languages();
    if (preferred.length > 0) return [...preferred];
    return resultLanguages(this.files.flatMap((f) => this.api.search.forFile(f.path).results), []);
  });
  readonly searching = $derived(this.rows.some((r) => r.state === "searching"));

  readonly picks = $derived(this.rows.filter((r) => r.state === "picked").map((r) => ({ row: r, result: r.chosen!, cached: this.isCached(r.chosen!) })));
  readonly remaining = $derived.by<number | null>(() => (this.api.search.quotaExhausted ? 0 : (this.api.search.quota?.remaining ?? null)));
  readonly cost = $derived(this.picks.filter((p) => !p.cached).length);
  /** Ce que la validation ajoutera vraiment, avec le quota restant. */
  readonly toAdd = $derived(affordable(this.picks, this.remaining));
  readonly undecided = $derived(this.rows.filter((r) => r.state === "choose" || r.state === "empty" || r.state === "error").length);

  constructor(private readonly api: FinderApi = app) {}

  open(files: readonly AppFile[]): void {
    if (files.length === 0) return;
    this.#paths = files.map((f) => f.path);
    this.index = 0;
    this.language = this.api.languages()[0] ?? "all";
    this.hearingImpairedOnly = false;
    this.hideMachineTranslated = true;
    this.pickingWork = false;
    this.spread = null;
    this.message = null;
    this.#added.clear();
    void this.api.search.refreshQuota();
    const stale = files.filter((f) => this.api.search.forFile(f.path).status !== "done" || this.#asked.get(f.path) !== this.#request(f));
    this.#remember(stale);
    void this.api.search.startSearches(stale, (f) => this.targetFor(f));
  }

  close(): void {
    if (this.progress) return;
    this.api.search.cancelSearch();
    this.#paths = [];
  }

  targetFor(f: AppFile): SearchTarget { return this.#edits.get(f.path) ?? targetOf(f); }
  isCached(r: SubtitleSearchResult): boolean { return this.api.search.downloads[r.file_id]?.state === "done"; }

  show(index: number): void {
    if (index === this.index || !this.rows[index]) return;
    this.index = index;
    this.spread = null;
  }

  pick(r: SubtitleSearchResult): void {
    const path = this.current?.file.path;
    if (!path) return;
    this.#added.delete(path);
    this.#choices.set(path, r.file_id);
  }
  pickNone(): void {
    if (this.current) this.#choices.set(this.current.file.path, "none");
  }

  /** Œuvre des fichiers du groupe affiché. La détection n'est pas modifiée. */
  setWork(work: SearchWork): void {
    this.pickingWork = false;
    this.#retarget(this.group.map((r) => r.file), (t) => ({ ...t, work }));
  }

  setNumbers(patch: Partial<Pick<SearchTarget, "season" | "episode">>): void {
    const row = this.current;
    if (!row) return;
    const after = { ...row.target, ...patch };
    if (sameTarget(after, row.target)) return;
    const others = this.#others(row).map((r) => r.target);
    this.spread = spreadOf(row.target, after, others);
    this.#retarget([row.file], () => after);
  }

  /** Étend la dernière correction aux autres fichiers de l'œuvre. */
  spreadOut(): void {
    const { spread, current } = this;
    if (!spread || !current) return;
    this.spread = null;
    this.#retarget(this.#others(current).map((r) => r.file), (t) => applySpread(t, spread));
  }

  retry(): void {
    if (this.current) this.#searchAgain([this.current.file]);
  }

  /** Récupère les sous-titres choisis et les ajoute à leurs fichiers. La fenêtre reste ouverte s'il en manque. */
  async validate(): Promise<void> {
    if (this.progress || this.toAdd.length === 0) return;
    const wanted = this.picks.length;
    const list = [...this.toAdd];
    const failed: string[] = [];
    let added = 0;
    this.#stop = false;
    this.message = null;
    this.progress = { done: 0, total: list.length };
    for (const { row, result } of list) {
      if (this.#stop) break;
      const path = await this.cachedPath(result);
      if (path) {
        this.api.attach(row.file.path, trackOf(result, path));
        this.#choices.delete(row.file.path);
        this.#added.add(row.file.path);
        added++;
      } else {
        failed.push(row.file.filename);
      }
      this.progress = { done: this.progress.done + 1, total: list.length };
    }
    this.progress = null;
    if (added > 0) notice.show(added === 1 ? "Sous-titre ajouté au fichier" : `Sous-titres ajoutés à ${added} fichiers`);
    if (added === wanted) this.close();
    else if (failed.length > 0) this.message = failed.length === 1 ? `Téléchargement impossible pour ${failed[0]}.` : `Téléchargement impossible pour ${failed.length} fichiers.`;
  }
  /** Arrête après le téléchargement en cours : les sous-titres déjà ajoutés le restent. */
  stop(): void { this.#stop = true; }

  /** Sous-titre dans le cache de l'app, récupéré d'abord si besoin (une unité de quota la première fois). */
  async cachedPath(r: SubtitleSearchResult): Promise<string | null> {
    const known = this.api.search.downloads[r.file_id];
    if (known?.state === "done") return known.path;
    if (!(await this.api.search.download(r.file_id))) return null;
    const got = this.api.search.downloads[r.file_id];
    return got?.state === "done" ? got.path : null;
  }

  async saveAs(r: SubtitleSearchResult): Promise<void> {
    this.message = null;
    const path = await this.cachedPath(r);
    const got = this.api.search.downloads[r.file_id];
    if (path) await saveSubtitleAs(r, path, got?.state === "done" ? got.fileName : "");
    else this.message = got?.state === "error" ? got.message : "Téléchargement impossible.";
  }

  #row(file: AppFile): FinderRow {
    const search = this.api.search.forFile(file.path);
    const target = this.targetFor(file);
    const results = prepareResults(search.results, {
      language: this.language, hearingImpairedOnly: this.hearingImpairedOnly, hideMachineTranslated: this.hideMachineTranslated,
    });
    const wanted = this.language === "all" ? this.languages : [this.language];
    const choice = this.#choices.get(file.path);
    const locked = file.status !== "ready";
    const mine = results.find((r) => r.file_id === choice) ?? null;

    // Première langue voulue : déjà dans le fichier, ou un résultat sûr.
    let language: string | null = null;
    let chosen = mine;
    if (!mine && choice !== "none" && !locked && !this.#added.has(file.path)) {
      for (const l of wanted) {
        if (hasLanguage(file, l)) { language = l; break; }
        chosen = autoPick(results, target, file.fps, [l], this.hearingImpairedOnly);
        if (chosen) break;
      }
    }

    const state = ((): RowState => {
      if (search.status === "searching") return "searching";
      if (locked) return "locked";
      if (chosen) return this.#isAttached(file, chosen) ? "added" : "picked";
      if (this.#added.has(file.path)) return "added";
      if (choice === "none") return "none";
      if (language) return "has";
      if (search.error) return "error";
      return results.length > 0 ? "choose" : "empty";
    })();
    return { file, target, group: groupKey(file, target), status: search.status, error: search.error, results, chosen, language, state };
  }

  #isAttached(file: AppFile, r: SubtitleSearchResult): boolean {
    const got = this.api.search.downloads[r.file_id];
    return got?.state === "done" && (file.external_subs ?? []).some((s) => s.path === got.path);
  }

  /** Autres fichiers de la même œuvre. */
  #others(row: FinderRow): FinderRow[] {
    return this.rows.filter((r) => r.group === row.group && r.file.path !== row.file.path);
  }

  #request(f: AppFile): string {
    const t = this.targetFor(f);
    return JSON.stringify([workKey(t.work), t.season, t.episode, this.api.languages()]);
  }
  #remember(files: readonly AppFile[]): void {
    for (const f of files) this.#asked.set(f.path, this.#request(f));
  }

  #retarget(files: readonly AppFile[], change: (t: SearchTarget) => SearchTarget): void {
    const changed = files.filter((f) => {
      const before = this.targetFor(f);
      const after = change(before);
      if (sameTarget(before, after)) return false;
      this.#edits.set(f.path, after);
      this.#choices.delete(f.path);
      this.#added.delete(f.path);
      return true;
    });
    this.#searchAgain(changed);
  }

  #searchAgain(files: readonly AppFile[]): void {
    if (files.length === 0) return;
    this.message = null;
    this.#remember(files);
    void this.api.search.searchAgain(files, (f) => this.targetFor(f));
  }
}

export const subtitleFinder = new SubtitleFinder();
