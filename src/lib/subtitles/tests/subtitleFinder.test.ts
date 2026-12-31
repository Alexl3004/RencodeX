import { beforeEach, describe, it, expect, vi } from "vitest";
import { SvelteMap } from "svelte/reactivity";

vi.mock("#lib/stores/encoder.svelte", () => ({ encoder: { files: [] } }));
vi.mock("#lib/stores/files/files.store.svelte", () => ({ filesStore: { files: [] } }));

import { SubtitleFinder, type FinderApi } from "../subtitleFinder.svelte";
import type { AppFile } from "#lib/stores/types";
import type { SearchTarget, SubtitleSearchResult } from "../searchModel";
import type { FileSearch } from "../searchStore.svelte";

const FMA = { provider: "tmdb", provider_id: 31911, media_type: "tv", title: "FMA", confidence: "exact" };
const file = (n: number, o: object = {}): AppFile => ({
  path: `f${n}`, filename: `f${n}.mkv`, status: "ready", fps: 23.976, streams: [], external_subs: [], sub_langs: [],
  cleaned: { title: "FMA", season_episode: `S01E0${n}`, year: "" }, remote_kind: FMA, ...o,
}) as unknown as AppFile;
const result = (file_id: number, o: Partial<SubtitleSearchResult> = {}) => ({
  file_id, language: "fr", release: `R${file_id}`, fps: 23.976, download_count: 1, upload_date: "", title: null, year: null,
  tmdb_id: null, parent_tmdb_id: null, season_number: null, episode_number: null, ...o,
}) as SubtitleSearchResult;

const files = new SvelteMap<string, AppFile>();
const searches = new SvelteMap<string, FileSearch>();
const downloads = new SvelteMap<number, { state: "done"; path: string; fileName: string; fromCache: boolean }>();
const quota = new SvelteMap<string, number>();
let asked: { path: string; target: SearchTarget }[];
const attach = vi.fn();
const download = vi.fn();
const cancelSearch = vi.fn();
let f: SubtitleFinder;

/** Réponse à une recherche : un résultat français par fichier, numéroté comme lui. */
let answer: (path: string) => SubtitleSearchResult[];

beforeEach(() => {
  files.clear(); searches.clear(); downloads.clear(); quota.clear();
  quota.set("left", 18);
  asked = [];
  answer = (path) => [result(Number(path.slice(1)))];
  attach.mockReset();
  cancelSearch.mockReset();
  download.mockReset().mockImplementation(async (id: number) => {
    downloads.set(id, { state: "done", path: `${id}.srt`, fileName: "", fromCache: false });
    quota.set("left", quota.get("left")! - 1);
    return true;
  });
  const run = async (list: readonly AppFile[], target?: (x: AppFile) => SearchTarget) => {
    for (const x of list) {
      asked.push({ path: x.path, target: target!(x) });
      searches.set(x.path, { status: "done", results: answer(x.path), error: null });
    }
  };
  const api: FinderApi = {
    files: () => [...files.values()], languages: () => ["fr", "en"], attach,
    search: {
      forFile: (p) => (p && searches.get(p)) || { status: "idle", results: [], error: null },
      startSearches: run, searchAgain: run, cancelSearch, download, refreshQuota: async () => {},
      get downloads() { return Object.fromEntries(downloads); },
      get quota() { return { remaining: quota.get("left")!, reset_at: null }; },
      get quotaExhausted() { return false; },
    },
  };
  f = new SubtitleFinder(api);
});

const open = (...list: AppFile[]) => { for (const x of list) files.set(x.path, x); f.open(list); };
const states = () => f.rows.map((r) => r.state);

describe("SubtitleFinder", () => {
  it("propose un sous-titre par fichier et ne télécharge rien avant la validation", async () => {
    open(file(1), file(2), file(3, { external_subs: [{ path: "x", language: "fre", codec: "subrip" }] }));
    expect(states()).toEqual(["picked", "picked", "has"]);
    expect(f.cost).toBe(2);
    expect(download).not.toHaveBeenCalled();

    await f.validate();
    expect(attach.mock.calls.map(([p, t]) => [p, t.path, t.language, t.title])).toEqual([["f1", "1.srt", "fre", "Français"], ["f2", "2.srt", "fre", "Français"]]);
    expect(f.isOpen).toBe(false);
  });

  it("ne choisit rien pour une œuvre inconnue, puis cherche celle que l'utilisateur indique", () => {
    open(file(1, { remote_kind: null, cleaned: { title: "Monster", season_episode: "E12", year: "" } }));
    expect(states()).toEqual(["choose"]);
    f.setWork({ type: "tv", id: 30981, title: "Monster" });
    expect(states()).toEqual(["choose"]); // la saison manque encore
    f.setNumbers({ season: 1 });
    expect(asked.at(-1)!.target).toEqual({ work: { type: "tv", id: 30981, title: "Monster" }, season: 1, episode: 12 });
    expect(states()).toEqual(["picked"]);
  });

  it("change l'œuvre de ses seuls fichiers", () => {
    open(file(1), file(2), file(3, { remote_kind: { ...FMA, provider_id: 7 } }));
    asked = [];
    f.setWork({ type: "tv", id: 99, title: "Autre" });
    expect(asked.map((a) => a.path)).toEqual(["f1", "f2"]);
  });

  it("étend une correction aux autres épisodes", () => {
    open(file(1), file(2), file(3));
    asked = [];
    f.setNumbers({ episode: 13 });
    expect(asked.map((a) => a.path)).toEqual(["f1"]);
    f.spreadOut();
    expect(f.rows.map((r) => r.target.episode)).toEqual([13, 14, 15]);
    expect(f.spread).toBeNull();
  });

  it("garde le choix de l'utilisateur, y compris « rien »", () => {
    answer = () => [result(1), result(2)];
    open(file(1), file(2));
    f.pick(f.rows[0]!.results[1]!);
    expect(f.rows[0]!.chosen?.file_id).toBe(2);
    f.show(1);
    f.pickNone();
    expect(states()).toEqual(["picked", "none"]);
  });

  it("quota insuffisant : sert les premiers et reste ouverte", async () => {
    quota.set("left", 1);
    open(file(1), file(2));
    expect(f.toAdd).toHaveLength(1);
    await f.validate();
    expect(states()).toEqual(["added", "picked"]);
    expect(f.isOpen).toBe(true);
    expect(f.toAdd).toHaveLength(0);
  });

  it("téléchargement en échec : le dit et garde le choix", async () => {
    download.mockResolvedValueOnce(false);
    open(file(1), file(2));
    await f.validate();
    expect(states()).toEqual(["picked", "added"]);
    expect(f.message).toContain("f1.mkv");
  });

  it("peut s'arrêter en route", async () => {
    open(file(1), file(2));
    const done = f.validate();
    f.stop();
    await done;
    expect(states()).toEqual(["added", "picked"]);
  });

  it("n'ajoute rien à un fichier déjà traité", () => {
    open(file(1, { status: "done" }));
    expect(states()).toEqual(["locked"]);
    f.pick(f.rows[0]!.results[0]!);
    expect(f.toAdd).toHaveLength(0);
  });

  it("rouverte, ne redemande que ce qui a changé", () => {
    open(file(1), file(2));
    f.setNumbers({ episode: 5 });
    f.close();
    expect(cancelSearch).toHaveBeenCalled();
    asked = [];
    open(file(1), file(2, { cleaned: { title: "FMA", season_episode: "S01E09", year: "" } }));
    expect(asked.map((a) => a.path)).toEqual(["f2"]);
    expect(f.rows[0]!.target.episode).toBe(5);
  });
});
