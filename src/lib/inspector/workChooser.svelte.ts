// workChooser.svelte.ts — fenêtre « Choisir l'œuvre » : recherche TMDB, fiche sélectionnée, validation.
//
// Rien n'est appliqué aux fichiers avant `validate`. Plusieurs œuvres dans la sélection : elles sont proposées l'une
// après l'autre. Recherche, lecture d'une fiche et application injectables : testable sans réseau.

import { SvelteMap } from "svelte/reactivity";
import { encoder } from "#lib/stores/encoder.svelte";
import type { AppFile, RemoteMediaType } from "#lib/stores/types";
import type { TmdbPreview } from "#lib/stores/files/remoteKind";
import { confirmIdentification, type IdentifyOutcome } from "./detectionActions";
import { parseTmdbIdInput } from "./tmdbIdInput";
import { workKey, worksToChoose, type WorkToChoose } from "./workChoice";

const TYPING_MS = 350;
/** Parcourir la liste au clavier ne lit pas chaque fiche traversée. */
const SETTLE_MS = 150;

export interface SearchOutcome { results: TmdbPreview[]; error: string | null }

export interface ChooserApi {
  search(title: string, year: number | null, type: RemoteMediaType | null): Promise<SearchOutcome>;
  preview(id: number, type: RemoteMediaType): Promise<{ preview: TmdbPreview | null; error: string | null }>;
  apply(paths: string[], preview: TmdbPreview): IdentifyOutcome;
}

export const tmdb: ChooserApi = {
  search: (title, year, type) => encoder.searchTmdb(title, year, type),
  preview: (id, type) => encoder.previewTmdbId(id, type),
  apply: confirmIdentification,
};

const keyOf = (p: TmdbPreview) => workKey(p.remote);

export class WorkChooser {
  #queue = $state.raw<WorkToChoose[]>([]);
  index = $state(0);
  query = $state("");
  type = $state<RemoteMediaType | null>(null);
  results = $state.raw<TmdbPreview[]>([]);
  error = $state<string | null>(null);
  /** De la frappe à la réponse : la liste affichée ne répond pas encore à la saisie. */
  searching = $state(false);
  applying = $state(false);
  /** La même œuvre pour tous les fichiers qui restent, quand la sélection semble en contenir plusieurs. */
  forAll = $state(false);
  #picked = $state<string | null>(null);

  #details = new SvelteMap<string, TmdbPreview>();
  /** Choix validés depuis l'ouverture de l'app : chemin → fiche. */
  #validated = new SvelteMap<string, string>();
  #searches = new Map<string, TmdbPreview[]>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #turn = 0;

