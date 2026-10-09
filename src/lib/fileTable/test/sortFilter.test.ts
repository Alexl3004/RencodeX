import { describe, it, expect } from "vitest";
import {
  nextSort, computePendingPaths, sameSet, computeStatusCounts, filterAndSortFiles,
} from "../sortFilter";
import { files, makeFile } from "./helpers";

const noSort = { key: null, dir: "asc" } as const;
const none = new Set<string>();

describe("nextSort", () => {
  it("cycle asc → desc → aucun", () => {
    let s = nextSort(noSort, "name");
    expect(s).toEqual({ key: "name", dir: "asc" });
    s = nextSort(s, "name");
    expect(s).toEqual({ key: "name", dir: "desc" });
    s = nextSort(s, "name");
    expect(s).toEqual({ key: null, dir: "asc" });
  });
  it("une autre colonne repart en asc", () => {
    expect(nextSort({ key: "name", dir: "desc" }, "size")).toEqual({ key: "size", dir: "asc" });
  });
});

describe("computePendingPaths / sameSet", () => {
  const list = files(["a"], ["b"], ["c", "done"], ["d"]);
  it("ne garde que les ready après le fichier en cours", () => {
    expect([...computePendingPaths(list, 0)]).toEqual(["b", "d"]);
    expect([...computePendingPaths(list, 2)]).toEqual(["d"]);
  });
  it("sameSet compare le contenu", () => {
    expect(sameSet(new Set(["a", "b"]), new Set(["b", "a"]))).toBe(true);
    expect(sameSet(new Set(["a"]), new Set(["a", "b"]))).toBe(false);
    expect(sameSet(new Set(["a"]), new Set(["b"]))).toBe(false);
  });
});

describe("computeStatusCounts", () => {
  it("compte les 'ready' en attente comme 'queued'", () => {
    const list = files(["a", "encoding"], ["b"], ["c"], ["d", "done"], ["e", "error"], ["f", "queued"]);
    const c = computeStatusCounts(list, new Set(["c"]));
    expect(c).toMatchObject({ all: 6, ready: 1, queued: 2, encoding: 1, done: 1, error: 1 });
  });
});

describe("filterAndSortFiles", () => {
  const list = [
    makeFile({ path: "1", filename: "Zeta.mkv", output_name: "Zeta", size_mb: 300, status: "done" }),
    makeFile({ path: "2", filename: "alpha.mkv", output_name: "alpha", size_mb: 100, status: "ready" }),
    makeFile({ path: "3", filename: "Beta.mkv", output_name: "Beta", size_mb: 200, status: "ready" }),
  ];
  const run = (o: Partial<Parameters<typeof filterAndSortFiles>[1]> = {}) =>
    filterAndSortFiles(list, { status: "all", text: "", sort: noSort, pending: none, ...o }).map((f) => f.path);

  it("sans filtre ni tri : ordre d'origine, même tableau", () => {
    expect(filterAndSortFiles(list, { status: "all", text: "", sort: noSort, pending: none })).toBe(list);
  });
  it("filtre par statut", () => {
    expect(run({ status: "ready" })).toEqual(["2", "3"]);
  });
  it("le filtre 'queued' inclut les ready en attente", () => {
    expect(run({ status: "queued", pending: new Set(["3"]) })).toEqual(["3"]);
  });
  it("filtre texte insensible à la casse, sur sortie et source", () => {
    expect(run({ text: "  ALPHA " })).toEqual(["2"]);
    expect(run({ text: "beta.mkv" })).toEqual(["3"]);
  });
  it("trie par taille asc/desc", () => {
    expect(run({ sort: { key: "size", dir: "asc" } })).toEqual(["2", "3", "1"]);
    expect(run({ sort: { key: "size", dir: "desc" } })).toEqual(["1", "3", "2"]);
  });
  it("trie par nom", () => {
    expect(run({ sort: { key: "name", dir: "asc" } })).toEqual(["2", "3", "1"]);
  });
  it("trie par statut en traitant les 'pending' comme 'queued'", () => {
    const r = run({ sort: { key: "status", dir: "asc" }, pending: new Set(["3"]) });
    expect(r).toEqual(["3", "2", "1"]); // queued < ready < done
  });
  it("ne modifie pas le tableau source", () => {
    run({ sort: { key: "size", dir: "desc" } });
    expect(list.map((f) => f.path)).toEqual(["1", "2", "3"]);
  });
});
