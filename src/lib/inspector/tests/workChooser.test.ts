import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";

vi.mock("#lib/stores/encoder.svelte", () => ({ encoder: {} }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));

import { WorkChooser } from "../workChooser.svelte";
import type { AppFile, RemoteKindResult, RemoteMediaType } from "#lib/stores/types";
import type { TmdbPreview } from "#lib/stores/files/remoteKind";

const work = (id: number, title: string, media_type: RemoteMediaType = "tv", o: Partial<TmdbPreview> = {}): TmdbPreview => ({
  remote: { provider: "tmdb", provider_id: id, media_type, title, year: 2004, is_animation: true, original_language: "ja", origin_country: [], confidence: "exact", from_cache: false, fetched_at: null, stale: false } as RemoteKindResult,
  original_title: title, overview: "", poster_url: null, seasons: null, episodes: null, ...o,
});
const file = (path: string, title: string, remote_kind?: RemoteKindResult): AppFile =>
  ({ path, filename: path, status: "ready", cleaned: { title, season_episode: "", year: "" }, remote_kind }) as AppFile;

const MONSTER = work(30981, "Monster");
const HUNTER = work(1, "Monster Hunter", "movie");
const search = vi.fn();
const preview = vi.fn();
const apply = vi.fn();
let c: WorkChooser;
const settle = () => vi.advanceTimersByTimeAsync(1000);

beforeEach(() => {
  vi.useFakeTimers();
  search.mockReset().mockResolvedValue({ results: [MONSTER, HUNTER], error: null });
  preview.mockReset().mockImplementation(async (id: number, type: RemoteMediaType) => ({ preview: work(id, `Fiche ${id}`, type, { seasons: 1 }), error: null }));
  apply.mockReset().mockReturnValue({ ok: true, message: "" });
  c = new WorkChooser({ search, preview, apply });
});
afterEach(() => { vi.useRealTimers(); });

describe("WorkChooser", () => {
  it("cherche le titre lu et n'applique rien avant la validation", async () => {
    c.open([file("a", "Monster"), file("b", "Monster")]);
    expect(c.searching).toBe(true);
    await settle();
    expect(search).toHaveBeenCalledExactlyOnceWith("Monster", null, null);
    expect(c.selected).toEqual(MONSTER);
    expect(c.details?.seasons).toBe(1);
    expect(apply).not.toHaveBeenCalled();

    await c.validate();
    expect(apply).toHaveBeenCalledExactlyOnceWith(["a", "b"], expect.objectContaining({ seasons: 1 }));
    expect(c.work).toBeNull();
  });

  it("part de la fiche actuelle, et fermer ne change rien", async () => {
    c.open([file("a", "Monster", HUNTER.remote)]);
    await settle();
    expect(c.selected).toEqual(HUNTER);
    c.close();
    expect(c.work).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it("propose les œuvres l'une après l'autre ; passer laisse la première telle quelle", async () => {
    c.open([file("a", "Monster"), file("b", "Naruto")]);
    await settle();
    c.skip();
    await settle();
    expect(c.work?.query).toBe("Naruto");
    await c.validate();
    expect(apply).toHaveBeenCalledExactlyOnceWith(["b"], expect.anything());
    expect(c.work).toBeNull();
  });

  it("peut donner la même œuvre à tous les fichiers restants", async () => {
    c.open([file("a", "Monster"), file("b", "Monstre")]);
    await settle();
    c.forAll = true;
    await c.validate();
    expect(apply).toHaveBeenCalledExactlyOnceWith(["a", "b"], expect.anything());
    expect(c.work).toBeNull();
  });

  it("attend la fin de la frappe et ignore une réponse dépassée", async () => {
    c.open([file("a", "Monster")]);
    await settle();
    let late!: (v: unknown) => void;
    search.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce({ results: [HUNTER], error: null });
    c.typeText("Mon");
    await settle();
    c.typeText("Monster H");
    await c.validate();
    expect(apply).not.toHaveBeenCalled(); // la liste ne répond pas encore à la saisie
    await settle();
    late({ results: [MONSTER], error: null });
    await settle();
    expect(c.results).toEqual([HUNTER]);
  });

  it("un lien TMDB désigne la fiche ; un nombre peut être un titre ou un identifiant", async () => {
    c.open([file("a", "Monster")]);
    await settle();
    search.mockClear();
    c.typeText("https://www.themoviedb.org/movie/530915-1917");
    await settle();
    expect(search).not.toHaveBeenCalled();
    expect(c.results.map((p) => p.remote.provider_id)).toEqual([530915]);

    search.mockResolvedValue({ results: [work(530915, "1917", "movie")], error: null });
    preview.mockImplementation(async (id: number, type: RemoteMediaType) => ({ preview: type === "tv" ? work(id, "Autre", type) : null, error: null }));
    c.typeText("1917");
    await settle();
    expect(c.results.map((p) => p.remote.title)).toEqual(["1917", "Autre"]);
  });

  it("affiche l'erreur et ne la garde pas en mémoire", async () => {
    search.mockResolvedValueOnce({ results: [], error: "Hors ligne" });
    c.open([file("a", "Monster")]);
    await settle();
    expect(c.error).toBe("Hors ligne");
    c.setType("tv");
    await settle();
    expect(c.error).toBeNull();
    expect(search).toHaveBeenLastCalledWith("Monster", null, "tv");
  });

  it("fiche complète illisible : l'aperçu de la recherche suffit", async () => {
    preview.mockResolvedValue({ preview: null, error: "Hors ligne" });
    c.open([file("a", "Monster")]);
    await settle();
    await c.validate();
    expect(apply).toHaveBeenCalledWith(["a"], MONSTER);
  });

  it("refus du store : la fenêtre reste ouverte avec la raison", async () => {
    apply.mockReturnValue({ ok: false, message: "Aucun fichier modifiable" });
    c.open([file("a", "Monster")]);
    await settle();
    await c.validate();
    expect(c.error).toBe("Aucun fichier modifiable");
    expect(c.work).not.toBeNull();
  });

  it("erreur imprévue : la fenêtre la dit et reste utilisable", async () => {
    apply.mockImplementationOnce(() => { throw new Error("nom illisible"); });
    c.open([file("a", "Monster")]);
    await settle();
    await c.validate();
    expect(c.error).toContain("nom illisible");
    expect(c.applying).toBe(false);
    await c.validate();
    expect(c.work).toBeNull();
  });

  it("se souvient des fiches validées, tant que le fichier la porte", async () => {
    await c.applyTo(["a"], MONSTER);
    expect(c.isValidated(file("a", "Monster", MONSTER.remote))).toBe(true);
    expect(c.isValidated(file("a", "Monster", HUNTER.remote))).toBe(false);
    expect(c.isValidated(file("b", "Monster", MONSTER.remote))).toBe(false);
  });
});