  readonly work = $derived<WorkToChoose | null>(this.#queue[this.index] ?? null);
  readonly count = $derived(this.#queue.length);
  readonly remaining = $derived(this.#queue.slice(this.index).flatMap((w) => w.paths));
  readonly selected = $derived(this.results.find((p) => keyOf(p) === this.#picked) ?? this.results[0] ?? null);
  /** Fiche sélectionnée, complétée (saisons, genres) dès qu'elle est lue. */
  readonly details = $derived(this.selected && (this.#details.get(keyOf(this.selected) ?? "") ?? this.selected));

  constructor(private readonly api: ChooserApi = tmdb, private readonly settleMs = SETTLE_MS) {}

  open(files: readonly AppFile[]): void {
    this.#queue = worksToChoose(files);
    this.#show(0);
  }

  close(): void {
    this.#cancel();
    this.#queue = [];
    this.results = [];
  }

  /** Œuvre suivante, sans rien changer à celle-ci. */
  skip(): void {
    if (this.index + 1 < this.count) this.#show(this.index + 1);
    else this.close();
  }

  typeText(text: string): void {
    this.query = text;
    this.#later(TYPING_MS);
  }
  setType(type: RemoteMediaType | null): void { this.type = type; this.#later(0); }
  /** Entrée : lance tout de suite la recherche en attente, sinon valide. */
  submit(): void {
    if (this.#timer !== undefined) this.#later(0);
    else if (!this.searching) void this.validate();
  }

  pick(p: TmdbPreview): void {
    this.#picked = keyOf(p);
    void this.#readSelected();
  }
  move(by: number): void {
    const at = this.selected ? this.results.indexOf(this.selected) : -1;
    const next = this.results[at + by];
    if (next) this.pick(next);
  }

  async validate(): Promise<void> {
    const { selected, work } = this;
    if (!selected || !work || this.applying || this.searching) return;
    this.applying = true;
    const outcome = await this.applyTo(this.forAll ? this.remaining : work.paths, selected);
    this.applying = false;
    if (this.work !== work) return; // fenêtre fermée entre-temps
    if (!outcome.ok) this.error = outcome.message;
    else if (this.forAll) this.close();
    else this.skip();
  }

  /** Associe une fiche aux fichiers. La fiche complète est préférée : une recherche ne donne pas le pays d'un film. */
  async applyTo(paths: string[], preview: TmdbPreview): Promise<IdentifyOutcome> {
    const key = keyOf(preview);
    let outcome: IdentifyOutcome;
    try {
      outcome = this.api.apply(paths, (await this.#read(preview)) ?? preview);
    } catch (e) {
      // Erreur imprévue : dite à l'écran, la fenêtre reste utilisable.
      outcome = { ok: false, message: `Association impossible : ${e}` };
    }
    if (outcome.ok && key) for (const p of paths) this.#validated.set(p, key);
    return outcome;
  }

  /** L'utilisateur a validé la fiche que porte ce fichier. */
  isValidated(f: Pick<AppFile, "path" | "remote_kind">): boolean {
    const key = f.remote_kind && workKey(f.remote_kind);
    return !!key && this.#validated.get(f.path) === key;
  }

  /** Recherche par titre, gardée en mémoire : revenir sur un fichier ne réinterroge pas TMDB. */
  async search(title: string, year: number | null, type: RemoteMediaType | null = null): Promise<SearchOutcome> {
    const key = `${type}|${year}|${title.trim().toLowerCase()}`;
    const known = this.#searches.get(key);
    if (known) return { results: known, error: null };
    const outcome = await this.api.search(title, year, type);
    if (!outcome.error) this.#searches.set(key, outcome.results);
    return outcome;
  }

  #show(index: number): void {
    this.index = index;
    this.query = this.work?.query ?? "";
    this.type = null;
    this.results = [];
    this.forAll = false;
    this.#picked = this.work?.current ?? null;
    if (this.work) this.#later(0);
  }

  #cancel(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#turn++;
    this.searching = false;
    this.error = null;
  }

  #later(ms: number): void {
    this.#cancel();
    if (this.query.trim() === "") { this.results = []; return; }
    this.searching = true;
    if (ms === 0) void this.#run();
    else this.#timer = setTimeout(() => { this.#timer = undefined; void this.#run(); }, ms);
  }

  async #run(): Promise<void> {
    const turn = this.#turn;
    const { results, error } = await this.#find(this.query.trim(), this.type, this.work?.year ?? null);
    if (turn !== this.#turn) return;
    this.results = results;
    this.error = results.length > 0 ? null : error;
    this.searching = false;
    void this.#readSelected();
  }

  /** Lien TMDB : cette fiche. Nombre seul : un titre (« 1917 ») ou un identifiant, les deux sont cherchés. */
  async #find(text: string, type: RemoteMediaType | null, year: number | null): Promise<SearchOutcome> {
    const ref = parseTmdbIdInput(text);
    if (!ref) return this.search(text, year, type);
    const byId = async (t: RemoteMediaType) => {
      const { preview, error } = await this.api.preview(ref.id, t);
      if (preview) this.#details.set(keyOf(preview) ?? "", preview);
      return { results: preview ? [preview] : [], error };
    };
    if (ref.mediaType) return byId(ref.mediaType);
    const types: RemoteMediaType[] = type ? [type] : ["tv", "movie"];
    const [titles, ...ids] = await Promise.all([this.search(text, year, type), ...types.map(byId)]);
    const seen = new Set(titles.results.map(keyOf));
    return { results: [...titles.results, ...ids.flatMap((o) => o.results).filter((p) => !seen.has(keyOf(p)))], error: titles.error };
  }

  async #readSelected(): Promise<void> {
    const p = this.selected;
    if (!p || this.#details.has(keyOf(p) ?? "")) return;
    await new Promise((done) => setTimeout(done, this.settleMs));
    if (this.selected === p) await this.#read(p);
  }

  async #read(p: TmdbPreview): Promise<TmdbPreview | null> {
    const key = keyOf(p);
    const { media_type, provider_id } = p.remote;
    if (!key || !media_type || !provider_id) return null;
    const known = this.#details.get(key);
    if (known) return known;
    const { preview } = await this.api.preview(provider_id, media_type);
    if (preview) this.#details.set(key, preview);
    return preview;
  }
}

export const workChooser = new WorkChooser();
